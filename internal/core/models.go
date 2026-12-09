package core

import (
	"database/sql"
	"database/sql/driver"
	"encoding/json"
	"fmt"
	"reflect"
	"strings"

	"github.com/Zker67/tessera/internal/jscompat"
)

// 表结构对应的 Go 类型。字段顺序与数据库列顺序（也就是 Node 版 schema.ts 的列顺序）一致，
// JSON 字段名与列名相同（snake_case），所以 JSON 输出与 Node 版相同。

// Base 是业务表共有的列。
type Base struct {
	ID        string `json:"id"`
	Version   int64  `json:"version"`
	CreatedAt string `json:"created_at"`
	UpdatedAt string `json:"updated_at"`
}

type Category struct {
	Base
	Name        string  `json:"name"`
	Description *string `json:"description"`
}

type Tag struct {
	Base
	Name string `json:"name"`
}

type Service struct {
	Base
	Name        string  `json:"name"`
	CategoryID  *string `json:"category_id"`
	Description *string `json:"description"`
	WebsiteURL  *string `json:"website_url"`
	PricingURL  *string `json:"pricing_url"`
	Notes       *string `json:"notes"`
	ArchivedAt  *string `json:"archived_at"`
	// 视觉标识（2026-12-09，迁移 0003）：来自哪个预设、用哪个预设图标、品牌色；都可空
	PresetKey  *string `json:"preset_key"`
	IconKey    *string `json:"icon_key"`
	BrandColor *string `json:"brand_color"`
}

type ServiceTag struct {
	ServiceID string `json:"service_id"`
	TagID     string `json:"tag_id"`
}

// AutoPaymentSkip 记住「这一期不自动记账」：删除一条自动记账后写入，之后不再补回这一期。
type AutoPaymentSkip struct {
	SubscriptionID string `json:"subscription_id"`
	PeriodStart    string `json:"period_start"`
	CreatedAt      string `json:"created_at"`
}

type UseCase struct {
	Base
	ServiceID   string  `json:"service_id"`
	Title       string  `json:"title"`
	Description *string `json:"description"`
	Limitations *string `json:"limitations"`
}

type Account struct {
	Base
	ServiceID      string  `json:"service_id"`
	Alias          string  `json:"alias"`
	IdentifierHint *string `json:"identifier_hint"`
	WorkspaceName  *string `json:"workspace_name"`
	Notes          *string `json:"notes"`
	ArchivedAt     *string `json:"archived_at"`
}

type Subscription struct {
	Base
	ServiceID            string  `json:"service_id"`
	AccountID            *string `json:"account_id"`
	DisplayName          *string `json:"display_name"`
	PlanName             *string `json:"plan_name"`
	SourceType           string  `json:"source_type"`
	SourceName           *string `json:"source_name"`
	ParentSubscriptionID *string `json:"parent_subscription_id"`
	ParentDependency     string  `json:"parent_dependency"`
	UsageStatus          string  `json:"usage_status"`
	AutoRenew            string  `json:"auto_renew"`
	AutoRenewCheckedAt   *string `json:"auto_renew_checked_at"`
	CreditBased          string  `json:"credit_based"`
	ClaimDeadline        *string `json:"claim_deadline"`
	ActivationDeadline   *string `json:"activation_deadline"`
	ActivatedAt          *string `json:"activated_at"`
	StartAt              *string `json:"start_at"`
	EndAt                *string `json:"end_at"`
	ValidityKind         string  `json:"validity_kind"`
	NextChargeAt         *string `json:"next_charge_at"`
	CancelDeadline       *string `json:"cancel_deadline"`
	BillingCycle         string  `json:"billing_cycle"`
	BillingCycleMonths   *int64  `json:"billing_cycle_months"`
	CycleAnchor          *string `json:"cycle_anchor"`
	CurrentPriceAmount   *string `json:"current_price_amount"`
	CurrentPriceCurrency *string `json:"current_price_currency"`
	RenewalPriceAmount   *string `json:"renewal_price_amount"`
	RenewalPriceCurrency *string `json:"renewal_price_currency"`
	ListPriceAmount      *string `json:"list_price_amount"`
	ListPriceCurrency    *string `json:"list_price_currency"`
	// 原台账字段原样保留，不被新计算值覆盖
	LegacyMonthlyFee     *string `json:"legacy_monthly_fee"`
	LegacyActualFee      *string `json:"legacy_actual_fee"`
	LegacyCurrency       *string `json:"legacy_currency"`
	LegacyStatus         *string `json:"legacy_status"`
	LegacyRolloverMonths *string `json:"legacy_rollover_months"`
	LegacyURL            *string `json:"legacy_url"`
	StatusBasis          *string `json:"status_basis"`
	RuleSource           *string `json:"rule_source"`
	RuleCheckedAt        *string `json:"rule_checked_at"`
	Notes                *string `json:"notes"`
	ArchivedAt           *string `json:"archived_at"`
	// 优惠截止日（2026-12-09，迁移 0004）：这一天之前的扣费按当前价格（优惠价，可以是 0），
	// 这一天起按续费价格；见 promo.go
	PromoEndAt *string `json:"promo_end_at"`
}

