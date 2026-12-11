package core

import (
	"strings"

	"github.com/Zker67/tessera/internal/jscompat"
)

// 本文件是 MCP 工具的参数 schema，对应 Node 版服务端 mcp.ts 里每个工具的 Zod inputSchema（提交 bf6b048）。
// 入口层用 ToolInputSchema 生成 tools/list 里的 inputSchema，用 ParseToolInput 在调用工具前校验参数：
// 提示文本、问题顺序、未声明字段的处理都与 TS SDK 用 Zod 校验时相同。

var (
	toolTypeSchema   = zdescribe(zenum(EntityTypes), "对象类型")
	toolCursorSchema = zdescribe(zopt(znull(zstr())), "上一页返回的 next_cursor；第一页不传")
	toolLimitSchema  = zdescribe(zopt(znum().int().min(1).max(100)), "每页条数，默认 50，最大 100")
)

var toolSchemas = map[string]*zObject{
	"describe_schema": zstripObject(field("type", zopt(toolTypeSchema))),
	"search_services": zstripObject(
		field("q", zdescribe(zopt(zstr()), "任务关键词，例如“录屏”")),
		field("tag", zopt(zstr())),
		field("category_id", zopt(zstr())),
		field("available_only", zopt(zbool())),
		field("cursor", toolCursorSchema),
		field("limit", toolLimitSchema),
	),
	"list_subscriptions": subscriptionQuerySchema,
	"get_subscription":   zstripObject(field("id", zdescribe(zstr(), "sub_ 开头的订阅 ID"))),
	"get_balances": zstripObject(
		field("subscription_id", zopt(zstr())),
		field("entitlement_id", zopt(zstr())),
	),
	"get_upcoming_events": zstripObject(
		field("days", zdescribe(zopt(znum().int().min(1).max(3650)), "向后查看的天数，默认 30")),
	),
	"get_spending_summary": zstripObject(
		field("from", zdescribe(zopt(zstr()), "统计实际支出的开始日期 YYYY-MM-DD")),
		field("to", zopt(zstr())),
		field("forecast_days", zopt(znum().int().min(1).max(3650))),
		field("display_currency", zopt(znull(zstr()))),
	),
	"get_spending_analytics": zstripObject(
		field("months_back", zdescribe(zopt(znum().int().min(1).max(24)), "本月之前的月数，默认 12")),
		field("months_forward", zdescribe(zopt(znum().int().min(1).max(24)), "含本月往后的月数，默认 12")),
		field("display_currency", zopt(znull(zstr()))),
	),
	"get_billing_calendar": zstripObject(
		field("month", zdescribe(zopt(zstr()), "月份 YYYY-MM，默认本月")),
		field("include_non_billing", zdescribe(zopt(zbool()), "同时列出到期、取消截止等非扣费事件")),
		field("display_currency", zopt(znull(zstr()))),
	),
	"get_service_links": zstripObject(
		field("service_id", zopt(zstr())),
		field("subscription_id", zopt(zstr())),
	),
	"list_reminders": zstripObject(
		field("status", zopt(zarray(zenum(ReminderJobStatusValues)))),
		field("channel", zdescribe(zopt(zstr()), "in_app（站内）或通知渠道 ID")),
		field("subscription_id", zopt(zstr())),
		field("order", zopt(zenum([]string{"asc", "desc"}))),
		field("cursor", toolCursorSchema),
		field("limit", toolLimitSchema),
	),
	"list_records": zstripObject(
		field("type", toolTypeSchema),
		field("filters", zopt(zrecord(zstr()))),
		field("include_archived", zopt(zbool())),
		field("with_counts", zdescribe(zopt(zbool()),
			"附带 usage_counts：分类 / 标签被几个服务用到，服务下有几个账号和订阅，账号下有几个订阅（含已归档）")),
		field("cursor", toolCursorSchema),
		field("limit", toolLimitSchema),
	),
	"get_record": zstripObject(field("type", toolTypeSchema), field("id", zstr())),
	"create_record": zstripObject(
		field("type", toolTypeSchema),
		field("data", zrecord(zUnknown{})),
		field("request_id", zopt(zstr().max(200))),
	),
	"update_record": zstripObject(
		field("type", toolTypeSchema),
		field("id", zstr()),
		field("version", znum().int()),
		field("data", zrecord(zUnknown{})),
	),
	"delete_record": zstripObject(
		field("type", toolTypeSchema),
		field("id", zstr()),
		field("version", znum().int()),
		field("mode", zopt(zenum([]string{"archive", "restore", "delete"}))),
	),
	"record_balance": zstripObject(
		field("entitlement_id", zstr()),
		field("value", znull(znum())),
		field("value_kind", zopt(zenum(ValueKindValues))),
		field("observed_at", znull(zstr())),
		field("source_note", zopt(znull(zstr()))),
		field("request_id", zopt(zstr().max(200))),
	),
	"set_renewal_status": zstripObject(
		field("subscription_id", zstr()),
		field("renewal_mode", zenum(RenewalModeValues)),
		field("version", znum().int()),
		field("checked_at", zdescribe(zopt(zstr()), "核对日期，默认今天")),
		field("note", zopt(zstr())),
		field("request_id", zopt(zstr().max(200))),
	),
}

// ToolInputSchema 返回工具参数的 JSON Schema，键顺序与 TS SDK 的 tools/list 相同：
// type、$schema，然后是 properties、required、additionalProperties。未知工具返回 nil。
func ToolInputSchema(name string) *jscompat.Object {
	s, ok := toolSchemas[name]
	if !ok {
		return nil
	}
	out := jscompat.Obj("type", "object", "$schema", "https://json-schema.org/draft/2020-12/schema")
	inner := s.jsonSchema()
	for _, k := range inner.Keys() {
		if k != "type" {
			out.Set(k, inner.Value(k))
		}
	}
	return out
}

// ParseToolInput 按工具的 schema 校验参数（nil 或 undefined 视为 {}）。
// 成功时返回解析后的参数（普通对象会丢弃未声明的字段）；失败时返回 TS SDK 的问题描述：
// 每个问题写成"路径: 提示"（没有路径时只有提示），用 ", " 连接。未知工具返回 problem "unknown tool"。
func ParseToolInput(name string, args any) (parsed *jscompat.Object, problem string) {
	s, ok := toolSchemas[name]
	if !ok {
		return nil, "unknown tool"
	}
	if args == nil || jscompat.IsUndefined(args) {
		args = jscompat.NewObject()
	}
	out, issues := s.parse(args)
	if len(issues) == 0 {
		return out, ""
	}
	parts := make([]string, len(issues))
	for i, is := range issues {
		if len(is.path) == 0 {
			parts[i] = is.message
		} else {
			parts[i] = strings.Join(is.path, ".") + ": " + is.message
		}
	}
	return nil, strings.Join(parts, ", ")
}

// ToolNames 返回已定义参数 schema 的工具名（无序）。
func ToolNames() []string {
	out := make([]string, 0, len(toolSchemas))
	for k := range toolSchemas {
		out = append(out, k)
	}
	return out
}
