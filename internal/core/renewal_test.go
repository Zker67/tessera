package core

import (
	"strings"
	"testing"

	"github.com/Zker67/tessera/internal/jscompat"
)

// SV12 手动续费：每期自己付款、打算继续用的订阅，下一期起按周期计入计划支出，与预计自动扣费分开；
// 不自动记账，付款日提醒为 manual_renewal。数据均为虚构。
func TestManualRenewal(t *testing.T) {
	const start = "2027-02-10T02:00:00Z" // Asia/Shanghai 2027-02-10
	seed := func(t *testing.T) (*testEnv, string, string) {
		env := setup(t, start)
		auto := createSubscription(t, env.ctx, createService(t, env.ctx, "name", "示例自动扣费").ID,
			"usage_status", "active", "renewal_mode", "auto", "billing_cycle", "monthly",
			"current_price_amount", "10", "current_price_currency", "CNY", "next_charge_at", "2027-02-15",
			"cancel_deadline", "2027-02-14")
		manual := createSubscription(t, env.ctx, createService(t, env.ctx, "name", "示例手动续费").ID,
			"usage_status", "active", "renewal_mode", "manual", "billing_cycle", "monthly",
			"current_price_amount", "20", "current_price_currency", "CNY", "next_charge_at", "2027-02-20",
			"cancel_deadline", "2027-02-18")
		return env, auto.ID, manual.ID
	}

	t.Run("费用摘要：手动续费按周期展开进 planned，不混进预计自动扣费", func(t *testing.T) {
		env, autoID, manualID := seed(t)
		s := must(GetSpendingSummary(env.ctx, SpendingQuery{}))(t)
		eq(t, len(s.Forecast.Items), 12)
		for _, it := range s.Forecast.Items {
			eq(t, it.SubscriptionID, autoID)
		}
		eq(t, len(s.Planned.Items), 12)
		for _, it := range s.Planned.Items {
			eq(t, it.SubscriptionID, manualID)
		}
		eq(t, s.Planned.Items[0].NextChargeAt, "2027-02-20")
		eq(t, s.Planned.Items[1].NextChargeAt, "2027-03-20")
		eq(t, s.Planned.Items[1].Projected, true)
		jsEqual(t, s.Forecast.Totals, []CurrencyTotal{{Currency: "CNY", Amount: "120.00"}})
		jsEqual(t, s.Planned.Totals, []CurrencyTotal{{Currency: "CNY", Amount: "240.00"}})
		if !strings.Contains(s.Planned.Description, "手动续费") {
			t.Fatal(s.Planned.Description)
		}
	})

	t.Run("统一总览：今年合计 = 已付 + 预计扣费 + 计划支出，未来窗口分开计数", func(t *testing.T) {
		env, _, _ := seed(t)
		o := must(GetSpendingSummary(env.ctx, SpendingQuery{}))(t).Overview
		jsEqual(t, o.YearProjected.Totals, []CurrencyTotal{{Currency: "CNY", Amount: "110.00"}})
		jsEqual(t, o.YearPlanned.Totals, []CurrencyTotal{{Currency: "CNY", Amount: "220.00"}})
		jsEqual(t, o.YearTotal.Totals, []CurrencyTotal{{Currency: "CNY", Amount: "330.00"}})
		var w30 *UpcomingWindow
		for i := range o.Upcoming {
			if o.Upcoming[i].Key == "days_30" {
				w30 = &o.Upcoming[i]
			}
		}
		eq(t, w30.Count, 2)
		eq(t, w30.ScheduledCount, 1)
		eq(t, w30.PlannedCount, 1)
		jsEqual(t, w30.Totals, []CurrencyTotal{{Currency: "CNY", Amount: "30.00"}})
		jsEqual(t, w30.Scheduled.Totals, []CurrencyTotal{{Currency: "CNY", Amount: "10.00"}})
		jsEqual(t, w30.Planned.Totals, []CurrencyTotal{{Currency: "CNY", Amount: "20.00"}})
	})

	t.Run("24 个月统计：未来月份的计划支出单独给出，排行标出计划部分", func(t *testing.T) {
		env, autoID, manualID := seed(t)
		r := must(GetSpendingAnalytics(env.ctx, AnalyticsQuery{}))(t)
		var march *AnalyticsMonth
		for i := range r.Months {
			if r.Months[i].Month == "2027-03" {
				march = &r.Months[i]
			}
		}
		jsEqual(t, march.Projected.Totals, []CurrencyTotal{{Currency: "CNY", Amount: "10.00"}})
		jsEqual(t, march.Planned.Totals, []CurrencyTotal{{Currency: "CNY", Amount: "20.00"}})
		jsEqual(t, march.Total.Totals, []CurrencyTotal{{Currency: "CNY", Amount: "30.00"}})
		flags := map[string][2]bool{}
		for _, s := range march.BySubscription {
			flags[s.SubscriptionID] = [2]bool{s.Projected, s.Planned}
		}
		eq(t, flags[autoID], [2]bool{true, false})
		eq(t, flags[manualID], [2]bool{false, true})
		jsEqual(t, r.NextYear.Planned.Totals, []CurrencyTotal{{Currency: "CNY", Amount: "240.00"}})
	})

	t.Run("不自动记账：付款日过了仍停在原日期，日历记为 overdue，计入待付里的计划支出", func(t *testing.T) {
		env, autoID, manualID := seed(t)
		env.setNow("2027-02-25T02:00:00Z")
		must(SyncAutoPayments(env.ctx))(t)
		manual := detailOf(t, env.ctx, manualID)
		eq(t, len(manual.Payments), 0)
		eq(t, deref(manual.Subscription.NextChargeAt), "2027-02-20")
		eq(t, manual.Subscription.RenewalMode, "manual")
		eq(t, len(detailOf(t, env.ctx, autoID).Payments), 1)

		cal := must(GetBillingCalendar(env.ctx, CalendarQuery{}))(t)
		kinds := map[string]CalendarEntry{}
		for _, day := range cal.Days {
			for _, e := range day.Entries {
				kinds[day.Date+" "+e.Kind] = e
			}
		}
		overdue, ok := kinds["2027-02-20 overdue"]
		if !ok {
			t.Fatalf("缺少手动续费的 overdue：%v", kinds)
		}
		eq(t, overdue.SubscriptionID, manualID)
		eq(t, overdue.RenewalMode, "manual")
		eq(t, overdue.AutoCharge, false)
		jsEqual(t, cal.Summary.Remaining.Totals, []CurrencyTotal{{Currency: "CNY", Amount: "20.00"}})
		jsEqual(t, cal.Summary.Planned.Totals, []CurrencyTotal{{Currency: "CNY", Amount: "20.00"}})

		// 3 月：自动续费是 scheduled，手动续费是 planned
		cal = must(GetBillingCalendar(env.ctx, CalendarQuery{Month: "2027-03"}))(t)
		got := map[string]string{}
		for _, day := range cal.Days {
			for _, e := range day.Entries {
				got[day.Date] = e.Kind + " " + e.SubscriptionID
			}
		}
		eq(t, got["2027-03-15"], "scheduled "+autoID)
		eq(t, got["2027-03-20"], "planned "+manualID)
		jsEqual(t, cal.Summary.Remaining.Totals, []CurrencyTotal{{Currency: "CNY", Amount: "30.00"}})
		jsEqual(t, cal.Summary.Planned.Totals, []CurrencyTotal{{Currency: "CNY", Amount: "20.00"}})

		// 确认付款（覆盖这一期）后不再是 overdue
		create(t, env.ctx, "payments", "subscription_id", manualID, "amount", "20", "currency", "CNY",
			"paid_at", "2027-02-25", "coverage_start", "2027-02-20", "coverage_end", "2027-03-19")
		cal = must(GetBillingCalendar(env.ctx, CalendarQuery{}))(t)
		for _, day := range cal.Days {
			for _, e := range day.Entries {
				if e.Kind == "overdue" {
					t.Fatalf("付过的一期不应再是 overdue：%v", e)
				}
			}
		}
		jsEqual(t, cal.Summary.Planned.Totals, []CurrencyTotal{})
	})

	t.Run("提醒：手动续费在付款日提醒 manual_renewal，没有预计扣费和取消截止；不再续费只保留到期", func(t *testing.T) {
		env, autoID, manualID := seed(t)
		none := createSubscription(t, env.ctx, createService(t, env.ctx, "name", "示例不再续费").ID,
			"usage_status", "active", "renewal_mode", "none", "billing_cycle", "monthly",
			"current_price_amount", "5", "current_price_currency", "CNY", "next_charge_at", "2027-03-01", "end_at", "2027-03-01")
		got := map[string][]string{}
		for _, e := range must(CollectEvents(env.ctx))(t) {
			got[e.SubscriptionID] = append(got[e.SubscriptionID], e.EventType+"@"+e.EventAt)
		}
		jsEqual(t, got[autoID], []string{"charge@2027-02-15", "cancel_deadline@2027-02-14"})
		jsEqual(t, got[manualID], []string{"manual_renewal@2027-02-20"})
		jsEqual(t, got[none.ID], []string{"expiry@2027-03-01"})
		eq(t, EventLabels["manual_renewal"], "手动续费")
		jsEqual(t, pendingEventTypes(t, env.ctx, manualID), []string{"manual_renewal"})
	})

	t.Run("默认提醒：新库带「手动续费」规则；已经初始化过的库补写一次，删掉后不再加回", func(t *testing.T) {
		env := setup(t, start)
		count := func() int {
			rows := must(queryRows[ReminderRule](env.ctx, tblReminderRules,
				`WHERE "reminder_rules"."event_type" = ? AND "reminder_rules"."subscription_id" IS NULL`, "manual_renewal"))(t)
			return len(rows)
		}
		eq(t, count(), 1)
		_, err := env.ctx.exec(`DELETE FROM "reminder_rules" WHERE "event_type" = ?`, "manual_renewal")
		mustOK(t, err)
		_, err = env.ctx.exec(`DELETE FROM "settings" WHERE "key" = ?`, "reminder_default_manual_renewal_seeded")
		mustOK(t, err)
		mustOK(t, EnsureDefaultReminderRules(env.ctx))
		eq(t, count(), 1)
		_, err = env.ctx.exec(`DELETE FROM "reminder_rules" WHERE "event_type" = ?`, "manual_renewal")
		mustOK(t, err)
		mustOK(t, EnsureDefaultReminderRules(env.ctx))
		eq(t, count(), 0)
	})

	t.Run("价格或日期未知：待核对提示写明手动续费，待确认列在 planned.pending，不按 0", func(t *testing.T) {
		env := setup(t, start)
		svc := createService(t, env.ctx, "name", "示例服务").ID
		noPrice := createSubscription(t, env.ctx, svc, "usage_status", "active", "renewal_mode", "manual",
			"billing_cycle", "monthly", "next_charge_at", "2027-03-01")
		noDate := createSubscription(t, env.ctx, svc, "usage_status", "active", "renewal_mode", "manual",
			"current_price_amount", "8", "current_price_currency", "CNY")
		messages := func(id string) map[string]string {
			out := map[string]string{}
			for _, a := range detailOf(t, env.ctx, id).Subscription.Attention {
				out[a.Code] = a.Message
			}
			return out
		}
		eq(t, messages(noPrice.ID)["renewal_price_unknown"], "手动续费，但续费价格未知")
		eq(t, messages(noDate.ID)["next_charge_unknown"], "手动续费，但下一次扣费日期未知")
		s := must(GetSpendingSummary(env.ctx, SpendingQuery{}))(t)
		eq(t, len(s.Forecast.Pending), 0)
		reasons := map[string]string{}
		for _, p := range s.Planned.Pending {
			reasons[p.SubscriptionID] = p.Reason
		}
		eq(t, reasons[noPrice.ID], "手动续费，但续费价格未知")
		eq(t, reasons[noDate.ID], "手动续费，但下一次扣费日期未知")
		jsEqual(t, s.Planned.Totals, []CurrencyTotal{})
	})

	t.Run("改为手动续费：只改本系统记录并说明后果；列表可按续费方式筛选", func(t *testing.T) {
		env, autoID, manualID := seed(t)
		res := must(SetRenewalStatus(env.ctx, autoID, jscompat.Obj("renewal_mode", "manual", "version", 1)))(t)
		eq(t, *res.VendorActionPerformed, false)
		if !strings.Contains(deref(res.Note), "计划支出") {
			t.Fatal(deref(res.Note))
		}
		page := must(ListSubscriptions(env.ctx, jscompat.Obj("renewal_mode", "manual")))(t)
		eq(t, page.Total, 2)
		ids := map[string]bool{}
		for _, v := range page.Items {
			ids[v.ID] = true
		}
		eq(t, ids[autoID] && ids[manualID], true)
		eq(t, must(ListSubscriptions(env.ctx, jscompat.Obj("renewal_mode", "auto")))(t).Total, 0)
		s := must(GetSpendingSummary(env.ctx, SpendingQuery{}))(t)
		eq(t, len(s.Forecast.Items), 0)
		eq(t, len(s.Planned.Items), 24)

		_, err := SetRenewalStatus(env.ctx, manualID, jscompat.Obj("renewal_mode", "on", "version", 1))
		expectError(t, err, CodeValidationFailed)
	})
}
