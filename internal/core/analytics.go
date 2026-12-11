package core

import (
	"math/big"
	"sort"

	"github.com/Zker67/tessera/internal/jscompat"
)

// ---------- 24 个月深度统计（SV10） ----------
//
// 每个月 = 当月已确认付款（含自动记账，减退款）+ 当月从今天起按周期展开的预计自动扣费和手动续费计划支出
// （已付覆盖期去重）。过去的月份只有已付；本月都有；未来的月份只有预计和计划。分类、订阅、币种三种拆分都由这里算好，
// 客户端只渲染。换算按订阅分别进行，缺汇率的订阅不计入换算合计和占比（列入 missing_rates）。

// AnalyticsQuery 是统计查询条件。
type AnalyticsQuery struct {
	MonthsBack    any // 本月之前的月数，默认 12，1–24
	MonthsForward any // 含本月往后的月数，默认 12，1–24
	// DisplayCurrency 为 nil 时用设置里的展示币种；指向空串表示不换算
	DisplayCurrency *string
}

// AnalyticsCategory 是按分类的拆分。
type AnalyticsCategory struct {
	CategoryID *string          `json:"category_id"`
	Name       string           `json:"name"`
	Count      int              `json:"count"`
	Totals     []CurrencyTotal  `json:"totals"`
	Converted  *ConvertedAmount `json:"converted"`
	Percent    *float64         `json:"percent"`
}

// AnalyticsSubscription 是按订阅的拆分（花费排行）。
type AnalyticsSubscription struct {
	SubscriptionID string           `json:"subscription_id"`
	ServiceID      string           `json:"service_id"`
	Title          string           `json:"title"`
	CategoryID     *string          `json:"category_id"`
	CategoryName   *string          `json:"category_name"`
	Totals         []CurrencyTotal  `json:"totals"`
	Converted      *ConvertedAmount `json:"converted"`
	Percent        *float64         `json:"percent"`
	// Paid / Projected / Planned：这段时间里有已付部分 / 有预计自动扣费 / 有手动续费计划支出
	Paid      bool `json:"paid"`
	Projected bool `json:"projected"`
	Planned   bool `json:"planned"`
	ServiceVisual
}

// AnalyticsCurrency 是按原始币种的拆分。
type AnalyticsCurrency struct {
	Currency  string           `json:"currency"`
	Count     int              `json:"count"`
	Amount    string           `json:"amount"`
	Converted *ConvertedAmount `json:"converted"`
}

// AnalyticsBreakdown 是一段时间（一个月或未来一年）的花费及其拆分。
type AnalyticsBreakdown struct {
	From           string                  `json:"from"`
	To             string                  `json:"to"`
	Paid           MoneySummary            `json:"paid"`
	Projected      MoneySummary            `json:"projected"`
	Planned        MoneySummary            `json:"planned"`
	Total          MoneySummary            `json:"total"`
	ByCategory     []AnalyticsCategory     `json:"by_category"`
	BySubscription []AnalyticsSubscription `json:"by_subscription"`
	ByCurrency     []AnalyticsCurrency     `json:"by_currency"`
}

// AnalyticsMonth 是一个月。
type AnalyticsMonth struct {
	Month     string `json:"month"`
	IsCurrent bool   `json:"is_current"`
	IsFuture  bool   `json:"is_future"`
	AnalyticsBreakdown
}

// SpendingAnalytics 是 24 个月统计：逐月拆分、未来一年汇总，以及与首页同源的总览。
type SpendingAnalytics struct {
	Description     string             `json:"description"`
	DisplayCurrency *string            `json:"display_currency"`
	Today           string             `json:"today"`
	Months          []AnalyticsMonth   `json:"months"`
	NextYear        AnalyticsBreakdown `json:"next_year"`
	Overview        *SpendingOverview  `json:"overview"`
}

func monthsParam(v any, name string) (int, error) {
	if v == nil || jscompat.IsUndefined(v) {
		return 12, nil
	}
	f := jsToNumber(jscompat.Normalize(v))
	if f != float64(int(f)) || f < 1 || f > 24 {
		return 0, validation(name, "应为 1–24 的整数")
	}
	return int(f), nil
}

