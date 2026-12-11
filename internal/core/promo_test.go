package core

import (
	"testing"
)

// 优惠期（promo.go）：优惠截止前按优惠价，截止后按续费价格；权益包的免费期记 0 元抵扣、不计入合计；价格拆解与优惠结束提醒。
// 真实 SQLite 文件、可控时钟，数据均为虚构。
func TestPromoPeriod(t *testing.T) {
	autoRows := func(t *testing.T, c *Ctx, subID string) [][]string {
		t.Helper()
		rows := must(queryRows[Payment](c, tblPayments,
			`WHERE ("payments"."subscription_id" = ? AND "payments"."confirmation" = ?) ORDER BY "payments"."coverage_start"`,
			subID, ConfirmationAuto))(t)
		out := [][]string{}
		for _, p := range rows {
			out = append(out, []string{deref(p.PaidAt), p.Amount, deref(p.Currency)})
		}
		return out
	}
	// 权益包里按月 0 元、免费期结束后按 37 USD 续费的子订阅
	perk := func(t *testing.T, env *testEnv, kv ...any) *WriteResult {
		t.Helper()
		svc := createService(t, env.ctx).ID
		parent := createSubscription(t, env.ctx, svc, "usage_status", "active", "billing_cycle", "yearly",
			"current_price_amount", "400", "current_price_currency", "USD", "start_at", "2026-08-07")
		base := []any{"usage_status", "active", "renewal_mode", "auto", "source_type", "bundle_pass",
			"parent_subscription_id", parent.ID, "billing_cycle", "monthly", "cycle_anchor", "same_day",
			"current_price_amount", "0", "current_price_currency", "USD",
			"renewal_price_amount", "37", "renewal_price_currency", "USD",
			"start_at", "2026-09-17", "promo_end_at", "2027-09-17", "next_charge_at", "2027-01-17"}
		return createSubscription(t, env.ctx, svc, append(base, kv...)...)
	}

	t.Run("预测：免费期内的 0 元不列出、只计数（抵扣），优惠截止当天起按续费价格", func(t *testing.T) {
		env := setup(t, "2027-01-10T02:00:00Z")
		sub := perk(t, env)
		s := must(GetSpendingSummary(env.ctx, SpendingQuery{}))(t)
		var rows [][]string
		for _, it := range s.Forecast.Items {
			if it.SubscriptionID == sub.ID {
				rows = append(rows, []string{it.NextChargeAt, it.Amount, it.Basis})
			}
		}
		eq(t, len(rows), 4)
		jsEqual(t, rows[0], []string{"2027-09-17", "37.00", "renewal_price"})
		jsEqual(t, rows[3], []string{"2027-12-17", "37.00", "renewal_price"})
		// 免费期之后的 4 次计入预计续费；免费期内 01-17 到 08-17 的 8 次是权益抵扣，只计数
		eq(t, len(s.Forecast.Pending), 0)
		jsEqual(t, s.Forecast.Totals, []CurrencyTotal{{Currency: "USD", Amount: "148.00"}})
		eq(t, s.Forecast.CoveredCount, 8)
		eq(t, s.Forecast.FreeCount, 0)
	})

	t.Run("预测：优惠结束后的价格未知时，免费期不列出，并列为待确认", func(t *testing.T) {
		env := setup(t, "2027-01-10T02:00:00Z")
		sub := perk(t, env, "renewal_price_amount", nil, "renewal_price_currency", nil)
		s := must(GetSpendingSummary(env.ctx, SpendingQuery{}))(t)
		n := 0
		for _, it := range s.Forecast.Items {
			if it.SubscriptionID == sub.ID {
				n++
			}
		}
		eq(t, n, 0)
		eq(t, s.Forecast.CoveredCount, 8)
		eq(t, len(s.Forecast.Pending), 1)
		eq(t, s.Forecast.Pending[0].Reason, "优惠结束后的续费价格未知")
		eq(t, deref(s.Forecast.Pending[0].NextChargeAt), "2027-09-17")
	})

	t.Run("记账：权益包免费期每期记 0 元抵扣、不计入实付，优惠结束后按续费价格记，下次扣费日照常推进", func(t *testing.T) {
		env := setup(t, "2027-01-10T02:00:00Z")
		sub := perk(t, env, "promo_end_at", "2027-03-17")
		jsEqual(t, autoRows(t, env.ctx, sub.ID), [][]string{
			{"2026-09-17", "0.00", "USD"},
			{"2026-10-17", "0.00", "USD"},
			{"2026-11-17", "0.00", "USD"},
			{"2026-12-17", "0.00", "USD"},
		})
		env.setNow("2027-04-20T02:00:00Z")
		mustOK(t, func() error { _, err := SyncAutoPayments(env.ctx); return err }())
		rows := autoRows(t, env.ctx, sub.ID)
		jsEqual(t, rows[4:], [][]string{
			{"2027-01-17", "0.00", "USD"},
			{"2027-02-17", "0.00", "USD"},
			{"2027-03-17", "37.00", "USD"},
			{"2027-04-17", "37.00", "USD"},
		})
		eq(t, deref(detailOf(t, env.ctx, sub.ID).Subscription.NextChargeAt), "2027-05-17")
		// 0 元的抵扣不算实付，也不让月份出现在按月统计里；月均仍按最近一笔付款
		s := must(GetSpendingSummary(env.ctx, SpendingQuery{}))(t)
		var months []string
		for _, m := range s.Actual.ByMonth {
			months = append(months, m.Month)
		}
		// 2026-08 是父订阅的年费；2026-09 到 2027-02 只有 0 元抵扣，不出现
		jsEqual(t, months, []string{"2026-08", "2027-03", "2027-04"})
		jsEqual(t, s.Actual.Totals, []CurrencyTotal{{Currency: "USD", Amount: "474.00"}})
	})

	t.Run("记账：自购打折（不是 100%）优惠期按优惠价记，之后按续费价格", func(t *testing.T) {
		env := setup(t, "2027-04-20T02:00:00Z")
		sub := createSubscription(t, env.ctx, createService(t, env.ctx).ID,
			"usage_status", "active", "renewal_mode", "auto", "billing_cycle", "monthly", "cycle_anchor", "same_day",
			"current_price_amount", "5", "current_price_currency", "USD",
			"renewal_price_amount", "10", "renewal_price_currency", "USD",
			"start_at", "2027-01-05", "promo_end_at", "2027-03-05", "next_charge_at", "2027-05-05")
		jsEqual(t, autoRows(t, env.ctx, sub.ID), [][]string{
			{"2027-01-05", "5.00", "USD"},
			{"2027-02-05", "5.00", "USD"},
			{"2027-03-05", "10.00", "USD"},
			{"2027-04-05", "10.00", "USD"},
		})
	})

	t.Run("按当前价格重算：截止前改成优惠价，截止后保持续费价格", func(t *testing.T) {
		env := setup(t, "2027-04-20T02:00:00Z")
		sub := createSubscription(t, env.ctx, createService(t, env.ctx).ID,
			"usage_status", "active", "renewal_mode", "auto", "billing_cycle", "monthly", "cycle_anchor", "same_day",
			"current_price_amount", "5", "current_price_currency", "USD",
			"renewal_price_amount", "10", "renewal_price_currency", "USD",
			"start_at", "2027-01-05", "promo_end_at", "2027-03-05", "next_charge_at", "2027-05-05")
		v := int(detailOf(t, env.ctx, sub.ID).Subscription.Version)
		update(t, env.ctx, "subscriptions", sub.ID, v, "current_price_amount", "6")
		res := must(RepriceAutoPayments(env.ctx, sub.ID))(t)
		eq(t, res.Updated, 2)
		jsEqual(t, autoRows(t, env.ctx, sub.ID), [][]string{
			{"2027-01-05", "6.00", "USD"},
			{"2027-02-05", "6.00", "USD"},
			{"2027-03-05", "10.00", "USD"},
			{"2027-04-05", "10.00", "USD"},
		})
	})

	t.Run("权益包没填优惠截止日、价格是 0：每期记 0 元抵扣，下次扣费日照常推进", func(t *testing.T) {
		env := setup(t, "2027-01-10T02:00:00Z")
		sub := perk(t, env, "promo_end_at", nil, "renewal_price_amount", nil, "renewal_price_currency", nil)
		env.setNow("2027-03-20T02:00:00Z")
		mustOK(t, func() error { _, err := SyncAutoPayments(env.ctx); return err }())
		rows := autoRows(t, env.ctx, sub.ID)
		eq(t, len(rows), 7) // 2026-09-17 到 2027-03-17
		for _, r := range rows {
			eq(t, r[1], "0.00")
		}
		eq(t, deref(detailOf(t, env.ctx, sub.ID).Subscription.NextChargeAt), "2027-04-17")
		// 月均：最近一期是抵扣，成本在父订阅上
		eq(t, detailOf(t, env.ctx, sub.ID).Subscription.MonthlyEquivalent.Basis, "included_in_parent")
	})

	t.Run("权益包没填优惠截止日、价格不是 0：分不清费用在谁身上，不记账，但下次扣费日照常推进", func(t *testing.T) {
		env := setup(t, "2027-01-10T02:00:00Z")
		sub := perk(t, env, "promo_end_at", nil, "current_price_amount", "20")
		env.setNow("2027-03-20T02:00:00Z")
		mustOK(t, func() error { _, err := SyncAutoPayments(env.ctx); return err }())
		jsEqual(t, autoRows(t, env.ctx, sub.ID), [][]string{})
		eq(t, deref(detailOf(t, env.ctx, sub.ID).Subscription.NextChargeAt), "2027-04-17")
	})

	t.Run("价格拆解：免费写明原价和 100%；打折按标价算幅度；没有优惠信息时为 null", func(t *testing.T) {
		env := setup(t, "2027-01-10T02:00:00Z")
		free := val(t, detailOf(t, env.ctx, perk(t, env).ID).Subscription.PriceBreakdown)
		eq(t, free.Free, true)
		eq(t, deref(free.RegularAmount), "37.00")
		eq(t, deref(free.RegularBasis), "renewal_price")
		eq(t, deref(free.DiscountPercent), "100")
		eq(t, free.PromoActive, true)
		eq(t, val(t, free.PromoEndAt).Value, "2027-09-17")
		eq(t, deref(free.AfterAmount), "37.00")

		svc := createService(t, env.ctx).ID
		listed := createSubscription(t, env.ctx, svc, "usage_status", "active", "billing_cycle", "monthly",
			"current_price_amount", "15", "current_price_currency", "USD",
			"list_price_amount", "20", "list_price_currency", "USD")
		off := val(t, detailOf(t, env.ctx, listed.ID).Subscription.PriceBreakdown)
		eq(t, deref(off.DiscountPercent), "25")
		eq(t, deref(off.RegularBasis), "list_price")
		eq(t, off.PromoEndAt == nil, true)

		plain := createSubscription(t, env.ctx, svc, "usage_status", "active", "billing_cycle", "monthly",
			"current_price_amount", "20", "current_price_currency", "USD")
		eq(t, detailOf(t, env.ctx, plain.ID).Subscription.PriceBreakdown == nil, true)
		// 币种不同不算幅度
		mixed := createSubscription(t, env.ctx, svc, "usage_status", "active", "billing_cycle", "monthly",
			"current_price_amount", "100", "current_price_currency", "CNY",
			"list_price_amount", "20", "list_price_currency", "USD")
		eq(t, detailOf(t, env.ctx, mixed.ID).Subscription.PriceBreakdown == nil, true)
	})

	t.Run("提醒：续费开着时有「优惠结束」事件，关着时没有", func(t *testing.T) {
		env := setup(t, "2027-01-10T02:00:00Z")
		on := perk(t, env)
		off := perk(t, env, "renewal_mode", "none")
		got := map[string]string{}
		for _, e := range must(CollectEvents(env.ctx))(t) {
			if e.EventType == "promo_end" {
				got[e.SubscriptionID] = e.EventAt
			}
		}
		eq(t, got[on.ID], "2027-09-17")
		_, has := got[off.ID]
		eq(t, has, false)
		eq(t, EventLabels["promo_end"], "优惠结束")
	})

	t.Run("默认提醒：已经初始化过的库补写一次「优惠结束」规则，删掉后不再加回", func(t *testing.T) {
		env := setup(t, "2027-01-10T02:00:00Z")
		count := func() int {
			rows := must(queryRows[ReminderRule](env.ctx, tblReminderRules,
				`WHERE "reminder_rules"."event_type" = ? AND "reminder_rules"."subscription_id" IS NULL`, "promo_end"))(t)
			return len(rows)
		}
		mustOK(t, EnsureDefaultReminderRules(env.ctx))
		eq(t, count(), 1)
		// 模拟升级前的库：初始化过，但还没有这条规则
		_, err := env.ctx.exec(`DELETE FROM "reminder_rules" WHERE "event_type" = ?`, "promo_end")
		mustOK(t, err)
		_, err = env.ctx.exec(`DELETE FROM "settings" WHERE "key" = ?`, "reminder_default_promo_end_seeded")
		mustOK(t, err)
		mustOK(t, EnsureDefaultReminderRules(env.ctx))
		eq(t, count(), 1)
		mustOK(t, EnsureDefaultReminderRules(env.ctx))
		eq(t, count(), 1)
		// 用户删掉后不再加回
		_, err = env.ctx.exec(`DELETE FROM "reminder_rules" WHERE "event_type" = ?`, "promo_end")
		mustOK(t, err)
		mustOK(t, EnsureDefaultReminderRules(env.ctx))
		eq(t, count(), 0)
	})
}

