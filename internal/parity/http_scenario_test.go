package parity

import (
	"fmt"
	"net/url"
	"regexp"
	"strings"

	"github.com/Zker67/tessera/internal/jscompat"
)

var cookiePattern = regexp.MustCompile(`tessera_session=[^;]*`)

// runHTTPScenario 是两端执行的同一组请求。后面的请求用到的 ID、版本号、令牌都从本端前面的响应里取。
func runHTTPScenario(tg *target) {
	obj := jscompat.Obj
	q := url.QueryEscape

	// ---------- 健康检查、登录、会话 ----------
	tg.req("健康检查", "GET", "/api/health", reqOpts{auth: "none"})
	tg.req("健康检查 HEAD", "HEAD", "/api/health", reqOpts{auth: "none"})
	tg.req("健康检查 大写路径加斜杠", "GET", "/API/HEALTH/", reqOpts{auth: "none"})
	tg.req("健康检查 条件请求", "GET", "/api/health", reqOpts{auth: "none",
		headers: map[string]string{"If-None-Match": `W/"23-WoHzlKB1dHv/ykUm9a51VrfWlsE"`}})
	tg.req("未登录访问业务接口", "GET", "/api/subscriptions", reqOpts{auth: "none"})
	tg.req("密码错误", "POST", "/api/auth/login", reqOpts{auth: "none", json: obj("password", "wrong-password")})
	tg.req("登录 请求体不是 JSON", "POST", "/api/auth/login", reqOpts{auth: "none", raw: "{bad", ctype: "application/json"})
	tg.req("登录 纯文本请求体", "POST", "/api/auth/login", reqOpts{auth: "none", raw: "password", ctype: "text/plain"})
	tg.req("登录 请求体是数组", "POST", "/api/auth/login", reqOpts{auth: "none", raw: "[1]", ctype: "application/json"})
	tg.req("登录 请求体是字符串", "POST", "/api/auth/login", reqOpts{auth: "none", raw: `"x"`, ctype: "application/json"})
	tg.req("登录 不支持的字符集", "POST", "/api/auth/login", reqOpts{auth: "none", raw: "{}", ctype: "application/json; charset=latin1"})
	tg.req("登录 GET 方法", "GET", "/api/auth/login", reqOpts{auth: "none"})
	tg.req("会话 未登录", "GET", "/api/auth/session", reqOpts{auth: "none"})
	tg.req("登录", "POST", "/api/auth/login", reqOpts{auth: "none", json: obj("password", parityPassword)})
	if c := cookiePattern.FindString(tg.lastCookie); c != "" {
		tg.cookie = c
	}
	tg.req("会话 Cookie", "GET", "/api/auth/session", reqOpts{})
	tg.req("会话 坏 Cookie 编码", "GET", "/api/auth/session", reqOpts{auth: "none",
		headers: map[string]string{"Cookie": "tessera_session=%E0%A4%A"}})

	// ---------- App 设备令牌 ----------
	app := tg.req("换取 App 令牌", "POST", "/api/auth/app-token", reqOpts{auth: "none",
		json: obj("password", parityPassword, "device_name", "对照手机", "platform", "android")})
	appToken := pstr(app, "token")
	appDevice := pstr(app, "device.id")
	tg.req("换取 App 令牌 平台不合法", "POST", "/api/auth/app-token", reqOpts{auth: "none",
		json: obj("password", parityPassword, "device_name", "x", "platform", "ios", "extra", 1)})
	tg.req("换取 App 令牌 密码错误", "POST", "/api/auth/app-token", reqOpts{auth: "none",
		json: obj("password", "nope", "device_name", "x", "platform", "android")})
	tg.req("会话 App 令牌", "GET", "/api/auth/session", reqOpts{auth: "Bearer " + appToken})
	tg.req("会话 无效 App 令牌", "GET", "/api/auth/session", reqOpts{auth: "Bearer tsa_not-a-real-token"})
	tg.req("App 令牌读订阅", "GET", "/api/subscriptions?limit=2", reqOpts{auth: "Bearer " + appToken})
	tg.req("App 令牌写入 带其他来源", "POST", "/api/records/tags", reqOpts{auth: "Bearer " + appToken,
		json: obj("name", "App 写入"), headers: map[string]string{"Origin": "https://other.example.com"}})
	tg.req("Authorization 头格式错误", "GET", "/api/subscriptions", reqOpts{auth: "Basic xyz"})
	tg.req("Authorization 无效令牌不回退 Cookie", "GET", "/api/subscriptions", reqOpts{auth: "Bearer tsa_invalid",
		headers: map[string]string{"Cookie": tg.cookie}})

	// ---------- 元数据 ----------
	tg.req("元数据", "GET", "/api/meta", reqOpts{})
	tg.req("元数据 payments", "GET", "/api/meta/payments", reqOpts{})
	tg.req("元数据 未知类型", "GET", "/api/meta/nope", reqOpts{})

	// ---------- 订阅视图 ----------
	subs := tg.req("订阅列表", "GET", "/api/subscriptions", reqOpts{})
	snapSub := pstr(subs, "items.0.id")
	tg.req("订阅列表 分页", "GET", "/api/subscriptions?limit=3&sort=next_event", reqOpts{})
	tg.req("订阅列表 待核对", "GET", "/api/subscriptions?needs_attention=true&include_archived=false", reqOpts{})
	tg.req("订阅列表 关键词", "GET", "/api/subscriptions?q="+q("写作"), reqOpts{})
	tg.req("订阅列表 limit 非数字", "GET", "/api/subscriptions?limit=abc", reqOpts{})
	tg.req("订阅列表 limit 空格", "GET", "/api/subscriptions?limit=%20", reqOpts{})
	tg.req("订阅列表 未知参数", "GET", "/api/subscriptions?bogus=1&tag=a&tag=b", reqOpts{})
	tg.req("订阅列表 布尔非法", "GET", "/api/subscriptions?needs_attention=yes", reqOpts{})
	tg.req("订阅详情", "GET", "/api/subscriptions/"+snapSub, reqOpts{})
	tg.req("订阅详情 不存在", "GET", "/api/subscriptions/sub_missing", reqOpts{})
	tg.req("服务搜索", "GET", "/api/search/services?q="+q("写作"), reqOpts{})
	tg.req("服务搜索 包括不可用", "GET", "/api/search/services?available_only=false&limit=2", reqOpts{})
	tg.req("入口 按订阅", "GET", "/api/links?subscription_id="+snapSub, reqOpts{})
	tg.req("入口 缺参数", "GET", "/api/links", reqOpts{})
	tg.req("待处理事项", "GET", "/api/upcoming?days=30", reqOpts{})
	tg.req("待处理事项 默认", "GET", "/api/upcoming", reqOpts{})
	tg.req("待处理事项 天数非法", "GET", "/api/upcoming?days=0", reqOpts{})
	tg.req("费用", "GET", "/api/spending", reqOpts{})
	tg.req("费用 不换算", "GET", "/api/spending?display_currency=none&forecast_days=90", reqOpts{})
	tg.req("费用 日期范围", "GET", "/api/spending?from=2026-01-01&to=2026-12-31&display_currency=USD", reqOpts{})
	tg.req("费用 日期非法", "GET", "/api/spending?from=2026-13-01", reqOpts{})
	tg.req("费用 预测天数非数字", "GET", "/api/spending?forecast_days=x", reqOpts{})
	tg.req("余额 按订阅", "GET", "/api/balances?subscription_id="+snapSub, reqOpts{})
	tg.req("余额 缺参数", "GET", "/api/balances", reqOpts{})

	// ---------- 通用记录 ----------
	tg.req("记录列表 services", "GET", "/api/records/services?limit=3", reqOpts{})
	tg.req("记录列表 tags", "GET", "/api/records/tags", reqOpts{})
	tg.req("记录列表 含归档", "GET", "/api/records/subscriptions?include_archived=true&limit=2", reqOpts{})
	tg.req("记录列表 未知类型", "GET", "/api/records/nope", reqOpts{})
	tg.req("记录列表 筛选字段不支持", "GET", "/api/records/services?bogus=x", reqOpts{})
	tg.req("记录列表 筛选", "GET", "/api/records/accounts?service_id="+pstr(subs, "items.0.service.id"), reqOpts{})
	ents := tg.req("记录列表 entitlements", "GET", "/api/records/entitlements?limit=1", reqOpts{})
	snapEnt := pstr(ents, "items.0.id")
	svc := tg.req("新建服务", "POST", "/api/records/services", reqOpts{json: obj("name", "对照服务", "tags", []any{"写作", "对照"})})
	svcID := pstr(svc, "id")
	key := map[string]string{"Idempotency-Key": "parity-create-1"}
	subData := obj("service_id", svcID, "plan_name", "Pro", "usage_status", "active", "end_at", "2099-12-31",
		"current_price_amount", "9.9", "current_price_currency", "usd", "billing_cycle", "monthly")
	sub := tg.req("新建订阅 带幂等键", "POST", "/api/records/subscriptions", reqOpts{json: subData, headers: key})
	subID := pstr(sub, "id")
	tg.req("新建订阅 幂等重放", "POST", "/api/records/subscriptions", reqOpts{json: subData, headers: key})
	tg.req("新建订阅 幂等键冲突", "POST", "/api/records/subscriptions", reqOpts{json: subData.Clone().Set("plan_name", "Max"), headers: key})
	tg.req("读取订阅记录", "GET", "/api/records/subscriptions/"+subID, reqOpts{})
	tg.req("读取记录 不存在", "GET", "/api/records/subscriptions/sub_missing", reqOpts{})
	tg.req("读取记录 参数解码失败", "GET", "/api/records/subscriptions/%E0%A4", reqOpts{})
	tg.req("更新订阅", "PATCH", "/api/records/subscriptions/"+subID, reqOpts{json: obj("version", 1, "data", obj("notes", "新备注"))})
	tg.req("更新订阅 版本冲突", "PATCH", "/api/records/subscriptions/"+subID, reqOpts{json: obj("version", 1, "data", obj("plan_name", "Max"))})
	tg.req("更新订阅 缺版本", "PATCH", "/api/records/subscriptions/"+subID, reqOpts{json: obj("data", obj("notes", "x"))})
	tg.req("更新订阅 无变化", "PATCH", "/api/records/subscriptions/"+subID, reqOpts{json: obj("version", 2, "data", obj("notes", "新备注"))})
	tg.req("更新订阅 字段非法", "PATCH", "/api/records/subscriptions/"+subID, reqOpts{json: obj("version", 2, "data", obj("end_at", "2027-02-30", "bogus", 1))})
	tg.req("新建订阅 校验失败", "POST", "/api/records/subscriptions", reqOpts{json: obj("service_id", "svc_nope", "end_at", "2027-02-30")})
	tg.req("新建 请求体是数组", "POST", "/api/records/tags", reqOpts{raw: "[]", ctype: "application/json"})
	tg.req("新建 无请求体", "POST", "/api/records/tags", reqOpts{})
	tg.req("新建 空 JSON 请求体", "POST", "/api/records/tags", reqOpts{raw: "", ctype: "application/json", headers: map[string]string{"Content-Length": "0"}})
	tg.req("新建 跨站来源", "POST", "/api/records/tags", reqOpts{json: obj("name", "evil"), headers: map[string]string{"Origin": "https://evil.example.com"}})
	tg.req("新建 同源", "POST", "/api/records/tags", reqOpts{json: obj("name", "同源标签"),
		headers: map[string]string{"Origin": strings.Replace(tg.base, "127.0.0.1", "127.0.0.1", 1)}})
	tg.req("新建 Origin 无法解析", "POST", "/api/records/tags", reqOpts{json: obj("name", "x"), headers: map[string]string{"Origin": "null"}})
	pay := tg.req("新建付款", "POST", "/api/records/payments", reqOpts{json: obj("subscription_id", subID, "amount", "9.90",
		"currency", "USD", "paid_at", "2026-11-30", "coverage_start", "2026-11-30", "coverage_end", "2026-12-29")})
	tg.req("新建退款", "POST", "/api/records/payments", reqOpts{json: obj("subscription_id", subID, "kind", "refund",
		"amount", "1", "currency", "USD", "paid_at", "2026-12-01", "refund_of_payment_id", pstr(pay, "id"))})
	tg.req("新建付款 金额非法", "POST", "/api/records/payments", reqOpts{json: obj("subscription_id", subID, "amount", "abc", "currency", "USD")})
	tg.req("归档订阅", "DELETE", "/api/records/subscriptions/"+subID+"?version=3", reqOpts{})
	tg.req("恢复订阅", "DELETE", "/api/records/subscriptions/"+subID+"?version=4&mode=restore", reqOpts{})
	tg.req("删除 缺版本", "DELETE", "/api/records/subscriptions/"+subID, reqOpts{})
	tg.req("删除 版本非数字", "DELETE", "/api/records/subscriptions/"+subID+"?version=abc", reqOpts{})
	tg.req("删除仍被引用的服务", "DELETE", "/api/records/services/"+svcID+"?version=1&mode=delete", reqOpts{})
	tmp := tg.req("新建临时标签", "POST", "/api/records/tags", reqOpts{json: obj("name", "临时")})
	tg.req("硬删除标签", "DELETE", "/api/records/tags/"+pstr(tmp, "id")+"?version=1", reqOpts{})

	// ---------- 续费、余额 ----------
	tg.req("改续费状态", "POST", "/api/subscriptions/"+subID+"/renewal", reqOpts{json: obj("auto_renew", "off", "version", 5,
		"note", "已在官网关闭"), headers: map[string]string{"Idempotency-Key": "parity-renew-1"}})
	tg.req("改续费状态 重放", "POST", "/api/subscriptions/"+subID+"/renewal", reqOpts{json: obj("auto_renew", "off", "version", 5,
		"note", "已在官网关闭"), headers: map[string]string{"Idempotency-Key": "parity-renew-1"}})
	tg.req("改续费状态 版本冲突", "POST", "/api/subscriptions/"+subID+"/renewal", reqOpts{json: obj("auto_renew", "on", "version", 1)})
	tg.req("改续费状态 枚举非法", "POST", "/api/subscriptions/"+subID+"/renewal", reqOpts{json: obj("auto_renew", "maybe", "version", 6)})
	balKey := map[string]string{"Idempotency-Key": "parity-balance-1"}
	balance := obj("entitlement_id", snapEnt, "value", 123.5, "observed_at", "2026-12-01T08:00:00Z", "source_note", "对照")
	tg.req("记录余额", "POST", "/api/balances", reqOpts{json: balance, headers: balKey})
	tg.req("记录余额 重放", "POST", "/api/balances", reqOpts{json: balance, headers: balKey})
	tg.req("记录余额 未知值", "POST", "/api/balances", reqOpts{json: obj("entitlement_id", snapEnt, "value", nil, "observed_at", nil)})
	tg.req("记录余额 缺字段", "POST", "/api/balances", reqOpts{json: obj("entitlement_id", snapEnt)})
	tg.req("余额 按权益", "GET", "/api/balances?entitlement_id="+snapEnt, reqOpts{})

	// ---------- 提醒任务 ----------
	tg.req("提醒任务", "GET", "/api/reminder-jobs", reqOpts{})
	sent := tg.req("提醒任务 已发送", "GET", "/api/reminder-jobs?status=sent,failed&limit=5", reqOpts{})
	tg.req("提醒任务 未确认", "GET", "/api/reminder-jobs?unacknowledged_only=true&order=desc&limit=3", reqOpts{})
	tg.req("提醒任务 状态非法", "GET", "/api/reminder-jobs?status=bogus", reqOpts{})
	if job := pstr(sent, "items.0.id"); job != "" {
		tg.req("确认提醒", "POST", "/api/reminder-jobs/"+job+"/acknowledge", reqOpts{})
		tg.req("重试提醒", "POST", "/api/reminder-jobs/"+job+"/retry", reqOpts{})
	}
	tg.req("重试提醒 不存在", "POST", "/api/reminder-jobs/job_missing/retry", reqOpts{})

	// ---------- 设置、令牌、设备、历史 ----------
	tg.req("设置", "GET", "/api/settings", reqOpts{})
	tg.req("修改设置", "PATCH", "/api/settings", reqOpts{json: obj("display_currency", "USD", "balance_stale_days", 40)})
	tg.req("修改设置 非法", "PATCH", "/api/settings", reqOpts{json: obj("time_zone", "Mars/Base")})
	tg.req("修改设置 未知字段", "PATCH", "/api/settings", reqOpts{json: obj("bogus", 1)})
	write := tg.req("新建写令牌", "POST", "/api/tokens", reqOpts{json: obj("name", "对照写", "scope", "write")})
	read := tg.req("新建读令牌", "POST", "/api/tokens", reqOpts{json: obj("name", "对照读", "scope", "read")})
	tg.req("新建令牌 范围非法", "POST", "/api/tokens", reqOpts{json: obj("name", "x", "scope", "admin")})
	temp := tg.req("新建临时令牌", "POST", "/api/tokens", reqOpts{json: obj("name", "临时", "scope", "read")})
	tg.req("令牌列表", "GET", "/api/tokens", reqOpts{})
	tg.req("吊销令牌", "POST", "/api/tokens/"+pstr(temp, "id")+"/revoke", reqOpts{})
	tg.req("吊销令牌 不存在", "POST", "/api/tokens/tok_missing/revoke", reqOpts{})
	tg.req("MCP 令牌访问 /api", "GET", "/api/subscriptions", reqOpts{auth: "Bearer " + pstr(write, "token")})
	tg.req("App 设备列表", "GET", "/api/app-devices", reqOpts{})
	tg.req("操作历史", "GET", "/api/audit?limit=15", reqOpts{})
	tg.req("操作历史 按对象", "GET", "/api/audit?entity_type=subscriptions&entity_id="+subID, reqOpts{})
	tg.req("导出", "GET", "/api/export", reqOpts{})
	tg.req("备份", "POST", "/api/backup", reqOpts{})

	// ---------- 未知路由、OPTIONS ----------
	tg.req("未知接口", "GET", "/api/nope", reqOpts{})
	tg.req("未知接口 未登录", "GET", "/api/nope", reqOpts{auth: "none"})
	tg.req("未知方法", "PUT", "/api/subscriptions", reqOpts{})
	tg.req("OPTIONS 记录", "OPTIONS", "/api/records/tags", reqOpts{})
	tg.req("OPTIONS 记录详情", "OPTIONS", "/api/records/tags/x", reqOpts{})
	tg.req("非 API 路径", "GET", "/nope/<a>?x=1", reqOpts{auth: "none"})
	tg.req("根路径", "GET", "/", reqOpts{auth: "none"})
	tg.req("坏 JSON 发到未知路径", "POST", "/nope", reqOpts{auth: "none", raw: "{", ctype: "application/json"})

	// ---------- MCP ----------
	writeToken, readToken := pstr(write, "token"), pstr(read, "token")
	tg.req("MCP 无令牌", "POST", "/mcp", reqOpts{auth: "none", raw: `{"jsonrpc":"2.0","id":1,"method":"tools/list"}`, ctype: "application/json"})
	tg.req("MCP 格式错误", "POST", "/mcp", reqOpts{auth: "Basic abc", raw: `{"jsonrpc":"2.0","id":1,"method":"tools/list"}`, ctype: "application/json"})
	tg.req("MCP 无效令牌", "POST", "/mcp", reqOpts{auth: "Bearer tsr_invalid", raw: `{"jsonrpc":"2.0","id":1,"method":"tools/list"}`, ctype: "application/json"})
	tg.req("MCP App 令牌", "POST", "/mcp", reqOpts{auth: "Bearer " + appToken, raw: `{"jsonrpc":"2.0","id":1,"method":"tools/list"}`, ctype: "application/json",
		headers: map[string]string{"Accept": "application/json, text/event-stream"}})
	tg.req("MCP 坏 JSON", "POST", "/mcp", reqOpts{auth: "Bearer " + writeToken, raw: "{", ctype: "application/json"})
	tg.listToolsRaw(readToken)
	reader := tg.connect("MCP 连接 只读", readToken)
	writer := tg.connect("MCP 连接 读写", writeToken)
	tg.connect("MCP 连接 已吊销", pstr(temp, "token"))
	if reader == nil || writer == nil {
		return
	}
	defer reader.Close()
	defer writer.Close()
	tg.tool("describe_schema 总览", reader, "describe_schema", obj())
	tg.tool("describe_schema payments", reader, "describe_schema", obj("type", "payments"))
	tg.tool("describe_schema 类型非法", reader, "describe_schema", obj("type", "nope"))
	tg.tool("search_services", reader, "search_services", obj("q", "写作", "limit", 2))
	tg.tool("search_services 多余字段", reader, "search_services", obj("bogus", 1, "available_only", false))
	tg.tool("list_subscriptions", reader, "list_subscriptions", obj("limit", 3, "cursor", nil))
	tg.tool("list_subscriptions 未知字段", reader, "list_subscriptions", obj("bogus", 1))
	tg.tool("get_subscription", reader, "get_subscription", obj("id", snapSub))
	tg.tool("get_subscription 缺 id", reader, "get_subscription", obj())
	tg.tool("get_balances", reader, "get_balances", obj("subscription_id", snapSub))
	tg.tool("get_balances 缺参数", reader, "get_balances", obj())
	tg.tool("get_upcoming_events", reader, "get_upcoming_events", obj("days", 60))
	tg.tool("get_upcoming_events 字符串天数", reader, "get_upcoming_events", obj("days", "7"))
	tg.tool("get_spending_summary", reader, "get_spending_summary", obj("display_currency", nil, "forecast_days", 30))
	tg.tool("get_spending_summary 日期", reader, "get_spending_summary", obj("from", "2026-01-01", "display_currency", "CNY"))
	tg.tool("get_service_links", reader, "get_service_links", obj("subscription_id", snapSub))
	tg.tool("list_reminders", reader, "list_reminders", obj("status", []any{"pending", "sent"}, "order", "desc", "limit", 5))
	tg.tool("list_reminders 状态非法", reader, "list_reminders", obj("status", []any{"nope"}, "limit", 0))
	tg.tool("list_records", reader, "list_records", obj("type", "services", "filters", obj("category_id", ""), "limit", 2))
	tg.tool("list_records 参数非法", reader, "list_records", obj("type", "x", "filters", obj("a", 1), "limit", 0, "extra", 1))
	tg.tool("get_record", reader, "get_record", obj("type", "subscriptions", "id", subID))
	tg.tool("只读令牌写入", reader, "create_record", obj("type", "tags", "data", obj("name", "x")))
	tg.tool("只读令牌写入 参数非法", reader, "record_balance", obj("entitlement_id", snapEnt))
	created := tg.tool("create_record", writer, "create_record", obj("type", "services", "data", obj("name", "MCP 对照服务"), "request_id", "mcp-1"))
	tg.tool("create_record 重放", writer, "create_record", obj("type", "services", "data", obj("name", "MCP 对照服务"), "request_id", "mcp-1"))
	mcpSvc := fmt.Sprint(pick(created, "id"))
	tg.tool("create_record 校验失败", writer, "create_record", obj("type", "subscriptions", "data", obj("service_id", "svc_nope")))
	tg.tool("update_record", writer, "update_record", obj("type", "services", "id", mcpSvc, "version", 1, "data", obj("notes", "MCP 改")))
	tg.tool("update_record 版本冲突", writer, "update_record", obj("type", "services", "id", mcpSvc, "version", 1, "data", obj("notes", "y")))
	tg.tool("update_record 版本非整数", writer, "update_record", obj("type", "services", "id", mcpSvc, "version", 1.5, "data", obj()))
	tg.tool("record_balance", writer, "record_balance", obj("entitlement_id", snapEnt, "value", 42, "observed_at", "2026-12-02", "request_id", "mcp-bal"))
	tg.tool("set_renewal_status", writer, "set_renewal_status", obj("subscription_id", subID, "auto_renew", "on", "version", 6, "checked_at", "2026-12-02"))
	tg.tool("delete_record", writer, "delete_record", obj("type", "services", "id", mcpSvc, "version", 2))
	tg.tool("delete_record 模式非法", writer, "delete_record", obj("type", "services", "id", mcpSvc, "version", 3, "mode", "purge"))
	tg.tool("未知工具", writer, "nonexistent_tool", obj())

	// ---------- 登出、限速 ----------
	tg.req("App 登出", "POST", "/api/auth/logout", reqOpts{auth: "Bearer " + appToken})
	tg.req("App 登出后访问", "GET", "/api/subscriptions", reqOpts{auth: "Bearer " + appToken})
	tg.req("App 设备列表 登出后", "GET", "/api/app-devices", reqOpts{})
	tg.req("吊销 App 设备 重复", "POST", "/api/app-devices/"+appDevice+"/revoke", reqOpts{})
	tg.req("Cookie 登出", "POST", "/api/auth/logout", reqOpts{})
	tg.req("Cookie 登出后访问", "GET", "/api/subscriptions", reqOpts{})
	// 计入限速的尝试已有 7 次（密码错误、纯文本、数组、成功登录各 1 次，换取令牌 3 次；
	// 请求体解析失败的不计入），再试 4 次，第 4 次（累计第 11 次）被拒绝
	for i := 0; i < 4; i++ {
		tg.req(fmt.Sprintf("限速 第 %d 次", i+1), "POST", "/api/auth/login", reqOpts{auth: "none", json: obj("password", parityPassword)})
	}
}
