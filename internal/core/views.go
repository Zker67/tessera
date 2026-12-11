package core

import (
	"encoding/base64"
	"fmt"
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/Zker67/tessera/internal/jscompat"
)

// Attention 是需要核对的事项。
type Attention struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

// ViewService 是订阅视图里的服务摘要。
type ViewService struct {
	ID           string   `json:"id"`
	Name         string   `json:"name"`
	CategoryID   *string  `json:"category_id"`
	CategoryName *string  `json:"category_name"`
	Tags         []string `json:"tags"`
	Archived     bool     `json:"archived"`
	ServiceVisual
}

// ViewAccount 是订阅视图里的账号摘要。
type ViewAccount struct {
	ID            string  `json:"id"`
	Alias         string  `json:"alias"`
	WorkspaceName *string `json:"workspace_name"`
}

// ViewParent 是订阅视图里的父订阅摘要。
type ViewParent struct {
	ID          string  `json:"id"`
	Title       string  `json:"title"`
	EndAt       *string `json:"end_at"`
	UsageStatus string  `json:"usage_status"`
}

// NextEvent 是订阅最近的一个未来事件。
type NextEvent struct {
	EventType string `json:"event_type"`
	Label     string `json:"label"`
	At        string `json:"at"`
}

// ViewDates 是订阅各日期字段的描述（原值、精度、推定时区）。
type ViewDates struct {
	ClaimDeadline      *DateDesc `json:"claim_deadline"`
	ActivationDeadline *DateDesc `json:"activation_deadline"`
	ActivatedAt        *DateDesc `json:"activated_at"`
	StartAt            *DateDesc `json:"start_at"`
	EndAt              *DateDesc `json:"end_at"`
	NextChargeAt       *DateDesc `json:"next_charge_at"`
	CancelDeadline     *DateDesc `json:"cancel_deadline"`
	PromoEndAt         *DateDesc `json:"promo_end_at"`
}

// SubscriptionView 是订阅视图：订阅的全部字段加上派生信息。字段顺序与 Node 版 toView 相同。
type SubscriptionView struct {
	Subscription
	Title   string       `json:"title"`
	Service ViewService  `json:"service"`
	Account *ViewAccount `json:"account"`
	Parent  *ViewParent  `json:"parent"`
	// Availability：available | unavailable | pending | needs_review | unknown
	Availability      string            `json:"availability"`
	AvailabilityBasis string            `json:"availability_basis"`
	Attention         []Attention       `json:"attention"`
	NextEvent         *NextEvent        `json:"next_event"`
	MonthlyEquivalent MonthlyEquivalent `json:"monthly_equivalent"`
	Dates             ViewDates         `json:"dates"`
	// AutoCharge 为 true 表示扣费日一过会自动记一笔付款并推进下次扣费日（见 autopay.go）
	AutoCharge bool `json:"auto_charge"`
	// NextCharge 是下次扣费日这一次的金额与依据（charge_quote.go）；没有下次扣费日时为 null
	NextCharge *ChargeQuote `json:"next_charge"`
	// ConvertedPrice 是按展示币种换算的价格（SV6）；没有展示币种或没有价格时为 null
	ConvertedPrice *ConvertedPriceView `json:"converted_price"`
	// PriceBreakdown 是现价与原价、优惠幅度、优惠截止（promo.go）；没有优惠信息时为 null
	PriceBreakdown *PriceBreakdown `json:"price_breakdown"`
}

// ConvertedPriceView 是列表里「≈ CN¥xx」用的换算价：当前价格（没有时用续费价格）和月均折算各换算一次。
// 缺汇率时对应项的 amount 为 null、missing 为 true，不按 1:1 估算。
type ConvertedPriceView struct {
	Currency string           `json:"currency"`
	Price    *ConvertedAmount `json:"price"`
	Monthly  *ConvertedAmount `json:"monthly"`
}

// ---------- 可用性推导 ----------

func isPast(value *string, tz string, now time.Time) (bool, error) {
	if !truthy(value) {
		return false, nil
	}
	t, err := FlexToInstant(*value, tz, EdgeEnd)
	if err != nil {
		return false, err
	}
	return t.Before(now), nil
}

func hasStarted(value *string, tz string, now time.Time) (bool, error) {
	if !truthy(value) {
		return true, nil
	}
	t, err := FlexToInstant(*value, tz, EdgeStart)
	if err != nil {
		return false, err
	}
	return !t.After(now), nil
}

type derivedAvailability struct {
	availability string
	basis        string
	attention    []Attention
}

// deriveAvailability 推导可用性：保留存储的使用状态，只在日期与状态矛盾时提示核对，不静默改写（RULE-003）。
func deriveAvailability(sub, parent *Subscription, tz string, now time.Time) (derivedAvailability, error) {
	attention := []Attention{}
	ended := false
	if sub.ValidityKind != "perpetual" {
		past, err := isPast(sub.EndAt, tz, now)
		if err != nil {
			return derivedAvailability{}, err
		}
		ended = past
	}
	parentEnded := false
	if parent != nil {
		if parent.UsageStatus == "expired" || parent.UsageStatus == "revoked" {
			parentEnded = true
		} else if parent.ValidityKind != "perpetual" {
			past, err := isPast(parent.EndAt, tz, now)
			if err != nil {
				return derivedAvailability{}, err
			}
			parentEnded = past
		}
	}
	push := func(code, message string) { attention = append(attention, Attention{Code: code, Message: message}) }
	if parentEnded && sub.ParentDependency == "unknown" {
		push("parent_ended_dependency_unknown", "父项已结束，但本项是否随父项失效未知，请核对")
	}
	if renews(sub) && !truthy(sub.RenewalPriceAmount) && !truthy(sub.CurrentPriceAmount) {
		push("renewal_price_unknown", renewalLabel(sub.RenewalMode)+"，但续费价格未知")
	}
	if renews(sub) && !truthy(sub.NextChargeAt) {
		push("next_charge_unknown", renewalLabel(sub.RenewalMode)+"，但下一次扣费日期未知")
	}
	if sub.RenewalMode == RenewalUnknown && (truthy(sub.NextChargeAt) || truthy(sub.EndAt)) &&
		sub.UsageStatus != "expired" && sub.UsageStatus != "revoked" {
		push("renewal_mode_unknown", "续费方式未知，日期已知")
	}
	if truthy(sub.LegacyStatus) && sub.UsageStatus == "unknown" && sub.RenewalMode == RenewalUnknown {
		push("legacy_status_unmapped", "原状态“"+*sub.LegacyStatus+"”尚未映射为使用状态和续费方式")
	}
	if truthy(sub.NextChargeAt) && truthy(sub.EndAt) && renews(sub) && *sub.NextChargeAt == *sub.EndAt {
		// 不是错误，只提醒核对：下一次扣费不能简单复制服务结束日
		push("charge_equals_end", "下一次扣费日与服务结束日相同，请确认是否为实际扣费日")
	}
	result := func(availability, basis string) (derivedAvailability, error) {
		return derivedAvailability{availability: availability, basis: basis, attention: attention}, nil
	}

	switch sub.UsageStatus {
	case "expired":
		return result("unavailable", "使用状态为已到期")
	case "revoked":
		return result("unavailable", "使用状态为已撤销")
	case "paused":
		return result("unavailable", "使用状态为暂停")
	case "pending_claim", "pending_activation":
		deadline := sub.ActivationDeadline
		if deadline == nil {
			deadline = sub.ClaimDeadline
		}
		if truthy(deadline) {
			past, err := isPast(deadline, tz, now)
			if err != nil {
				return derivedAvailability{}, err
			}
			if past {
				push("activation_deadline_passed", "领取或激活截止已过，请核对是否仍可激活")
			}
		}
		if sub.UsageStatus == "pending_claim" {
			return result("pending", "待领取")
		}
		return result("pending", "待激活，有效期从实际激活开始")
	case "active", "trial":
		if ended {
			push("end_passed_status_active", "记录的结束日期已过，但使用状态仍为使用中，请核对")
			return result("needs_review", "状态与结束日期矛盾")
		}
		if parentEnded && sub.ParentDependency == "depends_on_parent" {
			return result("unavailable", "父项已结束，本项随父项失效")
		}
		if parentEnded && sub.ParentDependency == "unknown" {
			return result("needs_review", "父项已结束，依赖关系未知")
		}
		started, err := hasStarted(sub.StartAt, tz, now)
		if err != nil {
			return derivedAvailability{}, err
		}
		if !started {
			return result("pending", "尚未到开始日期")
		}
		if sub.UsageStatus == "trial" {
			return result("available", "试用中")
		}
		return result("available", "使用中")
	default:
		if ended {
			return result("unavailable", "使用状态未知，记录的结束日期已过")
		}
		if parentEnded && sub.ParentDependency == "depends_on_parent" {
			return result("unavailable", "父项已结束，本项随父项失效")
		}
		return result("unknown", "使用状态未知")
	}
}

