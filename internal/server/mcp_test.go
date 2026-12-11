package server

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/Zker67/tessera/internal/jscompat"
)

// 对应 Node 版服务端测试 mcp.test.ts（提交 bf6b048）：通用 MCP。

type toolCall struct {
	isError bool
	data    any // structuredContent
	text    string
}

func callTool(t *testing.T, cs *mcp.ClientSession, name string, args *jscompat.Object) toolCall {
	t.Helper()
	if args == nil {
		args = jscompat.NewObject()
	}
	res, err := cs.CallTool(context.Background(), &mcp.CallToolParams{Name: name, Arguments: json.RawMessage(jscompat.MustMarshal(args))})
	if err != nil {
		t.Fatalf("调用 %s 失败: %v", name, err)
	}
	out := toolCall{isError: res.IsError}
	if len(res.Content) > 0 {
		if tc, ok := res.Content[0].(*mcp.TextContent); ok {
			out.text = tc.Text
		}
	}
	if res.StructuredContent != nil {
		b, err := json.Marshal(res.StructuredContent)
		if err != nil {
			t.Fatal(err)
		}
		out.data, _ = jscompat.Decode(b)
	}
	return out
}

func TestMCP(t *testing.T) {
	s := startServer(t, nil)
	writer := s.mcp(s.token("write", "codex"))
	reader := s.mcp(s.token("read", "readonly-agent"))
	call := func(t *testing.T, cs *mcp.ClientSession, name string, kv ...any) toolCall {
		t.Helper()
		return callTool(t, cs, name, jscompat.Obj(kv...))
	}
	id := func(c toolCall) string { return get(c.data, "id").(string) }

	t.Run("工具列表包含查询与写入工具，并带只读标注", func(t *testing.T) {
		list, err := reader.ListTools(context.Background(), nil)
		if err != nil {
			t.Fatal(err)
		}
		byName := map[string]*mcp.Tool{}
		for _, tool := range list.Tools {
			byName[tool.Name] = tool
		}
		for _, n := range []string{"search_services", "list_subscriptions", "get_subscription", "get_balances",
			"get_upcoming_events", "get_spending_summary", "get_spending_analytics", "get_billing_calendar",
			"get_service_links", "create_record", "update_record",
			"delete_record", "record_balance", "set_renewal_status", "describe_schema"} {
			if byName[n] == nil {
				t.Fatalf("缺少工具 %s", n)
			}
		}
		if len(list.Tools) != 18 {
			t.Fatalf("工具数量 %d", len(list.Tools))
		}
		if !byName["list_subscriptions"].Annotations.ReadOnlyHint {
			t.Fatal("list_subscriptions 应为只读")
		}
		if d := byName["delete_record"].Annotations.DestructiveHint; d == nil || !*d {
			t.Fatal("delete_record 应标注 destructive")
		}
	})

	t.Run("按月统计与账单日历（只读令牌可用）", func(t *testing.T) {
		a := call(t, reader, "get_spending_analytics", "months_back", 1, "months_forward", 2)
		if a.isError {
			t.Fatalf("get_spending_analytics: %s", a.text)
		}
		expectEqual(t, "months", len(get(a.data, "months").([]any)), 3)
		c := call(t, reader, "get_billing_calendar", "month", "2027-02", "include_non_billing", true)
		if c.isError {
			t.Fatalf("get_billing_calendar: %s", c.text)
		}
		expectEqual(t, "month", get(c.data, "month"), "2027-02")
		bad := call(t, reader, "get_billing_calendar", "month", "2027-2")
		expectEqual(t, "bad month", bad.isError, true)
	})

	t.Run("无效令牌被拒绝（401）", func(t *testing.T) {
		if cs, err := connectMCP(s.baseURL, "tsr_invalid"); err == nil {
			cs.Close()
			t.Fatal("无效令牌不应连接成功")
		}
	})

	t.Run("MCP-A07 / AC-029：只读令牌写入被服务端拒绝，查询仍可进行", func(t *testing.T) {
		write := call(t, reader, "create_record", "type", "tags", "data", jscompat.Obj("name", "x"))
		expectEqual(t, "isError", write.isError, true)
		expectEqual(t, "code", get(write.data, "error.code"), "forbidden")
		read := call(t, reader, "list_records", "type", "tags")
		expectEqual(t, "isError", read.isError, false)
		for _, tag := range items(read.data, "items") {
			if get(tag, "name") == "x" {
				t.Fatal("只读令牌不应写入")
			}
		}
	})

	t.Run("MCP-A01 / AC-025：Agent 新增服务和订阅，界面接口看到同一记录；更新、归档有明确结果", func(t *testing.T) {
		svc := call(t, writer, "create_record", "type", "services", "data", jscompat.Obj("name", "MCP 示例服务", "tags", []any{"翻译"}))
		expectEqual(t, "result", get(svc.data, "result"), "created")
		acc := call(t, writer, "create_record", "type", "accounts", "data", jscompat.Obj("service_id", id(svc), "alias", "工作账号"))
		sub := call(t, writer, "create_record", "type", "subscriptions", "data", jscompat.Obj(
			"service_id", id(svc), "account_id", id(acc), "plan_name", "Team", "usage_status", "active"))
		ui := s.api("/api/subscriptions/"+id(sub), callInit{})
		expectEqual(t, "plan_name", get(ui.body, "subscription.plan_name"), "Team")
		expectEqual(t, "alias", get(ui.body, "subscription.account.alias"), "工作账号")
		expectEqual(t, "channel", get(ui.body, "history.0.channel"), "mcp")
		expectEqual(t, "actor", get(ui.body, "history.0.actor"), "MCP · codex")

		upd := call(t, writer, "update_record", "type", "subscriptions", "id", id(sub), "version", 1,
			"data", jscompat.Obj("plan_name", "Enterprise"))
		expectEqual(t, "result", get(upd.data, "result"), "updated")
		expectEqual(t, "version", get(upd.data, "version"), 2)
		expectEqual(t, "changed_fields", get(upd.data, "changed_fields"), []any{"plan_name"})
		archived := call(t, writer, "delete_record", "type", "subscriptions", "id", id(sub), "version", 2)
		expectEqual(t, "result", get(archived.data, "result"), "archived")
		if !strings.Contains(get(archived.data, "note").(string), "可以恢复") {
			t.Fatal(get(archived.data, "note"))
		}
		listed := s.api("/api/subscriptions?service_id="+id(svc), callInit{})
		expectEqual(t, "total", get(listed.body, "total"), 0)
	})

	t.Run("MCP-A02：维护标签和用途后，搜索立即反映", func(t *testing.T) {
		svc := call(t, writer, "create_record", "type", "services", "data", jscompat.Obj("name", "录屏工具"))
		call(t, writer, "create_record", "type", "subscriptions", "data", jscompat.Obj("service_id", id(svc), "usage_status", "active"))
		call(t, writer, "create_record", "type", "use_cases", "data", jscompat.Obj("service_id", id(svc), "title", "录制会议"))
		found := call(t, reader, "search_services", "q", "录制会议")
		var names []any
		for _, r := range items(found.data, "items") {
			names = append(names, get(r, "service.name"))
		}
		expectEqual(t, "names", names, []any{"录屏工具"})
	})

	t.Run("MCP-A03 / AC-026：超过单页上限时可继续取得全部结果，末页明确结束", func(t *testing.T) {
		svc := call(t, writer, "create_record", "type", "services", "data", jscompat.Obj("name", "分页服务"))
		for i := 0; i < 5; i++ {
			call(t, writer, "create_record", "type", "subscriptions", "data",
				jscompat.Obj("service_id", id(svc), "display_name", "分页 "+string(rune('0'+i))))
		}
		ids := map[any]bool{}
		var cursor any
		var last any
		for {
			last = call(t, reader, "list_subscriptions", "service_id", id(svc), "limit", 2, "cursor", cursor).data
			for _, item := range items(last, "items") {
				ids[get(item, "id")] = true
			}
			cursor = get(last, "next_cursor")
			if cursor == nil {
				break
			}
		}
		expectEqual(t, "count", len(ids), 5)
		expectEqual(t, "has_more", get(last, "has_more"), false)
		expectEqual(t, "total", get(last, "total"), 5)
	})

	t.Run("MCP-A05 / A06：付款重试只保留一条；相同 request_id 不同金额返回冲突", func(t *testing.T) {
		svc := call(t, writer, "create_record", "type", "services", "data", jscompat.Obj("name", "付款服务"))
		sub := call(t, writer, "create_record", "type", "subscriptions", "data", jscompat.Obj("service_id", id(svc)))
		data := jscompat.Obj("subscription_id", id(sub), "amount", "9.99", "currency", "USD", "paid_at", "2027-01-01")
		a := call(t, writer, "create_record", "type", "payments", "data", data, "request_id", "pay-xyz")
		b := call(t, writer, "create_record", "type", "payments", "data", data, "request_id", "pay-xyz")
		expectEqual(t, "id", id(b), id(a))
		expectEqual(t, "replayed", get(b.data, "replayed"), true)
		c := call(t, writer, "create_record", "type", "payments", "data", data.Clone().Set("amount", "19.99"), "request_id", "pay-xyz")
		expectEqual(t, "isError", c.isError, true)
		expectEqual(t, "code", get(c.data, "error.code"), "idempotency_conflict")
		list := call(t, reader, "list_records", "type", "payments", "filters", jscompat.Obj("subscription_id", id(sub)))
		expectEqual(t, "total", get(list.data, "total"), 1)
	})

	t.Run("MCP-A04 / A09：只改备注不影响余额；历史余额返回观测时间，不声称实时", func(t *testing.T) {
		svc := call(t, writer, "create_record", "type", "services", "data", jscompat.Obj("name", "积分服务"))
		sub := call(t, writer, "create_record", "type", "subscriptions", "data", jscompat.Obj("service_id", id(svc)))
		ent := call(t, writer, "create_record", "type", "entitlements", "data",
			jscompat.Obj("subscription_id", id(sub), "name", "积分", "unit", "credits"))
		call(t, writer, "record_balance", "entitlement_id", id(ent), "value", 500, "observed_at", "2027-10-20", "request_id", "obs-1")
		call(t, writer, "update_record", "type", "entitlements", "id", id(ent), "version", 1, "data", jscompat.Obj("notes", "改备注"))
		bal := call(t, reader, "get_balances", "entitlement_id", id(ent))
		latest := get(bal.data, "items.0.latest")
		expectEqual(t, "latest", []any{get(latest, "value"), get(latest, "observed_at"), get(latest, "value_kind")},
			[]any{500, "2027-10-20", "user_recorded"})
		if !strings.Contains(get(latest, "statement").(string), "截至 2027-10-20") {
			t.Fatal(get(latest, "statement"))
		}
	})

	t.Run("MCP-A08：读取后记录被界面修改，再写入返回版本冲突", func(t *testing.T) {
		svc := call(t, writer, "create_record", "type", "services", "data", jscompat.Obj("name", "冲突服务"))
		s.api("/api/records/services/"+id(svc), callInit{method: "PATCH",
			json: jscompat.Obj("version", 1, "data", jscompat.Obj("notes", "界面改了"))})
		r := call(t, writer, "update_record", "type", "services", "id", id(svc), "version", 1,
			"data", jscompat.Obj("description", "Agent 改"))
		expectEqual(t, "isError", r.isError, true)
		expectEqual(t, "code", get(r.data, "error.code"), "version_conflict")
		expectEqual(t, "notes", get(r.data, "error.details.current.notes"), "界面改了")
	})

	t.Run("MCP-A10 / AC-022：标记关闭自动续费只报告记录更新，不声称服务商已取消", func(t *testing.T) {
		svc := call(t, writer, "create_record", "type", "services", "data", jscompat.Obj("name", "续费服务"))
		call(t, writer, "create_record", "type", "links", "data", jscompat.Obj("service_id", id(svc), "kind", "cancel",
			"label", "取消续费", "url", "https://example.com/cancel"))
		sub := call(t, writer, "create_record", "type", "subscriptions", "data", jscompat.Obj("service_id", id(svc),
			"usage_status", "active", "renewal_mode", "auto", "end_at", "2099-12-31"))
		links := call(t, reader, "get_service_links", "subscription_id", id(sub))
		var cancelURL any
		for _, l := range items(links.data, "links") {
			if get(l, "kind") == "cancel" {
				cancelURL = get(l, "url")
			}
		}
		expectEqual(t, "cancel url", cancelURL, "https://example.com/cancel")
		r := call(t, writer, "set_renewal_status", "subscription_id", id(sub), "renewal_mode", "none", "version", 1, "note", "用户已在官网关闭")
		expectEqual(t, "vendor_action_performed", get(r.data, "vendor_action_performed"), false)
		if !strings.Contains(get(r.data, "note").(string), "没有向服务商执行任何取消操作") {
			t.Fatal(get(r.data, "note"))
		}
		expectEqual(t, "renewal_mode", get(r.data, "record.renewal_mode"), "none")
		detail := call(t, reader, "get_subscription", "id", id(sub))
		expectEqual(t, "availability", get(detail.data, "subscription.availability"), "available")
	})

	t.Run("MCP-A11：删除仍被引用的分类时，按规则解除关系并报告", func(t *testing.T) {
		cat := call(t, writer, "create_record", "type", "categories", "data", jscompat.Obj("name", "待删分类"))
		svc := call(t, writer, "create_record", "type", "services", "data", jscompat.Obj("name", "分类下的服务", "category_id", id(cat)))
		del := call(t, writer, "delete_record", "type", "categories", "id", id(cat), "version", 1)
		expectEqual(t, "entity_type", get(del.data, "affected.0.entity_type"), "services")
		expectEqual(t, "count", get(del.data, "affected.0.count"), 1)
		after := call(t, reader, "get_record", "type", "services", "id", id(svc))
		expectEqual(t, "category_id", get(after.data, "category_id"), nil)
	})

	t.Run("MCP-A12：通过 Agent 设置和停用提醒，与界面一致", func(t *testing.T) {
		svc := call(t, writer, "create_record", "type", "services", "data", jscompat.Obj("name", "提醒服务"))
		sub := call(t, writer, "create_record", "type", "subscriptions", "data",
			jscompat.Obj("service_id", id(svc), "usage_status", "active", "end_at", "2099-12-31"))
		rule := call(t, writer, "create_record", "type", "reminder_rules", "data",
			jscompat.Obj("subscription_id", id(sub), "event_type", "expiry", "lead_days", 30))
		jobs := call(t, reader, "list_reminders", "subscription_id", id(sub), "status", []any{"pending"})
		var events []any
		for _, j := range items(jobs.data, "items") {
			events = append(events, get(j, "event_type"))
		}
		expectEqual(t, "events", events, []any{"expiry"})
		call(t, writer, "update_record", "type", "reminder_rules", "id", id(rule), "version", 1, "data", jscompat.Obj("enabled", false))
		jobs = call(t, reader, "list_reminders", "subscription_id", id(sub), "status", []any{"pending"})
		expectEqual(t, "items", get(jobs.data, "items"), []any{})
		ui := s.api("/api/subscriptions/"+id(sub), callInit{})
		expectEqual(t, "enabled", get(ui.body, "reminder_rules.0.enabled"), false)
	})

	t.Run("describe_schema 返回字段、枚举和写入约定", func(t *testing.T) {
		all := call(t, reader, "describe_schema")
		if !strings.Contains(get(all.data, "conventions.unknown").(string), "不要填 0") {
			t.Fatal(get(all.data, "conventions.unknown"))
		}
		subs := call(t, reader, "describe_schema", "type", "subscriptions")
		if !get(subs.data, "create_schema.properties").(*jscompat.Object).Has("legacy_monthly_fee") {
			t.Fatal("create_schema 缺少 legacy_monthly_fee")
		}
	})

	t.Run("吊销令牌后不能再访问", func(t *testing.T) {
		token := s.token("read", "temp")
		list := s.api("/api/tokens", callInit{})
		var tokenID string
		for _, tk := range items(list.body, "") {
			if get(tk, "name") == "temp" {
				tokenID = get(tk, "id").(string)
			}
		}
		s.api("/api/tokens/"+tokenID+"/revoke", callInit{method: "POST"})
		if cs, err := connectMCP(s.baseURL, token); err == nil {
			cs.Close()
			t.Fatal("吊销后的令牌不应连接成功")
		}
	})
}
