package core

import (
	"testing"

	"github.com/Zker67/tessera/internal/jscompat"
)

// 自动记账（autopay.go）：真实 SQLite 文件、可控时钟。时区 Asia/Shanghai。
func TestAutoPayments(t *testing.T) {
	// autoRows 按 coverage_start 排序列出自动记账：[日期, 金额, 币种, 覆盖结束]
	autoRows := func(t *testing.T, c *Ctx, subID string) [][]string {
		t.Helper()
		rows := must(queryRows[Payment](c, tblPayments,
			`WHERE ("payments"."subscription_id" = ? AND "payments"."confirmation" = ?) ORDER BY "payments"."coverage_start"`,
			subID, ConfirmationAuto))(t)
		out := [][]string{}
		for _, p := range rows {
			out = append(out, []string{deref(p.PaidAt), p.Amount, deref(p.Currency), deref(p.CoverageEnd)})
		}
		return out
	}
	autoDates := func(t *testing.T, c *Ctx, subID string) []string {
		t.Helper()
		out := []string{}
		for _, r := range autoRows(t, c, subID) {
			out = append(out, r[0])
		}
		return out
	}
	firstAuto := func(t *testing.T, c *Ctx, subID string) Payment {
		t.Helper()
		p := must(queryFirst[Payment](c, tblPayments,
			`WHERE ("payments"."subscription_id" = ? AND "payments"."confirmation" = ?) ORDER BY "payments"."coverage_start"`,
			subID, ConfirmationAuto))(t)
		return val(t, p)
	}
	monthly := func(kv ...any) []any {
		base := []any{"usage_status", "active", "billing_cycle", "monthly", "cycle_anchor", "same_day",
			"current_price_amount", "20", "current_price_currency", "USD"}
		return append(base, kv...)
	}

	t.Run("往回补：从开始日期补到下次扣费日之前，按当前价格，计入实付", func(t *testing.T) {
		env := setup(t, "2027-01-15T02:00:00Z")
		sub := createSubscription(t, env.ctx, createService(t, env.ctx).ID,
			monthly("start_at", "2026-10-05", "next_charge_at", "2027-02-05", "renewal_mode", "auto")...)
		jsEqual(t, autoRows(t, env.ctx, sub.ID), [][]string{
			{"2026-10-05", "20.00", "USD", "2026-11-04"},
			{"2026-11-05", "20.00", "USD", "2026-12-04"},
			{"2026-12-05", "20.00", "USD", "2027-01-04"},
			{"2027-01-05", "20.00", "USD", "2027-02-04"},
		})
		s := must(GetSpendingSummary(env.ctx, SpendingQuery{}))(t)
		jsEqual(t, s.Actual.Totals, []CurrencyTotal{{Currency: "USD", Amount: "80.00"}})
		eq(t, len(s.Actual.ByMonth), 4)
		// 写入结果的版本可以直接用于下一次修改
		update(t, env.ctx, "subscriptions", sub.ID, int(*sub.Version), "notes", "备注")
	})

	t.Run("没有开始日期不补历史；扣费日一过自动记一笔并推进下次扣费日，按续费价格", func(t *testing.T) {
		env := setup(t, "2027-01-15T02:00:00Z")
		sub := createSubscription(t, env.ctx, createService(t, env.ctx).ID,
			monthly("next_charge_at", "2027-01-31", "renewal_mode", "auto",
				"renewal_price_amount", "25", "renewal_price_currency", "USD")...)
		jsEqual(t, autoDates(t, env.ctx, sub.ID), []string{})
		view := detailOf(t, env.ctx, sub.ID).Subscription
		eq(t, view.AutoCharge, true)

		// 错过三期（1/31、2/28、3/31）：每期一笔，按 1/31 推算不漂移
		env.setNow("2027-04-02T02:00:00Z")
		r := must(SyncAutoPayments(env.ctx))(t)
		jsEqual(t, []int{r.Created, r.Advanced}, []int{3, 1})
		jsEqual(t, autoRows(t, env.ctx, sub.ID), [][]string{
			{"2027-01-31", "25.00", "USD", "2027-02-27"},
			{"2027-02-28", "25.00", "USD", "2027-03-30"},
			{"2027-03-31", "25.00", "USD", "2027-04-29"},
		})
		rec := must(GetRecord(env.ctx, "subscriptions", sub.ID))(t)
		eq(t, rec.Value("next_charge_at"), any("2027-04-30"))
		eq(t, rowVersion(rec), int64(2))
		// 操作历史记为系统
		history := detailOf(t, env.ctx, sub.ID).History
		eq(t, history[0].Action, "auto_payments")
		eq(t, history[0].Actor, System.Label)
		// 再同步一次没有变化
		r = must(SyncAutoPayments(env.ctx))(t)
		eq(t, r.changed(), false)
	})

	t.Run("新建时下次扣费日已过：立即记账，返回推进后的版本", func(t *testing.T) {
		env := setup(t, "2027-01-15T02:00:00Z")
		sub := createSubscription(t, env.ctx, createService(t, env.ctx).ID,
			monthly("next_charge_at", "2027-01-10", "renewal_mode", "auto")...)
		jsEqual(t, autoDates(t, env.ctx, sub.ID), []string{"2027-01-10"})
		eq(t, recField(sub, "next_charge_at"), any("2027-02-10"))
		eq(t, *sub.Version, int64(2))
		update(t, env.ctx, "subscriptions", sub.ID, 2, "notes", "备注")
	})

	t.Run("自动续费不是 on 时不往后记，但照样补历史", func(t *testing.T) {
		env := setup(t, "2027-01-15T02:00:00Z")
		sub := createSubscription(t, env.ctx, createService(t, env.ctx).ID,
			monthly("start_at", "2026-12-01", "next_charge_at", "2027-01-01", "renewal_mode", "unknown")...)
		jsEqual(t, autoDates(t, env.ctx, sub.ID), []string{"2026-12-01"})
		eq(t, recField(sub, "next_charge_at"), any("2027-01-01"))
		eq(t, detailOf(t, env.ctx, sub.ID).Subscription.AutoCharge, false)
	})

	t.Run("不自动记账：赠送、权益包、没有周期、没有价格", func(t *testing.T) {
		env := setup(t, "2027-01-15T02:00:00Z")
		svc := createService(t, env.ctx).ID
		gift := createSubscription(t, env.ctx, svc, monthly("source_type", "gift", "start_at", "2026-06-01")...)
		noCycle := createSubscription(t, env.ctx, svc, "usage_status", "active", "start_at", "2026-06-01",
			"current_price_amount", "20", "current_price_currency", "USD")
		noPrice := createSubscription(t, env.ctx, svc, "usage_status", "active", "start_at", "2026-06-01", "billing_cycle", "monthly")
		noCurrency := createSubscription(t, env.ctx, svc, "usage_status", "active", "start_at", "2026-06-01",
			"billing_cycle", "monthly", "current_price_amount", "20")
		for _, s := range []*WriteResult{gift, noCycle, noPrice, noCurrency} {
			jsEqual(t, autoDates(t, env.ctx, s.ID), []string{})
		}
	})

	t.Run("已有付款的那一期跳过；后来补了手动记录，自动记录让位", func(t *testing.T) {
		env := setup(t, "2027-01-15T02:00:00Z")
		sub := createSubscription(t, env.ctx, createService(t, env.ctx).ID,
			monthly("start_at", "2026-11-01", "next_charge_at", "2027-02-01")...)
		jsEqual(t, autoDates(t, env.ctx, sub.ID), []string{"2026-11-01", "2026-12-01", "2027-01-01"})
		// 12 月手动记了一笔（只有付款日期）
		create(t, env.ctx, "payments", "subscription_id", sub.ID, "amount", "18", "currency", "USD", "paid_at", "2026-12-03")
		jsEqual(t, autoDates(t, env.ctx, sub.ID), []string{"2026-11-01", "2027-01-01"})
		// 一笔年付覆盖了全部：自动记录都让位
		create(t, env.ctx, "payments", "subscription_id", sub.ID, "amount", "200", "currency", "USD",
			"paid_at", "2026-11-01", "coverage_start", "2026-11-01", "coverage_end", "2027-10-31")
		jsEqual(t, autoDates(t, env.ctx, sub.ID), []string{})
		s := must(GetSpendingSummary(env.ctx, SpendingQuery{}))(t)
		jsEqual(t, s.Actual.Totals, []CurrencyTotal{{Currency: "USD", Amount: "218.00"}})
	})

	t.Run("手动月付和周期错开几天：只算重叠最多的那一期，相邻一期不重复补", func(t *testing.T) {
		env := setup(t, "2027-01-15T02:00:00Z")
		sub := createSubscription(t, env.ctx, createService(t, env.ctx).ID,
			monthly("start_at", "2026-10-18", "next_charge_at", "2027-01-18")...)
		jsEqual(t, autoDates(t, env.ctx, sub.ID), []string{"2026-10-18", "2026-11-18", "2026-12-18"})
		// 手动记了 11-15 付款、覆盖 11-15 至 12-14：和 11-18 那一期重叠 27 天，和 10-18 那一期只重叠 3 天
		create(t, env.ctx, "payments", "subscription_id", sub.ID, "amount", "20", "currency", "USD",
			"paid_at", "2026-11-15", "coverage_start", "2026-11-15", "coverage_end", "2026-12-14")
		jsEqual(t, autoDates(t, env.ctx, sub.ID), []string{"2026-10-18", "2026-12-18"})
		s := must(GetSpendingSummary(env.ctx, SpendingQuery{}))(t)
		jsEqual(t, s.Actual.Totals, []CurrencyTotal{{Currency: "USD", Amount: "60.00"}})
	})

	t.Run("改过的自动记录变成本人确认，之后不再被改动", func(t *testing.T) {
		env := setup(t, "2027-01-15T02:00:00Z")
		sub := createSubscription(t, env.ctx, createService(t, env.ctx).ID,
			monthly("start_at", "2026-11-01", "next_charge_at", "2027-02-01")...)
		first := firstAuto(t, env.ctx, sub.ID)
		res := update(t, env.ctx, "payments", first.ID, int(first.Version), "amount", "18")
		eq(t, recField(res, "confirmation"), any("user_confirmed"))
		// 改开始日期：改过的那条（覆盖 11-01 至 11-30）保留，算作和它重叠最多的 11-15 那一期；其他按新周期对齐
		update(t, env.ctx, "subscriptions", sub.ID, int(*sub.Version), "start_at", "2026-10-15")
		jsEqual(t, autoDates(t, env.ctx, sub.ID), []string{"2026-10-15", "2026-12-15", "2027-01-15"})
		p := must(GetRecord(env.ctx, "payments", first.ID))(t)
		eq(t, p.Value("amount"), any("18.00"))
		eq(t, p.Value("confirmation"), any("user_confirmed"))
	})

	t.Run("只提交相同的值不算修改，仍是自动记录", func(t *testing.T) {
		env := setup(t, "2027-01-15T02:00:00Z")
		sub := createSubscription(t, env.ctx, createService(t, env.ctx).ID,
			monthly("start_at", "2027-01-01", "next_charge_at", "2027-02-01")...)
		first := firstAuto(t, env.ctx, sub.ID)
		res := update(t, env.ctx, "payments", first.ID, int(first.Version), "amount", "20")
		eq(t, res.Result, "unchanged")
		eq(t, recField(res, "confirmation"), any(ConfirmationAuto))
	})

	t.Run("删掉的自动记录这一期不再补回", func(t *testing.T) {
		env := setup(t, "2027-01-15T02:00:00Z")
		sub := createSubscription(t, env.ctx, createService(t, env.ctx).ID,
			monthly("start_at", "2026-12-01", "next_charge_at", "2027-02-01")...)
		first := firstAuto(t, env.ctx, sub.ID)
		must(DeleteRecord(env.ctx, "payments", first.ID, DeleteOptions{Version: int(first.Version)}))(t)
		jsEqual(t, autoDates(t, env.ctx, sub.ID), []string{"2027-01-01"})
		must(SyncAutoPayments(env.ctx))(t)
		update(t, env.ctx, "subscriptions", sub.ID, int(*sub.Version), "notes", "触发同步")
		jsEqual(t, autoDates(t, env.ctx, sub.ID), []string{"2027-01-01"})
		// 导出里带着「不补」的记录
		exp := must(ExportData(env.ctx))(t)
		eq(t, len(exp.Data.AutoPaymentSkips), 1)
		eq(t, exp.Data.AutoPaymentSkips[0].PeriodStart, "2026-12-01")
	})

	t.Run("改价格不改已有自动记录；按当前价格重算只改没动过的", func(t *testing.T) {
		env := setup(t, "2027-01-15T02:00:00Z")
		sub := createSubscription(t, env.ctx, createService(t, env.ctx).ID,
			monthly("start_at", "2026-11-01", "next_charge_at", "2027-02-01")...)
		first := firstAuto(t, env.ctx, sub.ID)
		update(t, env.ctx, "payments", first.ID, int(first.Version), "amount", "15")
		cur := must(GetRecord(env.ctx, "subscriptions", sub.ID))(t)
		update(t, env.ctx, "subscriptions", sub.ID, int(rowVersion(cur)), "current_price_amount", "30")
		jsEqual(t, autoRows(t, env.ctx, sub.ID), [][]string{
			{"2026-12-01", "20.00", "USD", "2026-12-31"},
			{"2027-01-01", "20.00", "USD", "2027-01-31"},
		})
		res := must(RepriceAutoPayments(env.ctx, sub.ID))(t)
		eq(t, res.Updated, 2)
		jsEqual(t, autoRows(t, env.ctx, sub.ID), [][]string{
			{"2026-12-01", "30.00", "USD", "2026-12-31"},
			{"2027-01-01", "30.00", "USD", "2027-01-31"},
		})
		eq(t, must(GetRecord(env.ctx, "payments", first.ID))(t).Value("amount"), any("15.00"))
		eq(t, must(RepriceAutoPayments(env.ctx, sub.ID))(t).Updated, 0)
	})

	t.Run("对齐月末、年付、结束日期作为上限", func(t *testing.T) {
		env := setup(t, "2027-01-15T02:00:00Z")
		svc := createService(t, env.ctx).ID
		monthEnd := createSubscription(t, env.ctx, svc, monthly("start_at", "2026-10-31", "cycle_anchor", "month_end",
			"next_charge_at", "2027-01-31")...)
		jsEqual(t, autoDates(t, env.ctx, monthEnd.ID), []string{"2026-10-31", "2026-11-30", "2026-12-31"})
		yearly := createSubscription(t, env.ctx, svc, "usage_status", "active", "billing_cycle", "yearly",
			"current_price_amount", "100", "current_price_currency", "EUR", "start_at", "2024-03-01")
		jsEqual(t, autoRows(t, env.ctx, yearly.ID), [][]string{
			{"2024-03-01", "100.00", "EUR", "2025-02-28"},
			{"2025-03-01", "100.00", "EUR", "2026-02-28"},
			{"2026-03-01", "100.00", "EUR", "2027-02-28"},
		})
		ended := createSubscription(t, env.ctx, svc, monthly("usage_status", "expired", "start_at", "2026-08-01", "end_at", "2026-10-31")...)
		jsEqual(t, autoDates(t, env.ctx, ended.ID), []string{"2026-08-01", "2026-09-01", "2026-10-01"})
		// 状态不是使用中、也没有下次扣费日和结束日期：不知道到哪天为止，不补
		paused := createSubscription(t, env.ctx, svc, monthly("usage_status", "paused", "start_at", "2026-08-01")...)
		jsEqual(t, autoDates(t, env.ctx, paused.ID), []string{})
	})

	t.Run("手动新建付款不能标记为 auto", func(t *testing.T) {
		env := setup(t, "2027-01-15T02:00:00Z")
		sub := createSubscription(t, env.ctx, createService(t, env.ctx).ID)
		_, err := CreateRecord(env.ctx, "payments", jscompat.Obj("subscription_id", sub.ID, "amount", "1",
			"currency", "USD", "confirmation", "auto"), CreateOptions{})
		expectError(t, err, CodeValidationFailed)
	})

	t.Run("归档后不再生成；恢复后接着补", func(t *testing.T) {
		env := setup(t, "2027-01-15T02:00:00Z")
		sub := createSubscription(t, env.ctx, createService(t, env.ctx).ID,
			monthly("next_charge_at", "2027-01-20", "renewal_mode", "auto")...)
		archived := must(DeleteRecord(env.ctx, "subscriptions", sub.ID, DeleteOptions{Version: int(*sub.Version), Mode: "archive"}))(t)
		env.setNow("2027-01-25T02:00:00Z")
		must(SyncAutoPayments(env.ctx))(t)
		jsEqual(t, autoDates(t, env.ctx, sub.ID), []string{})
		restored := must(DeleteRecord(env.ctx, "subscriptions", sub.ID, DeleteOptions{Version: int(*archived.Version), Mode: "restore"}))(t)
		jsEqual(t, autoDates(t, env.ctx, sub.ID), []string{"2027-01-20"})
		eq(t, restored.Record.Value("next_charge_at"), any("2027-02-20"))
		eq(t, *restored.Version, rowVersion(restored.Record))
	})
}
