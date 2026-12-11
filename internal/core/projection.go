package core

import (
	"math/big"
	"sort"
	"time"

	"github.com/Zker67/tessera/internal/jscompat"
)

// ---------- 预计扣费与计划支出展开（SV4、SV12、SV13） ----------

// projectedCharge 是按周期推算的一次续费支出：自动续费是预计扣费，手动续费是计划支出（planned）。
type projectedCharge struct {
	date       PlainDate
	amount     string
	currency   *string
	basis      string // renewal_price | current_price | promo_price
	occurrence int    // 1 = 订阅记录的下次扣费日本身；2 起为按周期往后推算的
	planned    bool   // 手动续费的计划支出（要自己付款），不是自动扣费
	// cost 是这一期的费用性质（charge_quote.go）：抵扣、免费的一期照常展开，由调用方决定不计入合计和笔数
	cost CostDetail
}

// paid：这一期要付钱（计入合计和笔数）。
func (ch projectedCharge) paid() bool { return !noCharge(ch.cost.Cost) }

// projectionPending 说明一个订阅为什么无法给出预计扣费。
type projectionPending struct {
	reason string
	date   *string
}

// projectable：仍在使用（未归档、未过期、未撤销）的订阅才参与预测。
func projectable(sub *Subscription) bool {
	return !truthy(sub.ArchivedAt) && sub.UsageStatus != "expired" && sub.UsageStatus != "revoked"
}

// forecastPrice 是预计续费的金额：续费价格优先，没有时用当前价格（与自动记账往后记的口径一致）。
// 自动续费和手动续费用同一个口径。
func forecastPrice(sub *Subscription) (amount *string, currency *string, basis string) {
	if truthy(sub.RenewalPriceAmount) {
		return sub.RenewalPriceAmount, sub.RenewalPriceCurrency, "renewal_price"
	}
	return sub.CurrentPriceAmount, sub.CurrentPriceCurrency, "current_price"
}

// confirmedSpans 是订阅已确认付款（含自动记账）覆盖的日期范围，用来给预测去重。
func confirmedSpans(payments []Payment, tz string) ([]span, error) {
	var out []span
	for i := range payments {
		p := &payments[i]
		if p.Kind != "payment" || !isConfirmed(p) {
			continue
		}
		s, err := paymentSpan(p, tz)
		if err != nil {
			return nil, err
		}
		if s != nil {
			out = append(out, *s)
		}
	}
	return out, nil
}

