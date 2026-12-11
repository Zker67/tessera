package core

import (
	"sort"

	"github.com/Zker67/tessera/internal/jscompat"
)

// 自动记账（2026-12-09 产品调整，见 docs/product-scope.md「自动记账」）：
//
//   - 往回补：填了开始日期（start_at，没有就用 activated_at）的订阅，从开始日期按周期一期一期补到
//     下次扣费日之前（不知道下次扣费日时补到结束日期之前；都不知道且正在使用时补到今天）。
//   - 往后记：自动续费（renewal_mode = auto）的订阅，扣费日一过就记一笔，并把下次扣费日推进到今天之后。
//     手动续费（manual）不自动记账，等用户确认付款（SV12）。
//   - 自动记的付款 confirmation = auto，计入实付；被修改后变成 user_confirmed，系统不再动它；
//     被删除后写入 auto_payment_skips，这一期不再补回。
//   - 某一期已经有其他付款（手动记的、导入的）就跳过；自动记录与之重叠时删掉自动记录。
//   - 开始日期、周期、对齐方式变了：没被修改过的自动记录按新的周期重新对齐。
//     价格变了不改已有的自动记录（真实涨价不能改写历史），需要时用 RepriceAutoPayments 按当前价格重算。
//   - 不同币种照样分开统计；不推算余额；停用、归档只停止生成，已有记录保留。
//   - 填了优惠截止日（promo_end_at）的订阅每一期按自己的价格记：截止前优惠价，截止起续费价格（见 promo.go）。
//   - 抵扣和免费的一期也记，金额为 0（2026-12-11）：每一期都有记录，日历和付款记录里能看到权益抵扣的历史；
//     0 元不计入任何合计（currencySums 跳过 0），费用性质由金额和来源推出（charge_quote.go 的 costOf）。

// ConfirmationAuto 是系统按周期自动记的付款。
const ConfirmationAuto = "auto"

// maxAutoPeriods 是单个订阅一次最多处理的期数（防止开始日期填错时生成过多记录）。
const maxAutoPeriods = 600

// AutoSyncResult 是一次自动记账同步的结果。
type AutoSyncResult struct {
	Created  int `json:"created"`
	Removed  int `json:"removed"`
	Advanced int `json:"advanced"`
}

func (r *AutoSyncResult) add(o AutoSyncResult) {
	r.Created += o.Created
	r.Removed += o.Removed
	r.Advanced += o.Advanced
}

func (r AutoSyncResult) changed() bool { return r.Created+r.Removed+r.Advanced > 0 }

// autoPrice 是自动记账用的金额和币种。
type autoPrice struct {
	amount, currency string
}

func priceOf(amount, currency *string) *autoPrice {
	if !truthy(amount) || !truthy(currency) {
		return nil
	}
	return &autoPrice{amount: *amount, currency: *currency}
}

// historyPrice：过去的各期按当前价格（没有当前价格时用续费价格）。
func historyPrice(sub *Subscription) *autoPrice {
	if p := priceOf(sub.CurrentPriceAmount, sub.CurrentPriceCurrency); p != nil {
		return p
	}
	return priceOf(sub.RenewalPriceAmount, sub.RenewalPriceCurrency)
}

// forwardPrice：到期续费的那一期按续费价格（没有时用当前价格），与预计续费的口径一致。
func forwardPrice(sub *Subscription) *autoPrice {
	if p := priceOf(sub.RenewalPriceAmount, sub.RenewalPriceCurrency); p != nil {
		return p
	}
	return priceOf(sub.CurrentPriceAmount, sub.CurrentPriceCurrency)
}

