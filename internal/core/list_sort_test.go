package core

import (
	"slices"
	"testing"

	"github.com/Zker67/tessera/internal/jscompat"
)

func listIDs(t *testing.T, c *Ctx, query *jscompat.Object) []string {
	t.Helper()
	page := must(ListSubscriptions(c, query))(t)
	ids := make([]string, len(page.Items))
	for i, v := range page.Items {
		ids[i] = v.ID
	}
	return ids
}

// pagedIDs 用 limit 逐页翻完，验证游标不漏项、不重复。
func pagedIDs(t *testing.T, c *Ctx, query *jscompat.Object, limit int) []string {
	t.Helper()
	var ids []string
	var cursor any
	for range 50 {
		q := merged(query, "limit", limit)
		if cursor != nil {
			q.Set("cursor", cursor)
		}
		page := must(ListSubscriptions(c, q))(t)
		for _, v := range page.Items {
			ids = append(ids, v.ID)
		}
		if page.NextCursor == nil {
			return ids
		}
		cursor = *page.NextCursor
	}
	t.Fatalf("翻页没有结束")
	return nil
}

func TestSubscriptionSort(t *testing.T) {
	t.Run("SV5：按月均排序只在同一币种内比较，展示币种在前，权益包内含其后，未知始终最后", func(t *testing.T) {
		env := setup(t, defaultTestNow)
		must(UpdateSettings(env.ctx, jscompat.Obj("display_currency", "CNY")))(t)
		svc := createService(t, env.ctx)
		monthly := func(amount, currency string) string {
			return createSubscription(t, env.ctx, svc.ID, "billing_cycle", "monthly",
				"current_price_amount", amount, "current_price_currency", currency).ID
		}
		usdBig := monthly("100", "USD")
		cnySmall := monthly("9.9", "CNY")
		unknown := createSubscription(t, env.ctx, svc.ID).ID
		cnyBig := monthly("68", "CNY")
		usdSmall := monthly("5", "USD")
		eur := monthly("30", "EUR")
		bundled := createSubscription(t, env.ctx, svc.ID, "source_type", "bundle_pass", "parent_subscription_id", eur).ID

		desc := listIDs(t, env.ctx, jscompat.Obj("sort", "monthly"))
		jsEqual(t, desc, []string{cnyBig, cnySmall, eur, usdBig, usdSmall, bundled, unknown})
		asc := listIDs(t, env.ctx, jscompat.Obj("sort", "monthly", "order", "asc"))
		jsEqual(t, asc, []string{cnySmall, cnyBig, eur, usdSmall, usdBig, bundled, unknown})
		jsEqual(t, pagedIDs(t, env.ctx, jscompat.Obj("sort", "monthly"), 2), desc)
		jsEqual(t, pagedIDs(t, env.ctx, jscompat.Obj("sort", "monthly", "order", "asc"), 3), asc)
	})

	t.Run("SV5：没有展示币种时币种组按代码排", func(t *testing.T) {
		env := setup(t, defaultTestNow)
		svc := createService(t, env.ctx)
		usd := createSubscription(t, env.ctx, svc.ID, "billing_cycle", "monthly", "current_price_amount", "1", "current_price_currency", "USD").ID
		cny := createSubscription(t, env.ctx, svc.ID, "billing_cycle", "monthly", "current_price_amount", "1", "current_price_currency", "CNY").ID
		jsEqual(t, listIDs(t, env.ctx, jscompat.Obj("sort", "monthly")), []string{cny, usd})
	})

	t.Run("SV5：下一个事件按时间，没有事件、已到期、已归档依次排后；倒序只在组内反转", func(t *testing.T) {
		env := setup(t, defaultTestNow)
		svc := createService(t, env.ctx)
		late := createSubscription(t, env.ctx, svc.ID, "plan_name", "晚", "end_at", "2027-06-01").ID
		none := createSubscription(t, env.ctx, svc.ID, "plan_name", "无事件").ID
		early := createSubscription(t, env.ctx, svc.ID, "plan_name", "早", "end_at", "2027-02-01").ID
		expired := createSubscription(t, env.ctx, svc.ID, "plan_name", "已到期", "usage_status", "expired").ID
		archived := createSubscription(t, env.ctx, svc.ID, "plan_name", "已归档", "end_at", "2027-01-20")
		must(DeleteRecord(env.ctx, "subscriptions", archived.ID, DeleteOptions{Version: 1, Mode: "archive"}))(t)

		q := jscompat.Obj("sort", "next_event", "include_archived", true)
		jsEqual(t, listIDs(t, env.ctx, q), []string{early, late, none, expired, archived.ID})
		jsEqual(t, listIDs(t, env.ctx, merged(q, "order", "desc")), []string{late, early, none, expired, archived.ID})
		jsEqual(t, pagedIDs(t, env.ctx, merged(q, "order", "desc"), 2), []string{late, early, none, expired, archived.ID})
	})

	t.Run("SV5：名称按拼音排序，支持倒序；最近修改默认新到旧", func(t *testing.T) {
		env := setup(t, defaultTestNow)
		ids := map[string]string{}
		for _, name := range []string{"中文服务", "Beta", "爱奇艺", "alpha"} {
			ids[name] = createSubscription(t, env.ctx, createService(t, env.ctx, "name", name).ID).ID
		}
		want := []string{ids["alpha"], ids["Beta"], ids["爱奇艺"], ids["中文服务"]}
		jsEqual(t, listIDs(t, env.ctx, jscompat.Obj()), want)
		jsEqual(t, listIDs(t, env.ctx, jscompat.Obj("sort", "title", "order", "desc")),
			[]string{want[3], want[2], want[1], want[0]})

		env.setNow("2027-01-16T02:00:00Z")
		update(t, env.ctx, "subscriptions", ids["Beta"], 1, "notes", "改过")
		eq(t, listIDs(t, env.ctx, jscompat.Obj("sort", "updated"))[0], ids["Beta"])
		got := listIDs(t, env.ctx, jscompat.Obj("sort", "updated", "order", "asc"))
		eq(t, got[len(got)-1], ids["Beta"])
	})

	t.Run("SV5：无效的方向和游标返回校验错误", func(t *testing.T) {
		env := setup(t, defaultTestNow)
		_, err := ListSubscriptions(env.ctx, jscompat.Obj("order", "down"))
		expectError(t, err, CodeValidationFailed)
		_, err = ListSubscriptions(env.ctx, jscompat.Obj("cursor", "bm90LWEtY3Vyc29y"))
		expectError(t, err, CodeValidationFailed)
		// 换了排序依据后，旧游标的排序键段数对不上
		svc := createService(t, env.ctx)
		for range 3 {
			createSubscription(t, env.ctx, svc.ID)
		}
		page := must(ListSubscriptions(env.ctx, jscompat.Obj("sort", "title", "limit", 1)))(t)
		_, err = ListSubscriptions(env.ctx, jscompat.Obj("sort", "monthly", "cursor", *page.NextCursor))
		expectError(t, err, CodeValidationFailed)
	})
}

