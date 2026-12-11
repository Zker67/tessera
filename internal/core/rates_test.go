package core

import (
	"math/big"
	"testing"

	"github.com/Zker67/tessera/internal/jscompat"
)

// E1：自动汇率、交叉换算、周期锚点、预测展开与统一总览。数据均为虚构。
func TestRatesAndOverview(t *testing.T) {
	const start = "2027-02-10T02:00:00Z"
	rate := func(t *testing.T, env *testEnv, base, quote, value, asOf, source string) {
		t.Helper()
		create(t, env.ctx, "exchange_rates", "base_currency", base, "quote_currency", quote, "rate", value, "as_of", asOf, "source", source)
	}

	t.Run("SV3：same_day 月末锚点不漂移（1/31 → 2/28 → 3/31 → 4/30 → 5/31）", func(t *testing.T) {
		env := setup(t, start)
		sub := createSubscription(t, env.ctx, createService(t, env.ctx).ID,
			"usage_status", "active", "billing_cycle", "monthly", "cycle_anchor", "same_day",
			"start_at", "2027-01-31", "next_charge_at", "2027-02-28")
		preview := val(t, detailOf(t, env.ctx, sub.ID).CyclePreview)
		jsEqual(t, preview.Dates, []string{"2027-03-31", "2027-04-30", "2027-05-31"})

		// 预览函数（新建表单用）：同样以开始日期的日为锚点
		base, _ := ParsePlainDate("2027-02-28")
		first, _ := ParsePlainDate("2027-01-31")
		dates, ok := PreviewCycleDates("monthly", nil, "same_day", base, &first, 3)
		eq(t, ok, true)
		eq(t, dates[0].String(), "2027-03-31")
		// 用户把扣费日改到别的日子：以扣费日自己的日为准
		moved, _ := ParsePlainDate("2027-02-10")
		dates, _ = PreviewCycleDates("monthly", nil, "same_day", moved, &first, 1)
		eq(t, dates[0].String(), "2027-03-10")
	})

	t.Run("SV3：自动记账往后推进时保持锚点日", func(t *testing.T) {
		env := setup(t, "2027-01-30T02:00:00Z")
		sub := createSubscription(t, env.ctx, createService(t, env.ctx).ID,
			"usage_status", "active", "renewal_mode", "auto", "billing_cycle", "monthly", "cycle_anchor", "same_day",
			"current_price_amount", "10", "current_price_currency", "USD",
			"start_at", "2027-01-31", "next_charge_at", "2027-01-31")
		env.setNow("2027-03-01T02:00:00Z")
		mustOK(t, func() error { _, err := SyncAutoPayments(env.ctx); return err }())
		eq(t, deref(detailOf(t, env.ctx, sub.ID).Subscription.NextChargeAt), "2027-03-31")
	})

	t.Run("交叉换算：只有 USD→CNY、USD→JPY 时 JPY 经 USD 换成 CNY，返回两段汇率", func(t *testing.T) {
		env := setup(t, start)
		rate(t, env, "USD", "CNY", "7.25", "2027-02-01", "示例来源")
		rate(t, env, "USD", "JPY", "155", "2027-02-01", "示例来源")
		book := must(loadRateBook(env.ctx))(t)
		list := []CurrencyTotal{{Currency: "JPY", Amount: "960.00"}, {Currency: "CNY", Amount: "10.00"}}
		conv := val(t, must(convertWith(book, list, "CNY"))(t))
		// 960 × 7.25 ÷ 155 = 44.903… → 44.90，加 10 = 54.90
		eq(t, deref(conv.Amount), "54.90")
		eq(t, len(conv.RatesUsed), 2)
		jsEqual(t, []any{conv.RatesUsed[0].From, conv.RatesUsed[0].To, conv.RatesUsed[0].Inverse}, []any{"JPY", "USD", true})
		jsEqual(t, []any{conv.RatesUsed[1].From, conv.RatesUsed[1].To, conv.RatesUsed[1].Inverse}, []any{"USD", "CNY", false})

		// EUR 没有任何汇率：列入 missing_rates，不按 1:1 计入
		conv = val(t, must(convertWith(book, []CurrencyTotal{{Currency: "EUR", Amount: "5.00"}, {Currency: "CNY", Amount: "1.00"}}, "CNY"))(t))
		isNil(t, conv.Amount)
		eq(t, deref(conv.PartialAmount), "1.00")
		jsEqual(t, conv.MissingRates, []string{"EUR"})

		// 0 位小数币种：换算到 JPY 取整
		got, _, err := book.convertOne("10", strPtr("CNY"), "JPY")
		mustOK(t, err)
		eq(t, deref(got.Amount), "214") // 10 ÷ 7.25 × 155 = 213.79…
	})

	t.Run("同一天手工汇率优先于自动汇率；更新的日期优先", func(t *testing.T) {
		env := setup(t, start)
		rate(t, env, "USD", "CNY", "7.00", "2027-02-01", AutoRatesSource)
		rate(t, env, "USD", "CNY", "7.30", "2027-02-01", "手工")
		book := must(loadRateBook(env.ctx))(t)
		eq(t, book.best[rateKey{"USD", "CNY"}].Rate, "7.30")
		rate(t, env, "USD", "CNY", "7.10", "2027-02-05", AutoRatesSource)
		book = must(loadRateBook(env.ctx))(t)
		eq(t, book.best[rateKey{"USD", "CNY"}].Rate, "7.10")
	})

	t.Run("SV7：写入自动汇率只保留支持的币种、规范到 6 位小数、重复写入幂等，失败不动已有汇率", func(t *testing.T) {
		env := setup(t, start)
		f := FetchedRates{Base: "USD", AsOf: "2027-02-09", Source: AutoRatesSource, Rates: map[string]string{
			"USD": "1", "CNY": "7.123456789", "JPY": "1.55e2", "XAU": "0.0005", "EUR": "-1",
		}}
		res := must(UpsertFetchedRates(env.ctx, f))(t)
		eq(t, res.Updated, 2)
		book := must(loadRateBook(env.ctx))(t)
		eq(t, book.best[rateKey{"USD", "CNY"}].Rate, "7.123457")
		eq(t, book.best[rateKey{"USD", "JPY"}].Rate, "155")
		isNil(t, book.best[rateKey{"USD", "XAU"}])
		res = must(UpsertFetchedRates(env.ctx, f))(t)
		eq(t, res.Updated, 0)

		mustOK(t, RecordRatesSyncFailure(env.ctx, "示例失败"))
		status := must(GetRatesSyncStatus(env.ctx, true))(t)
		eq(t, deref(status.LastError), "示例失败")
		eq(t, deref(status.AsOf), "2027-02-09")
		eq(t, status.CurrencyCount, 2)
		eq(t, must(loadRateBook(env.ctx))(t).best[rateKey{"USD", "CNY"}].Rate, "7.123457")

		// 新的一天：就地更新，不新增行
		f.AsOf = "2027-02-10"
		f.Rates = map[string]string{"CNY": "7.2"}
		eq(t, must(UpsertFetchedRates(env.ctx, f))(t).Updated, 1)
		eq(t, must(GetRatesSyncStatus(env.ctx, true))(t).CurrencyCount, 2)
		isNil(t, must(GetRatesSyncStatus(env.ctx, true))(t).LastError)

		_, err := UpsertFetchedRates(env.ctx, FetchedRates{Base: "EUR", AsOf: "2027-02-10"})
		if err == nil {
			t.Fatal("基准币种不是 USD 时应报错")
		}
	})

	t.Run("展示币种：没设置过默认 CNY，显式设为 null 表示不换算", func(t *testing.T) {
		env := setup(t, start)
		eq(t, deref(must(GetSettings(env.ctx))(t).DisplayCurrency), "CNY")
		s := must(UpdateSettings(env.ctx, jscompat.Obj("display_currency", nil)))(t)
		isNil(t, s.DisplayCurrency)
		eq(t, must(GetSpendingSummary(env.ctx, SpendingQuery{}))(t).Actual.Converted == nil, true)
	})

	t.Run("SV4 + SV13：月付在一年窗口内展开 12 次；提前付过的那一期不重复计入", func(t *testing.T) {
		env := setup(t, start)
		sub := createSubscription(t, env.ctx, createService(t, env.ctx).ID,
			"usage_status", "active", "renewal_mode", "auto", "billing_cycle", "monthly",
			"current_price_amount", "10", "current_price_currency", "CNY", "next_charge_at", "2027-02-15")
		s := must(GetSpendingSummary(env.ctx, SpendingQuery{}))(t)
		eq(t, len(s.Forecast.Items), 12)
		eq(t, s.Forecast.Totals[0].Amount, "120.00")
		eq(t, s.Forecast.Items[11].NextChargeAt, "2028-01-15")
		// 提前付了 2 月这一期（覆盖 2/15–3/14）
		create(t, env.ctx, "payments", "subscription_id", sub.ID, "amount", "10", "currency", "CNY",
			"paid_at", "2027-02-10", "coverage_start", "2027-02-15", "coverage_end", "2027-03-14")
		s = must(GetSpendingSummary(env.ctx, SpendingQuery{}))(t)
		eq(t, len(s.Forecast.Items), 11)
		eq(t, s.Forecast.Items[0].NextChargeAt, "2027-03-15")
	})

	t.Run("统一总览：今年合计 = 已付 + 预计，月均 ÷12、周均 ×7÷天数；未来 7/30 天/一年；构成按换算金额排序", func(t *testing.T) {
		env := setup(t, start)
		rate(t, env, "USD", "CNY", "7", "2027-02-01", "示例来源")
		cheap := createSubscription(t, env.ctx, createService(t, env.ctx, "name", "示例便宜").ID,
			"usage_status", "active", "renewal_mode", "auto", "billing_cycle", "monthly",
			"current_price_amount", "10", "current_price_currency", "CNY", "next_charge_at", "2027-02-15")
		create(t, env.ctx, "payments", "subscription_id", cheap.ID, "amount", "10", "currency", "CNY", "paid_at", "2027-01-15")
		dear := createSubscription(t, env.ctx, createService(t, env.ctx, "name", "示例年付").ID,
			"usage_status", "active", "renewal_mode", "auto", "billing_cycle", "yearly",
			"current_price_amount", "100", "current_price_currency", "USD", "next_charge_at", "2027-06-01")
		o := val(t, must(GetSpendingSummary(env.ctx, SpendingQuery{}))(t).Overview)
		eq(t, o.Today, "2027-02-10")
		// 已付 10 CNY；预计 2/15–12/15 共 11 期 110 CNY + 年付 100 USD
		jsEqual(t, o.YearPaid.Totals, []CurrencyTotal{{Currency: "CNY", Amount: "10.00"}})
		jsEqual(t, o.YearTotal.Totals, []CurrencyTotal{{Currency: "CNY", Amount: "120.00"}, {Currency: "USD", Amount: "100.00"}})
		eq(t, deref(o.YearTotal.Converted.Amount), "820.00")
		eq(t, deref(o.MonthlyAverage.Converted.Amount), "68.33")
		eq(t, deref(o.WeeklyAverage.Converted.Amount), "15.73") // 820 × 7 ÷ 365
		eq(t, o.Upcoming[0].Key, "days_7")
		eq(t, o.Upcoming[0].Count, 1)
		eq(t, o.Upcoming[1].Count, 1)
		eq(t, deref(o.Upcoming[1].Converted.Amount), "10.00")
		eq(t, o.Upcoming[2].To, "2028-02-09")
		eq(t, o.Upcoming[2].Count, 13) // 月付 12 次 + 年付 1 次
		eq(t, o.Items[0].SubscriptionID, dear.ID)
		eq(t, deref(o.Items[0].Converted.Amount), "700.00")
		eq(t, *o.Items[0].Percent, 85.4)
		eq(t, deref(o.RatesAsOf), "2027-02-01")
	})

	t.Run("今年合计包含付款日在今天之后的提前付款，它覆盖的那一期不再重复预计", func(t *testing.T) {
		env := setup(t, start)
		sub := createSubscription(t, env.ctx, createService(t, env.ctx).ID,
			"usage_status", "active", "renewal_mode", "auto", "billing_cycle", "monthly",
			"current_price_amount", "10", "current_price_currency", "CNY", "next_charge_at", "2027-02-15")
		create(t, env.ctx, "payments", "subscription_id", sub.ID, "amount", "10", "currency", "CNY",
			"paid_at", "2027-03-01", "coverage_start", "2027-03-15", "coverage_end", "2027-04-14")
		o := val(t, must(GetSpendingSummary(env.ctx, SpendingQuery{}))(t).Overview)
		// 2/15–12/15 共 11 期：3/15 那一期由提前付款覆盖（已付 10），其余 10 期预计 100
		jsEqual(t, o.YearPaid.Totals, []CurrencyTotal{{Currency: "CNY", Amount: "10.00"}})
		jsEqual(t, o.YearProjected.Totals, []CurrencyTotal{{Currency: "CNY", Amount: "100.00"}})
		eq(t, deref(o.YearTotal.Converted.Amount), "110.00")
	})

	t.Run("0 位小数的展示币种：合计与月均、周均都取整", func(t *testing.T) {
		env := setup(t, start)
		rate(t, env, "USD", "JPY", "155", "2027-02-01", "示例来源")
		createSubscription(t, env.ctx, createService(t, env.ctx).ID,
			"usage_status", "active", "renewal_mode", "auto", "billing_cycle", "monthly",
			"current_price_amount", "10", "current_price_currency", "USD", "next_charge_at", "2027-02-15")
		jpy := "JPY"
		o := val(t, must(GetSpendingSummary(env.ctx, SpendingQuery{DisplayCurrency: &jpy}))(t).Overview)
		eq(t, deref(o.YearTotal.Converted.Amount), "17050.00")     // 110 USD × 155
		eq(t, deref(o.MonthlyAverage.Converted.Amount), "1421.00") // 17050 ÷ 12 = 1420.83
		eq(t, deref(o.WeeklyAverage.Converted.Amount), "327.00")   // 17050 × 7 ÷ 365 = 326.99
		jsEqual(t, o.MonthlyAverage.Totals, []CurrencyTotal{{Currency: "USD", Amount: "9.17"}})
	})

	t.Run("占比四舍五入远离 0，负数（纯退款）对称", func(t *testing.T) {
		eq(t, percentOf(big.NewInt(1235), big.NewInt(10000)), 12.4)
		eq(t, percentOf(big.NewInt(-1235), big.NewInt(10000)), -12.4)
		eq(t, percentOf(big.NewInt(1234), big.NewInt(10000)), 12.3)
	})

	t.Run("SV6：列表视图带展示币种换算价；缺汇率时 missing，不估算", func(t *testing.T) {
		env := setup(t, start)
		svc := createService(t, env.ctx)
		usd := createSubscription(t, env.ctx, svc.ID, "billing_cycle", "monthly",
			"current_price_amount", "20", "current_price_currency", "USD")
		eur := createSubscription(t, env.ctx, svc.ID, "current_price_amount", "5", "current_price_currency", "EUR")
		rate(t, env, "USD", "CNY", "7.1", "2027-02-01", "示例来源")
		page := must(ListSubscriptions(env.ctx, jscompat.Obj()))(t)
		byID := map[string]SubscriptionView{}
		for _, v := range page.Items {
			byID[v.ID] = v
		}
		cp := val(t, byID[usd.ID].ConvertedPrice)
		eq(t, cp.Currency, "CNY")
		eq(t, deref(cp.Price.Amount), "142.00")
		eq(t, deref(cp.Price.AsOf), "2027-02-01")
		eq(t, deref(cp.Monthly.Amount), "142.00")
		cp = val(t, byID[eur.ID].ConvertedPrice)
		isNil(t, cp.Price.Amount)
		eq(t, cp.Price.Missing, true)
	})
}