// autoCycle 返回自动记账用的周期月数和对齐方式；不满足自动记账条件时 ok 为 false。
// 赠送、试用、权益包（成本计在父订阅上）没填优惠截止日时，只有价格明确是 0 才记（每期记 0 元的抵扣）；
// 价格不是 0 或不知道时不记，因为分不清这个价格是不是要自己付（填了优惠截止日的见 promo.go）。
// 待领取、待激活、试用中的订阅也不记。
func autoCycle(sub *Subscription) (months int, anchor string, ok bool) {
	if truthy(sub.ArchivedAt) {
		return 0, "", false
	}
	if costOnParent(sub) && !truthy(sub.PromoEndAt) && !zeroPriced(sub) {
		return 0, "", false
	}
	switch sub.UsageStatus {
	case "pending_claim", "pending_activation", "trial":
		return 0, "", false
	}
	months, ok = CycleMonths(sub.BillingCycle, sub.BillingCycleMonths)
	if !ok {
		return 0, "", false
	}
	anchor = "same_day"
	if truthy(sub.CycleAnchor) {
		anchor = *sub.CycleAnchor
	}
	return months, anchor, true
}

// zeroPriced：往回补和往后记用到的价格都已知且为 0（赠送、试用、权益包每一期都是抵扣）。
func zeroPriced(sub *Subscription) bool {
	h, f := historyPrice(sub), forwardPrice(sub)
	return h != nil && f != nil && isZeroAmount(h.amount) && isZeroAmount(f.amount)
}

// AutoChargeEnabled 表示这个订阅到下次扣费日会自动记账（给客户端决定提醒上显示什么）。
func AutoChargeEnabled(sub *Subscription) bool {
	if _, _, ok := autoCycle(sub); !ok {
		return false
	}
	if sub.RenewalMode != RenewalAuto || !forwardStatus(sub.UsageStatus) {
		return false
	}
	return forwardPrice(sub) != nil
}

// forwardStatus：只有正在使用（或状态未知）的订阅会在扣费日自动记账。
func forwardStatus(status string) bool { return status == "active" || status == "unknown" }

// span 是一笔非自动付款覆盖的日期范围（含两端）。
type span struct{ start, end PlainDate }

// overlaps 判断付款是否算作 [start, endEx) 这一期的付款：按重叠天数，重叠超过这一期的一半（例如年付覆盖了
// 其中每个月），或者超过付款自己覆盖期的一半（只有付款日期时就是付款日落在这一期内）。
// 日期错开几天的月付只会算进重叠最多的那一期，不会让相邻一期再补一笔，也不会一笔占两期。
func (s span) overlaps(start, endEx PlainDate) bool {
	from, to := max(s.start.epochDays(), start.epochDays()), min(s.end.epochDays()+1, endEx.epochDays())
	overlap := to - from
	if overlap <= 0 {
		return false
	}
	periodDays := endEx.epochDays() - start.epochDays()
	spanDays := s.end.epochDays() - s.start.epochDays() + 1
	return overlap*2 > periodDays || overlap*2 > spanDays
}

func paymentSpan(p *Payment, tz string) (*span, error) {
	from := p.CoverageStart
	if !truthy(from) {
		from = p.PaidAt
	}
	if !truthy(from) {
		return nil, nil
	}
	start, err := FlexToPlainDate(*from, tz)
	if err != nil {
		return nil, err
	}
	end := start
	if truthy(p.CoverageStart) && truthy(p.CoverageEnd) {
		if end, err = FlexToPlainDate(*p.CoverageEnd, tz); err != nil {
			return nil, err
		}
	}
	return &span{start: start, end: end}, nil
}

// autoState 是同步一个订阅时用到的数据。
type autoState struct {
	c       *Ctx
	sub     *Subscription
	tz      string
	today   PlainDate
	manual  []span
	auto    map[string]*Payment // coverage_start → 自动记录
	skipped map[string]bool
	result  AutoSyncResult
	created []string
	removed []string
}

func (s *autoState) covered(start, endEx PlainDate) bool {
	for _, m := range s.manual {
		if m.overlaps(start, endEx) {
			return true
		}
	}
	return false
}