func usageOf(t *testing.T, c *Ctx, typ string) map[string]string {
	t.Helper()
	page := must(ListRecords(c, typ, ListOptions{WithCounts: true, IncludeArchived: true}))(t)
	out := map[string]string{}
	for _, it := range page.Items {
		out[stringOf(it.Value("id"))] = string(jscompat.MustMarshal(it.Value("usage_counts")))
	}
	return out
}

func TestUsageCounts(t *testing.T) {
	t.Run("SV16：分类、标签、服务、账号带使用次数，含已归档的引用，没有引用的为 0", func(t *testing.T) {
		env := setup(t, defaultTestNow)
		cat := create(t, env.ctx, "categories", "name", "效率")
		emptyCat := create(t, env.ctx, "categories", "name", "空分类")
		svc := createService(t, env.ctx, "category_id", cat.ID, "tags", []any{"录屏", "写作"})
		other := createService(t, env.ctx, "name", "示例服务 B", "category_id", cat.ID, "tags", []any{"写作"})
		must(DeleteRecord(env.ctx, "services", other.ID, DeleteOptions{Version: 1, Mode: "archive"}))(t)
		acc := create(t, env.ctx, "accounts", "service_id", svc.ID, "alias", "个人账号")
		create(t, env.ctx, "accounts", "service_id", svc.ID, "alias", "工作账号")
		createSubscription(t, env.ctx, svc.ID, "account_id", acc.ID)
		archived := createSubscription(t, env.ctx, svc.ID, "account_id", acc.ID)
		must(DeleteRecord(env.ctx, "subscriptions", archived.ID, DeleteOptions{Version: 1, Mode: "archive"}))(t)
		createSubscription(t, env.ctx, svc.ID)

		cats := usageOf(t, env.ctx, "categories")
		eq(t, cats[cat.ID], `{"services":2}`)
		eq(t, cats[emptyCat.ID], `{"services":0}`)

		tags := must(ListRecords(env.ctx, "tags", ListOptions{WithCounts: true}))(t)
		byName := map[string]string{}
		for _, it := range tags.Items {
			byName[stringOf(it.Value("name"))] = string(jscompat.MustMarshal(it.Value("usage_counts")))
		}
		eq(t, byName["写作"], `{"services":2}`)
		eq(t, byName["录屏"], `{"services":1}`)

		services := usageOf(t, env.ctx, "services")
		eq(t, services[svc.ID], `{"accounts":2,"subscriptions":3}`)
		eq(t, services[other.ID], `{"accounts":0,"subscriptions":0}`)
		eq(t, usageOf(t, env.ctx, "accounts")[acc.ID], `{"subscriptions":2}`)
	})

	t.Run("SV16：不带 with_counts 时不返回；不支持的类型返回校验错误", func(t *testing.T) {
		env := setup(t, defaultTestNow)
		create(t, env.ctx, "categories", "name", "效率")
		page := must(ListRecords(env.ctx, "categories", ListOptions{}))(t)
		_, has := page.Items[0].Get("usage_counts")
		eq(t, has, false)
		_, err := ListRecords(env.ctx, "payments", ListOptions{WithCounts: true})
		de := expectError(t, err, CodeValidationFailed)
		contains(t, de.Error(), "with_counts")
	})
}