// ---------- 查找表 ----------

type serviceWithTags struct {
	Service
	tags []string
}

type lookupEvent struct {
	eventType string
	at        string
	instant   time.Time
}

type lookup struct {
	tz         string
	now        time.Time
	services   map[string]*serviceWithTags
	serviceIDs []string // 查询顺序
	categories map[string]string
	accounts   map[string]*Account
	subs       map[string]*Subscription
	subIDs     []string // 查询顺序
	payments   map[string][]Payment
	events     map[string][]lookupEvent
	rates      *rateBook
	display    string // 展示币种，空表示不换算
}

func buildLookup(c *Ctx) (*lookup, error) {
	settings, err := getSettings(c)
	if err != nil {
		return nil, err
	}
	rates, err := loadRateBook(c)
	if err != nil {
		return nil, err
	}
	lk := &lookup{
		tz: settings.TimeZone, now: c.Now(), rates: rates, display: deref(settings.DisplayCurrency),
		services: map[string]*serviceWithTags{}, categories: map[string]string{},
		accounts: map[string]*Account{}, subs: map[string]*Subscription{},
		payments: map[string][]Payment{}, events: map[string][]lookupEvent{},
	}
	services, err := queryRows[Service](c, tblServices, "")
	if err != nil {
		return nil, err
	}
	ids := idsOf(services, func(s *Service) string { return s.ID })
	tags, err := serviceTagNames(c, ids)
	if err != nil {
		return nil, err
	}
	for i := range services {
		s := &serviceWithTags{Service: services[i], tags: tags[services[i].ID]}
		if _, dup := lk.services[s.ID]; !dup {
			lk.serviceIDs = append(lk.serviceIDs, s.ID)
		}
		lk.services[s.ID] = s
	}
	categories, err := queryRows[Category](c, tblCategories, "")
	if err != nil {
		return nil, err
	}
	for _, cat := range categories {
		lk.categories[cat.ID] = cat.Name
	}
	accounts, err := queryRows[Account](c, tblAccounts, "")
	if err != nil {
		return nil, err
	}
	for i := range accounts {
		lk.accounts[accounts[i].ID] = &accounts[i]
	}
	subs, err := queryRows[Subscription](c, tblSubscriptions, "")
	if err != nil {
		return nil, err
	}
	for i := range subs {
		if _, dup := lk.subs[subs[i].ID]; !dup {
			lk.subIDs = append(lk.subIDs, subs[i].ID)
		}
		lk.subs[subs[i].ID] = &subs[i]
	}
	payments, err := queryRows[Payment](c, tblPayments, "")
	if err != nil {
		return nil, err
	}
	for _, p := range payments {
		lk.payments[p.SubscriptionID] = append(lk.payments[p.SubscriptionID], p)
	}
	events, err := CollectEvents(c)
	if err != nil {
		return nil, err
	}
	for _, e := range events {
		if e.noCharge() {
			// 抵扣、免费的扣费不算订阅的「下一个事件」（不用处理）
			continue
		}
		instant, err := EventInstant(e.EventAt, lk.tz)
		if err != nil {
			return nil, err
		}
		if instant.Before(lk.now) {
			continue
		}
		lk.events[e.SubscriptionID] = append(lk.events[e.SubscriptionID], lookupEvent{eventType: e.EventType, at: e.EventAt, instant: instant})
	}
	return lk, nil
}

// orderedSubs 按查询顺序返回全部订阅（对应 [...lk.subs.values()]）。
func (lk *lookup) orderedSubs() []*Subscription {
	out := make([]*Subscription, len(lk.subIDs))
	for i, id := range lk.subIDs {
		out[i] = lk.subs[id]
	}
	return out
}

func (lk *lookup) categoryName(categoryID *string) *string {
	if !truthy(categoryID) {
		return nil
	}
	name, ok := lk.categories[*categoryID]
	if !ok {
		return nil
	}
	return &name
}