// 一次扣费的金额（charge_quote.go）：订阅视图、近期事件、提醒任务都按优惠期取价，并带费用性质；
// 免费期内的 0 元扣费照常是近期事件（cost = covered），但不提醒、不算下一个事件，优惠结束后的扣费照常。
// 真实 SQLite 文件、可控时钟，数据均为虚构。
func TestChargeQuote(t *testing.T) {
	perk := func(t *testing.T, env *testEnv, kv ...any) *WriteResult {
		t.Helper()
		svc := createService(t, env.ctx).ID
		base := []any{"usage_status", "active", "renewal_mode", "auto", "source_type", "bundle_pass",
			"source_name", "示例权益包", "billing_cycle", "monthly", "cycle_anchor", "same_day",
			"current_price_amount", "0", "current_price_currency", "USD",
			"renewal_price_amount", "37", "renewal_price_currency", "USD",
			"start_at", "2026-09-17", "promo_end_at", "2027-09-17", "next_charge_at", "2027-01-17"}
		return createSubscription(t, env.ctx, svc, append(base, kv...)...)
	}
	eventsOf := func(t *testing.T, c *Ctx, subID string) map[string]UpcomingEvent {
		t.Helper()
		out := map[string]UpcomingEvent{}
		for _, e := range must(GetUpcomingEvents(c, UpcomingQuery{Days: 400}))(t).Events {
			if e.SubscriptionID == subID {
				out[e.EventType] = e
			}
		}
		return out
	}

	t.Run("免费期内：下次扣费标为抵扣（带来源和原价）、记 0 元；扣费事件照常但不提醒，下一个事件是优惠结束", func(t *testing.T) {
		env := setup(t, "2027-01-10T02:00:00Z")
		sub := perk(t, env)
		detail := must(GetSubscriptionDetail(env.ctx, sub.ID))(t)
		q := detail.Subscription.NextCharge
		if q == nil {
			t.Fatal("应带 next_charge")
		}
		eq(t, q.Date, "2027-01-17")
		eq(t, q.Basis, "promo_price")
		eq(t, q.Cost, CostCovered)
		eq(t, deref(q.CoveredBy), "示例权益包")
		jsEqual(t, []string{deref(q.RegularAmount), deref(q.RegularCurrency)}, []string{"37.00", "USD"})
		eq(t, q.AutoRecord, true)
		eq(t, val(t, detail.Subscription.NextEvent).EventType, "promo_end")
		events := eventsOf(t, env.ctx, sub.ID)
		ev, has := events["charge"]
		if !has || ev.Charge == nil {
			t.Fatal("免费期内的扣费也应是近期事件")
		}
		eq(t, ev.Charge.Cost, CostCovered)
		eq(t, events["promo_end"].EventAt, "2027-09-17")
		eq(t, events["promo_end"].Charge == nil, true)
		must(SyncReminderJobs(env.ctx))(t)
		for _, j := range must(ListReminderJobs(env.ctx, ReminderJobQuery{}))(t) {
			if j.SubscriptionID != nil && *j.SubscriptionID == sub.ID && j.EventType == "charge" {
				t.Fatalf("免费期内不应有扣费提醒：%+v", j)
			}
		}
	})

	t.Run("优惠结束当天起：扣费事件带续费价格，会自动记账；提醒任务带同样的金额", func(t *testing.T) {
		env := setup(t, "2027-01-10T02:00:00Z")
		sub := perk(t, env, "promo_end_at", "2027-01-17")
		ev, ok := eventsOf(t, env.ctx, sub.ID)["charge"]
		if !ok || ev.Charge == nil {
			t.Fatal("应有带金额的预计扣费事件")
		}
		eq(t, deref(ev.Charge.Amount), "37.00")
		eq(t, deref(ev.Charge.Currency), "USD")
		eq(t, ev.Charge.Basis, "renewal_price")
		eq(t, ev.Charge.Cost, CostPaid)
		eq(t, ev.Charge.RegularAmount == nil, true)
		eq(t, ev.Charge.AutoRecord, true)
		must(SyncReminderJobs(env.ctx))(t)
		page := must(ListReminderJobPage(env.ctx, nil))(t)
		found := false
		for _, j := range page.Items {
			if j.SubscriptionID != nil && *j.SubscriptionID == sub.ID && j.EventType == "charge" {
				found = true
				if j.Charge == nil {
					t.Fatal("扣费提醒应带金额")
				}
				eq(t, deref(j.Charge.Amount), "37.00")
				eq(t, j.Charge.AutoRecord, true)
			} else if j.EventType != "charge" && j.EventType != "manual_renewal" && j.Charge != nil {
				t.Fatalf("非扣费提醒不应带金额：%+v", j)
			}
		}
		eq(t, found, true)
	})

	t.Run("没有优惠期：续费价格优先；价格未知时金额为 null、不自动记账", func(t *testing.T) {
		env := setup(t, "2027-01-10T02:00:00Z")
		svc := createService(t, env.ctx).ID
		known := createSubscription(t, env.ctx, svc, "usage_status", "active", "renewal_mode", "auto",
			"billing_cycle", "monthly", "next_charge_at", "2027-01-20",
			"current_price_amount", "9", "current_price_currency", "USD",
			"renewal_price_amount", "12", "renewal_price_currency", "USD")
		unknown := createSubscription(t, env.ctx, svc, "usage_status", "active", "renewal_mode", "auto",
			"next_charge_at", "2027-01-21")
		q := must(GetSubscriptionDetail(env.ctx, known.ID))(t).Subscription.NextCharge
		eq(t, deref(q.Amount), "12.00")
		eq(t, q.Basis, "renewal_price")
		eq(t, q.AutoRecord, true)
		ev := eventsOf(t, env.ctx, unknown.ID)["charge"]
		if ev.Charge == nil {
			t.Fatal("价格未知也应有扣费事件")
		}
		eq(t, ev.Charge.Amount == nil, true)
		eq(t, ev.Charge.AutoRecord, false)
		none := createSubscription(t, env.ctx, svc, "usage_status", "active")
		eq(t, must(GetSubscriptionDetail(env.ctx, none.ID))(t).Subscription.NextCharge == nil, true)
	})
}