func (s *autoState) insert(start, endEx PlainDate, price *autoPrice) error {
	at := s.c.nowString()
	id := NewID("pay")
	row := jscompat.Obj(
		"id", id, "version", int64(1), "created_at", at, "updated_at", at,
		"subscription_id", s.sub.ID, "kind", "payment", "amount", price.amount, "currency", price.currency,
		"paid_at", start.String(), "coverage_start", start.String(), "coverage_end", endEx.AddDays(-1).String(),
		"confirmation", ConfirmationAuto,
	)
	if err := insertRow(s.c, tblPayments, row); err != nil {
		return err
	}
	p := &Payment{SubscriptionID: s.sub.ID, Kind: "payment", Amount: price.amount, Confirmation: ConfirmationAuto}
	p.ID = id
	p.CoverageStart = strPtr(start.String())
	s.auto[start.String()] = p
	s.result.Created++
	s.created = append(s.created, start.String())
	return nil
}

func (s *autoState) remove(key string) error {
	p := s.auto[key]
	if _, err := s.c.exec(`DELETE FROM "payments" WHERE "payments"."id" = ?`, p.ID); err != nil {
		return err
	}
	delete(s.auto, key)
	s.result.Removed++
	s.removed = append(s.removed, key)
	return nil
}

// SyncAutoPayments 对全部订阅执行自动记账同步，调度器每次调度时调用。
func SyncAutoPayments(c *Ctx) (AutoSyncResult, error) {
	return inTxValue(c, func() (AutoSyncResult, error) {
		var total AutoSyncResult
		rows, err := c.q().QueryContext(c.goctx, `SELECT "id" FROM "subscriptions" ORDER BY "id"`)
		if err != nil {
			return total, err
		}
		var ids []string
		for rows.Next() {
			var id string
			if err := rows.Scan(&id); err != nil {
				rows.Close()
				return total, err
			}
			ids = append(ids, id)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return total, err
		}
		for _, id := range ids {
			r, err := syncAutoPaymentsFor(c, id)
			if err != nil {
				return total, err
			}
			total.add(r)
		}
		return total, nil
	})
}