func (lk *lookup) toView(sub *Subscription) (SubscriptionView, error) {
	service, ok := lk.services[sub.ServiceID]
	if !ok {
		return SubscriptionView{}, fmt.Errorf("订阅 %s 的服务 %s 不存在", sub.ID, sub.ServiceID)
	}
	var account *Account
	if truthy(sub.AccountID) {
		account = lk.accounts[*sub.AccountID]
	}
	var parent *Subscription
	if truthy(sub.ParentSubscriptionID) {
		parent = lk.subs[*sub.ParentSubscriptionID]
	}
	derived, err := deriveAvailability(sub, parent, lk.tz, lk.now)
	if err != nil {
		return SubscriptionView{}, err
	}
	upcoming := lk.events[sub.ID]
	sort.SliceStable(upcoming, func(i, j int) bool { return upcoming[i].instant.Before(upcoming[j].instant) })
	monthly, err := monthlyEquivalent(lk.tz, sub, lk.payments[sub.ID])
	if err != nil {
		return SubscriptionView{}, err
	}
	tags := service.tags
	if tags == nil {
		tags = []string{}
	}
	view := SubscriptionView{
		Subscription: *sub,
		Title:        subscriptionTitle(service.Name, sub),
		Service: ViewService{
			ID: service.ID, Name: service.Name, CategoryID: service.CategoryID,
			CategoryName: lk.categoryName(service.CategoryID), Tags: tags, Archived: truthy(service.ArchivedAt),
			ServiceVisual: visualOf(&service.Service),
		},
		Availability:      derived.availability,
		AvailabilityBasis: derived.basis,
		Attention:         derived.attention,
		MonthlyEquivalent: monthly,
		AutoCharge:        AutoChargeEnabled(sub) && !truthy(service.ArchivedAt),
		Dates: ViewDates{
			ClaimDeadline:      DescribeDate(sub.ClaimDeadline, lk.tz),
			ActivationDeadline: DescribeDate(sub.ActivationDeadline, lk.tz),
			ActivatedAt:        DescribeDate(sub.ActivatedAt, lk.tz),
			StartAt:            DescribeDate(sub.StartAt, lk.tz),
			EndAt:              DescribeDate(sub.EndAt, lk.tz),
			NextChargeAt:       DescribeDate(sub.NextChargeAt, lk.tz),
			CancelDeadline:     DescribeDate(sub.CancelDeadline, lk.tz),
			PromoEndAt:         DescribeDate(sub.PromoEndAt, lk.tz),
		},
	}
	if view.PriceBreakdown, err = priceBreakdown(sub, lk.tz, lk.now); err != nil {
		return SubscriptionView{}, err
	}
	if view.NextCharge, err = quoteChargeAt(sub, sub.NextChargeAt, lk.tz); err != nil {
		return SubscriptionView{}, err
	}
	if view.ConvertedPrice, err = lk.convertedPrice(sub, &monthly); err != nil {
		return SubscriptionView{}, err
	}
	if account != nil {
		view.Account = &ViewAccount{ID: account.ID, Alias: account.Alias, WorkspaceName: account.WorkspaceName}
	}
	if parent != nil {
		parentService, ok := lk.services[parent.ServiceID]
		if !ok {
			return SubscriptionView{}, fmt.Errorf("订阅 %s 的服务 %s 不存在", parent.ID, parent.ServiceID)
		}
		view.Parent = &ViewParent{ID: parent.ID, Title: subscriptionTitle(parentService.Name, parent), EndAt: parent.EndAt, UsageStatus: parent.UsageStatus}
	}
	if len(upcoming) > 0 {
		e := upcoming[0]
		view.NextEvent = &NextEvent{EventType: e.eventType, Label: EventLabels[e.eventType], At: e.at}
	}
	return view, nil
}

func (lk *lookup) convertedPrice(sub *Subscription, monthly *MonthlyEquivalent) (*ConvertedPriceView, error) {
	if lk.display == "" {
		return nil, nil
	}
	amount, currency := sub.CurrentPriceAmount, sub.CurrentPriceCurrency
	if !truthy(amount) {
		amount, currency = sub.RenewalPriceAmount, sub.RenewalPriceCurrency
	}
	out := &ConvertedPriceView{Currency: lk.display}
	if truthy(amount) {
		price, _, err := lk.rates.convertOne(*amount, currency, lk.display)
		if err != nil {
			return nil, err
		}
		out.Price = price
	}
	if monthly.Amount != nil && monthly.Basis != "included_in_parent" {
		m, _, err := lk.rates.convertOne(*monthly.Amount, monthly.Currency, lk.display)
		if err != nil {
			return nil, err
		}
		out.Monthly = m
	}
	if out.Price == nil && out.Monthly == nil {
		return nil, nil
	}
	return out, nil
}

// ---------- 分页 ----------

func encodeCursor(key, id string) string {
	return base64.RawURLEncoding.EncodeToString(jscompat.MustMarshal([]any{key, id}))
}

var cursorError = func() error { return validation("cursor", "无效的分页游标，请从第一页重新查询") }

// decodeBase64Loose 按 Node 版 Buffer.from(s, "base64url") 的宽松规则解码：
// 同时接受两种字母表，跳过非法字符，遇到 "=" 停止，末尾不足一个字节的位丢弃。
func decodeBase64Loose(s string) []byte {
	var clean []byte
	for i := 0; i < len(s); i++ {
		ch := s[i]
		switch {
		case ch == '=':
			i = len(s)
		case ch >= 'A' && ch <= 'Z', ch >= 'a' && ch <= 'z', ch >= '0' && ch <= '9', ch == '-', ch == '_':
			clean = append(clean, ch)
		case ch == '+':
			clean = append(clean, '-')
		case ch == '/':
			clean = append(clean, '_')
		}
	}
	if len(clean)%4 == 1 {
		clean = clean[:len(clean)-1]
	}
	out, err := base64.RawURLEncoding.DecodeString(string(clean))
	if err != nil {
		return nil
	}
	return out
}

// jsString 对应 JavaScript 的 String(v)，用于游标里不是字符串的值。
func jsString(v any) string {
	switch x := v.(type) {
	case nil:
		return "null"
	case string:
		return x
	case bool:
		if x {
			return "true"
		}
		return "false"
	case float64:
		return jscompat.NumberToString(x)
	case []any:
		parts := make([]string, len(x))
		for i, e := range x {
			if e != nil {
				parts[i] = jsString(e)
			}
		}
		return strings.Join(parts, ",")
	}
	return "[object Object]"
}

// decodeCursor 解析游标：base64url 编码的 [排序键, ID]。
func decodeCursor(cursor string) (string, string, error) {
	v, err := jscompat.Decode([]byte(strings.ToValidUTF8(string(decodeBase64Loose(cursor)), "�")))
	if err == nil {
		if arr, ok := v.([]any); ok && len(arr) == 2 {
			return jsString(arr[0]), jsString(arr[1]), nil
		}
	}
	return "", "", cursorError()
}

// paginate 按排序键 + ID 排序后分页：游标 = 上一页最后一项的排序键 + ID，数据不变时不漏项、不重复。
// 翻页期间如果数据变化，排在游标之前的新记录不会出现在后续页，需要从第一页重新查询。
func paginate[T any](items []T, key, id func(*T) string, cursor string, limit int, desc bool) (*Page[T], error) {
	type entry struct {
		item    T
		key, id string
	}
	sorted := make([]entry, len(items))
	for i := range items {
		sorted[i] = entry{items[i], key(&items[i]), id(&items[i])}
	}
	compare := func(aKey, aID, bKey, bID string) int {
		c := jscompat.LocaleCompare(aKey, bKey)
		if c == 0 {
			c = jscompat.LocaleCompare(aID, bID)
		}
		return c
	}
	sort.SliceStable(sorted, func(i, j int) bool {
		c := compare(sorted[i].key, sorted[i].id, sorted[j].key, sorted[j].id)
		if desc {
			c = -c
		}
		return c < 0
	})
	start := 0
	if cursor != "" {
		k, i, err := decodeCursor(cursor)
		if err != nil {
			return nil, err
		}
		start = len(sorted)
		for idx, e := range sorted {
			c := compare(e.key, e.id, k, i)
			if (desc && c < 0) || (!desc && c > 0) {
				start = idx
				break
			}
		}
	}
	end := min(start+limit, len(sorted))
	page := &Page[T]{Items: make([]T, 0, end-start), Total: len(sorted), HasMore: start+limit < len(sorted)}
	for _, e := range sorted[start:end] {
		page.Items = append(page.Items, e.item)
	}
	if page.HasMore && end > start {
		last := sorted[end-1]
		page.NextCursor = strPtr(encodeCursor(last.key, last.id))
	}
	return page, nil
}

// ---------- 订阅列表 ----------