// projectCharges 展开订阅在 [from, to]（含两端）内的每一期续费：从下次扣费日起按周期往后推，
// 周期未知时只算下次扣费日这一次；已有付款覆盖的那一期不再计入（按与自动记账相同的重叠规则）。
// 自动续费得到预计扣费，手动续费得到计划支出（planned），两者口径相同、分开统计；
// 抵扣、免费（0 元）的一期也展开并带上费用性质，合计和笔数只算要付钱的（paid()）；
// 不再续费、无需续费的没有；日期或价格未知时返回 pending 说明原因（不按 0 处理）。
func projectCharges(sub *Subscription, payments []Payment, tz string, from, to PlainDate) ([]projectedCharge, *projectionPending, error) {
	if !projectable(sub) {
		return nil, nil, nil
	}
	label := renewalLabel(sub.RenewalMode)
	switch {
	case sub.RenewalMode == RenewalUnknown && truthy(sub.NextChargeAt):
		return nil, &projectionPending{reason: "续费方式未知，日期已知", date: sub.NextChargeAt}, nil
	case !renews(sub):
		return nil, nil, nil
	case !truthy(sub.NextChargeAt):
		return nil, &projectionPending{reason: label + "，但下一次扣费日期未知"}, nil
	}
	planned := sub.RenewalMode == RenewalManual
	promo, err := promoEnd(sub, tz)
	if err != nil {
		return nil, nil, err
	}
	amount, _, _ := forecastPrice(sub)
	if promo == nil && !truthy(amount) {
		return nil, &projectionPending{reason: label + "，但续费价格未知", date: sub.NextChargeAt}, nil
	}
	base, err := FlexToPlainDate(*sub.NextChargeAt, tz)
	if err != nil {
		return nil, nil, err
	}
	spans, err := confirmedSpans(payments, tz)
	if err != nil {
		return nil, nil, err
	}
	months, hasMonths := CycleMonths(sub.BillingCycle, sub.BillingCycleMonths)
	anchor := "same_day"
	if truthy(sub.CycleAnchor) {
		anchor = *sub.CycleAnchor
	}
	anchorDay := cycleAnchorDay(sub, base, tz)
	var out []projectedCharge
	d := base
	for k := 0; d.Compare(to) <= 0 && k < maxAutoPeriods; k++ {
		next := d.AddDays(1)
		if hasMonths {
			next = addAnchoredMonths(base, months*(k+1), anchor, anchorDay)
		}
		// 每一期按 quoteCharge 的口径（charge_quote.go）：有优惠截止日时截止前是优惠价，截止后是续费价格；
		// 优惠期内 0 元的一期也列出，费用性质是抵扣或免费
		quote := quoteCharge(sub, d, promo)
		if promo != nil && quote.Amount == nil {
			reason := "优惠结束后的续费价格未知"
			if quote.Basis == "promo_price" {
				reason = "优惠期内的价格未知"
			}
			return out, &projectionPending{reason: reason, date: strPtr(d.String())}, nil
		}
		if d.Compare(from) >= 0 && !spansCover(spans, d, next) {
			out = append(out, projectedCharge{date: d, amount: *quote.Amount, currency: quote.Currency, basis: quote.Basis,
				occurrence: k + 1, planned: planned, cost: quote.CostDetail})
		}
		if !hasMonths {
			break
		}
		d = next
	}
	return out, nil, nil
}

func spansCover(spans []span, start, endEx PlainDate) bool {
	for _, s := range spans {
		if s.overlaps(start, endEx) {
			return true
		}
	}
	return false
}

// ---------- 统一总览（首页大卡、花费页、日历共用口径） ----------

// MoneySummary 是一组按币种分开的合计，加上换算到展示币种的结果（未设置展示币种时 converted 为 null）。
type MoneySummary struct {
	Totals    []CurrencyTotal `json:"totals"`
	Converted *Conversion     `json:"converted"`
}

// UpcomingWindow 是未来 N 天要付的钱（不含已付）：合计 = 预计自动扣费 + 手动续费计划支出，
// 两部分另外分开给出。
type UpcomingWindow struct {
	Key   string `json:"key"` // days_7 | days_30 | year
	Days  int    `json:"days"`
	From  string `json:"from"`
	To    string `json:"to"`
	Count int    `json:"count"`
	MoneySummary
	Scheduled      MoneySummary `json:"scheduled"`
	ScheduledCount int          `json:"scheduled_count"`
	Planned        MoneySummary `json:"planned"`
	PlannedCount   int          `json:"planned_count"`
}

// OverviewItem 是今年花费构成里的一个订阅。
type OverviewItem struct {
	SubscriptionID string           `json:"subscription_id"`
	ServiceID      string           `json:"service_id"`
	Title          string           `json:"title"`
	Totals         []CurrencyTotal  `json:"totals"`
	Converted      *ConvertedAmount `json:"converted"`
	// Percent 是换算后占今年合计的百分比（0–100，保留 1 位）；无法换算时为 null
	Percent *float64 `json:"percent"`
	ServiceVisual
}