type Entitlement struct {
	Base
	SubscriptionID    string   `json:"subscription_id"`
	Name              string   `json:"name"`
	Kind              string   `json:"kind"`
	Unit              *string  `json:"unit"`
	GrantAmount       *float64 `json:"grant_amount"`
	RefreshMethod     string   `json:"refresh_method"`
	NextRefreshAt     *string  `json:"next_refresh_at"`
	Rollover          string   `json:"rollover"`
	RolloverTermKind  string   `json:"rollover_term_kind"`
	RolloverMonths    *int64   `json:"rollover_months"`
	RolloverDeadline  *string  `json:"rollover_deadline"`
	RolloverCap       *float64 `json:"rollover_cap"`
	RolloverNotes     *string  `json:"rollover_notes"`
	ValidityCondition *string  `json:"validity_condition"`
	DeductionOrder    *string  `json:"deduction_order"`
	SyncStatus        string   `json:"sync_status"`
	SyncError         *string  `json:"sync_error"`
	Notes             *string  `json:"notes"`
}

type BalanceObservation struct {
	Base
	EntitlementID string   `json:"entitlement_id"`
	Value         *float64 `json:"value"`
	ValueKind     string   `json:"value_kind"`
	ObservedAt    *string  `json:"observed_at"`
	SourceNote    *string  `json:"source_note"`
}

type CreditBatch struct {
	Base
	EntitlementID   string   `json:"entitlement_id"`
	Label           *string  `json:"label"`
	GrantedAt       *string  `json:"granted_at"`
	GrantedAmount   *float64 `json:"granted_amount"`
	RemainingAmount *float64 `json:"remaining_amount"`
	ExpiresAt       *string  `json:"expires_at"`
	ObservedAt      *string  `json:"observed_at"`
	SourceNote      *string  `json:"source_note"`
}

type Payment struct {
	Base
	SubscriptionID    string  `json:"subscription_id"`
	Kind              string  `json:"kind"`
	Amount            string  `json:"amount"`
	Currency          *string `json:"currency"`
	PaidAt            *string `json:"paid_at"`
	CoverageStart     *string `json:"coverage_start"`
	CoverageEnd       *string `json:"coverage_end"`
	Confirmation      string  `json:"confirmation"`
	RefundOfPaymentID *string `json:"refund_of_payment_id"`
	Notes             *string `json:"notes"`
}

type Link struct {
	Base
	ServiceID string `json:"service_id"`
	// 非空时表示该入口只适用于某个订阅（覆盖服务级默认入口）
	SubscriptionID *string `json:"subscription_id"`
	Kind           string  `json:"kind"`
	Label          string  `json:"label"`
	URL            *string `json:"url"`
	Instructions   *string `json:"instructions"`
}

type ExchangeRate struct {
	Base
	BaseCurrency  string `json:"base_currency"`
	QuoteCurrency string `json:"quote_currency"`
	Rate          string `json:"rate"`
	AsOf          string `json:"as_of"`
	Source        string `json:"source"`
}