// GetSpendingAnalytics 计算 24 个月统计。
func GetSpendingAnalytics(c *Ctx, q AnalyticsQuery) (*SpendingAnalytics, error) {
	back, err := monthsParam(q.MonthsBack, "months_back")
	if err != nil {
		return nil, err
	}
	forward, err := monthsParam(q.MonthsForward, "months_forward")
	if err != nil {
		return nil, err
	}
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
	out := &SpendingAnalytics{
		Description: "每个月 = 当月已确认付款（含自动记账，减退款）+ 当月从今天起按周期展开的预计自动扣费和手动续费计划支出（已付覆盖期去重，planned 为计划支出部分）；未来一年 = 今天起到明年同一天的前一天。缺汇率的订阅不计入换算合计与占比",
		Today:       d.today.String(),
		Months:      []AnalyticsMonth{},
	}
	if target != "" {
		out.DisplayCurrency = &target
	}
	thisMonth := PlainDate{Year: d.today.Year, Month: d.today.Month, Day: 1}
	for i := -back; i < forward; i++ {
		start := AddCalendarMonths(thisMonth, i, "same_day")
		end := PlainDate{Year: start.Year, Month: start.Month, Day: DaysInMonth(start.Year, start.Month)}
		b, err := d.breakdown(start, end, target)
		if err != nil {
			return nil, err
		}
		out.Months = append(out.Months, AnalyticsMonth{
			Month: start.YearMonthString(), IsCurrent: i == 0, IsFuture: i > 0, AnalyticsBreakdown: *b,
		})
	}
	yearEnd := AddCalendarMonths(d.today, 12, "same_day").AddDays(-1)
	next, err := d.breakdown(d.today, yearEnd, target)
	if err != nil {
		return nil, err
	}
	out.NextYear = *next
	if out.Overview, err = d.buildOverview(target); err != nil {
		return nil, err
	}
	return out, nil
}

