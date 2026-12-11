package core

import (
	"errors"
	"fmt"
	"math"
	"math/big"
	"sort"
	"strings"
	"time"

	"github.com/Zker67/tessera/internal/jscompat"
)

// UnknownCurrency 是币种为空的金额在汇总里使用的键。
const UnknownCurrency = "(未知币种)"

// MonthlyEquivalent 是月均折算：只是比较指标，不是付款（RULE-007）。
type MonthlyEquivalent struct {
	Amount   *string `json:"amount"`
	Currency *string `json:"currency"`
	// Basis：payment_coverage | current_price | included_in_parent | legacy | one_time | unknown
	Basis       string `json:"basis"`
	Explanation string `json:"explanation"`
}

func isConfirmed(p *Payment) bool { return p.Confirmation != "pending" }

// SignedUnits 是付款净额：退款记为负；adjustment 按填写的正负号。
func SignedUnits(p *Payment) (*big.Int, error) {
	units, err := ToUnits(p.Amount)
	if err != nil {
		return nil, err
	}
	if p.Kind == "refund" {
		units.Neg(units)
	}
	return units, nil
}

// monthsBetween：覆盖期按日历月计，零头满 15 天算一个月，至少 1 个月。
func monthsBetween(start, end, tz string) (int, error) {
	a, err := FlexToPlainDate(start, tz)
	if err != nil {
		return 0, err
	}
	b, err := FlexToPlainDate(end, tz)
	if err != nil {
		return 0, err
	}
	months, days := untilMonths(a, b.AddDays(1))
	total := months
	if days >= 15 {
		total++
	}
	return max(total, 1), nil
}

// MonthlyEquivalentOf 计算订阅的月均折算。对应 monthlyEquivalent。
func MonthlyEquivalentOf(c *Ctx, sub *Subscription, payments []Payment) (MonthlyEquivalent, error) {
	settings, err := getSettings(c)
	if err != nil {
		return MonthlyEquivalent{}, err
	}
	return monthlyEquivalent(settings.TimeZone, sub, payments)
}

func includedInParent() MonthlyEquivalent {
	return MonthlyEquivalent{
		Amount:      strPtr("0.00"),
		Basis:       "included_in_parent",
		Explanation: "由权益包获得，额外支付为 0；成本计在父订阅上，不重复统计",
	}
}

func monthlyEquivalent(tz string, sub *Subscription, payments []Payment) (MonthlyEquivalent, error) {
	var covered []*Payment
	for i := range payments {
		p := &payments[i]
		if p.Kind == "payment" && isConfirmed(p) && truthy(p.CoverageStart) && truthy(p.CoverageEnd) {
			covered = append(covered, p)
		}
	}
	paidOrStart := func(p *Payment) string {
		if p.PaidAt != nil {
			return *p.PaidAt
		}
		return *p.CoverageStart
	}
	sort.SliceStable(covered, func(i, j int) bool {
		return jscompat.LocaleCompare(paidOrStart(covered[j]), paidOrStart(covered[i])) < 0
	})
	if len(covered) > 0 {
		latest := covered[0]
		refunds := new(big.Int)
		for i := range payments {
			p := &payments[i]
			if p.Kind == "refund" && p.RefundOfPaymentID != nil && *p.RefundOfPaymentID == latest.ID && isConfirmed(p) {
				u, err := ToUnits(p.Amount)
				if err != nil {
					return MonthlyEquivalent{}, err
				}
				refunds.Add(refunds, u)
			}
		}
		months, err := monthsBetween(*latest.CoverageStart, *latest.CoverageEnd, tz)
		if err != nil {
			return MonthlyEquivalent{}, err
		}
		net, err := ToUnits(latest.Amount)
		if err != nil {
			return MonthlyEquivalent{}, err
		}
		net.Sub(net, refunds)
		if net.Sign() == 0 && costOnParent(sub) {
			// 最近一期是 0 元的抵扣（自动记账记的 0 元，2026-12-11）：和没有付款记录的权益包一样，成本在父订阅上
			return includedInParent(), nil
		}
		per, err := DivideUnits(net, float64(months))
		if err != nil {
			return MonthlyEquivalent{}, err
		}
		amount := FromUnits(RoundUnits(per, 2), 2)
		return MonthlyEquivalent{
			Amount:   &amount,
			Currency: latest.Currency,
			Basis:    "payment_coverage",
			Explanation: jscompat.Trim(fmt.Sprintf("最近一笔已确认付款 %s %s 覆盖 %d 个月",
				FromUnits(net, 2), deref(latest.Currency), months)),
		}, nil
	}
	months, hasMonths := CycleMonths(sub.BillingCycle, sub.BillingCycleMonths)
	if truthy(sub.CurrentPriceAmount) && hasMonths {
		units, err := ToUnits(*sub.CurrentPriceAmount)
		if err != nil {
			return MonthlyEquivalent{}, err
		}
		per, err := DivideUnits(units, float64(months))
		if err != nil {
			return MonthlyEquivalent{}, err
		}
		amount := FromUnits(RoundUnits(per, 2), 2)
		return MonthlyEquivalent{
			Amount:   &amount,
			Currency: sub.CurrentPriceCurrency,
			Basis:    "current_price",
			Explanation: strings.Replace(fmt.Sprintf("当前价格 %s %s / %d 个月",
				*sub.CurrentPriceAmount, deref(sub.CurrentPriceCurrency), months), "  ", " ", 1),
		}, nil
	}
	if sub.BillingCycle == "one_time" && truthy(sub.CurrentPriceAmount) {
		return MonthlyEquivalent{Currency: sub.CurrentPriceCurrency, Basis: "one_time", Explanation: "一次性付费，不做月均折算"}, nil
	}
	if sub.SourceType == "bundle_pass" && truthy(sub.ParentSubscriptionID) && len(payments) == 0 {
		return includedInParent(), nil
	}
	if truthy(sub.LegacyMonthlyFee) {
		currency := ""
		if truthy(sub.LegacyCurrency) {
			currency = " " + *sub.LegacyCurrency
		}
		return MonthlyEquivalent{
			Currency:    sub.LegacyCurrency,
			Basis:       "legacy",
			Explanation: "原台账月费用：" + *sub.LegacyMonthlyFee + currency + "（原值，未参与汇总）",
		}, nil
	}
	return MonthlyEquivalent{Basis: "unknown", Explanation: "缺少付款覆盖期或价格与计费周期，无法折算"}, nil
}

