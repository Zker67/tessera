package server

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/modelcontextprotocol/go-sdk/auth"
	"github.com/modelcontextprotocol/go-sdk/jsonrpc"
	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/Zker67/tessera/internal/core"
	"github.com/Zker67/tessera/internal/jscompat"
)

// 本文件对应 Node 版服务端的 mcp.ts（提交 bf6b048）：/mcp 用 Bearer 令牌（tsr_）鉴权，每个请求按调用者构建一个
// MCP 服务（无状态 Streamable HTTP，JSON 响应），16 个工具的名称、参数 schema、输出结构都与 Node 版相同。

var serverInfo = &mcp.Implementation{Name: "tessera", Version: "0.1.0"}

const instructions = `Tessera 是个人订阅与权益台账。约定：
- 记录 ID 带类型前缀（svc_ 服务、acc_ 账号、sub_ 订阅、ent_ 权益、pay_ 付款……），按 ID 定位，不要按名称猜同一条记录。
- 不知道的信息留空或用 unknown，不要填 0；余额要带实际观测时间 observed_at，不是录入时间。
- 更新、删除要带读取时拿到的 version；新增和追加可带 request_id，重试时用同一个值。
- set_renewal_status 只更新本系统的记录，不会向服务商取消订阅；回复用户时不要说"已取消"。
- 付款里 confirmation = auto 的是系统按周期自动记的账（计入实付）。不要手动写 auto；某期没扣就删掉那一笔，金额不对就改它。
- 写入前可以用 describe_schema 查看字段和枚举。`

// mcpCaller 是通过令牌鉴权的调用者。
type mcpCaller struct {
	ctx   *core.Ctx
	scope string
}

type toolFunc func(c *mcpCaller, args *jscompat.Object) (any, error)

type toolDef struct {
	name, description  string
	write, destructive bool
	fn                 toolFunc
}

func listOf(v any) []any {
	if a, ok := v.([]any); ok {
		return a
	}
	return nil
}