type ReminderRule struct {
	Base
	// 为空表示全局默认规则；非空时只作用于该订阅，并覆盖同类型的全局规则
	SubscriptionID *string `json:"subscription_id"`
	EventType      string  `json:"event_type"`
	LeadDays       int64   `json:"lead_days"`
	Channel        string  `json:"channel"`
	Enabled        bool    `json:"enabled"`
}

type ReminderJob struct {
	ID             string  `json:"id"`
	DedupeKey      string  `json:"dedupe_key"`
	RuleID         *string `json:"rule_id"`
	EventType      string  `json:"event_type"`
	TargetType     string  `json:"target_type"`
	TargetID       string  `json:"target_id"`
	SubscriptionID *string `json:"subscription_id"`
	Title          string  `json:"title"`
	EventAt        string  `json:"event_at"`
	FireAt         string  `json:"fire_at"`
	Channel        string  `json:"channel"`
	Status         string  `json:"status"`
	Attempts       int64   `json:"attempts"`
	NextAttemptAt  *string `json:"next_attempt_at"`
	LastError      *string `json:"last_error"`
	SentAt         *string `json:"sent_at"`
	AcknowledgedAt *string `json:"acknowledged_at"`
	CreatedAt      string  `json:"created_at"`
	UpdatedAt      string  `json:"updated_at"`
}

type AuditEntry struct {
	ID         string   `json:"id"`
	At         string   `json:"at"`
	Actor      string   `json:"actor"`
	Channel    string   `json:"channel"`
	Action     string   `json:"action"`
	EntityType string   `json:"entity_type"`
	EntityID   string   `json:"entity_id"`
	Changes    JSONText `json:"changes"`
}

type idempotencyRow struct {
	Key         string   `json:"key"`
	RequestHash string   `json:"request_hash"`
	Response    JSONText `json:"response"`
	CreatedAt   string   `json:"created_at"`
}

type accessTokenRow struct {
	ID         string  `json:"id"`
	Name       string  `json:"name"`
	TokenHash  string  `json:"token_hash"`
	Scope      string  `json:"scope"`
	CreatedAt  string  `json:"created_at"`
	LastUsedAt *string `json:"last_used_at"`
	RevokedAt  *string `json:"revoked_at"`
}

// 原生 App 的设备令牌（tsa_ 前缀）。与 MCP 令牌分表，两种令牌互不越权
type appDeviceRow struct {
	ID         string  `json:"id"`
	Name       string  `json:"name"`
	Platform   string  `json:"platform"`
	TokenHash  string  `json:"token_hash"`
	CreatedAt  string  `json:"created_at"`
	LastUsedAt *string `json:"last_used_at"`
	RevokedAt  *string `json:"revoked_at"`
}

type sessionRow struct {
	ID        string `json:"id"`
	TokenHash string `json:"token_hash"`
	CreatedAt string `json:"created_at"`
	ExpiresAt string `json:"expires_at"`
}

type settingRow struct {
	Key       string   `json:"key"`
	Value     JSONText `json:"value"`
	UpdatedAt string   `json:"updated_at"`
}

// JSONText 是 drizzle 的 text({ mode: "json" }) 列：库里存 JSON 文本，读出为 JSON 值。
// NULL 读出为 null。
type JSONText struct {
	Raw   []byte // 为 nil 表示 SQL NULL
	Valid bool
}

// Scan 实现 sql.Scanner。
func (j *JSONText) Scan(src any) error {
	switch x := src.(type) {
	case nil:
		j.Raw, j.Valid = nil, false
	case string:
		j.Raw, j.Valid = []byte(x), true
	case []byte:
		j.Raw, j.Valid = append([]byte(nil), x...), true
	default:
		return fmt.Errorf("JSON 列的值类型不支持: %T", src)
	}
	return nil
}

// Value 实现 driver.Valuer。
func (j JSONText) Value() (driver.Value, error) {
	if !j.Valid {
		return nil, nil
	}
	return string(j.Raw), nil
}