// SpendingOverview 是统一换算总览：今年合计（今年已付，含提前记录的 + 今天到年底的预计扣费和计划支出）
// 及其月均、周均，未来 7 天 / 30 天 / 一年要付的钱，以及今年花费构成。所有数字由服务端算好，客户端不跨币种相加。
// year_projected 只含自动续费的预计扣费，手动续费的计划支出在 year_planned（RULE-007）。
type SpendingOverview struct {
	DisplayCurrency *string          `json:"display_currency"`
	Today           string           `json:"today"`
	Year            int              `json:"year"`
	Description     string           `json:"description"`
	YearPaid        MoneySummary     `json:"year_paid"`
	YearProjected   MoneySummary     `json:"year_projected"`
	YearPlanned     MoneySummary     `json:"year_planned"`
	YearTotal       MoneySummary     `json:"year_total"`
	MonthlyAverage  MoneySummary     `json:"monthly_average"`
	WeeklyAverage   MoneySummary     `json:"weekly_average"`
	Upcoming        []UpcomingWindow `json:"upcoming"`
	Items           []OverviewItem   `json:"items"`
	RatesAsOf       *string          `json:"rates_as_of"`
}

// spendingData 是计算花费时一次读出的数据。
type spendingData struct {
	tz       string
	today    PlainDate
	now      time.Time
	subs     []subWithService
	payments []Payment
	bySub    map[string][]Payment
	book     *rateBook
	visuals  map[string]ServiceVisual
	services map[string]*Service
	// categories 是分类 ID → 名称
	categories map[string]string
}

func loadSpendingData(c *Ctx, tz string) (*spendingData, error) {
	loc, err := LoadZone(tz)
	if err != nil {
		return nil, err
	}
	subs, err := querySubsWithService(c, "")
	if err != nil {
		return nil, err
	}
	payments, err := queryRows[Payment](c, tblPayments, "")
	if err != nil {
		return nil, err
	}
	book, err := loadRateBook(c)
	if err != nil {
		return nil, err
	}
	services, err := queryRows[Service](c, tblServices, "")
	if err != nil {
		return nil, err
	}
	categories, err := queryRows[Category](c, tblCategories, "")
	if err != nil {
		return nil, err
	}
	d := &spendingData{
		tz: tz, now: c.Now(), today: PlainDateOf(c.Now().In(loc)), subs: subs, payments: payments,
		bySub: map[string][]Payment{}, book: book, visuals: map[string]ServiceVisual{},
		services: map[string]*Service{}, categories: map[string]string{},
	}
	for i := range services {
		d.services[services[i].ID] = &services[i]
		d.visuals[services[i].ID] = visualOf(&services[i])
	}
	for _, cat := range categories {
		d.categories[cat.ID] = cat.Name
	}
	for _, p := range payments {
		d.bySub[p.SubscriptionID] = append(d.bySub[p.SubscriptionID], p)
	}
	return d, nil
}

func (d *spendingData) title(s *subWithService) string {
	if s.sub.DisplayName != nil {
		return *s.sub.DisplayName
	}
	return s.serviceName
}

// summarize 把按币种的合计换算成展示币种。
func (d *spendingData) summarize(sums *currencySums, target string) (MoneySummary, error) {
	totals := sums.totals()
	conv, err := convertWith(d.book, totals, target)
	if err != nil {
		return MoneySummary{}, err
	}
	return MoneySummary{Totals: totals, Converted: conv}, nil
}

// roundRat 把以单位（百万分之一）计的有理数四舍五入（远离 0）到 digits 位小数，返回单位整数。
// 一次舍入到位，不先舍到单位再舍到分，避免两次舍入的误差。
func roundRat(r *big.Rat, digits int) *big.Int {
	step := new(big.Int).Exp(big.NewInt(10), big.NewInt(int64(DecimalScale-digits)), nil)
	q := new(big.Rat).Quo(r, new(big.Rat).SetInt(step))
	abs := new(big.Rat).Abs(q)
	n := new(big.Int).Quo(abs.Num(), abs.Denom())
	if new(big.Rat).Sub(abs, new(big.Rat).SetInt(n)).Cmp(big.NewRat(1, 2)) >= 0 {
		n.Add(n, big.NewInt(1))
	}
	if q.Sign() < 0 {
		n.Neg(n)
	}
	return n.Mul(n, step)
}