func TestSubscriptionStatusCounts(t *testing.T) {
	t.Run("分页：status_counts 按搜索和其他筛选计数，不受使用状态和待核对筛选影响", func(t *testing.T) {
		env := setup(t, defaultTestNow)
		svc := createService(t, env.ctx, "name", "计数服务")
		other := createService(t, env.ctx, "name", "其他服务")
		claim := createSubscription(t, env.ctx, svc.ID, "usage_status", "pending_claim").ID
		activation := createSubscription(t, env.ctx, svc.ID, "usage_status", "pending_activation").ID
		createSubscription(t, env.ctx, svc.ID, "usage_status", "active")
		// 自动续费但不知道下次扣费日：有待核对事项
		createSubscription(t, env.ctx, svc.ID, "usage_status", "active", "renewal_mode", "auto")
		createSubscription(t, env.ctx, other.ID, "usage_status", "active")

		page := must(ListSubscriptions(env.ctx, jscompat.Obj("service_id", svc.ID, "usage_status", "active", "limit", 1)))(t)
		eq(t, page.Total, 2)
		eq(t, page.HasMore, true)
		eq(t, page.StatusCounts.All, 4)
		jsEqual(t, page.StatusCounts.UsageStatus, jscompat.Obj("pending_claim", 1, "pending_activation", 1, "trial", 0,
			"active", 2, "paused", 0, "expired", 0, "revoked", 0, "unknown", 0))
		eq(t, page.StatusCounts.NeedsAttention, 1)

		pending := listIDs(t, env.ctx, jscompat.Obj("usage_status_in", []any{"pending_claim", "pending_activation"}))
		eq(t, len(pending), 2)
		if !slices.Contains(pending, claim) || !slices.Contains(pending, activation) {
			t.Fatalf("应包含待领取和待激活：%v", pending)
		}
		eq(t, must(ListSubscriptions(env.ctx, jscompat.Obj("needs_attention", true)))(t).Total, 1)
		_, err := ListSubscriptions(env.ctx, jscompat.Obj("usage_status_in", []any{}))
		expectError(t, err, CodeValidationFailed)
		_, err = ListSubscriptions(env.ctx, jscompat.Obj("usage_status_in", []any{"pending"}))
		expectError(t, err, CodeValidationFailed)
	})
}
