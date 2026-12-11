package core

import (
	"testing"

	"github.com/Zker67/tessera/internal/jscompat"
)

// 对应 Node 版核心测试 money.test.ts「费用口径」（提交 bf6b048）。
func TestMoney(t *testing.T) {
	const start = "2027-02-10T02:00:00Z"
	pay := func(t *testing.T, env *testEnv, subscriptionID string, kv ...any) *WriteResult {
		t.Helper()
		data := merged(jscompat.Obj("subscription_id", subscriptionID, "currency", "CNY"), kv...)
		return must(CreateRecord(env.ctx, "payments", data, CreateOptions{}))(t)
	}
	summary := func(t *testing.T, env *testEnv, q SpendingQuery) *SpendingSummary {
		t.Helper()
		return must(GetSpendingSummary(env.ctx, q))(t)
	}

	t.Run("AC-010：权益包 1200 CNY 只算一次，月均 100；子服务额外支付 0 且不重复计入", func(t *testing.T) {
		env := setup(t, start)
		pass := createSubscription(t, env.ctx, createService(t, env.ctx, "name", "示例权益包").ID,
			"usage_status", "active", "source_type", "self_purchase", "start_at", "2027-01-01", "end_at", "2027-12-31")
		pay(t, env, pass.ID, "amount", "1200", "paid_at", "2027-01-01", "coverage_start", "2027-01-01", "coverage_end", "2027-12-31")
		var children []*WriteResult
		for _, i := range []int{1, 2, 3} {
			children = append(children, createSubscription(t, env.ctx, createService(t, env.ctx, "name", "子服务 "+itoa(i)).ID,
				"usage_status", "active", "source_type", "bundle_pass", "source_name", "示例权益包",
				"parent_subscription_id", pass.ID, "parent_dependency", "independent"))
		}
		s := summary(t, env, SpendingQuery{})
		jsEqual(t, s.Actual.Totals, []CurrencyTotal{{Currency: "CNY", Amount: "1200.00"}})
		jsEqual(t, s.MonthlyEquivalent.Totals, []CurrencyTotal{{Currency: "CNY", Amount: "100.00"}})
		child := detailOf(t, env.ctx, children[0].ID).Subscription
		eq(t, deref(child.MonthlyEquivalent.Amount), "0.00")
		eq(t, child.MonthlyEquivalent.Basis, "included_in_parent")
		eq(t, val(t, child.Parent).ID, pass.ID)
	})

	t.Run("AC-012：1 月实付 1200，月均 100；预测单独显示，到期也不会变成已付款", func(t *testing.T) {
		env := setup(t, start)
		sub := createSubscription(t, env.ctx, createService(t, env.ctx).ID,
			"usage_status", "active", "renewal_mode", "auto", "start_at", "2027-01-01", "end_at", "2027-12-31",
			"next_charge_at", "2028-01-01", "renewal_price_amount", "1200", "renewal_price_currency", "CNY")
		pay(t, env, sub.ID, "amount", "1200", "paid_at", "2027-01-05", "coverage_start", "2027-01-01", "coverage_end", "2027-12-31")
		s := summary(t, env, SpendingQuery{})
		jsEqual(t, s.Actual.ByMonth, []MonthTotals{{Month: "2027-01", Totals: []CurrencyTotal{{Currency: "CNY", Amount: "1200.00"}}}})
		eq(t, s.MonthlyEquivalent.Totals[0].Amount, "100.00")
		jsEqual(t, s.Forecast.Totals, []CurrencyTotal{{Currency: "CNY", Amount: "1200.00"}})
		// 时间来到预测扣费日之后：实际支出不变
		env.setNow("2028-01-03T00:00:00Z")
		s = summary(t, env, SpendingQuery{})
		jsEqual(t, s.Actual.Totals, []CurrencyTotal{{Currency: "CNY", Amount: "1200.00"}})
	})

	t.Run("AC-013：首期 600、下期 1200、退款 100；改当前价格不改写历史", func(t *testing.T) {
		env := setup(t, start)
		sub := createSubscription(t, env.ctx, createService(t, env.ctx).ID,
			"usage_status", "active", "renewal_mode", "auto", "next_charge_at", "2027-06-01",
			"current_price_amount", "600", "current_price_currency", "CNY",
			"renewal_price_amount", "1200", "renewal_price_currency", "CNY",
			"billing_cycle", "custom", "billing_cycle_months", 6)
		first := pay(t, env, sub.ID, "amount", "600", "paid_at", "2027-01-01")
		pay(t, env, sub.ID, "kind", "refund", "amount", "100", "paid_at", "2027-01-20", "refund_of_payment_id", first.ID)
		update(t, env.ctx, "subscriptions", sub.ID, 1, "current_price_amount", "800")
		s := summary(t, env, SpendingQuery{})
		jsEqual(t, s.Actual.Totals, []CurrencyTotal{{Currency: "CNY", Amount: "500.00"}})
		// 6 个月一期：365 天窗口内展开为 6 月 1 日和 12 月 1 日两次（SV4），第二次标为按周期推算
		eq(t, len(s.Forecast.Items), 2)
		eq(t, s.Forecast.Items[0].Amount, "1200.00")
		eq(t, s.Forecast.Items[0].Basis, "renewal_price")
		eq(t, s.Forecast.Items[0].Projected, false)
		eq(t, s.Forecast.Items[1].NextChargeAt, "2027-12-01")
		eq(t, s.Forecast.Items[1].Projected, true)
	})

	t.Run("AC-014：无汇率时按币种分别汇总；设置汇率后换算保留原币和汇率依据", func(t *testing.T) {
		env := setup(t, start)
		sub := createSubscription(t, env.ctx, createService(t, env.ctx).ID)
		pay(t, env, sub.ID, "amount", "20", "currency", "USD", "paid_at", "2027-01-02")
		pay(t, env, sub.ID, "amount", "100", "currency", "CNY", "paid_at", "2027-01-03")
		cny := "CNY"
		s := summary(t, env, SpendingQuery{DisplayCurrency: &cny})
		jsEqual(t, s.Actual.Totals, []CurrencyTotal{{Currency: "CNY", Amount: "100.00"}, {Currency: "USD", Amount: "20.00"}})
		converted := val(t, s.Actual.Converted)
		isNil(t, converted.Amount)
		jsEqual(t, converted.MissingRates, []string{"USD"})
		create(t, env.ctx, "exchange_rates", "base_currency", "USD", "quote_currency", "CNY", "rate", "7.1",
			"as_of", "2027-01-01", "source", "示例来源")
		s = summary(t, env, SpendingQuery{DisplayCurrency: &cny})
		converted = val(t, s.Actual.Converted)
		eq(t, deref(converted.Amount), "242.00")
		eq(t, converted.Currency, "CNY")
		eq(t, len(converted.RatesUsed), 1)
		r := converted.RatesUsed[0]
		jsEqual(t, []string{r.From, r.Rate, r.AsOf, r.Source}, []string{"USD", "7.10", "2027-01-01", "示例来源"})
		eq(t, len(s.Actual.Totals), 2)
	})

	t.Run("AC-015：续费价格未知和续费状态未知列为待确认，不按 0 处理", func(t *testing.T) {
		env := setup(t, start)
		svc := createService(t, env.ctx)
		createSubscription(t, env.ctx, svc.ID, "usage_status", "active", "renewal_mode", "auto", "next_charge_at", "2027-03-01")
		createSubscription(t, env.ctx, svc.ID, "usage_status", "active", "renewal_mode", "unknown", "next_charge_at", "2027-04-01")
		s := summary(t, env, SpendingQuery{})
		jsEqual(t, s.Forecast.Totals, []any{})
		var reasons []string
		for _, p := range s.Forecast.Pending {
			reasons = append(reasons, p.Reason)
		}
		jsEqual(t, reasons, []string{"自动续费，但续费价格未知", "续费方式未知，日期已知"})
	})

	t.Run("待核对和没有日期的付款不计入实际支出，单独列出", func(t *testing.T) {
		env := setup(t, start)
		sub := createSubscription(t, env.ctx, createService(t, env.ctx).ID)
		pay(t, env, sub.ID, "amount", "50")
		pay(t, env, sub.ID, "amount", "30", "paid_at", "2027-01-01", "confirmation", "pending")
		s := summary(t, env, SpendingQuery{})
		jsEqual(t, s.Actual.Totals, []any{})
		eq(t, len(s.Actual.UndatedPayments), 1)
		eq(t, len(s.Actual.PendingPayments), 1)
	})

	t.Run("金额用十进制计算，不产生浮点误差；空币种不默认为 USD 或 CNY", func(t *testing.T) {
		env := setup(t, start)
		sub := createSubscription(t, env.ctx, createService(t, env.ctx).ID)
		pay(t, env, sub.ID, "amount", "0.1", "paid_at", "2027-01-01")
		pay(t, env, sub.ID, "amount", "0.2", "paid_at", "2027-01-02")
		create(t, env.ctx, "payments", "subscription_id", sub.ID, "amount", "5", "paid_at", "2027-01-03")
		s := summary(t, env, SpendingQuery{})
		jsEqual(t, s.Actual.Totals, []CurrencyTotal{{Currency: "(未知币种)", Amount: "5.00"}, {Currency: "CNY", Amount: "0.30"}})
	})
}