var subscriptionQuerySchema = zobject(
	field("q", zopt(zstr().max(200))),
	field("service_id", zopt(zstr())),
	field("account_id", zopt(zstr())),
	field("category_id", zopt(zstr())),
	field("tag", zopt(zstr())),
	field("source_type", zopt(zenum(SourceTypeValues))),
	field("usage_status", zopt(zenum(UsageStatusValues))),
	field("usage_status_in", zdescribe(zopt(zarray(zenum(UsageStatusValues)).min(1)),
		"匹配其中任意一个使用状态；和 usage_status 同时给时两个条件都要满足")),
	field("renewal_mode", zopt(zenum(RenewalModeValues))),
	field("credit_based", zopt(zenum(TriStateValues))),
	field("availability", zopt(zenum(AvailabilityValues))),
	field("needs_attention", zopt(zbool())),
	field("include_archived", zopt(zbool())),
	field("sort", zdescribe(zopt(zenum(SubscriptionSortValues)),
		"排序依据，默认 title。monthly 按月均金额：同一币种内比较，展示币种一组在前，未知排最后")),
	field("order", zdescribe(zopt(zenum(SortOrderValues)),
		"排序方向；默认 title、next_event 为 asc，updated、monthly 为 desc。分组（未知、已到期、已归档排最后）不随方向翻转")),
	field("cursor", zopt(znull(zstr()))),
	field("limit", zopt(znum().int())),
)

// parseQuery 校验查询参数；nil 视为空对象（Node 版的默认参数 {}）。
func parseQuery(schema *zObject, raw any) (*jscompat.Object, error) {
	if raw == nil {
		raw = jscompat.NewObject()
	}
	return parsePlain(schema, raw)
}

func qString(q *jscompat.Object, key string) string {
	s, _ := q.Value(key).(string)
	return s
}

func matchesText(view *SubscriptionView, extra []string, q string) bool {
	needle := jscompat.ToLower(jscompat.Trim(q))
	if needle == "" {
		return true
	}
	parts := []string{view.Title, view.Service.Name, deref(view.PlanName), deref(view.SourceName), deref(view.Notes)}
	if view.Account != nil {
		parts = append(parts, view.Account.Alias)
	}
	parts = append(parts, deref(view.Service.CategoryName))
	parts = append(parts, view.Service.Tags...)
	parts = append(parts, extra...)
	haystack := jscompat.ToLower(joinTruthy("\n", parts...))
	for _, part := range jscompat.SplitWhitespace(needle) {
		if !strings.Contains(haystack, part) {
			return false
		}
	}
	return true
}

// useCaseText 返回按服务查找用途场景和服务说明文字的函数（用于全文匹配）。
func useCaseText(c *Ctx) (func(serviceID string) []string, error) {
	useCases, err := queryRows[UseCase](c, tblUseCases, "")
	if err != nil {
		return nil, err
	}
	byService := map[string][]string{}
	for _, u := range useCases {
		byService[u.ServiceID] = append(byService[u.ServiceID], u.Title, deref(u.Description), deref(u.Limitations))
	}
	services, err := queryRows[Service](c, tblServices, "")
	if err != nil {
		return nil, err
	}
	svc := map[string][]string{}
	for _, s := range services {
		svc[s.ID] = []string{deref(s.Description), deref(s.Notes)}
	}
	return func(serviceID string) []string {
		return append(append([]string(nil), byService[serviceID]...), svc[serviceID]...)
	}, nil
}

// SubscriptionPage 是订阅列表的一页，另带状态数量（status_counts），客户端分页时状态胶囊也能显示数量。
type SubscriptionPage struct {
	Page[SubscriptionView]
	StatusCounts StatusCounts `json:"status_counts"`
}

// StatusCounts 是按当前搜索和其他筛选、但不按使用状态和待核对筛选时的数量。
type StatusCounts struct {
	All int `json:"all"`
	// UsageStatus 按枚举顺序列出每个使用状态的数量，没有的为 0
	UsageStatus    *jscompat.Object `json:"usage_status"`
	NeedsAttention int              `json:"needs_attention"`
}

// ListSubscriptions 筛选订阅并分页。rawQuery 是查询参数对象（nil 视为 {}），字段见 subscriptionQuerySchema。
// 对应 listSubscriptions。
func ListSubscriptions(c *Ctx, rawQuery any) (*SubscriptionPage, error) {
	q, err := parseQuery(subscriptionQuerySchema, rawQuery)
	if err != nil {
		return nil, err
	}
	limit, err := clampLimit(q.Value("limit"), 50)
	if err != nil {
		return nil, err
	}
	lk, err := buildLookup(c)
	if err != nil {
		return nil, err
	}
	text, err := useCaseText(c)
	if err != nil {
		return nil, err
	}
	includeArchived := jscompat.Truthy(q.Value("include_archived"))
	views := []SubscriptionView{}
	for _, s := range lk.orderedSubs() {
		if !includeArchived {
			if truthy(s.ArchivedAt) {
				continue
			}
			if svc, ok := lk.services[s.ServiceID]; ok && truthy(svc.ArchivedAt) {
				continue
			}
		}
		v, err := lk.toView(s)
		if err != nil {
			return nil, err
		}
		views = append(views, v)
	}
	// 先按搜索和其他筛选，算状态数量；再按使用状态和待核对筛选
	base := []SubscriptionView{}
	for i := range views {
		v := &views[i]
		if f := qString(q, "service_id"); f != "" && v.ServiceID != f {
			continue
		}
		if f := qString(q, "account_id"); f != "" && deref(v.AccountID) != f {
			continue
		}
		if f := qString(q, "category_id"); f != "" && deref(v.Service.CategoryID) != f {
			continue
		}
		if f := qString(q, "tag"); f != "" && !containsString(v.Service.Tags, f) {
			continue
		}
		if f := qString(q, "source_type"); f != "" && v.SourceType != f {
			continue
		}
		if f := qString(q, "renewal_mode"); f != "" && v.RenewalMode != f {
			continue
		}
		if f := qString(q, "credit_based"); f != "" && v.CreditBased != f {
			continue
		}
		if f := qString(q, "availability"); f != "" && v.Availability != f {
			continue
		}
		if f := qString(q, "q"); f != "" && !matchesText(v, text(v.ServiceID), f) {
			continue
		}
		base = append(base, *v)
	}
	counts := StatusCounts{All: len(base), UsageStatus: jscompat.NewObject()}
	byStatus := map[string]int{}
	for i := range base {
		byStatus[base[i].UsageStatus]++
		if len(base[i].Attention) > 0 {
			counts.NeedsAttention++
		}
	}
	for _, s := range UsageStatusValues {
		counts.UsageStatus.Set(s, byStatus[s])
	}
	statusIn, _ := q.Value("usage_status_in").([]any)
	needsAttention, hasNeedsAttention := q.Value("needs_attention").(bool)
	filtered := []SubscriptionView{}
	for i := range base {
		v := &base[i]
		if f := qString(q, "usage_status"); f != "" && v.UsageStatus != f {
			continue
		}
		if statusIn != nil && !slices.Contains(statusIn, any(v.UsageStatus)) {
			continue
		}
		if hasNeedsAttention && (len(v.Attention) > 0) != needsAttention {
			continue
		}
		filtered = append(filtered, *v)
	}
	sortBy := qString(q, "sort")
	if sortBy == "" {
		sortBy = "title"
	}
	order := qString(q, "order")
	if order == "" {
		order = defaultSortOrder[sortBy]
	}
	page, err := paginateSubscriptions(filtered, subscriptionSort(lk, sortBy), order == "desc", qString(q, "cursor"), limit)
	if err != nil {
		return nil, err
	}
	return &SubscriptionPage{Page: *page, StatusCounts: counts}, nil
}

