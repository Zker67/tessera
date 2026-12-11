package core

import (
	"sort"
	"testing"

	"github.com/Zker67/tessera/internal/jscompat"
)

func detailOf(t *testing.T, c *Ctx, id string) *SubscriptionDetail {
	t.Helper()
	return must(GetSubscriptionDetail(c, id))(t)
}

func pendingEventTypes(t *testing.T, c *Ctx, subID string) []string {
	t.Helper()
	jobs := must(ListReminderJobs(c, ReminderJobQuery{SubscriptionID: subID, Status: []string{"pending"}}))(t)
	out := []string{}
	for _, j := range jobs {
		out = append(out, j.EventType)
	}
	return out
}

// 对应 Node 版核心测试 ledger.test.ts「订阅台账」（提交 bf6b048）。
func TestLedger(t *testing.T) {
	t.Run("AC-001：完整信息保存后重新读取不丢失；没有额度的服务也能独立保存", func(t *testing.T) {
		env := setup(t, "2027-01-15T02:00:00Z")
		cat := create(t, env.ctx, "categories", "name", "效率")
		svc := createService(t, env.ctx, "category_id", cat.ID, "tags", []any{"录屏"})
		create(t, env.ctx, "use_cases", "service_id", svc.ID, "title", "录制产品演示视频", "limitations", "免费版 5 分钟")
		for _, kind := range []string{"feature", "manage", "cancel"} {
			create(t, env.ctx, "links", "service_id", svc.ID, "kind", kind, "label", kind+" 入口", "url", "https://example.com/"+kind)
		}
		sub := createSubscription(t, env.ctx, svc.ID,
			"plan_name", "Pro", "start_at", "2027-01-01", "end_at", "2027-12-31", "usage_status", "active")
		create(t, env.ctx, "entitlements", "subscription_id", sub.ID, "name", "每月积分", "kind", "periodic",
			"unit", "credits", "grant_amount", 1000)
		plain := createSubscription(t, env.ctx, createService(t, env.ctx, "name", "无额度服务").ID)

		detail := detailOf(t, env.ctx, sub.ID)
		eq(t, deref(detail.Subscription.PlanName), "Pro")
		eq(t, deref(detail.Subscription.Service.CategoryName), "效率")
		eq(t, detail.UseCases[0].Title, "录制产品演示视频")
		var kinds []string
		for _, l := range detail.Links {
			kinds = append(kinds, l.Kind)
		}
		sort.Strings(kinds)
		jsEqual(t, kinds, []string{"cancel", "feature", "manage"})
		eq(t, deref(detail.Entitlements[0].Entitlement.Unit), "credits")
		jsEqual(t, detailOf(t, env.ctx, plain.ID).Entitlements, []any{})
		eq(t, must(ListSubscriptions(env.ctx, jscompat.Obj("category_id", cat.ID)))(t).Total, 1)
		eq(t, must(ListSubscriptions(env.ctx, jscompat.Obj("q", "产品演示")))(t).Total, 1)
	})

	t.Run("AC-002：同一服务的两个账号分别展示，修改一个不影响另一个", func(t *testing.T) {
		env := setup(t, "2027-01-15T02:00:00Z")
		svc := createService(t, env.ctx)
		personal := create(t, env.ctx, "accounts", "service_id", svc.ID, "alias", "个人账号")
		work := create(t, env.ctx, "accounts", "service_id", svc.ID, "alias", "工作账号")
		a := createSubscription(t, env.ctx, svc.ID, "account_id", personal.ID, "plan_name", "Plus", "end_at", "2027-06-30")
		b := createSubscription(t, env.ctx, svc.ID, "account_id", work.ID, "plan_name", "Team", "end_at", "2027-12-31")
		update(t, env.ctx, "subscriptions", a.ID, 1, "end_at", "2027-07-31")
		list := must(ListSubscriptions(env.ctx, jscompat.Obj("service_id", svc.ID)))(t)
		eq(t, list.Total, 2)
		eq(t, must(GetRecord(env.ctx, "subscriptions", b.ID))(t).Value("end_at"), any("2027-12-31"))
		var plans []string
		for _, i := range must(ListSubscriptions(env.ctx, jscompat.Obj("account_id", work.ID)))(t).Items {
			plans = append(plans, deref(i.PlanName))
		}
		jsEqual(t, plans, []string{"Team"})
	})

	t.Run("AC-004：到期日未知与明确长期有效分别表达，空结束日不当作永久", func(t *testing.T) {
		env := setup(t, "2027-01-15T02:00:00Z")
		svc := createService(t, env.ctx)
		unknownEnd := createSubscription(t, env.ctx, svc.ID, "usage_status", "active")
		perpetual := createSubscription(t, env.ctx, svc.ID, "usage_status", "active", "validity_kind", "perpetual")
		u := detailOf(t, env.ctx, unknownEnd.ID).Subscription
		p := detailOf(t, env.ctx, perpetual.ID).Subscription
		isNil(t, u.EndAt)
		eq(t, u.ValidityKind, "unknown")
		eq(t, p.ValidityKind, "perpetual")
	})

	t.Run("AC-006：有效期内关闭自动续费，仍可用；保留到期提醒，不再列为预计扣费", func(t *testing.T) {
		env := setup(t, "2027-01-15T02:00:00Z")
		svc := createService(t, env.ctx)
		sub := createSubscription(t, env.ctx, svc.ID,
			"usage_status", "active", "renewal_mode", "auto", "start_at", "2027-01-01", "end_at", "2027-12-31",
			"next_charge_at", "2027-12-31", "renewal_price_amount", "100", "renewal_price_currency", "CNY")
		eq(t, len(must(GetSpendingSummary(env.ctx, SpendingQuery{}))(t).Forecast.Items), 1)
		res := must(SetRenewalStatus(env.ctx, sub.ID, jscompat.Obj("renewal_mode", "none", "version", 1)))(t)
		eq(t, val(t, res.VendorActionPerformed), false)
		contains(t, val(t, res.Note), "没有向服务商执行任何取消操作")
		view := detailOf(t, env.ctx, sub.ID).Subscription
		eq(t, view.Availability, "available")
		eq(t, deref(view.EndAt), "2027-12-31")
		eq(t, len(must(GetSpendingSummary(env.ctx, SpendingQuery{}))(t).Forecast.Items), 0)
		jsEqual(t, pendingEventTypes(t, env.ctx, sub.ID), []string{"expiry"})
	})

	t.Run("AC-007：待激活不提前开始有效期；记录激活日期后才按明确规则处理", func(t *testing.T) {
		env := setup(t, "2027-01-15T02:00:00Z")
		svc := createService(t, env.ctx)
		sub := createSubscription(t, env.ctx, svc.ID, "usage_status", "pending_activation", "activation_deadline", "2027-03-31")
		view := detailOf(t, env.ctx, sub.ID).Subscription
		eq(t, view.Availability, "pending")
		isNil(t, view.StartAt)
		isNil(t, view.EndAt)
		jsEqual(t, pendingEventTypes(t, env.ctx, sub.ID), []string{"activation_deadline"})
		update(t, env.ctx, "subscriptions", sub.ID, 1,
			"usage_status", "active", "activated_at", "2027-02-01", "start_at", "2027-02-01")
		view = detailOf(t, env.ctx, sub.ID).Subscription
		isNil(t, view.EndAt)
		eq(t, len(pendingEventTypes(t, env.ctx, sub.ID)), 0)
	})

	t.Run("AC-008：有效期、扣费、刷新和批次到期分别保存，改一个不覆盖其他", func(t *testing.T) {
		env := setup(t, "2027-01-15T02:00:00Z")
		svc := createService(t, env.ctx)
		sub := createSubscription(t, env.ctx, svc.ID,
			"usage_status", "active", "renewal_mode", "auto", "start_at", "2027-01-01", "end_at", "2027-12-31",
			"next_charge_at", "2027-12-20")
		ent := create(t, env.ctx, "entitlements", "subscription_id", sub.ID, "name", "月积分",
			"refresh_method", "calendar_month", "next_refresh_at", "2027-02-01")
		create(t, env.ctx, "credit_batches", "entitlement_id", ent.ID, "label", "充值", "remaining_amount", 50,
			"expires_at", "2027-03-15")
		update(t, env.ctx, "subscriptions", sub.ID, 1, "next_charge_at", "2027-12-25")
		s := must(GetRecord(env.ctx, "subscriptions", sub.ID))(t)
		jsEqual(t, []any{s.Value("end_at"), s.Value("next_charge_at")}, []any{"2027-12-31", "2027-12-25"})
		eq(t, must(GetRecord(env.ctx, "entitlements", ent.ID))(t).Value("next_refresh_at"), any("2027-02-01"))
		var types []string
		for _, e := range must(GetUpcomingEvents(env.ctx, UpcomingQuery{Days: 365}))(t).Events {
			types = append(types, e.EventType)
		}
		jsEqual(t, types, []string{"credit_expiry", "charge", "expiry"})
	})

	t.Run("AC-009：日历月月末对齐，不简单加 30 天；无时区日期标记采用的默认时区", func(t *testing.T) {
		env := setup(t, "2027-01-15T02:00:00Z")
		base := must(ParsePlainDate("2027-01-31"))(t)
		var dates []string
		for _, d := range NextCycleDates(base, 1, "month_end", 2) {
			dates = append(dates, d.String())
		}
		jsEqual(t, dates, []string{"2027-02-28", "2027-03-31"})
		eq(t, AddCalendarMonths(base, 1, "same_day").String(), "2027-02-28")
		eq(t, AddCalendarMonths(must(ParsePlainDate("2028-01-31"))(t), 1, "month_end").String(), "2028-02-29")
		jsEqual(t, DescribeDate(strPtr("2027-03-01"), "Asia/Shanghai"),
			jscompat.Obj("value", "2027-03-01", "precision", "date", "time_zone_assumed", "Asia/Shanghai"))
		isNil(t, DescribeDate(strPtr("2027-03-01T10:00+09:00"), "Asia/Shanghai").TimeZoneAssumed)

		svc := createService(t, env.ctx)
		sub := createSubscription(t, env.ctx, svc.ID, "billing_cycle", "monthly", "cycle_anchor", "month_end", "next_charge_at", "2027-01-31")
		jsEqual(t, val(t, detailOf(t, env.ctx, sub.ID).CyclePreview).Dates, []string{"2027-02-28", "2027-03-31", "2027-04-30"})
	})

	t.Run("原台账状态按 RULE-003 映射，原值保留；矛盾时提示核对", func(t *testing.T) {
		env := setup(t, "2027-01-15T02:00:00Z")
		svc := createService(t, env.ctx)
		stopped := createSubscription(t, env.ctx, svc.ID, "legacy_status", "已停止自动续费", "end_at", "2027-12-31")
		rec := must(GetRecord(env.ctx, "subscriptions", stopped.ID))(t)
		jsEqual(t, []any{rec.Value("renewal_mode"), rec.Value("legacy_status")}, []any{"none", "已停止自动续费"})
		conflict := createSubscription(t, env.ctx, svc.ID, "usage_status", "active", "end_at", "2026-12-31")
		v := detailOf(t, env.ctx, conflict.ID).Subscription
		eq(t, v.Availability, "needs_review")
		eq(t, v.UsageStatus, "active")
		var codes []string
		for _, a := range v.Attention {
			codes = append(codes, a.Code)
		}
		if !containsString(codes, "end_passed_status_active") {
			t.Fatalf("attention 应包含 end_passed_status_active，实际为 %v", codes)
		}
	})

	t.Run("AC-011：父项到期时，子项按各自依赖规则处理，未知的进入待核对", func(t *testing.T) {
		env := setup(t, "2027-01-15T02:00:00Z")
		pass := createService(t, env.ctx, "name", "示例权益包")
		parent := createSubscription(t, env.ctx, pass.ID, "usage_status", "expired", "end_at", "2026-12-31", "source_type", "self_purchase")
		svc := createService(t, env.ctx, "name", "子服务")
		mk := func(dep string, kv ...any) *WriteResult {
			return createSubscription(t, env.ctx, svc.ID, append([]any{"usage_status", "active", "source_type", "bundle_pass",
				"parent_subscription_id", parent.ID, "parent_dependency", dep}, kv...)...)
		}
		independent := mk("independent", "end_at", "2027-06-30")
		depends := mk("depends_on_parent")
		unknown := mk("unknown")
		av := func(id string) string { return detailOf(t, env.ctx, id).Subscription.Availability }
		eq(t, av(independent.ID), "available")
		eq(t, av(depends.ID), "unavailable")
		eq(t, av(unknown.ID), "needs_review")
		eq(t, len(detailOf(t, env.ctx, parent.ID).Children), 3)
	})

	t.Run("AC-021：按用途找服务，默认不混入已到期的服务", func(t *testing.T) {
		env := setup(t, "2027-01-15T02:00:00Z")
		a := createService(t, env.ctx, "name", "服务 A")
		b := createService(t, env.ctx, "name", "服务 B")
		create(t, env.ctx, "use_cases", "service_id", a.ID, "title", "录屏")
		create(t, env.ctx, "use_cases", "service_id", b.ID, "title", "录屏")
		create(t, env.ctx, "links", "service_id", a.ID, "kind", "feature", "label", "开始录屏", "url", "https://a.example.com/record")
		createSubscription(t, env.ctx, a.ID, "usage_status", "active", "end_at", "2027-12-31")
		createSubscription(t, env.ctx, b.ID, "usage_status", "expired", "end_at", "2026-12-31")
		found := must(SearchServices(env.ctx, jscompat.Obj("q", "录屏")))(t)
		var names []string
		for _, r := range found.Items {
			names = append(names, r.Service.Name)
		}
		jsEqual(t, names, []string{"服务 A"})
		eq(t, deref(found.Items[0].FeatureLinks[0].URL), "https://a.example.com/record")
		eq(t, len(must(SearchServices(env.ctx, jscompat.Obj("q", "录屏", "available_only", false)))(t).Items), 2)
	})

	t.Run("订阅级入口覆盖服务级同类入口；原订阅地址作为待确认入口保留", func(t *testing.T) {
		env := setup(t, "2027-01-15T02:00:00Z")
		svc := createService(t, env.ctx)
		create(t, env.ctx, "links", "service_id", svc.ID, "kind", "manage", "label", "默认管理页", "url", "https://example.com/manage")
		sub := createSubscription(t, env.ctx, svc.ID, "legacy_url", "https://example.com/old")
		create(t, env.ctx, "links", "service_id", svc.ID, "subscription_id", sub.ID, "kind", "manage", "label", "工作区管理",
			"url", "https://example.com/ws/manage")
		links := must(GetServiceLinks(env.ctx, ServiceLinksQuery{SubscriptionID: sub.ID}))(t).Links
		var manage []string
		var legacy *ResolvedLink
		for i, l := range links {
			if l.Kind == "manage" {
				manage = append(manage, deref(l.URL))
			}
			if l.Kind == "legacy" && legacy == nil {
				legacy = &links[i]
			}
		}
		jsEqual(t, manage, []string{"https://example.com/ws/manage"})
		eq(t, deref(val(t, legacy).URL), "https://example.com/old")
	})
}