// ---------- 费用摘要 ----------

// CurrencyTotal 是某个币种的合计。
type CurrencyTotal struct {
	Currency string `json:"currency"`
	Amount   string `json:"amount"`
}

// currencySums 是按插入顺序保存的币种 → 金额。
type currencySums struct {
	keys []string
	sums map[string]*big.Int
}

// add 累加一笔；0 元（抵扣、免费的一期）不加，也不因此多出一个币种（2026-12-11）。
func (m *currencySums) add(currency *string, units *big.Int) {
	if units.Sign() == 0 {
		return
	}
	key := UnknownCurrency
	if currency != nil {
		key = *currency
	}
	if m.sums == nil {
		m.sums = map[string]*big.Int{}
	}
	cur, ok := m.sums[key]
	if !ok {
		cur = new(big.Int)
		m.sums[key] = cur
		m.keys = append(m.keys, key)
	}
	cur.Add(cur, units)
}

// totals 按币种（localeCompare）排序输出。
func (m *currencySums) totals() []CurrencyTotal {
	keys := append([]string(nil), m.keys...)
	sort.SliceStable(keys, func(i, j int) bool { return jscompat.LocaleCompare(keys[i], keys[j]) < 0 })
	out := make([]CurrencyTotal, len(keys))
	for i, k := range keys {
		out[i] = CurrencyTotal{Currency: k, Amount: FromUnits(m.sums[k], 2)}
	}
	return out
}

// RateUsed 是换算时用到的汇率及其来源。
type RateUsed struct {
	From    string `json:"from"`
	To      string `json:"to"`
	Rate    string `json:"rate"`
	Inverse bool   `json:"inverse"`
	AsOf    string `json:"as_of"`
	Source  string `json:"source"`
}

// Conversion 是换算展示：原币金额保留，汇率、日期和来源一并返回（RULE-008、AC-014）。
type Conversion struct {
	Currency      string     `json:"currency"`
	Amount        *string    `json:"amount"`
	PartialAmount *string    `json:"partial_amount"`
	MissingRates  []string   `json:"missing_rates"`
	RatesUsed     []RateUsed `json:"rates_used"`
	Note          string     `json:"note"`
}

var errZeroRate = errors.New("汇率为 0，无法换算")