func containsString(list []string, s string) bool {
	for _, x := range list {
		if x == s {
			return true
		}
	}
	return false
}

// ---------- 提醒任务分页 ----------

var reminderJobQuerySchema = zobject(
	field("status", zopt(zarray(zenum(ReminderJobStatusValues)))),
	// in_app 或通知渠道 ID
	field("channel", zopt(zstr())),
	field("subscription_id", zopt(zstr())),
	field("unacknowledged_only", zopt(zbool())),
	field("order", zopt(zenum([]string{"asc", "desc"}))),
	field("cursor", zopt(znull(zstr()))),
	field("limit", zopt(znum().int())),
)

// ReminderJobView 是提醒任务加上扣费金额：扣费类提醒（charge / manual_renewal）带提醒那一次扣费的金额、
// 是否免费、会不会自动记账（charge_quote.go），界面据此写「免费期，不记账」或「已自动记账」；
// 其他提醒、订阅已删除时为 null。
type ReminderJobView struct {
	ReminderJob
	Charge *ChargeQuote `json:"charge"`
}

// ListReminderJobPage 是提醒任务分页：按计划时间排序（默认升序），游标与其他列表一致。
// rawQuery 为 nil 时视为 {}。对应 listReminderJobPage。
func ListReminderJobPage(c *Ctx, rawQuery any) (*Page[ReminderJobView], error) {
	q, err := parseQuery(reminderJobQuerySchema, rawQuery)
	if err != nil {
		return nil, err
	}
	limit, err := clampLimit(q.Value("limit"), 50)
	if err != nil {
		return nil, err
	}
	filter := ReminderJobQuery{
		Channel:            qString(q, "channel"),
		SubscriptionID:     qString(q, "subscription_id"),
		UnacknowledgedOnly: jscompat.Truthy(q.Value("unacknowledged_only")),
	}
	if arr, ok := q.Value("status").([]any); ok {
		for _, s := range arr {
			filter.Status = append(filter.Status, s.(string))
		}
	}
	where, args := reminderJobFilter(filter)
	jobs, err := queryRows[ReminderJob](c, tblReminderJobs, where, args...)
	if err != nil {
		return nil, err
	}
	page, err := paginate(jobs,
		func(j *ReminderJob) string { return j.FireAt },
		func(j *ReminderJob) string { return j.ID },
		qString(q, "cursor"), limit, qString(q, "order") == "desc")
	if err != nil {
		return nil, err
	}
	settings, err := getSettings(c)
	if err != nil {
		return nil, err
	}
	out := &Page[ReminderJobView]{Items: make([]ReminderJobView, len(page.Items)), Total: page.Total, HasMore: page.HasMore, NextCursor: page.NextCursor}
	subs := map[string]*Subscription{}
	for i, job := range page.Items {
		out.Items[i] = ReminderJobView{ReminderJob: job}
		if (job.EventType != "charge" && job.EventType != "manual_renewal") || job.SubscriptionID == nil {
			continue
		}
		sub, ok := subs[*job.SubscriptionID]
		if !ok {
			if sub, err = queryFirst[Subscription](c, tblSubscriptions, whereID(tblSubscriptions), *job.SubscriptionID); err != nil {
				return nil, err
			}
			subs[*job.SubscriptionID] = sub
		}
		if sub == nil {
			continue
		}
		at := job.EventAt
		if out.Items[i].Charge, err = quoteChargeAt(sub, &at, settings.TimeZone); err != nil {
			return nil, err
		}
	}
	return out, nil
}

// ---------- 订阅详情 ----------

// ResolvedLink 是带适用范围的入口：subscription（订阅专属）或 service（服务默认）。
type ResolvedLink struct {
	Link
	Scope string `json:"scope"`
}

// ResolveLinks 计算订阅的有效入口：订阅自己的入口覆盖服务级同类入口；原台账地址没有对应入口时附加一条
// legacy 入口。对应 resolveLinks。
func ResolveLinks(c *Ctx, sub *Subscription) ([]ResolvedLink, error) {
	all, err := queryRows[Link](c, tblLinks, `WHERE "links"."service_id" = ?`, sub.ServiceID)
	if err != nil {
		return nil, err
	}
	effective := []ResolvedLink{}
	overridden := map[string]bool{}
	for _, l := range all {
		if l.SubscriptionID != nil && *l.SubscriptionID == sub.ID {
			effective = append(effective, ResolvedLink{Link: l, Scope: "subscription"})
			overridden[l.Kind] = true
		}
	}
	for _, l := range all {
		if l.SubscriptionID == nil && !overridden[l.Kind] {
			effective = append(effective, ResolvedLink{Link: l, Scope: "service"})
		}
	}
	if truthy(sub.LegacyURL) {
		found := false
		for _, l := range effective {
			if l.URL != nil && *l.URL == *sub.LegacyURL {
				found = true
				break
			}
		}
		if !found {
			effective = append(effective, ResolvedLink{
				Link: Link{
					Base:           Base{ID: "legacy:" + sub.ID, Version: 0, CreatedAt: sub.CreatedAt, UpdatedAt: sub.UpdatedAt},
					ServiceID:      sub.ServiceID,
					SubscriptionID: strPtr(sub.ID),
					Kind:           "legacy",
					Label:          "原订阅地址（用途待确认）",
					URL:            sub.LegacyURL,
					Instructions:   strPtr("来自原台账的订阅地址，尚未确认是功能、定价、管理还是取消入口"),
				},
				Scope: "subscription",
			})
		}
	}
	return effective, nil
}

// CyclePreview 是按计费周期和对齐规则推算的后续日期。
type CyclePreview struct {
	Base   string   `json:"base"`
	Anchor string   `json:"anchor"`
	Dates  []string `json:"dates"`
	Note   string   `json:"note"`
}

func nextCycleDatesFor(sub *Subscription, tz string) (*CyclePreview, error) {
	months, ok := CycleMonths(sub.BillingCycle, sub.BillingCycleMonths)
	base := sub.NextChargeAt
	if base == nil {
		base = sub.StartAt
	}
	if !ok || !truthy(sub.CycleAnchor) || !truthy(base) {
		return nil, nil
	}
	start, err := FlexToPlainDate(*base, tz)
	if err != nil {
		return nil, err
	}
	dates := make([]string, 0, 3)
	for _, d := range nextAnchoredDates(start, months, *sub.CycleAnchor, cycleAnchorDay(sub, start, tz), 3) {
		dates = append(dates, d.String())
	}
	return &CyclePreview{
		Base: *base, Anchor: *sub.CycleAnchor, Dates: dates,
		Note: "按计费周期和对齐规则推算的后续日期，仅供参考，不代表供应商已确认",
	}, nil
}