// scaleSummary 把合计按 num/den 缩放（月均 = ÷12，周均 = ×7÷当年天数）。
// 每个币种按自己的小数位舍入（JPY、KRW 等取整），换算金额按展示币种的小数位舍入。
func scaleSummary(m MoneySummary, num, den int64) (MoneySummary, error) {
	scale := func(amount, currency string) (string, error) {
		u, err := ToUnits(amount)
		if err != nil {
			return "", err
		}
		r := new(big.Rat).SetFrac(new(big.Int).Mul(u, big.NewInt(num)), big.NewInt(den))
		return FromUnits(roundRat(r, currencyDigits(currency)), 2), nil
	}
	out := MoneySummary{Totals: make([]CurrencyTotal, len(m.Totals))}
	for i, t := range m.Totals {
		a, err := scale(t.Amount, t.Currency)
		if err != nil {
			return MoneySummary{}, err
		}
		out.Totals[i] = CurrencyTotal{Currency: t.Currency, Amount: a}
	}
	if m.Converted != nil {
		c := *m.Converted
		if c.Amount != nil {
			a, err := scale(*c.Amount, c.Currency)
			if err != nil {
				return MoneySummary{}, err
			}
			c.Amount = &a
		}
		if c.PartialAmount != nil {
			a, err := scale(*c.PartialAmount, c.Currency)
			if err != nil {
				return MoneySummary{}, err
			}
			c.PartialAmount = &a
		}
		out.Converted = &c
	}
	return out, nil
}

// paidIn 汇总 [from, to] 内已确认付款（含自动记账，减退款），按订阅分开。
func (d *spendingData) paidIn(from, to PlainDate) (map[string]*currencySums, error) {
	out := map[string]*currencySums{}
	for i := range d.payments {
		p := &d.payments[i]
		if !isConfirmed(p) || !truthy(p.PaidAt) {
			continue
		}
		day, err := FlexToPlainDate(*p.PaidAt, d.tz)
		if err != nil {
			return nil, err
		}
		if day.Compare(from) < 0 || day.Compare(to) > 0 {
			continue
		}
		units, err := SignedUnits(p)
		if err != nil {
			return nil, err
		}
		m, ok := out[p.SubscriptionID]
		if !ok {
			m = &currencySums{}
			out[p.SubscriptionID] = m
		}
		m.add(p.Currency, units)
	}
	return out, nil
}

// projectedSums 是一段时间里按订阅分开的预计扣费（自动续费）和计划支出（手动续费）。
type projectedSums struct {
	scheduled      map[string]*currencySums
	planned        map[string]*currencySums
	scheduledCount int
	plannedCount   int
}

// projectedIn 展开 [from, to] 内全部订阅的预计扣费和计划支出，按订阅分开，并分别计数。
func (d *spendingData) projectedIn(from, to PlainDate) (*projectedSums, error) {
	out := &projectedSums{scheduled: map[string]*currencySums{}, planned: map[string]*currencySums{}}
	for i := range d.subs {
		sub := &d.subs[i].sub
		charges, _, err := projectCharges(sub, d.bySub[sub.ID], d.tz, from, to)
		if err != nil {
			return nil, err
		}
		for _, ch := range charges {
			if !ch.paid() {
				continue
			}
			units, err := ToUnits(ch.amount)
			if err != nil {
				return nil, err
			}
			bucket := out.scheduled
			if ch.planned {
				bucket = out.planned
				out.plannedCount++
			} else {
				out.scheduledCount++
			}
			m, ok := bucket[sub.ID]
			if !ok {
				m = &currencySums{}
				bucket[sub.ID] = m
			}
			m.add(ch.currency, units)
		}
	}
	return out, nil
}

func mergeSums(parts ...map[string]*currencySums) *currencySums {
	var all currencySums
	for _, part := range parts {
		for _, sums := range part {
			for _, k := range sums.keys {
				cur := k
				var ptr *string
				if cur != UnknownCurrency {
					ptr = &cur
				}
				all.add(ptr, sums.sums[k])
			}
		}
	}
	return &all
}