// toolDefs 的顺序与 mcp.ts 注册顺序相同（go-sdk 的 tools/list 按名称排序返回）。
var toolDefs = []toolDef{
	// ---------- 查询 ----------
	{name: "describe_schema", description: "查看对象类型、字段、枚举取值和写入约定。不传 type 返回总览；传 type 返回该对象的新建与更新字段 JSON Schema",
		fn: func(c *mcpCaller, a *jscompat.Object) (any, error) {
			if t, ok := a.Value("type").(string); ok && t != "" {
				return core.DescribeEntity(t)
			}
			return core.DescribeAll(), nil
		}},
	{name: "search_services", description: "按用途关键词、标签或分类寻找已有服务。返回匹配的用途场景、相关订阅的可用状态、余额及观测时间、功能入口。默认只返回当前可用的服务（available_only=true）",
		fn: func(c *mcpCaller, a *jscompat.Object) (any, error) { return core.SearchServices(c.ctx, a) }},
	{name: "list_subscriptions", description: "筛选订阅，返回派生的可用性（availability）、待核对项（attention）、下一个事件和月均折算。支持分类、标签、账号、来源、使用状态、续费方式（renewal_mode）等筛选，按名称、下一个事件、最近修改或月均金额（sort + order）排序，游标分页",
		fn: func(c *mcpCaller, a *jscompat.Object) (any, error) { return core.ListSubscriptions(c.ctx, a) }},
	{name: "get_subscription", description: "订阅详情：套餐、来源、各类日期（含精度）、账号、费用与付款、权益与余额、入口、用途、子服务、提醒和最近修改历史",
		fn: func(c *mcpCaller, a *jscompat.Object) (any, error) {
			return core.GetSubscriptionDetail(c.ctx, str(a.Value("id")))
		}},
	{name: "get_balances", description: "查询权益与余额：类型、单位、发放量、刷新与滚存规则、最新观测（数值、性质、观测时间）、已知到期批次、是否需要核对",
		fn: func(c *mcpCaller, a *jscompat.Object) (any, error) {
			return core.GetBalances(c.ctx, core.BalancesQuery{
				SubscriptionID: str(a.Value("subscription_id")), EntitlementID: str(a.Value("entitlement_id"))})
		}},
	{name: "get_upcoming_events", description: "待处理事项：未来若干天内的预计扣费、手动续费付款日、服务到期、领取/激活/取消截止、额度失效，以及需要核对的订阅和余额",
		fn: func(c *mcpCaller, a *jscompat.Object) (any, error) {
			return core.GetUpcomingEvents(c.ctx, core.UpcomingQuery{Days: optional(a.Value("days"))})
		}},
	{name: "get_spending_summary", description: "费用摘要：实际支出、月均折算、预计自动扣费（forecast）、手动续费计划支出（planned）分开返回，按原币分别汇总；指定 display_currency 且有汇率时附带换算（含汇率来源和日期）",
		fn: func(c *mcpCaller, a *jscompat.Object) (any, error) {
			q := core.SpendingQuery{From: strPtr(a.Value("from")), To: strPtr(a.Value("to")),
				ForecastDays: optional(a.Value("forecast_days"))}
			if v, ok := a.Get("display_currency"); ok {
				dc, _ := v.(string) // null 表示不换算
				q.DisplayCurrency = &dc
			}
			return core.GetSpendingSummary(c.ctx, q)
		}},
	{name: "get_spending_analytics", description: "按月统计花费：过去和未来各若干个月（默认共 24 个月）每月的已付 + 预计自动扣费 + 手动续费计划支出，按分类、订阅、原始币种拆分，另给未来一年汇总和统一换算总览；缺汇率的不计入换算合计",
		fn: func(c *mcpCaller, a *jscompat.Object) (any, error) {
			q := core.AnalyticsQuery{MonthsBack: optional(a.Value("months_back")), MonthsForward: optional(a.Value("months_forward"))}
			if v, ok := a.Get("display_currency"); ok {
				dc, _ := v.(string)
				q.DisplayCurrency = &dc
			}
			return core.GetSpendingAnalytics(c.ctx, q)
		}},
	{name: "get_billing_calendar", description: "账单日历：某个月每天的已记付款、预计自动扣费（scheduled）、手动续费计划支出（planned）、扣费日已过未记付款（overdue）和续费方式未知（unconfirmed），每条带费用性质 cost（paid 要付钱、covered 权益抵扣、free 免费、unknown 价格未知；抵扣和免费的照常列出，不计入合计和笔数），附月度合计 / 已付 / 待付 / 计划支出；可叠加到期等事件",
		fn: func(c *mcpCaller, a *jscompat.Object) (any, error) {
			q := core.CalendarQuery{Month: str(a.Value("month"))}
			q.IncludeNonBilling, _ = a.Value("include_non_billing").(bool)
			if v, ok := a.Get("display_currency"); ok {
				dc, _ := v.(string)
				q.DisplayCurrency = &dc
			}
			return core.GetBillingCalendar(c.ctx, q)
		}},
	{name: "get_service_links", description: "获取功能、管理、取消续费、定价等入口及适用范围（服务默认或订阅专属）",
		fn: func(c *mcpCaller, a *jscompat.Object) (any, error) {
			return core.GetServiceLinks(c.ctx, core.ServiceLinksQuery{
				ServiceID: str(a.Value("service_id")), SubscriptionID: str(a.Value("subscription_id"))})
		}},
	{name: "list_reminders", description: "查看提醒任务：待发送、已发送、失败（含失败原因）或已取消；按计划时间排序，游标分页",
		fn: func(c *mcpCaller, a *jscompat.Object) (any, error) { return core.ListReminderJobPage(c.ctx, a) }},
	{name: "list_records", description: "按对象类型列出原始记录（游标分页）。filters 只支持各类型声明的等值字段，见 describe_schema。分类、标签、服务、账号可带 with_counts 返回被引用次数（usage_counts）",
		fn: func(c *mcpCaller, a *jscompat.Object) (any, error) {
			filters, _ := a.Value("filters").(*jscompat.Object)
			return core.ListRecords(c.ctx, str(a.Value("type")), core.ListOptions{
				Filters: filters, IncludeArchived: optional(a.Value("include_archived")),
				Cursor: optional(a.Value("cursor")), Limit: optional(a.Value("limit")),
				WithCounts: optional(a.Value("with_counts")),
			})
		}},
	{name: "get_record", description: "按 ID 读取一条原始记录，返回当前 version",
		fn: func(c *mcpCaller, a *jscompat.Object) (any, error) {
			return core.GetRecord(c.ctx, str(a.Value("type")), str(a.Value("id")))
		}},

	// ---------- 写入 ----------
	{name: "create_record", description: "新增一条记录（服务、账号、订阅、权益、付款、入口、用途、提醒规则、汇率等）。data 的字段见 describe_schema。带 request_id 时，重试不会重复创建",
		write: true,
		fn: func(c *mcpCaller, a *jscompat.Object) (any, error) {
			return core.CreateRecord(c.ctx, str(a.Value("type")), a.Value("data"),
				core.CreateOptions{RequestID: str(a.Value("request_id"))})
		}},
	{name: "update_record", description: "部分更新一条记录：只提交要修改的字段，未提交的保持不变，显式 null 表示清空。version 必须是读取时的版本，不一致返回冲突",
		write: true,
		fn: func(c *mcpCaller, a *jscompat.Object) (any, error) {
			return core.UpdateRecord(c.ctx, str(a.Value("type")), str(a.Value("id")), a.Value("data"),
				core.UpdateOptions{Version: a.Value("version")})
		}},
	{name: "delete_record", description: "归档、恢复或删除记录。服务、账号、订阅默认归档（保留数据和历史，可恢复）；mode=delete 只用于录错的记录，仍被引用时会返回依赖列表而不删除",
		write: true, destructive: true,
		fn: func(c *mcpCaller, a *jscompat.Object) (any, error) {
			return core.DeleteRecord(c.ctx, str(a.Value("type")), str(a.Value("id")),
				core.DeleteOptions{Version: a.Value("version"), Mode: str(a.Value("mode"))})
		}},
	{name: "record_balance", description: "追加一次余额观测。observed_at 是实际看到数值的时间（不是现在），不知道就传 null；value 不知道传 null，不要填 0。比现有观测更旧的记录只进入历史",
		write: true,
		fn:    func(c *mcpCaller, a *jscompat.Object) (any, error) { return core.RecordBalance(c.ctx, a) }},
	{name: "set_renewal_status", description: "更新本系统里记录的续费方式 renewal_mode：auto 自动续费、manual 每期自己付款并打算继续、none 不再续费（例如用户说已经关闭续费）、not_applicable 无需续费、unknown 不知道。只修改记录，不会向服务商执行取消；有效期内的订阅仍然可用",
		write: true,
		fn: func(c *mcpCaller, a *jscompat.Object) (any, error) {
			rest := a.Clone()
			rest.Delete("subscription_id")
			return core.SetRenewalStatus(c.ctx, str(a.Value("subscription_id")), rest)
		}},
}