// MarshalJSON 原样输出存储的 JSON（NULL 输出 null）。
func (j JSONText) MarshalJSON() ([]byte, error) {
	if !j.Valid {
		return []byte("null"), nil
	}
	if !json.Valid(j.Raw) {
		return nil, fmt.Errorf("JSON 列内容无效")
	}
	return j.Raw, nil
}

// UnmarshalJSON 保存 JSON 原文。
func (j *JSONText) UnmarshalJSON(b []byte) error {
	if string(b) == "null" {
		j.Raw, j.Valid = nil, false
		return nil
	}
	j.Raw, j.Valid = append([]byte(nil), b...), true
	return nil
}

// Decode 解析为 JSON 值（对象为 *jscompat.Object）。
func (j JSONText) Decode() (any, error) {
	if !j.Valid {
		return nil, nil
	}
	return jscompat.Decode(j.Raw)
}

// jsonTextOf 把值编码成 JSON 文本列（nil 写入 SQL NULL，与 drizzle 相同）。
func jsonTextOf(v any) (JSONText, error) {
	if v == nil {
		return JSONText{}, nil
	}
	b, err := jscompat.Marshal(v)
	if err != nil {
		return JSONText{}, err
	}
	return JSONText{Raw: b, Valid: true}, nil
}

// ---------- 表元数据 ----------

type colKind int

const (
	colText colKind = iota
	colInt
	colReal
	colBool
	colJSON
)

type column struct {
	name     string
	kind     colKind
	nullable bool
	index    []int
}

type tableInfo struct {
	name    string
	typ     reflect.Type
	cols    []column
	byName  map[string]*column
	columns string // 查询用的列清单："id", "version", …
}

func quoteIdent(s string) string { return `"` + s + `"` }

// newTable 用结构体的 json 标签生成表元数据。
func newTable(name string, sample any) *tableInfo {
	t := &tableInfo{name: name, typ: reflect.TypeOf(sample), byName: map[string]*column{}}
	var walk func(rt reflect.Type, prefix []int)
	walk = func(rt reflect.Type, prefix []int) {
		for i := 0; i < rt.NumField(); i++ {
			f := rt.Field(i)
			idx := append(append([]int(nil), prefix...), i)
			if f.Anonymous {
				walk(f.Type, idx)
				continue
			}
			tag := strings.Split(f.Tag.Get("json"), ",")[0]
			if tag == "" || tag == "-" {
				continue
			}
			c := column{name: tag, index: idx}
			ft := f.Type
			if ft.Kind() == reflect.Pointer {
				c.nullable = true
				ft = ft.Elem()
			}
			switch {
			case ft == reflect.TypeOf(JSONText{}):
				c.kind, c.nullable = colJSON, true
			case ft.Kind() == reflect.String:
				c.kind = colText
			case ft.Kind() == reflect.Int64:
				c.kind = colInt
			case ft.Kind() == reflect.Float64:
				c.kind = colReal
			case ft.Kind() == reflect.Bool:
				c.kind = colBool
			default:
				panic(fmt.Sprintf("表 %s 的字段 %s 类型不支持", name, tag))
			}
			t.cols = append(t.cols, c)
		}
	}
	walk(t.typ, nil)
	names := make([]string, len(t.cols))
	for i := range t.cols {
		t.byName[t.cols[i].name] = &t.cols[i]
		names[i] = quoteIdent(t.cols[i].name)
	}
	t.columns = strings.Join(names, ", ")
	return t
}

// qualified 返回带表名限定的列清单，用于联表查询。
func (t *tableInfo) qualified() string {
	names := make([]string, len(t.cols))
	for i, c := range t.cols {
		names[i] = quoteIdent(t.name) + "." + quoteIdent(c.name)
	}
	return strings.Join(names, ", ")
}

// scanDest 返回把一行扫描进结构体 v（指针）所需的目标。
func (t *tableInfo) scanDest(v reflect.Value) []any {
	dest := make([]any, len(t.cols))
	for i, c := range t.cols {
		dest[i] = v.FieldByIndex(c.index).Addr().Interface()
	}
	return dest
}

