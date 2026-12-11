package core

import (
	"math/big"
	"regexp"
	"sort"
	"strconv"

	"github.com/Zker67/tessera/internal/jscompat"
)

// ---------- 账单日历（E5） ----------
//
// 一个月里每一天的账单：已确认的付款和退款按付款日期；今天起按周期展开的预计扣费（自动续费，scheduled）
// 和计划支出（手动续费，planned），已付覆盖期去重；自动或手动续费但扣费日已过、还没有付款的记为 overdue；
// 续费方式未知的下次扣费日记为 unconfirmed。
// 每条扣费和付款都带费用性质（cost，charge_quote.go）：权益抵扣（covered）、免费（free）的一期照常列出，
// 但不计入合计、已付、待付和账单笔数，另外计数（covered_count、free_count）。
// 可选叠加到期、取消截止等非扣费事件。所有日期都由服务端给出，客户端不推算。

// CalendarQuery 是日历查询条件。
type CalendarQuery struct {
	Month             string // YYYY-MM，空表示本月
	IncludeNonBilling bool
	DisplayCurrency   *string
}

// CalendarEntry 是日历上的一条。
type CalendarEntry struct {
	Date string `json:"date"`
	// Kind：payment（已记付款，看 confirmation）| refund | scheduled（预计自动扣费）| planned（手动续费的计划支出）
	// | overdue（扣费日已过未记付款）| unconfirmed（续费方式未知）| event（非扣费事件）
	Kind           string           `json:"kind"`
	SubscriptionID string           `json:"subscription_id"`
	ServiceID      string           `json:"service_id"`
	Title          string           `json:"title"`
	Amount         *string          `json:"amount"`
	Currency       *string          `json:"currency"`
	Converted      *ConvertedAmount `json:"converted"`
	PaymentID      *string          `json:"payment_id"`
	Confirmation   *string          `json:"confirmation"`
	RenewalMode    string           `json:"renewal_mode"`
	AutoCharge     bool             `json:"auto_charge"`
	// Projected：按周期往后推算的（不是记录的下次扣费日本身）
	Projected  bool    `json:"projected"`
	EventType  *string `json:"event_type"`
	EventLabel *string `json:"event_label"`
	// 费用性质：cost、covered_by、regular_amount、regular_currency（非扣费事件没有这几个字段）
	*CostDetail
	ServiceVisual
}

// CalendarDay 是有条目的一天。
type CalendarDay struct {
	Date    string          `json:"date"`
	Entries []CalendarEntry `json:"entries"`
}

// CalendarSummary 是月度合计：total = paid + remaining；planned 是 remaining 里手动续费的计划支出部分
// （含已过付款日、还没付的手动续费）。
type CalendarSummary struct {
	Total     MoneySummary `json:"total"`
	Paid      MoneySummary `json:"paid"`
	Remaining MoneySummary `json:"remaining"`
	Planned   MoneySummary `json:"planned"`
}

// BillingCalendar 是一个月的账单日历。
type BillingCalendar struct {
	Description     string  `json:"description"`
	Month           string  `json:"month"`
	From            string  `json:"from"`
	To              string  `json:"to"`
	Today           string  `json:"today"`
	DisplayCurrency *string `json:"display_currency"`
	BillCount       int     `json:"bill_count"`
	// 不用付钱的条目数：权益抵扣（covered）、免费（free），不算在 bill_count 里
	CoveredCount int             `json:"covered_count"`
	FreeCount    int             `json:"free_count"`
	Summary      CalendarSummary `json:"summary"`
	Days         []CalendarDay   `json:"days"`
}

var monthRE = regexp.MustCompile(`^(\d{4})-(\d{2})$`)

