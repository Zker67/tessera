package core

import (
	"sort"
	"testing"

	"github.com/Zker67/tessera/internal/jscompat"
)

// 对应 Node 版核心测试 records.test.ts「通用增删改查」（提交 bf6b048）。
func TestRecords(t *testing.T) {
	t.Run("缺少名称时给出字段级校验提示", func(t *testing.T) {
		env := setup(t, defaultTestNow)
		_, err := CreateRecord(env.ctx, "services", jscompat.Obj("name", ""), CreateOptions{})
		de := expectError(t, err, CodeValidationFailed)
		contains(t, string(jscompat.MustMarshal(de.Details)), "name")
	})

	t.Run("未知字段被拒绝，而不是被静默忽略", func(t *testing.T) {
		env := setup(t, defaultTestNow)
		_, err := CreateRecord(env.ctx, "services", jscompat.Obj("name", "X", "colour", "red"), CreateOptions{})
		de := expectError(t, err, CodeValidationFailed)
		contains(t, de.Message, "colour")
	})

	t.Run("MCP-A04：只更新备注时，其他字段保持不变", func(t *testing.T) {
		env := setup(t, defaultTestNow)
		svc := createService(t, env.ctx)
		sub := createSubscription(t, env.ctx, svc.ID,
			"plan_name", "Pro", "end_at", "2027-12-31", "current_price_amount", "20", "current_price_currency", "usd")
		updated := update(t, env.ctx, "subscriptions", sub.ID, 1, "notes", "备注")
		eq(t, updated.Result, "updated")
		jsEqual(t, updated.ChangedFields, []string{"notes"})
		eq(t, recField(updated, "plan_name"), any("Pro"))
		eq(t, recField(updated, "end_at"), any("2027-12-31"))
		eq(t, recField(updated, "current_price_amount"), any("20.00"))
		eq(t, recField(updated, "current_price_currency"), any("USD"))
	})

	t.Run("显式 null 清空可空字段；相同内容返回 unchanged 且不增加版本", func(t *testing.T) {
		env := setup(t, defaultTestNow)
		svc := createService(t, env.ctx, "description", "简介")
		cleared := update(t, env.ctx, "services", svc.ID, 1, "description", nil)
		eq(t, recField(cleared, "description"), nil)
		again := update(t, env.ctx, "services", svc.ID, 2, "description", nil)
		eq(t, again.Result, "unchanged")
		eq(t, val(t, again.Version), 2)
	})

	t.Run("必填字段不能被清空", func(t *testing.T) {
		env := setup(t, defaultTestNow)
		svc := createService(t, env.ctx)
		_, err := UpdateRecord(env.ctx, "services", svc.ID, jscompat.Obj("name", nil), UpdateOptions{Version: 1})
		expectError(t, err, CodeValidationFailed)
	})

	t.Run("AC-028：基于过期版本的更新返回冲突，不覆盖另一端的新修改", func(t *testing.T) {
		env := setup(t, defaultTestNow)
		svc := createService(t, env.ctx)
		update(t, env.ctx, "services", svc.ID, 1, "notes", "另一端写入")
		_, err := UpdateRecord(env.ctx, "services", svc.ID, jscompat.Obj("description", "旧页面提交"), UpdateOptions{Version: 1})
		de := expectError(t, err, CodeVersionConflict)
		current := de.Details.Value("current").(*jscompat.Object)
		eq(t, current.Value("notes"), any("另一端写入"))
		eq(t, must(GetRecord(env.ctx, "services", svc.ID))(t).Value("description"), nil)
	})

	t.Run("MCP-A05 / AC-027：相同 request_id 重试不产生重复记录，返回同一 ID", func(t *testing.T) {
		env := setup(t, defaultTestNow)
		svc := createService(t, env.ctx)
		sub := createSubscription(t, env.ctx, svc.ID)
		input := jscompat.Obj("subscription_id", sub.ID, "amount", "100", "currency", "CNY", "paid_at", "2027-01-02")
		first := must(CreateRecord(env.ctx, "payments", input, CreateOptions{RequestID: "pay-1"}))(t)
		retry := must(CreateRecord(env.ctx, "payments", input, CreateOptions{RequestID: "pay-1"}))(t)
		eq(t, retry.ID, first.ID)
		eq(t, val(t, retry.Replayed), true)
		page := must(ListRecords(env.ctx, "payments", ListOptions{Filters: jscompat.Obj("subscription_id", sub.ID)}))(t)
		eq(t, page.Total, 1)
	})

	t.Run("MCP-A06：相同 request_id 但内容不同返回冲突，不新增", func(t *testing.T) {
		env := setup(t, defaultTestNow)
		svc := createService(t, env.ctx)
		sub := createSubscription(t, env.ctx, svc.ID)
		must(CreateRecord(env.ctx, "payments", jscompat.Obj("subscription_id", sub.ID, "amount", "100", "currency", "CNY"),
			CreateOptions{RequestID: "pay-1"}))(t)
		_, err := CreateRecord(env.ctx, "payments", jscompat.Obj("subscription_id", sub.ID, "amount", "200", "currency", "CNY"),
			CreateOptions{RequestID: "pay-1"})
		expectError(t, err, CodeIdempotencyConflict)
		eq(t, must(ListRecords(env.ctx, "payments", ListOptions{}))(t).Total, 1)
	})

	t.Run("不同身份使用相同 request_id 互不影响", func(t *testing.T) {
		env := setup(t, defaultTestNow)
		svc := createService(t, env.ctx)
		agent := env.as(Actor{Channel: ChannelMCP, ID: "tok_1", Label: "agent"})
		a := must(CreateRecord(env.ctx, "tags", jscompat.Obj("name", "a"), CreateOptions{RequestID: "same"}))(t)
		b := must(CreateRecord(agent, "tags", jscompat.Obj("name", "b"), CreateOptions{RequestID: "same"}))(t)
		if a.ID == b.ID {
			t.Fatalf("两个身份的记录 ID 不应相同")
		}
		if svc.ID == "" {
			t.Fatalf("服务 ID 不应为空")
		}
	})

	t.Run("MCP-A11：删除仍被引用的分类时，服务改为未分类而不是被删除", func(t *testing.T) {
		env := setup(t, defaultTestNow)
		cat := create(t, env.ctx, "categories", "name", "视频")
		svc := createService(t, env.ctx, "category_id", cat.ID)
		result := must(DeleteRecord(env.ctx, "categories", cat.ID, DeleteOptions{Version: 1}))(t)
		eq(t, result.Result, "deleted")
		jsEqual(t, result.Affected, []Dependency{{EntityType: "services", Count: 1, IDs: []string{svc.ID}}})
		eq(t, must(GetRecord(env.ctx, "services", svc.ID))(t).Value("category_id"), nil)
	})

	t.Run("删除仍有订阅的账号会被拒绝，并列出依赖", func(t *testing.T) {
		env := setup(t, defaultTestNow)
		svc := createService(t, env.ctx)
		acc := create(t, env.ctx, "accounts", "service_id", svc.ID, "alias", "个人")
		sub := createSubscription(t, env.ctx, svc.ID, "account_id", acc.ID)
		_, err := DeleteRecord(env.ctx, "accounts", acc.ID, DeleteOptions{Version: 1, Mode: "delete"})
		de := expectError(t, err, CodeDependencyConflict)
		contains(t, string(jscompat.MustMarshal(de.Details)), sub.ID)
	})

	t.Run("AC-025：订阅默认归档，可恢复；硬删除会一并删除自己的权益和付款并说明", func(t *testing.T) {
		env := setup(t, defaultTestNow)
		svc := createService(t, env.ctx)
		sub := createSubscription(t, env.ctx, svc.ID)
		create(t, env.ctx, "entitlements", "subscription_id", sub.ID, "name", "积分")
		create(t, env.ctx, "payments", "subscription_id", sub.ID, "amount", "1", "currency", "USD")
		archived := must(DeleteRecord(env.ctx, "subscriptions", sub.ID, DeleteOptions{Version: 1}))(t)
		eq(t, archived.Result, "archived")
		eq(t, must(ListRecords(env.ctx, "subscriptions", ListOptions{}))(t).Total, 0)
		eq(t, must(ListRecords(env.ctx, "subscriptions", ListOptions{IncludeArchived: true}))(t).Total, 1)
		restored := must(DeleteRecord(env.ctx, "subscriptions", sub.ID, DeleteOptions{Version: 2, Mode: "restore"}))(t)
		eq(t, restored.Result, "restored")
		deleted := must(DeleteRecord(env.ctx, "subscriptions", sub.ID, DeleteOptions{Version: 3, Mode: "delete"}))(t)
		eq(t, deleted.Result, "deleted")
		var types []string
		for _, a := range val(t, deleted.Affected) {
			types = append(types, a.EntityType)
		}
		sort.Strings(types)
		jsEqual(t, types, []string{"entitlements", "payments"})
		eq(t, must(ListRecords(env.ctx, "payments", ListOptions{}))(t).Total, 0)
	})

	t.Run("AC-026：游标分页不漏项、不重复，末页明确结束", func(t *testing.T) {
		env := setup(t, defaultTestNow)
		for i := 0; i < 7; i++ {
			create(t, env.ctx, "tags", "name", "t"+itoa(i))
		}
		seen := map[string]bool{}
		var cursor any
		pages := 0
		for {
			page := must(ListRecords(env.ctx, "tags", ListOptions{Limit: 3, Cursor: cursor}))(t)
			eq(t, page.Total, 7)
			for _, item := range page.Items {
				seen[item.Value("id").(string)] = true
			}
			pages++
			if !page.HasMore {
				isNil(t, page.NextCursor)
			}
			if page.NextCursor == nil {
				break
			}
			cursor = *page.NextCursor
		}
		eq(t, pages, 3)
		eq(t, len(seen), 7)
	})

	t.Run("AC-030：重要写入记录操作者、入口、时间和变更内容", func(t *testing.T) {
		env := setup(t, defaultTestNow)
		svc := createService(t, env.ctx)
		agent := env.as(Actor{Channel: ChannelMCP, ID: "tok_1", Label: "MCP · agent"})
		sub := createSubscription(t, agent, svc.ID, "end_at", "2027-06-30")
		update(t, env.ctx, "subscriptions", sub.ID, 1, "end_at", "2027-12-31", "renewal_mode", "none")
		log := must(queryRows[AuditEntry](env.ctx, tblAuditLog, `WHERE "audit_log"."entity_id" = ?`, sub.ID))(t)
		var pairs [][]string
		for _, l := range log {
			pairs = append(pairs, []string{l.Action, l.Channel})
		}
		jsEqual(t, pairs, [][]string{{"create", "mcp"}, {"update", "ui"}})
		changes := must(log[1].Changes.Decode())(t).(*jscompat.Object)
		jsEqual(t, changes.Value("end_at"), []any{"2027-06-30", "2027-12-31"})
		jsEqual(t, changes.Value("renewal_mode"), []any{"unknown", "none"})
		eq(t, log[0].Actor, "MCP · agent")
		eq(t, log[1].At, FormatInstant(env.now))
	})

	t.Run("服务标签按完整列表替换，改名后关系不丢", func(t *testing.T) {
		env := setup(t, defaultTestNow)
		svc := createService(t, env.ctx, "tags", []any{"录屏", "视频"})
		jsEqual(t, must(GetRecord(env.ctx, "services", svc.ID))(t).Value("tags"), []string{"录屏", "视频"})
		var tagID string
		for _, x := range must(ListRecords(env.ctx, "tags", ListOptions{}))(t).Items {
			if x.Value("name") == "录屏" {
				tagID = x.Value("id").(string)
			}
		}
		update(t, env.ctx, "tags", tagID, 1, "name", "屏幕录制")
		want := []string{"视频", "屏幕录制"}
		sort.Slice(want, func(i, j int) bool { return jscompat.CompareUTF16(want[i], want[j]) < 0 })
		jsEqual(t, must(GetRecord(env.ctx, "services", svc.ID))(t).Value("tags"), want)
		update(t, env.ctx, "services", svc.ID, 1, "tags", []any{})
		jsEqual(t, must(GetRecord(env.ctx, "services", svc.ID))(t).Value("tags"), []string{})
	})

	t.Run("账号必须属于订阅的服务", func(t *testing.T) {
		env := setup(t, defaultTestNow)
		a := createService(t, env.ctx, "name", "A")
		b := createService(t, env.ctx, "name", "B")
		acc := create(t, env.ctx, "accounts", "service_id", b.ID, "alias", "工作")
		_, err := CreateRecord(env.ctx, "subscriptions", jscompat.Obj("service_id", a.ID, "account_id", acc.ID), CreateOptions{})
		expectError(t, err, CodeValidationFailed)
	})
}