// breakdown 计算 [from, to] 的已付、预计扣费、计划支出和三种拆分。
func (d *spendingData) breakdown(from, to PlainDate, target string) (*AnalyticsBreakdown, error) {
	paid, err := d.paidIn(from, to)
	if err != nil {
		return nil, err
	}
	projected, planned := map[string]*currencySums{}, map[string]*currencySums{}
	if to.Compare(d.today) >= 0 {
		start := from
		if start.Compare(d.today) < 0 {
			start = d.today
		}
		proj, err := d.projectedIn(start, to)
		if err != nil {
			return nil, err
		}
		projected, planned = proj.scheduled, proj.planned
	}
	out := &AnalyticsBreakdown{
		From: from.String(), To: to.String(),
		ByCategory: []AnalyticsCategory{}, BySubscription: []AnalyticsSubscription{}, ByCurrency: []AnalyticsCurrency{},
	}
	if out.Paid, err = d.summarize(mergeSums(paid), target); err != nil {
		return nil, err
	}
	if out.Projected, err = d.summarize(mergeSums(projected), target); err != nil {
		return nil, err
	}
	if out.Planned, err = d.summarize(mergeSums(planned), target); err != nil {
		return nil, err
	}
	if out.Total, err = d.summarize(mergeSums(paid, projected, planned), target); err != nil {
		return nil, err
	}

	type catAgg struct {
		id     *string
		name   string
		count  int
		sums   currencySums
		units  *big.Int
		hasAll bool
	}
	type curAgg struct {
		count int
		sums  currencySums
	}
	cats := map[string]*catAgg{}
	curs := map[string]*curAgg{}
	var subs []AnalyticsSubscription
	var subUnits []*big.Int
	convertedTotal := new(big.Int)

	for i := range d.subs {
		s := &d.subs[i]
		p, hasPaid := paid[s.sub.ID]
		f, hasProj := projected[s.sub.ID]
		pl, hasPlan := planned[s.sub.ID]
		if !hasPaid && !hasProj && !hasPlan {
			continue
		}
		parts := map[string]*currencySums{}
		if hasPaid {
			parts["paid"] = p
		}
		if hasProj {
			parts["projected"] = f
		}
		if hasPlan {
			parts["planned"] = pl
		}
		sums := mergeSums(parts)
		var catID, catName *string
		if svc, ok := d.services[s.sub.ServiceID]; ok && truthy(svc.CategoryID) {
			if name, ok := d.categories[*svc.CategoryID]; ok {
				catID, catName = svc.CategoryID, &name
			}
		}
		item := AnalyticsSubscription{
			SubscriptionID: s.sub.ID, ServiceID: s.sub.ServiceID, Title: d.title(s),
			CategoryID: catID, CategoryName: catName, Totals: sums.totals(),
			Paid: hasPaid, Projected: hasProj, Planned: hasPlan, ServiceVisual: d.visuals[s.sub.ServiceID],
		}
		var units *big.Int
		if target != "" {
			conv, u, err := d.convertSums(sums, target)
			if err != nil {
				return nil, err
			}
			item.Converted, units = conv, u
			if u != nil {
				convertedTotal.Add(convertedTotal, u)
			}
		}
		subs = append(subs, item)
		subUnits = append(subUnits, units)

		catKey := "\x00"
		catLabel := "未分类"
		if catID != nil {
			catKey, catLabel = *catID, *catName
		}
		ca, ok := cats[catKey]
		if !ok {
			ca = &catAgg{id: catID, name: catLabel, units: new(big.Int), hasAll: true}
			cats[catKey] = ca
		}
		ca.count++
		for _, k := range sums.keys {
			ca.sums.add(currencyPtr(k), sums.sums[k])
			cu, ok := curs[k]
			if !ok {
				cu = &curAgg{}
				curs[k] = cu
			}
			cu.count++
			cu.sums.add(currencyPtr(k), sums.sums[k])
		}
		if units != nil {
			ca.units.Add(ca.units, units)
		} else {
			ca.hasAll = false
		}
	}

	percent := func(u *big.Int) *float64 {
		if u == nil || convertedTotal.Sign() <= 0 {
			return nil
		}
		p := percentOf(u, convertedTotal)
		return &p
	}
	digits := currencyDigits(target)
	asAmount := func(u *big.Int) *ConvertedAmount {
		s := FromUnits(RoundUnits(u, digits), digits)
		return &ConvertedAmount{Currency: target, Amount: &s}
	}

	// 订阅：按换算金额从大到小，相同金额按标题
	order := make([]int, len(subs))
	for i := range order {
		order[i] = i
	}
	sort.SliceStable(order, func(a, b int) bool {
		ua, ub := subUnits[order[a]], subUnits[order[b]]
		if c := cmpUnits(ua, ub); c != 0 {
			return c > 0
		}
		return jscompat.LocaleCompare(subs[order[a]].Title, subs[order[b]].Title) < 0
	})
	for _, i := range order {
		item := subs[i]
		item.Percent = percent(subUnits[i])
		out.BySubscription = append(out.BySubscription, item)
	}

	// 分类
	catKeys := make([]string, 0, len(cats))
	for k := range cats {
		catKeys = append(catKeys, k)
	}
	sort.SliceStable(catKeys, func(a, b int) bool {
		ca, cb := cats[catKeys[a]], cats[catKeys[b]]
		if c := cmpUnits(ca.units, cb.units); c != 0 {
			return c > 0
		}
		return jscompat.LocaleCompare(ca.name, cb.name) < 0
	})
	for _, k := range catKeys {
		ca := cats[k]
		item := AnalyticsCategory{CategoryID: ca.id, Name: ca.name, Count: ca.count, Totals: ca.sums.totals()}
		if target != "" {
			item.Converted = asAmount(ca.units)
			if !ca.hasAll {
				// 有订阅缺汇率：换算金额只是已换算部分
				item.Converted.Missing = true
			}
			item.Percent = percent(ca.units)
		}
		out.ByCategory = append(out.ByCategory, item)
	}

	// 币种
	curKeys := make([]string, 0, len(curs))
	for k := range curs {
		curKeys = append(curKeys, k)
	}
	curConv := map[string]*big.Int{}
	for _, k := range curKeys {
		if target == "" || k == UnknownCurrency {
			continue
		}
		u, _, ok, err := d.book.convertUnits(curs[k].sums.sums[k], k, target)
		if err != nil {
			return nil, err
		}
		if ok {
			curConv[k] = u
		}
	}
	sort.SliceStable(curKeys, func(a, b int) bool {
		if c := cmpUnits(curConv[curKeys[a]], curConv[curKeys[b]]); c != 0 {
			return c > 0
		}
		return curKeys[a] < curKeys[b]
	})
	for _, k := range curKeys {
		item := AnalyticsCurrency{Currency: k, Count: curs[k].count, Amount: FromUnits(curs[k].sums.sums[k], 2)}
		if target != "" {
			if u, ok := curConv[k]; ok {
				item.Converted = asAmount(u)
			} else {
				item.Converted = &ConvertedAmount{Currency: target, Missing: true}
			}
		}
		out.ByCurrency = append(out.ByCurrency, item)
	}
	return out, nil
}

func currencyPtr(k string) *string {
	if k == UnknownCurrency {
		return nil
	}
	return &k
}

// cmpUnits 比较两个可能为 nil 的金额；nil（无法换算）排在最后。
func cmpUnits(a, b *big.Int) int {
	switch {
	case a == nil && b == nil:
		return 0
	case a == nil:
		return -1
	case b == nil:
		return 1
	}
	return a.Cmp(b)
}