// ChildSummary 是子订阅摘要。
type ChildSummary struct {
	ID                string            `json:"id"`
	Title             string            `json:"title"`
	ParentDependency  string            `json:"parent_dependency"`
	Availability      string            `json:"availability"`
	EndAt             *string           `json:"end_at"`
	MonthlyEquivalent MonthlyEquivalent `json:"monthly_equivalent"`
	// 子订阅所属服务的名称、预设图标与品牌色（详情页「包含」列表显示服务图标）
	ServiceName string `json:"service_name"`
	ServiceVisual
}

// SubscriptionDetail 是订阅详情。
type SubscriptionDetail struct {
	Subscription  SubscriptionView `json:"subscription"`
	Entitlements  []BalanceView    `json:"entitlements"`
	Payments      []Payment        `json:"payments"`
	Children      []ChildSummary   `json:"children"`
	Links         []ResolvedLink   `json:"links"`
	UseCases      []UseCase        `json:"use_cases"`
	ReminderRules []ReminderRule   `json:"reminder_rules"`
	ReminderJobs  []ReminderJob    `json:"reminder_jobs"`
	CyclePreview  *CyclePreview    `json:"cycle_preview"`
	History       []AuditEntry     `json:"history"`
}

// GetSubscriptionDetail 返回订阅详情：视图、权益与余额、付款、子订阅、入口、用途、提醒和最近修改历史。
// 对应 getSubscriptionDetail。
func GetSubscriptionDetail(c *Ctx, id string) (*SubscriptionDetail, error) {
	lk, err := buildLookup(c)
	if err != nil {
		return nil, err
	}
	sub, ok := lk.subs[id]
	if !ok {
		return nil, NotFound("订阅", id)
	}
	view, err := lk.toView(sub)
	if err != nil {
		return nil, err
	}
	entitlements, err := queryRows[Entitlement](c, tblEntitlements, `WHERE "entitlements"."subscription_id" = ?`, id)
	if err != nil {
		return nil, err
	}
	balances, err := BuildBalanceViews(c, entitlements)
	if err != nil {
		return nil, err
	}
	payments := append([]Payment{}, lk.payments[id]...)
	sort.SliceStable(payments, func(i, j int) bool {
		return jscompat.LocaleCompare(deref(payments[j].PaidAt), deref(payments[i].PaidAt)) < 0
	})
	children := []ChildSummary{}
	for _, s := range lk.orderedSubs() {
		if s.ParentSubscriptionID == nil || *s.ParentSubscriptionID != id {
			continue
		}
		v, err := lk.toView(s)
		if err != nil {
			return nil, err
		}
		children = append(children, ChildSummary{
			ID: v.ID, Title: v.Title, ParentDependency: v.ParentDependency, Availability: v.Availability,
			EndAt: v.EndAt, MonthlyEquivalent: v.MonthlyEquivalent,
			ServiceName: v.Service.Name, ServiceVisual: v.Service.ServiceVisual,
		})
	}
	useCases, err := queryRows[UseCase](c, tblUseCases, `WHERE "use_cases"."service_id" = ?`, sub.ServiceID)
	if err != nil {
		return nil, err
	}
	rules, err := queryRows[ReminderRule](c, tblReminderRules, `WHERE "reminder_rules"."subscription_id" = ?`, id)
	if err != nil {
		return nil, err
	}
	jobs, err := ListReminderJobs(c, ReminderJobQuery{SubscriptionID: id, Status: []string{"pending", "failed", "sent"}})
	if err != nil {
		return nil, err
	}
	if len(jobs) > 20 {
		jobs = jobs[len(jobs)-20:]
	}
	history, err := queryRows[AuditEntry](c, tblAuditLog,
		`WHERE ("audit_log"."entity_type" = ? AND "audit_log"."entity_id" = ?) ORDER BY "audit_log"."at" DESC LIMIT ?`,
		"subscriptions", id, 30)
	if err != nil {
		return nil, err
	}
	for _, b := range balances {
		if b.Stale {
			view.Attention = append(view.Attention, Attention{Code: "balance_stale", Message: "有权益的余额需要核对"})
			break
		}
	}
	for _, b := range balances {
		if b.BatchCoverage == "inconsistent" {
			view.Attention = append(view.Attention, Attention{Code: "batches_inconsistent", Message: "已知批次合计大于最新总余额，请核对"})
			break
		}
	}
	links, err := ResolveLinks(c, sub)
	if err != nil {
		return nil, err
	}
	preview, err := nextCycleDatesFor(sub, lk.tz)
	if err != nil {
		return nil, err
	}
	return &SubscriptionDetail{
		Subscription: view, Entitlements: balances, Payments: payments, Children: children,
		Links: links, UseCases: useCases, ReminderRules: rules, ReminderJobs: jobs,
		CyclePreview: preview, History: history,
	}, nil
}

// ---------- 按用途找服务 ----------

var searchServicesSchema = zobject(
	field("q", zopt(zstr().max(200))),
	field("tag", zopt(zstr())),
	field("category_id", zopt(zstr())),
	field("available_only", zopt(zbool())),
	field("include_archived", zopt(zbool())),
	field("cursor", zopt(znull(zstr()))),
	field("limit", zopt(znum().int())),
)

// ServiceBrief 是搜索结果里的服务摘要。
type ServiceBrief struct {
	ID           string   `json:"id"`
	Name         string   `json:"name"`
	Description  *string  `json:"description"`
	Tags         []string `json:"tags"`
	CategoryName *string  `json:"category_name"`
	// 预设图标与品牌色（搜索结果里显示服务图标）
	ServiceVisual
}

// BalanceBrief 是搜索结果里的余额摘要。
type BalanceBrief struct {
	EntitlementID string           `json:"entitlement_id"`
	Name          string           `json:"name"`
	Unit          *string          `json:"unit"`
	Latest        *ObservationView `json:"latest"`
	Stale         bool             `json:"stale"`
}

// SubscriptionBrief 是搜索结果里的订阅摘要。
type SubscriptionBrief struct {
	ID                string         `json:"id"`
	Title             string         `json:"title"`
	Account           *ViewAccount   `json:"account"`
	Availability      string         `json:"availability"`
	AvailabilityBasis string         `json:"availability_basis"`
	EndAt             *string        `json:"end_at"`
	Balances          []BalanceBrief `json:"balances"`
}

// ServiceMatch 是一条服务搜索结果。
type ServiceMatch struct {
	Service         ServiceBrief        `json:"service"`
	MatchedUseCases []UseCase           `json:"matched_use_cases"`
	Subscriptions   []SubscriptionBrief `json:"subscriptions"`
	FeatureLinks    []Link              `json:"feature_links"`
}

// SearchFilters 是实际生效的筛选条件。
type SearchFilters struct {
	AvailableOnly bool `json:"available_only"`
}

// ServiceSearchResult 是分页的服务搜索结果。
type ServiceSearchResult struct {
	Page[ServiceMatch]
	FiltersApplied SearchFilters `json:"filters_applied"`
}