// convertWith 把各币种合计换算成 target；target 为空时不换算（返回 nil）。
// 有直接汇率（正向或反向）时直接换算，否则经 USD 交叉换算；缺汇率的币种列入 missing_rates，不按 1:1 计入。
func convertWith(book *rateBook, list []CurrencyTotal, target string) (*Conversion, error) {
	if target == "" {
		return nil, nil
	}
	sum := new(big.Int)
	used := []RateUsed{}
	missing := []string{}
	for _, item := range list {
		if item.Currency == UnknownCurrency {
			missing = append(missing, item.Currency)
			continue
		}
		units, err := ToUnits(item.Amount)
		if err != nil {
			return nil, err
		}
		converted, legs, ok, err := book.convertUnits(units, item.Currency, target)
		if err != nil {
			return nil, err
		}
		if !ok {
			missing = append(missing, item.Currency)
			continue
		}
		sum.Add(sum, converted)
		used = append(used, legs...)
	}
	// 换算合计按展示币种的小数位舍入（JPY、KRW 等取整）
	total := FromUnits(RoundUnits(sum, currencyDigits(target)), 2)
	out := &Conversion{Currency: target, MissingRates: missing, RatesUsed: used}
	if len(missing) == 0 {
		out.Amount = &total
		out.Note = "换算仅用于展示，原币金额和付款记录不变"
	} else {
		out.PartialAmount = &total
		out.Note = "缺少 " + strings.Join(missing, "、") + " 的汇率，无法给出完整换算合计；partial_amount 只包含已有汇率的部分"
	}
	return out, nil
}

func inRange(value, tz string, from, to *string) (bool, error) {
	day, err := FlexToPlainDate(value, tz)
	if err != nil {
		return false, err
	}
	if truthy(from) {
		f, err := FlexToPlainDate(*from, tz)
		if err != nil {
			return false, err
		}
		if day.Compare(f) < 0 {
			return false, nil
		}
	}
	if truthy(to) {
		t, err := FlexToPlainDate(*to, tz)
		if err != nil {
			return false, err
		}
		if day.Compare(t) > 0 {
			return false, nil
		}
	}
	return true, nil
}

// SpendingQuery 是费用摘要的查询条件。
type SpendingQuery struct {
	// From、To 是统计实际支出的日期范围（含两端），为 nil 表示不限
	From *string
	To   *string
	// ForecastDays 是预计续费的天数，nil 表示 365。与 Node 版相同按 24×天数小时计算，
	// 结果必须是整数小时，否则报错（REST 层传来的非数字字符串同样报错）
	ForecastDays any
	// DisplayCurrency 为 nil 时使用设置里的展示币种；指向空串表示不换算（对应 null 或 "none"）
	DisplayCurrency *string
}

// PaymentBrief 是待核对或没有日期的付款。
type PaymentBrief struct {
	PaymentID      string  `json:"payment_id"`
	SubscriptionID string  `json:"subscription_id"`
	Title          string  `json:"title"`
	Amount         string  `json:"amount"`
	Currency       *string `json:"currency"`
	Kind           string  `json:"kind"`
}

// MonthTotals 是某个月的实际支出。
type MonthTotals struct {
	Month  string          `json:"month"`
	Totals []CurrencyTotal `json:"totals"`
}

// ActualSpending 是实际支出。
type ActualSpending struct {
	Description     string          `json:"description"`
	Totals          []CurrencyTotal `json:"totals"`
	ByMonth         []MonthTotals   `json:"by_month"`
	Converted       *Conversion     `json:"converted"`
	UndatedPayments []PaymentBrief  `json:"undated_payments"`
	PendingPayments []PaymentBrief  `json:"pending_payments"`
}

// MonthlyItem 是一项订阅的月均折算。
type MonthlyItem struct {
	SubscriptionID string `json:"subscription_id"`
	Title          string `json:"title"`
	MonthlyEquivalent
}

// MonthlySpending 是月均折算汇总。
type MonthlySpending struct {
	Description string          `json:"description"`
	Totals      []CurrencyTotal `json:"totals"`
	Converted   *Conversion     `json:"converted"`
	Items       []MonthlyItem   `json:"items"`
	Unknown     []MonthlyItem   `json:"unknown"`
}