var toolByName = func() map[string]*toolDef {
	m := map[string]*toolDef{}
	for i := range toolDefs {
		m[toolDefs[i].name] = &toolDefs[i]
	}
	return m
}()

// mcpTools 是预先生成的 tools/list 定义（inputSchema 用 RawMessage 保留 Node 版的键顺序）。
var mcpTools = func() []*mcp.Tool {
	out := make([]*mcp.Tool, len(toolDefs))
	for i, d := range toolDefs {
		schema := core.ToolInputSchema(d.name)
		if schema == nil {
			panic("缺少工具参数 schema: " + d.name)
		}
		destructive := d.destructive
		out[i] = &mcp.Tool{
			Name:        d.name,
			Description: d.description,
			InputSchema: json.RawMessage(jscompat.MustMarshal(schema)),
			Annotations: &mcp.ToolAnnotations{ReadOnlyHint: !d.write, DestructiveHint: &destructive, IdempotentHint: !d.write},
		}
	}
	return out
}()

// toolResult 对应 mcp.ts 的 ok / fail：文本内容是 JSON.stringify(结果, null, 2)，
// structuredContent 是同一个对象（数组包成 { items }）。
func toolResult(data any, isError bool) (*mcp.CallToolResult, error) {
	b, err := jscompat.Marshal(data)
	if err != nil {
		return nil, err
	}
	if len(b) > 0 && b[0] == '[' {
		b = append(append([]byte(`{"items":`), b...), '}')
	}
	var buf strings.Builder
	if err := indentJSON(&buf, b); err != nil {
		return nil, err
	}
	return &mcp.CallToolResult{
		Content:           []mcp.Content{&mcp.TextContent{Text: buf.String()}},
		StructuredContent: json.RawMessage(b),
		IsError:           isError,
	}, nil
}

func indentJSON(buf *strings.Builder, compact []byte) error {
	v, err := jscompat.Decode(compact)
	if err != nil {
		return err
	}
	out, err := jscompat.MarshalIndent(v, "  ")
	if err != nil {
		return err
	}
	buf.Write(out)
	return nil
}