// SearchServices 按用途关键词、标签或分类寻找服务；默认只返回当前可用的服务。
// rawQuery 为 nil 时视为 {}。对应 searchServices。
func SearchServices(c *Ctx, rawQuery any) (*ServiceSearchResult, error) {
	q, err := parseQuery(searchServicesSchema, rawQuery)
	if err != nil {
		return nil, err
	}
	availableOnly := true
	if b, ok := q.Value("available_only").(bool); ok {
		availableOnly = b
	}
	lk, err := buildLookup(c)
	if err != nil {
		return nil, err
	}
	useCases, err := queryRows[UseCase](c, tblUseCases, "")
	if err != nil {
		return nil, err
	}
	links, err := queryRows[Link](c, tblLinks, "")
	if err != nil {
		return nil, err
	}
	includeArchived := jscompat.Truthy(q.Value("include_archived"))
	tag, categoryID := qString(q, "tag"), qString(q, "category_id")
	needle := ""
	if s, ok := q.Value("q").(string); ok {
		needle = jscompat.ToLower(jscompat.Trim(s))
	}
	results := []ServiceMatch{}
	for _, sid := range lk.serviceIDs {
		service := lk.services[sid]
		if truthy(service.ArchivedAt) && !includeArchived {
			continue
		}
		if tag != "" && !containsString(service.tags, tag) {
			continue
		}
		if categoryID != "" && deref(service.CategoryID) != categoryID {
			continue
		}
		own := []UseCase{}
		for _, u := range useCases {
			if u.ServiceID == service.ID {
				own = append(own, u)
			}
		}
		matched := own
		if needle != "" {
			matched = []UseCase{}
			for _, u := range own {
				text := jscompat.ToLower(joinTruthy("\n", u.Title, deref(u.Description), deref(u.Limitations)))
				if strings.Contains(text, needle) {
					matched = append(matched, u)
				}
			}
		}
		parts := []string{service.Name, deref(service.Description), deref(service.Notes)}
		parts = append(parts, service.tags...)
		parts = append(parts, deref(lk.categoryName(service.CategoryID)))
		serviceText := jscompat.ToLower(joinTruthy("\n", parts...))
		if needle != "" && len(matched) == 0 && !strings.Contains(serviceText, needle) {
			continue
		}
		var relevant []SubscriptionView
		for _, s := range lk.orderedSubs() {
			if s.ServiceID != service.ID || truthy(s.ArchivedAt) {
				continue
			}
			v, err := lk.toView(s)
			if err != nil {
				return nil, err
			}
			if !availableOnly || v.Availability == "available" {
				relevant = append(relevant, v)
			}
		}
		if availableOnly && len(relevant) == 0 {
			continue
		}
		ids := make([]any, 0, len(relevant)+1)
		for _, v := range relevant {
			ids = append(ids, v.ID)
		}
		ids = append(ids, "-")
		ents, err := queryRows[Entitlement](c, tblEntitlements,
			`WHERE "entitlements"."subscription_id" IN (`+placeholders(len(ids))+`)`, ids...)
		if err != nil {
			return nil, err
		}
		balances, err := BuildBalanceViews(c, ents)
		if err != nil {
			return nil, err
		}
		subs := make([]SubscriptionBrief, 0, len(relevant))
		for _, v := range relevant {
			brief := SubscriptionBrief{
				ID: v.ID, Title: v.Title, Account: v.Account, Availability: v.Availability,
				AvailabilityBasis: v.AvailabilityBasis, EndAt: v.EndAt, Balances: []BalanceBrief{},
			}
			for _, b := range balances {
				if b.Entitlement.SubscriptionID == v.ID {
					brief.Balances = append(brief.Balances, BalanceBrief{
						EntitlementID: b.Entitlement.ID, Name: b.Entitlement.Name, Unit: b.Entitlement.Unit,
						Latest: b.Latest, Stale: b.Stale,
					})
				}
			}
			subs = append(subs, brief)
		}
		feature := []Link{}
		for _, l := range links {
			if l.ServiceID == service.ID && l.Kind == "feature" && l.SubscriptionID == nil {
				feature = append(feature, l)
			}
		}
		tags := service.tags
		if tags == nil {
			tags = []string{}
		}
		results = append(results, ServiceMatch{
			Service: ServiceBrief{
				ID: service.ID, Name: service.Name, Description: service.Description, Tags: tags,
				CategoryName: lk.categoryName(service.CategoryID), ServiceVisual: visualOf(&service.Service),
			},
			MatchedUseCases: matched,
			Subscriptions:   subs,
			FeatureLinks:    feature,
		})
	}
	limit, err := clampLimit(q.Value("limit"), 20)
	if err != nil {
		return nil, err
	}
	page, err := paginate(results,
		func(r *ServiceMatch) string { return jscompat.ToLower(r.Service.Name) },
		func(r *ServiceMatch) string { return r.Service.ID },
		qString(q, "cursor"), limit, false)
	if err != nil {
		return nil, err
	}
	return &ServiceSearchResult{Page: *page, FiltersApplied: SearchFilters{AvailableOnly: availableOnly}}, nil
}

// ---------- 操作入口 ----------

// ServiceLinksQuery 是入口查询条件：subscription_id 优先，二者至少提供一个。
type ServiceLinksQuery struct {
	ServiceID      string `json:"service_id,omitempty"`
	SubscriptionID string `json:"subscription_id,omitempty"`
}

// ServiceLinks 是入口查询结果。
type ServiceLinks struct {
	SubscriptionID *string
	ServiceID      string
	Links          []ResolvedLink
	bySubscription bool
}

// MarshalJSON 与 Node 版的键顺序一致：按订阅查询时 subscription_id 在前，按服务查询时 service_id 在前。
func (s ServiceLinks) MarshalJSON() ([]byte, error) {
	links := make([]any, len(s.Links))
	for i := range s.Links {
		links[i] = s.Links[i]
	}
	var sub any
	if s.SubscriptionID != nil {
		sub = *s.SubscriptionID
	}
	if s.bySubscription {
		return jscompat.Marshal(jscompat.Obj("subscription_id", sub, "service_id", s.ServiceID, "links", links))
	}
	return jscompat.Marshal(jscompat.Obj("service_id", s.ServiceID, "subscription_id", sub, "links", links))
}

// GetServiceLinks 返回功能、管理、取消、定价等入口及适用范围。对应 getServiceLinks。
func GetServiceLinks(c *Ctx, q ServiceLinksQuery) (*ServiceLinks, error) {
	if q.SubscriptionID != "" {
		sub, err := queryFirst[Subscription](c, tblSubscriptions, whereID(tblSubscriptions), q.SubscriptionID)
		if err != nil {
			return nil, err
		}
		if sub == nil {
			return nil, NotFound("订阅", q.SubscriptionID)
		}
		links, err := ResolveLinks(c, sub)
		if err != nil {
			return nil, err
		}
		return &ServiceLinks{SubscriptionID: strPtr(sub.ID), ServiceID: sub.ServiceID, Links: links, bySubscription: true}, nil
	}
	if q.ServiceID != "" {
		service, err := queryFirst[Service](c, tblServices, whereID(tblServices), q.ServiceID)
		if err != nil {
			return nil, err
		}
		if service == nil {
			return nil, NotFound("服务", q.ServiceID)
		}
		all, err := queryRows[Link](c, tblLinks, `WHERE "links"."service_id" = ?`, service.ID)
		if err != nil {
			return nil, err
		}
		links := make([]ResolvedLink, len(all))
		for i, l := range all {
			scope := "service"
			if truthy(l.SubscriptionID) {
				scope = "subscription"
			}
			links[i] = ResolvedLink{Link: l, Scope: scope}
		}
		return &ServiceLinks{ServiceID: service.ID, Links: links}, nil
	}
	return nil, validation("service_id", "service_id 和 subscription_id 至少提供一个")
}