// syncAutoPaymentsFor 同步一个订阅的自动记账：先往后记（推进下次扣费日），再往回补并对齐。
// 调用方负责事务；有变化时写一条订阅的操作历史（操作者为系统）。
func syncAutoPaymentsFor(c *Ctx, subID string) (AutoSyncResult, error) {
	sub, err := queryFirst[Subscription](c, tblSubscriptions, `WHERE "subscriptions"."id" = ?`, subID)
	if err != nil || sub == nil {
		return AutoSyncResult{}, err
	}
	settings, err := getSettings(c)
	if err != nil {
		return AutoSyncResult{}, err
	}
	loc, err := LoadZone(settings.TimeZone)
	if err != nil {
		return AutoSyncResult{}, err
	}
	s := &autoState{
		c: c, sub: sub, tz: settings.TimeZone, today: PlainDateOf(c.Now().In(loc)),
		auto: map[string]*Payment{}, skipped: map[string]bool{},
	}
	payments, err := queryRows[Payment](c, tblPayments, `WHERE "payments"."subscription_id" = ?`, subID)
	if err != nil {
		return AutoSyncResult{}, err
	}
	for i := range payments {
		p := &payments[i]
		if p.Kind != "payment" {
			continue
		}
		if p.Confirmation == ConfirmationAuto {
			if !truthy(p.CoverageStart) {
				continue
			}
			day, err := FlexToPlainDate(*p.CoverageStart, s.tz)
			if err != nil {
				return AutoSyncResult{}, err
			}
			s.auto[day.String()] = p
			continue
		}
		sp, err := paymentSpan(p, s.tz)
		if err != nil {
			return AutoSyncResult{}, err
		}
		if sp != nil {
			s.manual = append(s.manual, *sp)
		}
	}
	skips, err := queryRows[AutoPaymentSkip](c, tblAutoPaymentSkips, `WHERE "auto_payment_skips"."subscription_id" = ?`, subID)
	if err != nil {
		return AutoSyncResult{}, err
	}
	for _, k := range skips {
		s.skipped[k.PeriodStart] = true
	}

	// 已经有其他付款的那一期，自动记录让位
	months, anchor, eligible := autoCycle(sub)
	var serviceArchived *string
	if err := c.q().QueryRowContext(c.goctx, `SELECT "archived_at" FROM "services" WHERE "services"."id" = ?`, sub.ServiceID).
		Scan(&serviceArchived); err != nil && !isNoRows(err) {
		return AutoSyncResult{}, err
	}
	if truthy(serviceArchived) {
		eligible = false
	}
	for _, key := range sortedKeys(s.auto) {
		day, _ := ParsePlainDate(key)
		endEx := day.AddDays(1)
		if eligible {
			endEx = AddCalendarMonths(day, months, anchor)
		}
		if s.covered(day, endEx) {
			if err := s.remove(key); err != nil {
				return AutoSyncResult{}, err
			}
		}
	}
	if !eligible {
		advancedTo, err := s.advanceOnly(sub, serviceArchived)
		if err != nil {
			return AutoSyncResult{}, err
		}
		return s.finish(advancedTo)
	}

	promo, err := promoEnd(sub, s.tz)
	if err != nil {
		return AutoSyncResult{}, err
	}

	// 1. 往后记：扣费日已过的每一期记一笔，下次扣费日推进到今天之后
	var advancedTo *string
	if AutoChargeEnabled(sub) && truthy(sub.NextChargeAt) {
		base, err := FlexToPlainDate(*sub.NextChargeAt, s.tz)
		if err != nil {
			return AutoSyncResult{}, err
		}
		anchorDay := cycleAnchorDay(sub, base, s.tz)
		n, k := base, 0
		for n.Compare(s.today) <= 0 && k < maxAutoPeriods {
			next := addAnchoredMonths(base, months*(k+1), anchor, anchorDay)
			key := n.String()
			if _, exists := s.auto[key]; !exists && !s.skipped[key] && !s.covered(n, next) {
				// 每一期按自己的价格：优惠截止前用优惠价（抵扣、免费的记 0 元），截止后用续费价格
				if price := autoRecordPrice(sub, n, promo, forwardPrice); price != nil {
					if err := s.insert(n, next, price); err != nil {
						return AutoSyncResult{}, err
					}
				}
			}
			n, k = next, k+1
		}
		if k > 0 {
			advancedTo = strPtr(n.String())
			set := jscompat.Obj("next_charge_at", *advancedTo, "version", rowVersionOf(sub)+1, "updated_at", c.nowString())
			if _, err := updateRow(c, tblSubscriptions, set, sub.ID, nil); err != nil {
				return AutoSyncResult{}, err
			}
			s.result.Advanced++
		}
	}

	// 2. 往回补：从开始日期到上限之前的每一期；没被修改过的自动记录按周期对齐
	startAt := sub.StartAt
	if !truthy(startAt) {
		startAt = sub.ActivatedAt
	}
	if truthy(startAt) {
		nextCharge := sub.NextChargeAt
		if advancedTo != nil {
			nextCharge = advancedTo
		}
		until, err := historyUntil(sub, nextCharge, s.tz, s.today)
		if err != nil {
			return AutoSyncResult{}, err
		}
		if until != nil {
			base, err := FlexToPlainDate(*startAt, s.tz)
			if err != nil {
				return AutoSyncResult{}, err
			}
			type period struct{ start, endEx PlainDate }
			desired := map[string]period{}
			var order []string
			for k := 0; k < maxAutoPeriods; k++ {
				d := base
				if k > 0 {
					d = AddCalendarMonths(base, months*k, anchor)
				}
				if d.Compare(*until) >= 0 {
					break
				}
				next := AddCalendarMonths(base, months*(k+1), anchor)
				if s.skipped[d.String()] || s.covered(d, next) {
					continue
				}
				desired[d.String()] = period{d, next}
				order = append(order, d.String())
			}
			for _, key := range sortedKeys(s.auto) {
				if _, ok := desired[key]; !ok {
					if err := s.remove(key); err != nil {
						return AutoSyncResult{}, err
					}
				}
			}
			for _, key := range order {
				if _, exists := s.auto[key]; exists {
					continue
				}
				p := desired[key]
				price := autoRecordPrice(sub, p.start, promo, historyPrice)
				if price == nil {
					continue
				}
				if err := s.insert(p.start, p.endEx, price); err != nil {
					return AutoSyncResult{}, err
				}
			}
		}
	}
	return s.finish(advancedTo)
}