func (s *Server) callTool(caller *mcpCaller, def *toolDef, raw json.RawMessage) (*mcp.CallToolResult, error) {
	var args any = jscompat.NewObject()
	if len(raw) > 0 && string(raw) != "null" {
		v, err := jscompat.Decode(raw)
		if err != nil {
			return nil, &jsonrpc.Error{Code: jsonrpc.CodeInvalidParams, Message: "Invalid params: " + err.Error()}
		}
		args = v
	}
	parsed, problem := core.ParseToolInput(def.name, args)
	if problem != "" {
		// 与 TS SDK 相同：参数校验失败是一个 isError 的工具结果，只有文本内容
		return &mcp.CallToolResult{
			Content: []mcp.Content{&mcp.TextContent{
				Text: "Input validation error: Invalid arguments for tool " + def.name + ": " + problem}},
			IsError: true,
		}, nil
	}
	var data any
	err := s.locked(func() error {
		// 权限由服务端检查，不依赖客户端是否隐藏工具（MCP-011）
		if def.write {
			if err := core.RequireWriteScope(caller.scope); err != nil {
				return err
			}
		}
		var err error
		data, err = def.fn(caller, parsed)
		return err
	})
	if err != nil {
		if _, ok := core.AsDomainError(err); !ok {
			s.logger.Printf("MCP 工具 %s 失败: %v", def.name, err)
		}
		_, body := core.ErrorBodyOf(err)
		return toolResult(body, true)
	}
	return toolResult(data, false)
}

// buildMCPServer 按调用者构建 MCP 服务，对应 mcp.ts 的 buildServer。
func (s *Server) buildMCPServer(caller *mcpCaller) *mcp.Server {
	srv := mcp.NewServer(serverInfo, &mcp.ServerOptions{Instructions: instructions})
	for i, t := range mcpTools {
		def := &toolDefs[i]
		srv.AddTool(t, func(ctx context.Context, req *mcp.CallToolRequest) (*mcp.CallToolResult, error) {
			return s.callTool(caller, def, req.Params.Arguments)
		})
	}
	// 未知工具的错误文字与 TS SDK 相同
	srv.AddReceivingMiddleware(func(next mcp.MethodHandler) mcp.MethodHandler {
		return func(ctx context.Context, method string, req mcp.Request) (mcp.Result, error) {
			if method == "tools/call" {
				if p, ok := req.GetParams().(*mcp.CallToolParamsRaw); ok && toolByName[p.Name] == nil {
					return nil, &jsonrpc.Error{Code: jsonrpc.CodeInvalidParams, Message: "Tool " + p.Name + " not found"}
				}
			}
			return next(ctx, method, req)
		}
	})
	return srv
}

// ---------- 鉴权 ----------

type mcpAuthKey struct{}

// mcpAuthState 记录一次鉴权里校验函数给出的错误，用来生成与 Node 版相同的 401 响应。
type mcpAuthState struct {
	message string
	failed  bool
	server  bool // 非领域错误（Node 版回 500 server_error）
}

const invalidTokenMessage = "访问令牌无效或已吊销"

// verifyMCPToken 是交给 auth.RequireBearerToken 的校验函数：只接受 MCP 令牌（tsr_）。
// 令牌本身不过期（可随时吊销）；SDK 要求提供过期时间，每次校验给一个 1 小时的窗口。
func (s *Server) verifyMCPToken(ctx context.Context, token string, _ *http.Request) (*auth.TokenInfo, error) {
	state, _ := ctx.Value(mcpAuthKey{}).(*mcpAuthState)
	var info *core.TokenInfo
	err := s.locked(func() error {
		var err error
		info, err = core.VerifyAccessToken(s.systemCtx(), token)
		return err
	})
	if err != nil {
		if state != nil {
			state.failed = true
		}
		if de, ok := core.AsDomainError(err); ok {
			if state != nil {
				state.message = de.Message
			}
			return nil, fmt.Errorf("%w: %s", auth.ErrInvalidToken, de.Message)
		}
		if state != nil {
			state.server = true
		}
		s.logger.Printf("MCP 令牌校验失败: %v", err)
		return nil, err
	}
	return &auth.TokenInfo{
		Scopes:     []string{info.Scope, info.Name},
		UserID:     info.ID,
		Expiration: time.Now().Add(time.Hour),
	}, nil
}

// authCapture 吞掉 auth.RequireBearerToken 的纯文本错误响应，改由 mcpAuthFailure 按 Node 版格式回复。
type authCapture struct {
	http.ResponseWriter
	header http.Header
	status int
	passed bool
}