// buildOverview 计算统一总览。target 为空表示不换算。
func (d *spendingData) buildOverview(target string) (*SpendingOverview, error) {
	today := d.today
	jan1 := PlainDate{Year: today.Year, Month: 1, Day: 1}
	dec31 := PlainDate{Year: today.Year, Month: 12, Day: 31}
	// 今年已付取全年：提前记录、付款日在今天之后的付款也算今年；它覆盖的那一期在预计里已按覆盖期去重
	paid, err := d.paidIn(jan1, dec31)
	if err != nil {
		return nil, err
	}
	proj, err := d.projectedIn(today, dec31)
	if err != nil {
		return nil, err
	}
	out := &SpendingOverview{
		Today: today.String(), Year: today.Year,
		Description: "今年合计 = 今年已确认付款（含自动记账和提前记录的付款，减退款）+ 今天到 12 月 31 日按周期展开的预计自动扣费（year_projected）+ 手动续费的计划支出（year_planned），已付覆盖期去重；月均 = 今年合计 ÷ 12，周均 = 今年合计 × 7 ÷ 今年天数。缺汇率的币种不计入换算合计",
		Items:       []OverviewItem{},
	}
	if target != "" {
		out.DisplayCurrency = &target
	}
	if out.YearPaid, err = d.summarize(mergeSums(paid), target); err != nil {
		return nil, err
	}
	if out.YearProjected, err = d.summarize(mergeSums(proj.scheduled), target); err != nil {
		return nil, err
	}
	if out.YearPlanned, err = d.summarize(mergeSums(proj.planned), target); err != nil {
		return nil, err
	}
	if out.YearTotal, err = d.summarize(mergeSums(paid, proj.scheduled, proj.planned), target); err != nil {
		return nil, err
	}
	if out.MonthlyAverage, err = scaleSummary(out.YearTotal, 1, 12); err != nil {
		return nil, err
	}
	daysInYear := int64(365)
	if DaysInMonth(today.Year, 2) == 29 {
		daysInYear = 366
	}
	if out.WeeklyAverage, err = scaleSummary(out.YearTotal, 7, daysInYear); err != nil {
		return nil, err
	}

	// 未来 7 天 / 30 天 / 一年（含今天；一年 = 到明年同一天的前一天）
	windows := []struct {
		key string
		to  PlainDate
	}{
		{"days_7", today.AddDays(6)},
		{"days_30", today.AddDays(29)},
		{"year", AddCalendarMonths(today, 12, "same_day").AddDays(-1)},
	}
	for _, w := range windows {
		wp, err := d.projectedIn(today, w.to)
		if err != nil {
			return nil, err
		}
		win := UpcomingWindow{
			Key: w.key, Days: w.to.epochDays() - today.epochDays() + 1, From: today.String(), To: w.to.String(),
			Count: wp.scheduledCount + wp.plannedCount, ScheduledCount: wp.scheduledCount, PlannedCount: wp.plannedCount,
		}
		if win.MoneySummary, err = d.summarize(mergeSums(wp.scheduled, wp.planned), target); err != nil {
			return nil, err
		}
		if win.Scheduled, err = d.summarize(mergeSums(wp.scheduled), target); err != nil {
			return nil, err
		}
		if win.Planned, err = d.summarize(mergeSums(wp.planned), target); err != nil {
			return nil, err
		}
		out.Upcoming = append(out.Upcoming, win)
	}

	// 今年花费构成：每个订阅的已付 + 预计扣费 + 计划支出，按换算金额从大到小
	var totalConverted *big.Int
	if target != "" && out.YearTotal.Converted != nil {
		amount := out.YearTotal.Converted.Amount
		if amount == nil {
			amount = out.YearTotal.Converted.PartialAmount
		}
		if amount != nil {
			if totalConverted, err = ToUnits(*amount); err != nil {
				return nil, err
			}
		}
	}
	type ranked struct {
		item  OverviewItem
		units *big.Int
	}
	var rows []ranked
	for i := range d.subs {
		s := &d.subs[i]
		parts := map[string]*currencySums{}
		if p, ok := paid[s.sub.ID]; ok {
			parts["paid"] = p
		}
		if p, ok := proj.scheduled[s.sub.ID]; ok {
			parts["projected"] = p
		}
		if p, ok := proj.planned[s.sub.ID]; ok {
			parts["planned"] = p
		}
		if len(parts) == 0 {
			continue
		}
		sums := mergeSums(parts)
		item := OverviewItem{
			SubscriptionID: s.sub.ID, ServiceID: s.sub.ServiceID, Title: d.title(s), Totals: sums.totals(),
			ServiceVisual: d.visuals[s.sub.ServiceID],
		}
		r := ranked{item: item}
		if target != "" {
			conv, units, err := d.convertSums(sums, target)
			if err != nil {
				return nil, err
			}
			r.item.Converted = conv
			r.units = units
			if units != nil && totalConverted != nil && totalConverted.Sign() > 0 {
				pct := percentOf(units, totalConverted)
				r.item.Percent = &pct
			}
		}
		rows = append(rows, r)
	}
	sort.SliceStable(rows, func(i, j int) bool {
		a, b := rows[i].units, rows[j].units
		switch {
		case a != nil && b != nil && a.Cmp(b) != 0:
			return a.Cmp(b) > 0
		case a != nil && b == nil:
			return true
		case a == nil && b != nil:
			return false
		}
		return jscompat.LocaleCompare(rows[i].item.Title, rows[j].item.Title) < 0
	})
	for _, r := range rows {
		out.Items = append(out.Items, r.item)
	}
	out.RatesAsOf = ratesAsOf(out.YearTotal.Converted, out.Upcoming)
	return out, nil
}