// ForecastItem 是一笔预计续费扣费。NextChargeAt 是这一笔的扣费日。
type ForecastItem struct {
	SubscriptionID string  `json:"subscription_id"`
	ServiceID      string  `json:"service_id"`
	Title          string  `json:"title"`
	NextChargeAt   string  `json:"next_charge_at"`
	Amount         string  `json:"amount"`
	Currency       *string `json:"currency"`
	Basis          string  `json:"basis"` // renewal_price | current_price | promo_price
	// Occurrence 是第几次扣费：1 为订阅记录的下次扣费日，之后按周期推算；Projected 即 Occurrence > 1
	Occurrence int  `json:"occurrence"`
	Projected  bool `json:"projected"`
	ServiceVisual
}

// ForecastPending 是无法预计金额或续费状态未知的订阅。
type ForecastPending struct {
	SubscriptionID string  `json:"subscription_id"`
	Title          string  `json:"title"`
	NextChargeAt   *string `json:"next_charge_at,omitempty"`
	Reason         string  `json:"reason"`
}

// ForecastSpending 是预计续费汇总：自动续费的预计扣费（forecast）和手动续费的计划支出（planned）
// 各用一份，分开返回（RULE-007）。
type ForecastSpending struct {
	Description string            `json:"description"`
	HorizonDays any               `json:"horizon_days"`
	Totals      []CurrencyTotal   `json:"totals"`
	Converted   *Conversion       `json:"converted"`
	Items       []ForecastItem    `json:"items"`
	Pending     []ForecastPending `json:"pending"`
	// 不用付钱的期数（2026-12-11）：权益抵扣（covered）和免费（free）的一期不进 items 和合计，只计数
	CoveredCount int `json:"covered_count"`
	FreeCount    int `json:"free_count"`
}

// SpendingRange 是统计范围。
type SpendingRange struct {
	From     *string `json:"from"`
	To       *string `json:"to"`
	TimeZone string  `json:"time_zone"`
}

// SpendingSummary 是费用摘要：实际支出、月均折算、预计自动扣费、手动续费计划支出分开返回，按原币分别汇总。
type SpendingSummary struct {
	Range             SpendingRange    `json:"range"`
	Actual            ActualSpending   `json:"actual"`
	MonthlyEquivalent MonthlySpending  `json:"monthly_equivalent"`
	Forecast          ForecastSpending `json:"forecast"`
	Planned           ForecastSpending `json:"planned"`
	// Overview 是统一换算总览（首页大卡、花费页共用），不受 from / to 影响
	Overview *SpendingOverview `json:"overview"`
}

// temporalLimit 是 Temporal.Instant 能表示的范围（距纪元 ±10^8 天）。
const temporalLimitSeconds = 8_640_000_000_000

// addHours 对应 instant.add({ hours })：小时数必须是有限整数，结果必须在 Temporal 的范围内。
func addHours(t time.Time, hours float64) (time.Time, error) {
	if math.IsNaN(hours) || math.IsInf(hours, 0) || hours != math.Trunc(hours) {
		return time.Time{}, fmt.Errorf("无效的小时数 %s", jscompat.NumberToString(hours))
	}
	secs := float64(t.Unix()) + hours*3600
	if math.Abs(secs) > temporalLimitSeconds {
		return time.Time{}, fmt.Errorf("时间超出范围")
	}
	return time.Unix(int64(secs), int64(t.Nanosecond())).UTC(), nil
}