var (
	tblCategories          = newTable("categories", Category{})
	tblTags                = newTable("tags", Tag{})
	tblServices            = newTable("services", Service{})
	tblServiceTags         = newTable("service_tags", ServiceTag{})
	tblUseCases            = newTable("use_cases", UseCase{})
	tblAccounts            = newTable("accounts", Account{})
	tblSubscriptions       = newTable("subscriptions", Subscription{})
	tblEntitlements        = newTable("entitlements", Entitlement{})
	tblBalanceObservations = newTable("balance_observations", BalanceObservation{})
	tblCreditBatches       = newTable("credit_batches", CreditBatch{})
	tblPayments            = newTable("payments", Payment{})
	tblAutoPaymentSkips    = newTable("auto_payment_skips", AutoPaymentSkip{})
	tblLinks               = newTable("links", Link{})
	tblExchangeRates       = newTable("exchange_rates", ExchangeRate{})
	tblReminderRules       = newTable("reminder_rules", ReminderRule{})
	tblReminderJobs        = newTable("reminder_jobs", ReminderJob{})
	tblAuditLog            = newTable("audit_log", AuditEntry{})
	tblIdempotencyKeys     = newTable("idempotency_keys", idempotencyRow{})
	tblAccessTokens        = newTable("access_tokens", accessTokenRow{})
	tblAppDevices          = newTable("app_devices", appDeviceRow{})
	tblSessions            = newTable("sessions", sessionRow{})
	tblSettings            = newTable("settings", settingRow{})
)

// allTables 列出全部表，用于结构自检。
var allTables = []*tableInfo{
	tblAccessTokens, tblAccounts, tblAppDevices, tblAuditLog, tblAutoPaymentSkips, tblBalanceObservations, tblCategories,
	tblCreditBatches, tblEntitlements, tblExchangeRates, tblIdempotencyKeys, tblLinks, tblPayments,
	tblReminderJobs, tblReminderRules, tblServiceTags, tblServices, tblSessions, tblSettings,
	tblSubscriptions, tblTags, tblUseCases,
}

// ---------- 查询 ----------

// selectSQL 拼出 SELECT <列> FROM <表> <rest>。
func (t *tableInfo) selectSQL(rest string) string {
	q := "SELECT " + t.columns + " FROM " + quoteIdent(t.name)
	if rest != "" {
		q += " " + rest
	}
	return q
}

// queryRows 执行查询并把每行扫描成 T（T 必须是该表的结构体类型）。没有结果时返回空切片（JSON 为 []）。
func queryRows[T any](c *Ctx, t *tableInfo, rest string, args ...any) ([]T, error) {
	rows, err := c.q().QueryContext(c.goctx, t.selectSQL(rest), args...)
	if err != nil {
		return nil, fmt.Errorf("查询 %s 失败: %w", t.name, err)
	}
	defer rows.Close()
	out := make([]T, 0)
	for rows.Next() {
		var v T
		if err := rows.Scan(t.scanDest(reflect.ValueOf(&v).Elem())...); err != nil {
			return nil, fmt.Errorf("读取 %s 失败: %w", t.name, err)
		}
		out = append(out, v)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("读取 %s 失败: %w", t.name, err)
	}
	return out, nil
}

// queryFirst 返回第一行（对应 drizzle 的 .get()）；没有时返回 nil。
func queryFirst[T any](c *Ctx, t *tableInfo, rest string, args ...any) (*T, error) {
	var v T
	err := c.q().QueryRowContext(c.goctx, t.selectSQL(rest), args...).Scan(t.scanDest(reflect.ValueOf(&v).Elem())...)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("查询 %s 失败: %w", t.name, err)
	}
	return &v, nil
}

// whereID 是 WHERE "表"."id" = ?。
func whereID(t *tableInfo) string {
	return "WHERE " + quoteIdent(t.name) + "." + quoteIdent("id") + " = ?"
}

// ---------- 通用记录（有序对象） ----------