// convertSums 把一个订阅的多币种合计换算成一个展示金额；任一币种缺汇率时整体 Missing。
func (d *spendingData) convertSums(sums *currencySums, target string) (*ConvertedAmount, *big.Int, error) {
	total := new(big.Int)
	var used []RateUsed
	for _, k := range sums.keys {
		if k == UnknownCurrency {
			return &ConvertedAmount{Currency: target, Missing: true}, nil, nil
		}
		conv, u, ok, err := d.book.convertUnits(sums.sums[k], k, target)
		if err != nil {
			return nil, nil, err
		}
		if !ok {
			return &ConvertedAmount{Currency: target, Missing: true}, nil, nil
		}
		total.Add(total, conv)
		used = append(used, u...)
	}
	rounded := RoundUnits(total, currencyDigits(target))
	s := FromUnits(rounded, currencyDigits(target))
	out := &ConvertedAmount{Currency: target, Amount: &s}
	if asOf := oldestAsOf(used); asOf != "" {
		out.AsOf = &asOf
	}
	return out, rounded, nil
}

// percentOf 返回 part / total × 100，保留 1 位小数，四舍五入远离 0（纯退款的负数净额也对称舍入）。
func percentOf(part, total *big.Int) float64 {
	r := new(big.Rat).SetFrac(new(big.Int).Mul(part, big.NewInt(1000)), total)
	abs := new(big.Rat).Abs(r)
	n := new(big.Int).Quo(abs.Num(), abs.Denom())
	if new(big.Rat).Sub(abs, new(big.Rat).SetInt(n)).Cmp(big.NewRat(1, 2)) >= 0 {
		n.Add(n, big.NewInt(1))
	}
	f := float64(n.Int64()) / 10
	if r.Sign() < 0 {
		f = -f
	}
	return f
}

// ratesAsOf 取总览用到的汇率里最新的日期（给「汇率更新于」用）。
func ratesAsOf(year *Conversion, windows []UpcomingWindow) *string {
	latest := ""
	visit := func(c *Conversion) {
		if c == nil {
			return
		}
		for _, r := range c.RatesUsed {
			if r.AsOf > latest {
				latest = r.AsOf
			}
		}
	}
	visit(year)
	for i := range windows {
		visit(windows[i].Converted)
	}
	if latest == "" {
		return nil
	}
	return &latest
}