// GetSpendingSummary 是费用摘要。对应 getSpendingSummary。
func GetSpendingSummary(c *Ctx, q SpendingQuery) (*SpendingSummary, error) {
	for _, f := range []struct {
		name  string
		value *string
	}{{"from", q.From}, {"to", q.To}} {
		if f.value != nil && !IsValidFlexDate(*f.value) {
			return nil, validation(f.name, "日期格式应为 YYYY-MM-DD")
		}
	}
	settings, err := getSettings(c)
	if err != nil {
		return nil, err
	}
	tz := settings.TimeZone
	displayCurrency := deref(settings.DisplayCurrency)
	if q.DisplayCurrency != nil {
		displayCurrency = *q.DisplayCurrency
	}
	// 与 Node 版相同：校验时先去空白、转大写，换算时仍用原值
	if displayCurrency != "" && !IsValidCurrency(displayCurrency) {
		return nil, validation("display_currency", "币种应为三位代码")
	}
	data, err := loadSpendingData(c, tz)
	if err != nil {
		return nil, err
	}
	subs, payments, paymentsBySub := data.subs, data.payments, data.bySub
	subByID := map[string]*subWithService{}
	for i := range subs {
		subByID[subs[i].sub.ID] = &subs[i]
	}

	// 1. 实际支出：已确认付款按发生日期计入，减去退款（RULE-007）
	var actual currencySums
	byMonth := map[string]*currencySums{}
	var monthKeys []string
	undated, pending := []PaymentBrief{}, []PaymentBrief{}
	for i := range payments {
		p := &payments[i]
		label := p.SubscriptionID
		if owner, ok := subByID[p.SubscriptionID]; ok {
			label = owner.serviceName
			if owner.sub.DisplayName != nil {
				label = *owner.sub.DisplayName
			}
		}
		brief := PaymentBrief{PaymentID: p.ID, SubscriptionID: p.SubscriptionID, Title: label, Amount: p.Amount, Currency: p.Currency, Kind: p.Kind}
		if !isConfirmed(p) {
			pending = append(pending, brief)
			continue
		}
		if !truthy(p.PaidAt) {
			undated = append(undated, brief)
			continue
		}
		ok, err := inRange(*p.PaidAt, tz, q.From, q.To)
		if err != nil {
			return nil, err
		}
		if !ok {
			continue
		}
		units, err := SignedUnits(p)
		if err != nil {
			return nil, err
		}
		if units.Sign() == 0 {
			// 0 元（抵扣、免费的一期）不算支出，也不让这个月出现在按月统计里
			continue
		}
		actual.add(p.Currency, units)
		day, err := FlexToPlainDate(*p.PaidAt, tz)
		if err != nil {
			return nil, err
		}
		month := day.YearMonthString()
		m, ok := byMonth[month]
		if !ok {
			m = &currencySums{}
			byMonth[month] = m
			monthKeys = append(monthKeys, month)
		}
		m.add(p.Currency, units)
	}
	actualTotals := actual.totals()
	sort.SliceStable(monthKeys, func(i, j int) bool { return jscompat.LocaleCompare(monthKeys[i], monthKeys[j]) < 0 })
	months := make([]MonthTotals, len(monthKeys))
	for i, k := range monthKeys {
		months[i] = MonthTotals{Month: k, Totals: byMonth[k].totals()}
	}

	// 2. 月均折算：仍在使用中的订阅
	var monthly currencySums
	items, unknown := []MonthlyItem{}, []MonthlyItem{}
	for i := range subs {
		sub := &subs[i].sub
		if truthy(sub.ArchivedAt) || sub.UsageStatus == "expired" || sub.UsageStatus == "revoked" {
			continue
		}
		eq, err := monthlyEquivalent(tz, sub, paymentsBySub[sub.ID])
		if err != nil {
			return nil, err
		}
		title := subs[i].serviceName
		if sub.DisplayName != nil {
			title = *sub.DisplayName
		}
		item := MonthlyItem{SubscriptionID: sub.ID, Title: title, MonthlyEquivalent: eq}
		switch {
		case eq.Amount != nil && eq.Basis != "included_in_parent":
			units, err := ToUnits(*eq.Amount)
			if err != nil {
				return nil, err
			}
			monthly.add(eq.Currency, units)
			items = append(items, item)
		case eq.Basis == "included_in_parent":
			items = append(items, item)
		default:
			unknown = append(unknown, item)
		}
	}
	monthlyTotals := monthly.totals()

	// 3. 预计自动扣费和计划支出：自动续费、手动续费且已知扣费日和价格的订阅，在窗口内按周期展开每一次（SV4），
	// 已有付款覆盖的那一期不再计入（SV13）；自动续费进 forecast，手动续费进 planned（SV12）；
	// 价格、日期或续费方式未知的列为待确认（续费方式未知的放在 forecast）
	now := c.Now()
	horizonDays := q.ForecastDays
	if horizonDays == nil || jscompat.IsUndefined(horizonDays) {
		horizonDays = float64(365)
	}
	horizonDays = jscompat.Normalize(horizonDays)
	horizon, err := addHours(now, 24*jsToNumber(horizonDays))
	if err != nil {
		return nil, err
	}
	loc, err := LoadZone(tz)
	if err != nil {
		return nil, err
	}
	horizonDay := PlainDateOf(horizon.In(loc))
	type bucket struct {
		sums    currencySums
		items   []ForecastItem
		pending []ForecastPending
		covered int
		free    int
	}
	forecast := &bucket{items: []ForecastItem{}, pending: []ForecastPending{}}
	planned := &bucket{items: []ForecastItem{}, pending: []ForecastPending{}}
	for i := range subs {
		sub := &subs[i].sub
		title := data.title(&subs[i])
		charges, pend, err := projectCharges(sub, paymentsBySub[sub.ID], tz, data.today, horizonDay)
		if err != nil {
			return nil, err
		}
		dest := forecast
		if sub.RenewalMode == RenewalManual {
			dest = planned
		}
		if pend != nil {
			// 优惠结束后价格未知时，优惠期内已经推算出的扣费照常计入
			dest.pending = append(dest.pending, ForecastPending{SubscriptionID: sub.ID, Title: title, NextChargeAt: pend.date, Reason: pend.reason})
		}
		for _, ch := range charges {
			// 与之前的口径相同：扣费日的 0 点要在「现在」和「现在 + N 天」之间
			at, err := FlexToInstant(ch.date.String(), tz, EdgeStart)
			if err != nil {
				return nil, err
			}
			if at.Before(now) || at.After(horizon) {
				continue
			}
			switch ch.cost.Cost {
			case CostCovered:
				dest.covered++
				continue
			case CostFree:
				dest.free++
				continue
			}
			units, err := ToUnits(ch.amount)
			if err != nil {
				return nil, err
			}
			dest.sums.add(ch.currency, units)
			amount, err := NormalizeDecimal(ch.amount)
			if err != nil {
				return nil, err
			}
			dest.items = append(dest.items, ForecastItem{
				SubscriptionID: sub.ID, ServiceID: sub.ServiceID, Title: title, NextChargeAt: ch.date.String(),
				Amount: amount, Currency: ch.currency, Basis: ch.basis,
				Occurrence: ch.occurrence, Projected: ch.occurrence > 1,
				ServiceVisual: data.visuals[sub.ServiceID],
			})
		}
	}
	forecastTotals, plannedTotals := forecast.sums.totals(), planned.sums.totals()

	actualConverted, err := convertWith(data.book, actualTotals, displayCurrency)
	if err != nil {
		return nil, err
	}
	monthlyConverted, err := convertWith(data.book, monthlyTotals, displayCurrency)
	if err != nil {
		return nil, err
	}
	forecastConverted, err := convertWith(data.book, forecastTotals, displayCurrency)
	if err != nil {
		return nil, err
	}
	plannedConverted, err := convertWith(data.book, plannedTotals, displayCurrency)
	if err != nil {
		return nil, err
	}
	overview, err := data.buildOverview(displayCurrency)
	if err != nil {
		return nil, err
	}
	return &SpendingSummary{
		Range: SpendingRange{From: q.From, To: q.To, TimeZone: tz},
		Actual: ActualSpending{
			Description:     "已确认付款（含按周期自动记的付款）按付款日期计入，退款抵减；待核对和没有日期的付款不计入",
			Totals:          actualTotals,
			ByMonth:         months,
			Converted:       actualConverted,
			UndatedPayments: undated,
			PendingPayments: pending,
		},
		MonthlyEquivalent: MonthlySpending{
			Description: "按付款覆盖期或当前价格折算的比较指标，不是付款；由权益包获得的子服务不重复计入",
			Totals:      monthlyTotals,
			Converted:   monthlyConverted,
			Items:       items,
			Unknown:     unknown,
		},
		Forecast: ForecastSpending{
			Description:  "预计自动扣费（renewal_mode=auto）：窗口内按周期展开每一次扣费（projected 为 true 的是按周期往后推算的），已有付款覆盖的那一期不重复计入；扣费日一过会自动记一笔付款（confirmation=auto）并推进下次扣费日，没扣时删掉那笔即可。续费方式未知、日期已知的列在 pending；权益抵扣、免费（0 元）的一期不列出，只计数（covered_count、free_count）",
			HorizonDays:  horizonDays,
			Totals:       forecastTotals,
			Converted:    forecastConverted,
			Items:        forecast.items,
			Pending:      forecast.pending,
			CoveredCount: forecast.covered,
			FreeCount:    forecast.free,
		},
		Planned: ForecastSpending{
			Description:  "手动续费的计划支出（renewal_mode=manual）：每期自己付款、打算继续用的订阅，窗口内按周期展开每一期，口径与预计扣费相同但分开统计；不会自动记账，付款后确认付款即推进下次付款日；权益抵扣、免费（0 元）的一期不列出，只计数",
			HorizonDays:  horizonDays,
			Totals:       plannedTotals,
			Converted:    plannedConverted,
			Items:        planned.items,
			Pending:      planned.pending,
			CoveredCount: planned.covered,
			FreeCount:    planned.free,
		},
		Overview: overview,
	}, nil
}