// structToRow 把结构体转换成有序对象，键顺序与列顺序相同。
func (t *tableInfo) structToRow(v reflect.Value) *jscompat.Object {
	if v.Kind() == reflect.Pointer {
		v = v.Elem()
	}
	row := jscompat.NewObject()
	for _, c := range t.cols {
		f := v.FieldByIndex(c.index)
		row.Set(c.name, columnValue(f))
	}
	return row
}

// columnValue 把字段值转换成 JSON 值：nil、string、int64、float64、bool 或解析后的 JSON。
func columnValue(f reflect.Value) any {
	if f.Kind() == reflect.Pointer {
		if f.IsNil() {
			return nil
		}
		f = f.Elem()
	}
	switch x := f.Interface().(type) {
	case JSONText:
		v, err := x.Decode()
		if err != nil {
			return nil
		}
		return v
	default:
		return x
	}
}

// rowToStruct 把有序对象（来自 structToRow 或解析后的 JSON）写回结构体。
func (t *tableInfo) rowToStruct(row *jscompat.Object, dst any) error {
	v := reflect.ValueOf(dst).Elem()
	for _, c := range t.cols {
		val, ok := row.Get(c.name)
		if !ok {
			continue
		}
		f := v.FieldByIndex(c.index)
		if err := assignColumn(f, c, val); err != nil {
			return fmt.Errorf("%s.%s: %w", t.name, c.name, err)
		}
	}
	return nil
}

func assignColumn(f reflect.Value, c column, val any) error {
	if val == nil {
		f.Set(reflect.Zero(f.Type()))
		return nil
	}
	target := f
	if f.Kind() == reflect.Pointer {
		p := reflect.New(f.Type().Elem())
		f.Set(p)
		target = p.Elem()
	}
	switch c.kind {
	case colText:
		s, ok := val.(string)
		if !ok {
			return fmt.Errorf("应为字符串")
		}
		target.SetString(s)
	case colInt:
		n, ok := toInt64(val)
		if !ok {
			return fmt.Errorf("应为整数")
		}
		target.SetInt(n)
	case colReal:
		x, ok := toFloat64(val)
		if !ok {
			return fmt.Errorf("应为数字")
		}
		target.SetFloat(x)
	case colBool:
		b, ok := val.(bool)
		if !ok {
			return fmt.Errorf("应为布尔值")
		}
		target.SetBool(b)
	case colJSON:
		j, err := jsonTextOf(val)
		if err != nil {
			return err
		}
		target.Set(reflect.ValueOf(j))
	}
	return nil
}

func toInt64(v any) (int64, bool) {
	switch x := v.(type) {
	case int64:
		return x, true
	case int:
		return int64(x), true
	case float64:
		if x != float64(int64(x)) {
			return 0, false
		}
		return int64(x), true
	}
	return 0, false
}

func toFloat64(v any) (float64, bool) {
	switch x := v.(type) {
	case float64:
		return x, true
	case int64:
		return float64(x), true
	case int:
		return float64(x), true
	}
	return 0, false
}

// bindValue 把校验后的输入值转换成写库参数：整数列写 int64，布尔列写 1/0，JSON 列写文本。
func bindValue(c *column, v any) (any, error) {
	if v == nil {
		return nil, nil
	}
	switch c.kind {
	case colInt:
		n, ok := toInt64(v)
		if !ok {
			return nil, fmt.Errorf("字段 %s 应为整数", c.name)
		}
		return n, nil
	case colReal:
		x, ok := toFloat64(v)
		if !ok {
			return nil, fmt.Errorf("字段 %s 应为数字", c.name)
		}
		return x, nil
	case colBool:
		b, ok := v.(bool)
		if !ok {
			return nil, fmt.Errorf("字段 %s 应为布尔值", c.name)
		}
		if b {
			return int64(1), nil
		}
		return int64(0), nil
	case colJSON:
		j, err := jsonTextOf(v)
		if err != nil {
			return nil, err
		}
		return j.Value()
	}
	s, ok := v.(string)
	if !ok {
		return nil, fmt.Errorf("字段 %s 应为字符串", c.name)
	}
	return s, nil
}

func strPtr(s string) *string { return &s }

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}
