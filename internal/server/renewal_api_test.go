package server

import (
	"strings"
	"testing"
	"time"

	"github.com/Zker67/tessera/internal/core"
	"github.com/Zker67/tessera/internal/jscompat"
)

// SV12 手动续费走真实 HTTP 和 MCP：计划支出与预计扣费分开返回，日历标 planned，旧字段名被拒绝。数据均为虚构。
func TestManualRenewalAPI(t *testing.T) {
	s := startServer(t, nil)
	loc, err := core.LoadZone("Asia/Shanghai")
	if err != nil {
		t.Fatal(err)
	}
	today := core.PlainDateOf(time.Now().In(loc))
	next := today.AddDays(5)

	svc := s.api("/api/records/services", callInit{method: "POST", json: jscompat.Obj("name", "手动续费服务")})
	svcID := get(svc.body, "id")

	// 旧字段名 auto_renew 不再接受
	old := s.api("/api/records/subscriptions", callInit{method: "POST", json: jscompat.Obj(
		"service_id", svcID, "auto_renew", "on")})
	expectEqual(t, "旧字段", old.status, 400)

	sub := s.api("/api/records/subscriptions", callInit{method: "POST", json: jscompat.Obj(
		"service_id", svcID, "usage_status", "active", "renewal_mode", "manual", "billing_cycle", "monthly",
		"next_charge_at", next.String(), "current_price_amount", "30", "current_price_currency", "CNY")})
	expectEqual(t, "create", sub.status, 201)
	subID := get(sub.body, "id").(string)

	detail := s.api("/api/subscriptions/"+subID, callInit{})
	expectEqual(t, "renewal_mode", get(detail.body, "subscription.renewal_mode"), "manual")
	expectEqual(t, "auto_charge", get(detail.body, "subscription.auto_charge"), false)
	expectEqual(t, "没有自动记账", len(items(detail.body, "payments")), 0)

	spending := s.api("/api/spending", callInit{})
	expectEqual(t, "spending", spending.status, 200)
	expectEqual(t, "forecast 不含手动续费", len(items(spending.body, "forecast.items")), 0)
	planned := items(spending.body, "planned.items")
	if len(planned) < 12 {
		t.Fatalf("计划支出应按月展开一年，实际 %d 项", len(planned))
	}
	expectEqual(t, "第一期", get(planned[0], "next_charge_at"), next.String())
	if len(items(spending.body, "overview.year_planned.totals")) == 0 {
		t.Fatal("今年的计划支出应有合计")
	}
	expectEqual(t, "year_projected", len(items(spending.body, "overview.year_projected.totals")), 0)

	cal := s.api("/api/calendar?month="+next.YearMonthString(), callInit{})
	expectEqual(t, "calendar", cal.status, 200)
	kinds := []any{}
	for _, day := range items(cal.body, "days") {
		for _, e := range items(day, "entries") {
			kinds = append(kinds, get(e, "kind"))
		}
	}
	if !contains(kinds, "planned") || contains(kinds, "scheduled") {
		t.Fatalf("日历应把手动续费标为 planned：%v", kinds)
	}
	if len(items(cal.body, "summary.planned.totals")) == 0 {
		t.Fatal("月度合计应给出计划支出")
	}

	upcoming := s.api("/api/upcoming?days=30", callInit{})
	events := []any{}
	for _, e := range items(upcoming.body, "events") {
		events = append(events, get(e, "event_type"))
	}
	if !contains(events, "manual_renewal") || contains(events, "charge") {
		t.Fatalf("近期事项应是手动续费而不是预计扣费：%v", events)
	}

	ren := s.api("/api/subscriptions/"+subID+"/renewal", callInit{method: "POST", json: jscompat.Obj(
		"renewal_mode", "none", "version", get(detail.body, "subscription.version"))})
	expectEqual(t, "renewal", ren.status, 200)
	expectEqual(t, "vendor_action_performed", get(ren.body, "vendor_action_performed"), false)
	spending = s.api("/api/spending", callInit{})
	expectEqual(t, "不再续费后没有计划支出", len(items(spending.body, "planned.items")), 0)

	// MCP：改回手动续费，摘要里 planned 单独返回，describe 列出新取值
	writer := s.mcp(s.token("write", "codex"))
	r := callTool(t, writer, "set_renewal_status", jscompat.Obj(
		"subscription_id", subID, "renewal_mode", "manual", "version", get(ren.body, "version")))
	if r.isError {
		t.Fatal(r.text)
	}
	if !strings.Contains(get(r.data, "note").(string), "计划支出") {
		t.Fatal(get(r.data, "note"))
	}
	sum := callTool(t, writer, "get_spending_summary", nil)
	if len(items(sum.data, "planned.items")) == 0 || len(items(sum.data, "forecast.items")) != 0 {
		t.Fatalf("MCP 摘要应把手动续费放在 planned：%s", sum.text)
	}
	schema := callTool(t, writer, "describe_schema", nil)
	expectEqual(t, "enum", len(items(schema.data, "enums.renewal_mode")), 5)
	if !contains(items(schema.data, "enums.renewal_mode"), "manual") || !contains(items(schema.data, "enums.reminder_event"), "manual_renewal") {
		t.Fatal(schema.text)
	}
}