// advanceOnly：赠送、试用、权益包没填优惠截止日、价格又不是明确的 0 时不自动记账（分不清费用在不在自己身上），
// 但自动续费开着、周期已知时，扣费日一过照样把下次扣费日推进到今天之后，免得一直停在过去的日期。
func (s *autoState) advanceOnly(sub *Subscription, serviceArchived *string) (*string, error) {
	if !costOnParent(sub) {
		return nil, nil
	}
	if truthy(sub.ArchivedAt) || truthy(serviceArchived) || !truthy(sub.NextChargeAt) {
		return nil, nil
	}
	if sub.RenewalMode != RenewalAuto || !forwardStatus(sub.UsageStatus) {
		return nil, nil
	}
	months, ok := CycleMonths(sub.BillingCycle, sub.BillingCycleMonths)
	if !ok {
		return nil, nil
	}
	anchor := "same_day"
	if truthy(sub.CycleAnchor) {
		anchor = *sub.CycleAnchor
	}
	base, err := FlexToPlainDate(*sub.NextChargeAt, s.tz)
	if err != nil {
		return nil, err
	}
	anchorDay := cycleAnchorDay(sub, base, s.tz)
	n, k := base, 0
	for n.Compare(s.today) <= 0 && k < maxAutoPeriods {
		k++
		n = addAnchoredMonths(base, months*k, anchor, anchorDay)
	}
	if k == 0 {
		return nil, nil
	}
	advancedTo := n.String()
	set := jscompat.Obj("next_charge_at", advancedTo, "version", rowVersionOf(sub)+1, "updated_at", s.c.nowString())
	if _, err := updateRow(s.c, tblSubscriptions, set, sub.ID, nil); err != nil {
		return nil, err
	}
	s.result.Advanced++
	return &advancedTo, nil
}

// historyUntil 是往回补的上限（不含）：下次扣费日；不知道时用结束日期；都不知道且正在使用时到今天为止。
// 上限不超过明天，不记未来的付款。
func historyUntil(sub *Subscription, nextCharge *string, tz string, today PlainDate) (*PlainDate, error) {
	limit := today.AddDays(1)
	var until PlainDate
	switch {
	case truthy(nextCharge):
		d, err := FlexToPlainDate(*nextCharge, tz)
		if err != nil {
			return nil, err
		}
		until = d
	case truthy(sub.EndAt):
		d, err := FlexToPlainDate(*sub.EndAt, tz)
		if err != nil {
			return nil, err
		}
		until = d
	case sub.UsageStatus == "active":
		until = limit
	default:
		return nil, nil
	}
	if until.Compare(limit) > 0 {
		until = limit
	}
	return &until, nil
}

// finish 在有变化时写一条订阅的操作历史（操作者为系统）。
func (s *autoState) finish(advancedTo *string) (AutoSyncResult, error) {
	if !s.result.changed() {
		return s.result, nil
	}
	changes := jscompat.NewObject()
	if len(s.created) > 0 {
		sort.Strings(s.created)
		changes.Set("auto_payments_created", stringsToAny(s.created))
	}
	if len(s.removed) > 0 {
		sort.Strings(s.removed)
		changes.Set("auto_payments_removed", stringsToAny(s.removed))
	}
	if advancedTo != nil {
		changes.Set("next_charge_at", []any{nullish(anyOf(s.sub.NextChargeAt)), *advancedTo})
	}
	if err := writeAuditBy(s.c, System, "auto_payments", "subscriptions", s.sub.ID, changes); err != nil {
		return s.result, err
	}
	return s.result, nil
}

// RepriceResult 是按当前价格重算的结果。
type RepriceResult struct {
	SubscriptionID string  `json:"subscription_id"`
	Updated        int     `json:"updated"`
	Amount         *string `json:"amount"`
	Currency       *string `json:"currency"`
	Note           string  `json:"note"`
}

