package server

import (
	"testing"

	"github.com/Zker67/tessera/internal/jscompat"
)

// SV5 列表排序与 SV16 使用次数走真实 HTTP 和 MCP。数据均为虚构。
func TestListSortAndCountsAPI(t *testing.T) {
	s := startServer(t, nil)
	writer := s.mcp(s.token("write", "codex"))

	cat := s.api("/api/records/categories", callInit{method: "POST", json: jscompat.Obj("name", "示例分类")})
	svc := s.api("/api/records/services", callInit{method: "POST", json: jscompat.Obj(
		"name", "排序示例服务", "category_id", get(cat.body, "id"), "tags", []any{"示例标签"})})
	svcID := get(svc.body, "id")
	acc := s.api("/api/records/accounts", callInit{method: "POST", json: jscompat.Obj("service_id", svcID, "alias", "示例账号")})
	newSub := func(kv ...any) string {
		t.Helper()
		r := s.api("/api/records/subscriptions", callInit{method: "POST", json: jscompat.Obj(append([]any{"service_id", svcID}, kv...)...)})
		expectEqual(t, "create", r.status, 201)
		return get(r.body, "id").(string)
	}
	cheap := newSub("billing_cycle", "monthly", "current_price_amount", "5", "current_price_currency", "USD")
	unknown := newSub("account_id", get(acc.body, "id"))
	pricey := newSub("billing_cycle", "yearly", "current_price_amount", "240", "current_price_currency", "USD")
	ids := func(body any) []any {
		var out []any
		for _, it := range items(body, "items") {
			out = append(out, get(it, "id"))
		}
		return out
	}

	t.Run("SV5：sort=monthly 默认高到低，order=asc 反转金额，未知始终最后", func(t *testing.T) {
		desc := s.api("/api/subscriptions?sort=monthly", callInit{})
		expectEqual(t, "desc", ids(desc.body), []any{pricey, cheap, unknown})
		asc := s.api("/api/subscriptions?sort=monthly&order=asc", callInit{})
		expectEqual(t, "asc", ids(asc.body), []any{cheap, pricey, unknown})
		first := s.api("/api/subscriptions?sort=monthly&order=asc&limit=1", callInit{})
		cursor := get(first.body, "next_cursor").(string)
		rest := s.api("/api/subscriptions?sort=monthly&order=asc&limit=5&cursor="+cursor, callInit{})
		expectEqual(t, "第二页", ids(rest.body), []any{pricey, unknown})
		bad := s.api("/api/subscriptions?order=sideways", callInit{})
		expectEqual(t, "无效方向", bad.status, 400)
	})

	t.Run("分页：usage_status_in 用逗号分隔多个值；每页都带 status_counts", func(t *testing.T) {
		claim := newSub("usage_status", "pending_claim")
		r := s.api("/api/subscriptions?usage_status_in=pending_claim,pending_activation&limit=1", callInit{})
		expectEqual(t, "status", r.status, 200)
		expectEqual(t, "ids", ids(r.body), []any{claim})
		expectEqual(t, "all", get(r.body, "status_counts.all"), 4)
		expectEqual(t, "pending_claim", get(r.body, "status_counts.usage_status.pending_claim"), 1)
		bad := s.api("/api/subscriptions?usage_status_in=pending", callInit{})
		expectEqual(t, "无效状态", bad.status, 400)
		del := s.api("/api/records/subscriptions/"+claim+"?version=1&mode=delete", callInit{method: "DELETE"})
		expectEqual(t, "删除", del.status, 200)
	})

	t.Run("SV5：MCP list_subscriptions 支持同样的排序参数", func(t *testing.T) {
		res := callTool(t, writer, "list_subscriptions", jscompat.Obj("sort", "monthly", "order", "asc"))
		expectEqual(t, "isError", res.isError, false)
		expectEqual(t, "mcp asc", ids(res.data), []any{cheap, pricey, unknown})
	})

	t.Run("SV16：with_counts=true 返回 usage_counts；不支持的类型 400", func(t *testing.T) {
		services := s.api("/api/records/services?with_counts=true", callInit{})
		expectEqual(t, "service counts", get(services.body, "items.0.usage_counts"),
			jscompat.Obj("accounts", 1, "subscriptions", 3))
		expectEqual(t, "category counts", get(s.api("/api/records/categories?with_counts=true", callInit{}).body, "items.0.usage_counts"),
			jscompat.Obj("services", 1))
		expectEqual(t, "tag counts", get(s.api("/api/records/tags?with_counts=true", callInit{}).body, "items.0.usage_counts"),
			jscompat.Obj("services", 1))
		expectEqual(t, "account counts", get(s.api("/api/records/accounts?with_counts=true", callInit{}).body, "items.0.usage_counts"),
			jscompat.Obj("subscriptions", 1))
		plain := s.api("/api/records/services", callInit{})
		expectEqual(t, "默认不带", get(plain.body, "items.0.usage_counts"), nil)
		bad := s.api("/api/records/payments?with_counts=true", callInit{})
		expectEqual(t, "不支持", bad.status, 400)
	})

	t.Run("SV16：MCP list_records 支持 with_counts", func(t *testing.T) {
		res := callTool(t, writer, "list_records", jscompat.Obj("type", "services", "with_counts", true))
		expectEqual(t, "isError", res.isError, false)
		expectEqual(t, "mcp counts", get(res.data, "items.0.usage_counts.subscriptions"), 3)
	})
}