// ---------- 待处理事项 ----------

// UpcomingQuery 是待处理事项的查询条件。Days 为 nil 时取 30，必须是 1–3650 的整数；
// 类型为 any，入口层原样传入请求里的值，由领域层校验。
type UpcomingQuery struct {
	Days any
}

// UpcomingEvent 是一个即将发生的事件。
type UpcomingEvent struct {
	DomainEvent
	Label    string    `json:"label"`
	DaysLeft int64     `json:"days_left"`
	Date     *DateDesc `json:"date"`
	// Charge 是扣费事件（charge / manual_renewal）这一次的金额与依据（charge_quote.go）；其他事件为 null
	Charge *ChargeQuote `json:"charge"`
}

// ReviewItem 是需要核对的订阅。
type ReviewItem struct {
	SubscriptionID string      `json:"subscription_id"`
	Title          string      `json:"title"`
	Availability   string      `json:"availability"`
	Attention      []Attention `json:"attention"`
}

// StaleBalance 是需要核对的余额。
type StaleBalance struct {
	EntitlementID  string           `json:"entitlement_id"`
	SubscriptionID string           `json:"subscription_id"`
	Name           string           `json:"name"`
	Reason         *string          `json:"reason"`
	Latest         *ObservationView `json:"latest"`
}

// UpcomingEvents 是待处理事项。
type UpcomingEvents struct {
	WindowDays    int64           `json:"window_days"`
	Events        []UpcomingEvent `json:"events"`
	ReviewItems   []ReviewItem    `json:"review_items"`
	StaleBalances []StaleBalance  `json:"stale_balances"`
}

// GetUpcomingEvents 返回未来若干天内的事件、需要核对的订阅和余额。对应 getUpcomingEvents。
func GetUpcomingEvents(c *Ctx, q UpcomingQuery) (*UpcomingEvents, error) {
	days := float64(30)
	if q.Days != nil && !jscompat.IsUndefined(q.Days) {
		f, ok := jscompat.Normalize(q.Days).(float64)
		if !ok || !jscompat.IsInteger(f) || f < 1 || f > 3650 {
			return nil, validation("days", "应为 1–3650 的整数")
		}
		days = f
	}
	settings, err := getSettings(c)
	if err != nil {
		return nil, err
	}
	tz := settings.TimeZone
	now := c.Now()
	horizon := now.Add(time.Duration(days) * 24 * time.Hour)
	collected, err := CollectEvents(c)
	if err != nil {
		return nil, err
	}
	type withInstant struct {
		event   DomainEvent
		instant time.Time
	}
	var inWindow []withInstant
	for _, e := range collected {
		instant, err := EventInstant(e.EventAt, tz)
		if err != nil {
			return nil, err
		}
		if !instant.Before(now) && !instant.After(horizon) {
			inWindow = append(inWindow, withInstant{e, instant})
		}
	}
	sort.SliceStable(inWindow, func(i, j int) bool { return inWindow[i].instant.Before(inWindow[j].instant) })
	events := make([]UpcomingEvent, len(inWindow))
	for i, e := range inWindow {
		at := e.event.EventAt
		events[i] = UpcomingEvent{
			DomainEvent: e.event,
			Label:       EventLabels[e.event.EventType],
			DaysLeft:    int64(e.instant.Sub(now)/time.Hour) / 24,
			Date:        DescribeDate(&at, tz),
			Charge:      e.event.charge,
		}
	}
	page, err := ListSubscriptions(c, jscompat.Obj("needs_attention", true, "limit", 100))
	if err != nil {
		return nil, err
	}
	review := make([]ReviewItem, len(page.Items))
	for i, v := range page.Items {
		review[i] = ReviewItem{SubscriptionID: v.ID, Title: v.Title, Availability: v.Availability, Attention: v.Attention}
	}
	ents, err := queryRows[Entitlement](c, tblEntitlements, "")
	if err != nil {
		return nil, err
	}
	views, err := BuildBalanceViews(c, ents)
	if err != nil {
		return nil, err
	}
	stale := []StaleBalance{}
	for _, b := range views {
		if b.Stale {
			stale = append(stale, StaleBalance{
				EntitlementID: b.Entitlement.ID, SubscriptionID: b.Entitlement.SubscriptionID,
				Name: b.Entitlement.Name, Reason: b.StaleReason, Latest: b.Latest,
			})
		}
	}
	return &UpcomingEvents{WindowDays: int64(days), Events: events, ReviewItems: review, StaleBalances: stale}, nil
}

// ---------- 续费记录 ----------

var renewalSchema = zobject(
	field("renewal_mode", zenum(RenewalModeValues)),
	field("checked_at", zopt(flexDate())),
	field("note", zopt(zstr().max(1000))),
	field("version", znum().int()),
	field("request_id", zopt(zstr().max(200))),
)

// SetRenewalStatus 只更新本系统里的续费记录。打开取消入口、在这里标记关闭、向供应商真正取消是三件事
// （RULE-014）。input 字段见 renewalSchema。对应 setRenewalStatus。
func SetRenewalStatus(c *Ctx, subscriptionID string, input any) (*WriteResult, error) {
	parsed, err := parsePlain(renewalSchema, input)
	if err != nil {
		return nil, err
	}
	requestID, _ := parsed.Value("request_id").(string)
	mode, _ := parsed.Value("renewal_mode").(string)
	return withIdempotency(c, requestID, "renewal:"+subscriptionID, parsed, func() (*WriteResult, error) {
		checkedAt, ok := parsed.Value("checked_at").(string)
		if !ok {
			settings, err := getSettings(c)
			if err != nil {
				return nil, err
			}
			loc, err := LoadZone(settings.TimeZone)
			if err != nil {
				return nil, err
			}
			checkedAt = PlainDateOf(c.Now().In(loc)).String()
		}
		patch := jscompat.Obj("renewal_mode", mode, "renewal_checked_at", checkedAt)
		if note, _ := parsed.Value("note").(string); note != "" {
			current, err := GetRecord(c, "subscriptions", subscriptionID)
			if err != nil {
				return nil, err
			}
			currentNotes, _ := current.Value("notes").(string)
			patch.Set("notes", joinTruthy("\n", currentNotes, note))
		}
		result, err := UpdateRecord(c, "subscriptions", subscriptionID, patch, UpdateOptions{Version: parsed.Value("version")})
		if err != nil {
			return nil, err
		}
		note := "只更新了本系统的续费记录，没有对服务商执行任何操作"
		switch mode {
		case RenewalNone:
			note = "只更新了本系统的续费记录：没有向服务商执行任何取消操作。有效期内仍显示可用，到期提醒保留，预计扣费和计划支出不再包含此项"
		case RenewalManual:
			note = "只更新了本系统的续费记录：改为手动续费，下一期起计入计划支出，到付款日提醒，不自动记账；没有对服务商执行任何操作"
		}
		result.VendorActionPerformed = boolPtr(false)
		result.Note = &note
		return result, nil
	})
}