func (c *authCapture) Header() http.Header {
	if c.passed {
		return c.ResponseWriter.Header()
	}
	return c.header
}

func (c *authCapture) WriteHeader(code int) {
	if c.passed {
		c.ResponseWriter.WriteHeader(code)
		return
	}
	c.status = code
}

func (c *authCapture) Write(b []byte) (int, error) {
	if c.passed {
		return c.ResponseWriter.Write(b)
	}
	return len(b), nil
}

func (c *authCapture) Flush() {
	if f, ok := c.ResponseWriter.(http.Flusher); ok && c.passed {
		f.Flush()
	}
}

// mcpAuthFailure 回复与 MCP TS SDK 的 requireBearerAuth 中间件相同的错误：
// 401 + WWW-Authenticate 质询 + {"error":"invalid_token","error_description":...}；
// 校验函数的非领域错误回 500 server_error。
func mcpAuthFailure(w http.ResponseWriter, r *http.Request, message string, serverError bool) {
	rp := newReply()
	if serverError {
		_ = rp.json(500, jscompat.Obj("error", "server_error", "error_description", "Internal Server Error"))
		send(w, r, rp)
		return
	}
	rp.header["WWW-Authenticate"] = []string{`Bearer error="invalid_token", error_description="` + headerQuotedValue(message) + `"`}
	_ = rp.json(401, jscompat.Obj("error", "invalid_token", "error_description", message))
	send(w, r, rp)
}

// headerQuotedValue 转义 \ 和 "，并把 U+0020–U+007E 以外的每个 UTF-16 代码单元换成空格。
func headerQuotedValue(v string) string {
	var b strings.Builder
	for _, c := range v {
		switch {
		case c == '\\' || c == '"':
			b.WriteByte('\\')
			b.WriteRune(c)
		case c >= 0x20 && c <= 0x7E:
			b.WriteRune(c)
		case c >= 0x10000:
			b.WriteString("  ")
		default:
			b.WriteByte(' ')
		}
	}
	return b.String()
}

// mcpHandler 对应 app.all("/mcp", requireBearerAuth, MCP 处理器)。
func (s *Server) mcpHandler() http.Handler {
	streamable := mcp.NewStreamableHTTPHandler(func(r *http.Request) *mcp.Server {
		info := auth.TokenInfoFromContext(r.Context())
		if info == nil || len(info.Scopes) < 2 {
			return nil
		}
		ctx := core.NewCtx(s.db, core.Actor{Channel: core.ChannelMCP, ID: info.UserID, Label: "MCP · " + info.Scopes[1]})
		return s.buildMCPServer(&mcpCaller{ctx: ctx, scope: info.Scopes[0]})
	}, &mcp.StreamableHTTPOptions{
		Stateless:    true,
		JSONResponse: true,
		// 部署在反向代理后面时 Host 是公网域名，Node 版不做 DNS 重绑定检查
		DisableLocalhostProtection: true,
	})
	inner := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if c, ok := w.(*authCapture); ok {
			c.passed = true
			streamable.ServeHTTP(c.ResponseWriter, r)
			return
		}
		streamable.ServeHTTP(w, r)
	})
	protected := auth.RequireBearerToken(s.verifyMCPToken, nil)(inner)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// 与 TS SDK 的 verifyBearerToken 相同：按单个空格拆分，第一段是 bearer（不区分大小写），第二段是令牌
		h, _ := header(r, "Authorization")
		if h == "" {
			mcpAuthFailure(w, r, "Missing Authorization header", false)
			return
		}
		parts := strings.Split(h, " ")
		if !strings.EqualFold(parts[0], "bearer") || len(parts) < 2 || parts[1] == "" {
			mcpAuthFailure(w, r, "Invalid Authorization header format, expected 'Bearer TOKEN'", false)
			return
		}
		state := &mcpAuthState{}
		r2 := r.WithContext(context.WithValue(r.Context(), mcpAuthKey{}, state))
		r2.Header = r.Header.Clone()
		r2.Header.Set("Authorization", "Bearer "+parts[1])
		capture := &authCapture{ResponseWriter: w, header: http.Header{}}
		protected.ServeHTTP(capture, r2)
		if capture.passed {
			return
		}
		message := state.message
		if !state.failed {
			// 令牌里含有空白，SDK 在调用校验函数之前就拒绝了；这样的令牌不可能有效
			message = invalidTokenMessage
		}
		mcpAuthFailure(w, r, message, state.server)
	})
}
