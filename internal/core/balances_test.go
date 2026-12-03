package core

import (
	"testing"

	"github.com/Zker67/tessera/internal/jscompat"
)

// 对应 Node 版核心测试 balances.test.ts「额度与余额」（提交 bf6b048）。
func TestBalances(t *testing.T) {
	type fixture struct {
		env   *testEnv
		subID string
	}
	before := func(t *testing.T) fixture {
		env := setup(t, "2027-10-23T02:00:00Z")
		sub := createSubscription(t, env.ctx, createService(t, env.ctx).ID, "usage_status", "active")
		return fixture{env, sub.ID}
	}
	ent := func(t *testing.T, f fixture, kv ...any) *WriteResult {
		return must(CreateRecord(f.env.ctx, "entitlements", merged(jscompat.Obj("subscription_id", f.subID), kv...), CreateOptions{}))(t)
	}
	record := func(t *testing.T, f fixture, kv ...any) *WriteResult {
		return must(RecordBalance(f.env.ctx, jscompat.Obj(kv...)))(t)
	}
	balances := func(t *testing.T, f fixture, q BalancesQuery) []BalanceView {
		return must(GetBalances(f.env.ctx, q))(t)
	}

	t.Run("AC-004：余额未知、余额 0、明确不限量分别表达", func(t *testing.T) {
		f := before(t)
		unknown := ent(t, f, "name", "积分 A", "kind", "consumable", "unit", "credits")
		zero := ent(t, f, "name", "积分 B", "kind", "consumable", "unit", "credits")
		unlimited := ent(t, f, "name", "对话次数", "kind", "unlimited")
		record(t, f, "entitlement_id", unknown.ID, "value", nil, "value_kind", "unknown", "observed_at", nil)
		record(t, f, "entitlement_id", zero.ID, "value", 0, "observed_at", "2027-10-22")
		byName := map[string]BalanceView{}
		for _, v := range balances(t, f, BalancesQuery{SubscriptionID: f.subID}) {
			byName[v.Entitlement.Name] = v
		}
		isNil(t, val(t, byName["积分 A"].Latest).Value)
		contains(t, val(t, byName["积分 A"].Latest).Statement, "未知")
		eq(t, val(t, val(t, byName["积分 B"].Latest).Value), 0)
		eq(t, byName["对话次数"].Entitlement.Kind, "unlimited")
		isNil(t, byName["对话次数"].Latest)
		eq(t, byName["对话次数"].Stale, false)
		if unlimited.ID == "" {
			t.Fatalf("ID 不应为空")
		}
	})

	t.Run("AC-016：同一订阅的多种权益分别记录单位和规则", func(t *testing.T) {
		f := before(t)
		ent(t, f, "name", "每月积分", "kind", "periodic", "unit", "credits", "grant_amount", 1000, "refresh_method", "calendar_month")
		ent(t, f, "name", "充值余额", "kind", "consumable", "unit", "credits")
		ent(t, f, "name", "存储空间", "kind", "capacity", "unit", "GB", "grant_amount", 100)
		ent(t, f, "name", "席位", "kind", "capacity", "unit", "席位", "grant_amount", 5)
		var units [][]string
		for _, v := range balances(t, f, BalancesQuery{SubscriptionID: f.subID}) {
			units = append(units, []string{v.Entitlement.Name, deref(v.Entitlement.Unit)})
		}
		jsEqual(t, units, [][]string{{"每月积分", "credits"}, {"充值余额", "credits"}, {"存储空间", "GB"}, {"席位", "席位"}})
	})

	t.Run("AC-017：跨过刷新日但没有新观测，旧观测保留并提示可能已变化，不伪装实时", func(t *testing.T) {
		f := before(t)
		e := ent(t, f, "name", "月积分", "kind", "periodic", "unit", "点", "grant_amount", 1000,
			"refresh_method", "calendar_month", "next_refresh_at", "2027-10-20")
		record(t, f, "entitlement_id", e.ID, "value", 300, "observed_at", "2027-10-15", "source_note", "人工查看控制台")
		v := balances(t, f, BalancesQuery{EntitlementID: e.ID})[0]
		latest := val(t, v.Latest)
		eq(t, val(t, latest.Value), 300)
		eq(t, deref(latest.ObservedAt), "2027-10-15")
		eq(t, latest.Statement, "截至 2027-10-15，人工记录余额为 300 点")
		eq(t, v.Stale, true)
		contains(t, deref(v.StaleReason), "刷新日")
	})

	t.Run("AC-018：已知批次显示到期量；只有总余额时到期数量为未知", func(t *testing.T) {
		f := before(t)
		a := ent(t, f, "name", "积分", "unit", "点")
		record(t, f, "entitlement_id", a.ID, "value", 90, "observed_at", "2027-10-22")
		create(t, f.env.ctx, "credit_batches", "entitlement_id", a.ID, "remaining_amount", 40, "expires_at", "2027-10-30")
		b := ent(t, f, "name", "积分", "unit", "点")
		record(t, f, "entitlement_id", b.ID, "value", 90, "observed_at", "2027-10-22")
		va := balances(t, f, BalancesQuery{EntitlementID: a.ID})[0]
		vb := balances(t, f, BalancesQuery{EntitlementID: b.ID})[0]
		eq(t, len(va.KnownExpiring), 1)
		if va.KnownExpiring[0].BatchID == "" {
			t.Fatalf("batch_id 应为字符串")
		}
		eq(t, val(t, va.KnownExpiring[0].Amount), 40)
		eq(t, va.KnownExpiring[0].ExpiresAt, "2027-10-30")
		eq(t, va.BatchCoverage, "partial")
		jsEqual(t, vb.KnownExpiring, []any{})
		eq(t, vb.BatchCoverage, "none")
	})

	t.Run("AC-019：滚存期限、上限、生效条件和不适用的充值额度分别保存", func(t *testing.T) {
		f := before(t)
		monthly := ent(t, f, "name", "月积分", "rollover", "supported", "rollover_term_kind", "fixed_duration",
			"rollover_months", 2, "rollover_cap", 2000, "validity_condition", "订阅失效后不可用",
			"rollover_notes", "是否包含发放当月未说明")
		topup := ent(t, f, "name", "充值额度", "rollover", "none")
		m := must(GetRecord(f.env.ctx, "entitlements", monthly.ID))(t)
		jsEqual(t, []any{m.Value("rollover_months"), m.Value("rollover_cap"), m.Value("validity_condition")},
			[]any{2, 2000, "订阅失效后不可用"})
		eq(t, must(GetRecord(f.env.ctx, "entitlements", topup.ID))(t).Value("rollover"), any("none"))
		zeroMonths := ent(t, f, "name", "无滚存", "rollover_months", 0)
		blank := ent(t, f, "name", "未填")
		jsEqual(t, must(GetRecord(f.env.ctx, "entitlements", zeroMonths.ID))(t).Value("rollover_months"), 0)
		eq(t, must(GetRecord(f.env.ctx, "entitlements", blank.ID))(t).Value("rollover_months"), nil)
	})

	t.Run("AC-020：只改备注不改变余额观测时间；较旧的观测不覆盖较新的", func(t *testing.T) {
		f := before(t)
		e := ent(t, f, "name", "积分", "unit", "点")
		record(t, f, "entitlement_id", e.ID, "value", 500, "observed_at", "2027-10-20")
		f.env.setNow("2027-10-23T05:00:00Z")
		update(t, f.env.ctx, "entitlements", e.ID, 1, "notes", "补充说明")
		v := balances(t, f, BalancesQuery{EntitlementID: e.ID})[0]
		eq(t, deref(val(t, v.Latest).ObservedAt), "2027-10-20")
		older := record(t, f, "entitlement_id", e.ID, "value", 800, "observed_at", "2027-10-01")
		eq(t, val(t, older.IsLatest), false)
		v = balances(t, f, BalancesQuery{EntitlementID: e.ID})[0]
		eq(t, val(t, val(t, v.Latest).Value), 500)
		eq(t, v.ObservationCount, 2)
	})

	t.Run("AC-027：余额观测重试不产生重复快照", func(t *testing.T) {
		f := before(t)
		e := ent(t, f, "name", "积分")
		input := jscompat.Obj("entitlement_id", e.ID, "value", 10, "observed_at", "2027-10-22", "request_id", "obs-1")
		a := must(RecordBalance(f.env.ctx, input))(t)
		b := must(RecordBalance(f.env.ctx, input))(t)
		eq(t, b.ID, a.ID)
		eq(t, val(t, b.Replayed), true)
		eq(t, balances(t, f, BalancesQuery{EntitlementID: e.ID})[0].ObservationCount, 1)
	})
}
