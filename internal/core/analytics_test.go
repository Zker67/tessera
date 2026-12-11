package core

import (
	"testing"
)

// E4 24 个月统计与 E5 账单日历。数据均为虚构。
func TestAnalyticsAndCalendar(t *testing.T) {
	const start = "2027-02-10T02:00:00Z"
	seed := func(t *testing.T) (*testEnv, map[string]string) {
		env := setup(t, start)
		create(t, env.ctx, "exchange_rates", "base_currency", "USD", "quote_currency", "CNY", "rate", "7",
			"as_of", "2027-02-01", "source", "示例来源")
		cat := create(t, env.ctx, "categories", "name", "示例影音")
		a := createSubscription(t, env.ctx, createService(t, env.ctx, "name", "示例月付", "category_id", cat.ID).ID,
			"usage_status", "active", "renewal_mode", "auto", "billing_cycle", "monthly",
			"current_price_amount", "10", "current_price_currency", "CNY", "next_charge_at", "2027-02-15")
		create(t, env.ctx, "payments", "subscription_id", a.ID, "amount", "10", "currency", "CNY", "paid_at", "2027-01-15")
		b := createSubscription(t, env.ctx, createService(t, env.ctx, "name", "示例年付").ID,
			"usage_status", "active", "renewal_mode", "auto", "billing_cycle", "yearly",
			"current_price_amount", "100", "current_price_currency", "USD", "next_charge_at", "2027-06-01")
		return env, map[string]string{"a": a.ID, "b": b.ID, "cat": cat.ID}
	}

	t.Run("24 个月：月份连续、本月居中、已付 / 预计分开，分类与排行按换算金额稳定排序", func(t *testing.T) {
		env, ids := seed(t)
		r := must(GetSpendingAnalytics(env.ctx, AnalyticsQuery{}))(t)
		eq(t, len(r.Months), 24)
		eq(t, r.Months[0].Month, "2026-02")
		eq(t, r.Months[23].Month, "2028-01")
		cur := r.Months[12]
		eq(t, cur.Month, "2027-02")
		eq(t, cur.IsCurrent, true)
		eq(t, r.Months[13].IsFuture, true)
		for i := 1; i < len(r.Months); i++ {
			prev, _ := ParsePlainDate(r.Months[i-1].From)
			if AddCalendarMonths(prev, 1, "same_day").YearMonthString() != r.Months[i].Month {
				t.Fatalf("月份不连续：%s → %s", r.Months[i-1].Month, r.Months[i].Month)
			}
		}
		jan := r.Months[11]
		jsEqual(t, jan.Paid.Totals, []CurrencyTotal{{Currency: "CNY", Amount: "10.00"}})
		jsEqual(t, jan.Projected.Totals, []any{})
		jsEqual(t, cur.Projected.Totals, []CurrencyTotal{{Currency: "CNY", Amount: "10.00"}})

		jun := r.Months[16]
		eq(t, jun.Month, "2027-06")
		eq(t, deref(jun.Total.Converted.Amount), "710.00")
		eq(t, jun.BySubscription[0].SubscriptionID, ids["b"])
		eq(t, *jun.BySubscription[0].Percent, 98.6)
		eq(t, jun.BySubscription[0].Projected, true)
		eq(t, jun.ByCategory[0].Name, "未分类")
		eq(t, deref(jun.ByCategory[0].Converted.Amount), "700.00")
		eq(t, deref(jun.ByCategory[1].CategoryID), ids["cat"])
		eq(t, jun.ByCurrency[0].Currency, "USD")
		eq(t, jun.ByCurrency[0].Amount, "100.00")
		eq(t, jun.ByCurrency[1].Count, 1)

		eq(t, r.NextYear.To, "2028-02-09")
		eq(t, deref(r.NextYear.Total.Converted.Amount), "820.00")
		eq(t, deref(r.Overview.YearTotal.Converted.Amount), "820.00")

		r = must(GetSpendingAnalytics(env.ctx, AnalyticsQuery{MonthsBack: float64(2), MonthsForward: float64(3)}))(t)
		eq(t, len(r.Months), 5)
		_, err := GetSpendingAnalytics(env.ctx, AnalyticsQuery{MonthsBack: float64(0)})
		expectError(t, err, CodeValidationFailed)
	})

	t.Run("缺汇率的订阅不计入换算合计和占比", func(t *testing.T) {
		env, _ := seed(t)
		createSubscription(t, env.ctx, createService(t, env.ctx, "name", "示例欧元").ID,
			"usage_status", "active", "renewal_mode", "auto", "billing_cycle", "monthly",
			"current_price_amount", "3", "current_price_currency", "EUR", "next_charge_at", "2027-06-03")
		jun := must(GetSpendingAnalytics(env.ctx, AnalyticsQuery{}))(t).Months[16]
		isNil(t, jun.Total.Converted.Amount)
		eq(t, deref(jun.Total.Converted.PartialAmount), "710.00")
		jsEqual(t, jun.Total.Converted.MissingRates, []string{"EUR"})
		last := jun.BySubscription[len(jun.BySubscription)-1]
		eq(t, last.Converted.Missing, true)
		isNil(t, last.Percent)
	})

	t.Run("账单日历：已付、预计、扣费日已过未记付款、续费状态未知；合计 = 已付 + 待付", func(t *testing.T) {
		env, ids := seed(t)
		svc := createService(t, env.ctx, "name", "示例服务").ID
		createSubscription(t, env.ctx, svc, "usage_status", "active", "renewal_mode", "auto", "next_charge_at", "2027-02-05")
		d := createSubscription(t, env.ctx, svc, "usage_status", "active", "renewal_mode", "unknown",
			"current_price_amount", "5", "current_price_currency", "CNY", "next_charge_at", "2027-02-20", "end_at", "2027-02-25")
		paid := create(t, env.ctx, "payments", "subscription_id", d.ID, "amount", "30", "currency", "CNY", "paid_at", "2027-02-03")
		create(t, env.ctx, "payments", "subscription_id", d.ID, "kind", "refund", "amount", "5", "currency", "CNY",
			"paid_at", "2027-02-04", "refund_of_payment_id", paid.ID)

		cal := must(GetBillingCalendar(env.ctx, CalendarQuery{}))(t)
		eq(t, cal.Month, "2027-02")
		kinds := map[string]string{}
		for _, day := range cal.Days {
			for _, e := range day.Entries {
				kinds[day.Date+" "+e.Kind] = e.SubscriptionID
			}
		}
		eq(t, kinds["2027-02-03 payment"], d.ID)
		eq(t, kinds["2027-02-04 refund"], d.ID)
		eq(t, kinds["2027-02-15 scheduled"], ids["a"])
		if _, ok := kinds["2027-02-05 overdue"]; !ok {
			t.Fatalf("缺少 overdue：%v", kinds)
		}
		eq(t, kinds["2027-02-20 unconfirmed"], d.ID)
		eq(t, cal.BillCount, 4)
		jsEqual(t, cal.Summary.Paid.Totals, []CurrencyTotal{{Currency: "CNY", Amount: "25.00"}})
		jsEqual(t, cal.Summary.Remaining.Totals, []CurrencyTotal{{Currency: "CNY", Amount: "10.00"}})
		eq(t, deref(cal.Summary.Total.Converted.Amount), "35.00")
		if _, ok := kinds["2027-02-25 event"]; ok {
			t.Fatal("默认不含非扣费事件")
		}
		cal = must(GetBillingCalendar(env.ctx, CalendarQuery{IncludeNonBilling: true}))(t)
		found := false
		for _, day := range cal.Days {
			for _, e := range day.Entries {
				if day.Date == "2027-02-25" && e.Kind == "event" && deref(e.EventType) == "expiry" {
					found = true
				}
			}
		}
		eq(t, found, true)

		// 6 月：年付 + 月付两笔预计；1 月：只有已付
		cal = must(GetBillingCalendar(env.ctx, CalendarQuery{Month: "2027-06"}))(t)
		eq(t, cal.BillCount, 2)
		eq(t, deref(cal.Summary.Total.Converted.Amount), "710.00")
		cal = must(GetBillingCalendar(env.ctx, CalendarQuery{Month: "2027-01"}))(t)
		eq(t, cal.Days[0].Entries[0].Kind, "payment")
		eq(t, deref(cal.Days[0].Entries[0].Confirmation), "user_confirmed")

		// 提前付过的那一期不再显示为预计
		create(t, env.ctx, "payments", "subscription_id", ids["a"], "amount", "10", "currency", "CNY",
			"paid_at", "2027-02-10", "coverage_start", "2027-03-15", "coverage_end", "2027-04-14")
		cal = must(GetBillingCalendar(env.ctx, CalendarQuery{Month: "2027-03"}))(t)
		eq(t, cal.BillCount, 0)

		_, err := GetBillingCalendar(env.ctx, CalendarQuery{Month: "2027-13"})
		expectError(t, err, CodeValidationFailed)
	})
}