// GetBillingCalendar 计算一个月的账单日历。
func GetBillingCalendar(c *Ctx, q CalendarQuery) (*BillingCalendar, error) {
	settings, err := getSettings(c)
	if err != nil {
		return nil, err
	}
	target := deref(settings.DisplayCurrency)
	if q.DisplayCurrency != nil {
		target = *q.DisplayCurrency
	}
	if target != "" && !IsValidCurrency(target) {
		return nil, validation("display_currency", "币种应为三位代码")
	}
	d, err := loadSpendingData(c, settings.TimeZone)
	if err != nil {
		return nil, err
	}
	from := PlainDate{Year: d.today.Year, Month: d.today.Month, Day: 1}
	if q.Month != "" {
		m := monthRE.FindStringSubmatch(q.Month)
		if m == nil {
			return nil, validation("month", "月份格式应为 YYYY-MM")
		}
		y, _ := strconv.Atoi(m[1])
		mo, _ := strconv.Atoi(m[2])
		if mo < 1 || mo > 12 || y < 1900 || y > 9999 {
			return nil, validation("month", "月份格式应为 YYYY-MM")
		}
		from = PlainDate{Year: y, Month: mo, Day: 1}
	}
	to := PlainDate{Year: from.Year, Month: from.Month, Day: DaysInMonth(from.Year, from.Month)}
	out := &BillingCalendar{
		Description: "已记付款按付款日期；今天起按周期展开的预计自动扣费（scheduled）和手动续费计划支出（planned），已付覆盖期去重；扣费日已过未记付款为 overdue，续费方式未知为 unconfirmed。每条带费用性质 cost：权益抵扣（covered）、免费（free）的照常列出，不计入合计和 bill_count，另计 covered_count、free_count。合计 = 已付 + 待付（summary.planned 是待付里的计划支出），缺汇率的币种不计入换算合计",
		Month:       from.YearMonthString(), From: from.String(), To: to.String(), Today: d.today.String(),
		Days: []CalendarDay{},
	}
	if target != "" {
		out.DisplayCurrency = &target
	}
	byDay := map[string][]CalendarEntry{}
	var paid, remaining, planned currencySums
	subByID := map[string]*subWithService{}
	for i := range d.subs {
		subByID[d.subs[i].sub.ID] = &d.subs[i]
	}
	convert := func(amount *string, currency *string) (*ConvertedAmount, error) {
		if target == "" || amount == nil {
			return nil, nil
		}
		conv, _, err := d.book.convertOne(*amount, currency, target)
		return conv, err
	}
	// countNoCharge 给不用付钱的条目计数；返回 true 表示这条不算账单
	countNoCharge := func(cost string) bool {
		switch cost {
		case CostCovered:
			out.CoveredCount++
		case CostFree:
			out.FreeCount++
		default:
			return false
		}
		return true
	}
	base := func(s *subWithService, date PlainDate, kind string) CalendarEntry {
		return CalendarEntry{
			Date: date.String(), Kind: kind, SubscriptionID: s.sub.ID, ServiceID: s.sub.ServiceID, Title: d.title(s),
			RenewalMode: s.sub.RenewalMode, AutoCharge: AutoChargeEnabled(&s.sub), ServiceVisual: d.visuals[s.sub.ServiceID],
		}
	}

	// 1. 已记付款（含自动记账、待核对）和退款
	for i := range d.payments {
		p := &d.payments[i]
		s, ok := subByID[p.SubscriptionID]
		if !ok || !truthy(p.PaidAt) {
			continue
		}
		day, err := FlexToPlainDate(*p.PaidAt, d.tz)
		if err != nil {
			return nil, err
		}
		if day.Compare(from) < 0 || day.Compare(to) > 0 {
			continue
		}
		kind := "payment"
		if p.Kind == "refund" {
			kind = "refund"
		}
		e := base(s, day, kind)
		amount, currency := p.Amount, p.Currency
		e.Amount, e.Currency = &amount, currency
		e.PaymentID, e.Confirmation = strPtr(p.ID), strPtr(p.Confirmation)
		if e.Converted, err = convert(e.Amount, currency); err != nil {
			return nil, err
		}
		cost := CostDetail{Cost: CostPaid}
		if kind == "payment" {
			// 0 元的付款（自动记账记的抵扣、免费的一期）：优惠期内的原价取续费价格
			basis := ""
			promo, err := promoEnd(&s.sub, d.tz)
			if err != nil {
				return nil, err
			}
			if promo != nil && day.Compare(*promo) < 0 {
				basis = "promo_price"
			}
			cost = costDetail(&s.sub, &amount, basis)
		}
		e.CostDetail = &cost
		if isConfirmed(p) {
			units, err := SignedUnits(p)
			if err != nil {
				return nil, err
			}
			paid.add(currency, units)
			if kind == "payment" && !countNoCharge(cost.Cost) {
				out.BillCount++
			}
		}
		byDay[e.Date] = append(byDay[e.Date], e)
	}

	// 2. 预计扣费和计划支出（今天起）、overdue、unconfirmed
	startProj := from
	if startProj.Compare(d.today) < 0 {
		startProj = d.today
	}
	for i := range d.subs {
		s := &d.subs[i]
		sub := &s.sub
		if startProj.Compare(to) <= 0 {
			charges, _, err := projectCharges(sub, d.bySub[sub.ID], d.tz, startProj, to)
			if err != nil {
				return nil, err
			}
			for _, ch := range charges {
				kind := "scheduled"
				if ch.planned {
					kind = "planned"
				}
				e := base(s, ch.date, kind)
				amount, err := NormalizeDecimal(ch.amount)
				if err != nil {
					return nil, err
				}
				e.Amount, e.Currency, e.Projected = &amount, ch.currency, ch.occurrence > 1
				cost := ch.cost
				e.CostDetail = &cost
				if e.Converted, err = convert(e.Amount, ch.currency); err != nil {
					return nil, err
				}
				byDay[e.Date] = append(byDay[e.Date], e)
				if countNoCharge(cost.Cost) {
					continue
				}
				units, err := ToUnits(ch.amount)
				if err != nil {
					return nil, err
				}
				remaining.add(ch.currency, units)
				if ch.planned {
					planned.add(ch.currency, units)
				}
				out.BillCount++
			}
		}
		if !projectable(sub) || !truthy(sub.NextChargeAt) || (!renews(sub) && sub.RenewalMode != RenewalUnknown) {
			continue
		}
		next, err := FlexToPlainDate(*sub.NextChargeAt, d.tz)
		if err != nil {
			return nil, err
		}
		if next.Compare(from) < 0 || next.Compare(to) > 0 {
			continue
		}
		kind := "unconfirmed"
		if renews(sub) {
			// 今天及以后的已在预计扣费 / 计划支出里
			if next.Compare(d.today) >= 0 {
				continue
			}
			kind = "overdue"
		}
		spans, err := confirmedSpans(d.bySub[sub.ID], d.tz)
		if err != nil {
			return nil, err
		}
		endEx := next.AddDays(1)
		if months, ok := CycleMonths(sub.BillingCycle, sub.BillingCycleMonths); ok {
			anchor := "same_day"
			if truthy(sub.CycleAnchor) {
				anchor = *sub.CycleAnchor
			}
			endEx = addAnchoredMonths(next, months, anchor, cycleAnchorDay(sub, next, d.tz))
		}
		if spansCover(spans, next, endEx) {
			continue
		}
		e := base(s, next, kind)
		// 金额按这一次扣费的口径（charge_quote.go）：优惠期内是优惠价，抵扣、免费的不计入合计
		promo, err := promoEnd(sub, d.tz)
		if err != nil {
			return nil, err
		}
		quote := quoteCharge(sub, next, promo)
		cost := quote.CostDetail
		e.CostDetail = &cost
		byDay[e.Date] = append(byDay[e.Date], e)
		last := &byDay[e.Date][len(byDay[e.Date])-1]
		if quote.Amount != nil {
			normalized, err := NormalizeDecimal(*quote.Amount)
			if err != nil {
				return nil, err
			}
			last.Amount, last.Currency = &normalized, quote.Currency
			if last.Converted, err = convert(last.Amount, quote.Currency); err != nil {
				return nil, err
			}
		}
		if countNoCharge(cost.Cost) {
			continue
		}
		if kind == "overdue" && quote.Amount != nil {
			units, err := ToUnits(*quote.Amount)
			if err != nil {
				return nil, err
			}
			remaining.add(quote.Currency, units)
			if sub.RenewalMode == RenewalManual {
				planned.add(quote.Currency, units)
			}
		}
		out.BillCount++
	}

	// 3. 非扣费事件（到期、取消截止、领取 / 激活截止、积分失效）
	if q.IncludeNonBilling {
		events, err := CollectEvents(c)
		if err != nil {
			return nil, err
		}
		for _, ev := range events {
			if ev.EventType == "charge" || ev.EventType == "manual_renewal" {
				continue
			}
			s, ok := subByID[ev.SubscriptionID]
			if !ok {
				continue
			}
			day, err := FlexToPlainDate(ev.EventAt, d.tz)
			if err != nil {
				return nil, err
			}
			if day.Compare(from) < 0 || day.Compare(to) > 0 {
				continue
			}
			e := base(s, day, "event")
			e.EventType = strPtr(ev.EventType)
			e.EventLabel = strPtr(EventLabels[ev.EventType])
			if ev.Title != "" {
				e.Title = ev.Title
			}
			byDay[e.Date] = append(byDay[e.Date], e)
		}
	}

	if out.Summary.Paid, err = d.summarize(&paid, target); err != nil {
		return nil, err
	}
	if out.Summary.Remaining, err = d.summarize(&remaining, target); err != nil {
		return nil, err
	}
	if out.Summary.Planned, err = d.summarize(&planned, target); err != nil {
		return nil, err
	}
	var total currencySums
	for _, part := range []*currencySums{&paid, &remaining} {
		for _, k := range part.keys {
			total.add(currencyPtr(k), new(big.Int).Set(part.sums[k]))
		}
	}
	if out.Summary.Total, err = d.summarize(&total, target); err != nil {
		return nil, err
	}

	keys := make([]string, 0, len(byDay))
	for k := range byDay {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	kindRank := map[string]int{"overdue": 0, "unconfirmed": 1, "scheduled": 2, "planned": 3, "payment": 4, "refund": 5, "event": 6}
	for _, k := range keys {
		entries := byDay[k]
		sort.SliceStable(entries, func(i, j int) bool {
			if a, b := kindRank[entries[i].Kind], kindRank[entries[j].Kind]; a != b {
				return a < b
			}
			return jscompat.LocaleCompare(entries[i].Title, entries[j].Title) < 0
		})
		out.Days = append(out.Days, CalendarDay{Date: k, Entries: entries})
	}
	return out, nil
}