// RepriceAutoPayments 把一个订阅没被修改过的自动记录改成当前价格（没有当前价格时用续费价格）。
// 用于价格填错后整体改正；真实涨价时不要用，它会改写历史。
func RepriceAutoPayments(c *Ctx, subID string) (*RepriceResult, error) {
	return inTxValue(c, func() (*RepriceResult, error) {
		sub, err := queryFirst[Subscription](c, tblSubscriptions, `WHERE "subscriptions"."id" = ?`, subID)
		if err != nil {
			return nil, err
		}
		if sub == nil {
			return nil, NotFound("订阅", subID)
		}
		price := historyPrice(sub)
		if price == nil {
			return nil, validation("current_price_amount", "当前价格或币种未知，无法重算自动记账")
		}
		settings, err := getSettings(c)
		if err != nil {
			return nil, err
		}
		promo, err := promoEnd(sub, settings.TimeZone)
		if err != nil {
			return nil, err
		}
		at := c.nowString()
		reprice := func(p *autoPrice, extra string, args ...any) (int64, error) {
			all := append([]any{p.amount, p.currency, at, subID, ConfirmationAuto, p.amount, p.currency}, args...)
			res, err := c.exec(`UPDATE "payments" SET "amount" = ?, "currency" = ?, "version" = "version" + 1, "updated_at" = ? `+
				`WHERE ("payments"."subscription_id" = ? AND "payments"."confirmation" = ? AND ("payments"."amount" <> ? OR "payments"."currency" IS NOT ?)`+extra+`)`,
				all...)
			if err != nil {
				return 0, err
			}
			return res.RowsAffected()
		}
		var n int64
		if promo == nil {
			if n, err = reprice(price, ""); err != nil {
				return nil, err
			}
		} else {
			// 有优惠截止日：截止前的按当前价格（优惠价），截止起的按续费价格（不知道续费价格时不动）
			if n, err = reprice(price, ` AND "payments"."coverage_start" < ?`, promo.String()); err != nil {
				return nil, err
			}
			if after := priceOf(sub.RenewalPriceAmount, sub.RenewalPriceCurrency); after != nil {
				m, err := reprice(after, ` AND "payments"."coverage_start" >= ?`, promo.String())
				if err != nil {
					return nil, err
				}
				n += m
			}
		}
		if n > 0 {
			if err := writeAudit(c, "reprice_auto_payments", "subscriptions", subID,
				jscompat.Obj("amount", price.amount, "currency", price.currency, "updated", n)); err != nil {
				return nil, err
			}
		}
		note := "没有需要改的自动记账"
		if n > 0 {
			note = "已按当前价格改正自动记账；手动记录和改过的记录不受影响"
		}
		return &RepriceResult{SubscriptionID: subID, Updated: int(n), Amount: &price.amount, Currency: &price.currency, Note: note}, nil
	})
}

// skipAutoPeriod 记住删除的自动记账这一期，之后不再补回。
func skipAutoPeriod(c *Ctx, row *jscompat.Object) error {
	if row.Value("confirmation") != ConfirmationAuto || row.Value("kind") != "payment" {
		return nil
	}
	start, _ := row.Value("coverage_start").(string)
	if start == "" {
		return nil
	}
	_, err := c.exec(`INSERT OR IGNORE INTO "auto_payment_skips" ("subscription_id", "period_start", "created_at") VALUES (?, ?, ?)`,
		row.Value("subscription_id"), start, c.nowString())
	return err
}

// syncAfterWrite 在订阅或付款写入后同步这个订阅的自动记账。
func syncAfterWrite(c *Ctx, typ string, row *jscompat.Object) error {
	var subID string
	switch typ {
	case "subscriptions":
		subID = stringOf(row.Value("id"))
	case "payments":
		subID = stringOf(row.Value("subscription_id"))
	default:
		return nil
	}
	if subID == "" {
		return nil
	}
	_, err := syncAutoPaymentsFor(c, subID)
	return err
}

func rowVersionOf(sub *Subscription) int64 { return sub.Version }

func sortedKeys[V any](m map[string]V) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}

func stringsToAny(list []string) []any {
	out := make([]any, len(list))
	for i, s := range list {
		out[i] = s
	}
	return out
}

func anyOf(s *string) any {
	if s == nil {
		return nil
	}
	return *s
}
