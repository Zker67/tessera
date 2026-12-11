package server

import (
	"net/http"
	"sort"
	"strings"

	"github.com/Zker67/tessera/internal/core"
	"github.com/Zker67/tessera/internal/jscompat"
)

// apiRoute 是 /api 下的一条路由，对应 routes.ts 的一个 r.get / r.post / ...。
type apiRoute struct {
	method   string
	segments []string // 以 ":" 开头的段是路径参数
	handle   func(s *Server, c *apiCall) error
	// unlocked 为 true 时处理函数在核心锁外执行（需要等待网络的路由，如刷新汇率），自己负责加锁
	unlocked bool
}

// apiCall 是一次业务接口调用：每次都用新的 OWNER 上下文，对应 ctxOf(req)。
type apiCall struct {
	*request
	rp  *reply
	ctx *core.Ctx
}

func (c *apiCall) param(name string) string { return c.params[name] }

// body 对应 routes.ts 的 body(req)：请求体必须是 JSON 对象。
func (c *apiCall) body() (*jscompat.Object, error) {
	obj, ok := c.request.body.(*jscompat.Object)
	if !ok {
		return nil, core.ValidationError([]core.FieldIssue{{Field: "(root)", Message: "请求体应为 JSON 对象"}})
	}
	return obj, nil
}

// withRequestID 对应 { ...body(req), request_id: req.get("Idempotency-Key") ?? undefined }。
func (c *apiCall) withRequestID() (*jscompat.Object, error) {
	b, err := c.body()
	if err != nil {
		return nil, err
	}
	out := b.Clone()
	out.Set("request_id", c.get("Idempotency-Key"))
	return out, nil
}

// optional 把 undefined 转成 nil（领域层用 nil 表示未提供）。
func optional(v any) any {
	if jscompat.IsUndefined(v) {
		return nil
	}
	return v
}

func strPtr(v any) *string {
	if s, ok := v.(string); ok {
		return &s
	}
	return nil
}

func str(v any) string {
	s, _ := v.(string)
	return s
}

var subscriptionQueryTypes = map[string]queryType{"needs_attention": qBoolean, "include_archived": qBoolean, "limit": qNumber}

func unlockedRoute(method, path string, h func(s *Server, c *apiCall) error) apiRoute {
	rt := route(method, path, h)
	rt.unlocked = true
	return rt
}

func route(method, path string, h func(s *Server, c *apiCall) error) apiRoute {
	return apiRoute{method: method, segments: strings.Split(strings.TrimPrefix(path, "/"), "/"), handle: h}
}

// apiRoutes 是界面使用的 REST 接口，顺序与 routes.ts 相同。每个处理函数只做参数转换，规则全部在 core。
var apiRoutes = []apiRoute{
	// ---------- 元数据 ----------
	route("GET", "/meta", func(s *Server, c *apiCall) error { return c.rp.json(200, core.DescribeAll()) }),
	route("GET", "/meta/:type", func(s *Server, c *apiCall) error {
		d, err := core.DescribeEntity(c.param("type"))
		if err != nil {
			return err
		}
		return c.rp.json(200, d)
	}),

	// ---------- 通用记录 ----------
	route("GET", "/records/:type", func(s *Server, c *apiCall) error {
		q := parseQuery(c.query, map[string]queryType{"include_archived": qBoolean, "with_counts": qBoolean, "limit": qNumber})
		filters := q.Clone()
		for _, k := range []string{"include_archived", "with_counts", "cursor", "limit"} {
			filters.Delete(k)
		}
		page, err := core.ListRecords(c.ctx, c.param("type"), core.ListOptions{
			Filters: filters, IncludeArchived: optional(q.Value("include_archived")),
			Cursor: optional(q.Value("cursor")), Limit: optional(q.Value("limit")),
			WithCounts: optional(q.Value("with_counts")),
		})
		if err != nil {
			return err
		}
		return c.rp.json(200, page)
	}),
	route("GET", "/records/:type/:id", func(s *Server, c *apiCall) error {
		rec, err := core.GetRecord(c.ctx, c.param("type"), c.param("id"))
		if err != nil {
			return err
		}
		return c.rp.json(200, rec)
	}),
	route("POST", "/records/:type", func(s *Server, c *apiCall) error {
		requestID, _ := c.get("Idempotency-Key").(string)
		b, err := c.body()
		if err != nil {
			return err
		}
		res, err := core.CreateRecord(c.ctx, c.param("type"), b, core.CreateOptions{RequestID: requestID})
		if err != nil {
			return err
		}
		return c.rp.json(createdStatus(res), res)
	}),
	route("PATCH", "/records/:type/:id", func(s *Server, c *apiCall) error {
		b, err := c.body()
		if err != nil {
			return err
		}
		res, err := core.UpdateRecord(c.ctx, c.param("type"), c.param("id"), b.Value("data"),
			core.UpdateOptions{Version: optional(b.Value("version"))})
		if err != nil {
			return err
		}
		return c.rp.json(200, res)
	}),
	route("DELETE", "/records/:type/:id", func(s *Server, c *apiCall) error {
		q := parseQuery(c.query, map[string]queryType{"version": qNumber})
		res, err := core.DeleteRecord(c.ctx, c.param("type"), c.param("id"),
			core.DeleteOptions{Version: optional(q.Value("version")), Mode: str(q.Value("mode"))})
		if err != nil {
			return err
		}
		return c.rp.json(200, res)
	}),

	// ---------- 订阅视图 ----------
	route("GET", "/subscriptions", func(s *Server, c *apiCall) error {
		q := parseQuery(c.query, subscriptionQueryTypes)
		// usage_status_in 用逗号分隔多个值（与 /reminder-jobs 的 status 相同）
		if status, ok := q.Value("usage_status_in").(string); ok {
			parts := strings.Split(status, ",")
			list := make([]any, len(parts))
			for i, p := range parts {
				list[i] = p
			}
			q.Set("usage_status_in", list)
		}
		page, err := core.ListSubscriptions(c.ctx, q)
		if err != nil {
			return err
		}
		return c.rp.json(200, page)
	}),
	route("GET", "/subscriptions/:id", func(s *Server, c *apiCall) error {
		d, err := core.GetSubscriptionDetail(c.ctx, c.param("id"))
		if err != nil {
			return err
		}
		return c.rp.json(200, d)
	}),
	route("POST", "/subscriptions/:id/renewal", func(s *Server, c *apiCall) error {
		input, err := c.withRequestID()
		if err != nil {
			return err
		}
		res, err := core.SetRenewalStatus(c.ctx, c.param("id"), input)
		if err != nil {
			return err
		}
		return c.rp.json(200, res)
	}),
	route("POST", "/subscriptions/:id/auto-payments/reprice", func(s *Server, c *apiCall) error {
		res, err := core.RepriceAutoPayments(c.ctx, c.param("id"))
		if err != nil {
			return err
		}
		return c.rp.json(200, res)
	}),
	route("GET", "/search/services", func(s *Server, c *apiCall) error {
		res, err := core.SearchServices(c.ctx, parseQuery(c.query, map[string]queryType{
			"available_only": qBoolean, "include_archived": qBoolean, "limit": qNumber}))
		if err != nil {
			return err
		}
		return c.rp.json(200, res)
	}),
	route("GET", "/links", func(s *Server, c *apiCall) error {
		q := parseQuery(c.query, nil)
		res, err := core.GetServiceLinks(c.ctx, core.ServiceLinksQuery{
			ServiceID: str(q.Value("service_id")), SubscriptionID: str(q.Value("subscription_id"))})
		if err != nil {
			return err
		}
		return c.rp.json(200, res)
	}),
	route("GET", "/upcoming", func(s *Server, c *apiCall) error {
		q := parseQuery(c.query, map[string]queryType{"days": qNumber})
		res, err := core.GetUpcomingEvents(c.ctx, core.UpcomingQuery{Days: optional(q.Value("days"))})
		if err != nil {
			return err
		}
		return c.rp.json(200, res)
	}),
	route("GET", "/spending", func(s *Server, c *apiCall) error {
		q := parseQuery(c.query, map[string]queryType{"forecast_days": qNumber})
		query := core.SpendingQuery{From: strPtr(q.Value("from")), To: strPtr(q.Value("to")),
			ForecastDays: optional(q.Value("forecast_days"))}
		if dc, ok := q.Value("display_currency").(string); ok {
			if dc == "none" {
				dc = ""
			}
			query.DisplayCurrency = &dc
		}
		res, err := core.GetSpendingSummary(c.ctx, query)
		if err != nil {
			return err
		}
		return c.rp.json(200, res)
	}),
	route("GET", "/spending/analytics", func(s *Server, c *apiCall) error {
		q := parseQuery(c.query, map[string]queryType{"months_back": qNumber, "months_forward": qNumber})
		query := core.AnalyticsQuery{MonthsBack: optional(q.Value("months_back")), MonthsForward: optional(q.Value("months_forward"))}
		if dc, ok := q.Value("display_currency").(string); ok {
			if dc == "none" {
				dc = ""
			}
			query.DisplayCurrency = &dc
		}
		res, err := core.GetSpendingAnalytics(c.ctx, query)
		if err != nil {
			return err
		}
		return c.rp.json(200, res)
	}),
	route("GET", "/calendar", func(s *Server, c *apiCall) error {
		q := parseQuery(c.query, map[string]queryType{})
		query := core.CalendarQuery{Month: str(q.Value("month")), IncludeNonBilling: str(q.Value("events")) == "all"}
		if dc, ok := q.Value("display_currency").(string); ok {
			if dc == "none" {
				dc = ""
			}
			query.DisplayCurrency = &dc
		}
		res, err := core.GetBillingCalendar(c.ctx, query)
		if err != nil {
			return err
		}
		return c.rp.json(200, res)
	}),
	route("GET", "/presets", func(s *Server, c *apiCall) error {
		res, err := core.ListPresets()
		if err != nil {
			return err
		}
		return c.rp.json(200, res)
	}),
	route("GET", "/exchange-rates/status", func(s *Server, c *apiCall) error {
		res, err := core.GetRatesSyncStatus(c.ctx, s.cfg.RatesAutoSync)
		if err != nil {
			return err
		}
		return c.rp.json(200, res)
	}),
	unlockedRoute("POST", "/exchange-rates/refresh", func(s *Server, c *apiCall) error {
		// 网络请求在锁外进行；失败时返回 502 和原因（同步状态里也会记下）
		res, refreshErr := s.RefreshRates(c.r.Context())
		var status *core.RatesSyncStatus
		if err := s.locked(func() error {
			var err error
			status, err = core.GetRatesSyncStatus(c.ctx, s.cfg.RatesAutoSync)
			return err
		}); err != nil {
			return err
		}
		if refreshErr != nil {
			return c.rp.json(502, jscompat.Obj("error", jscompat.Obj("code", "rates_fetch_failed",
				"message", "更新汇率失败："+refreshErr.Error(), "retryable", true, "details", jscompat.Obj("status", status))))
		}
		return c.rp.json(200, jscompat.Obj("result", res, "status", status))
	}),
	route("POST", "/cycle-preview", func(s *Server, c *apiCall) error {
		b, err := c.body()
		if err != nil {
			return err
		}
		res, err := core.PreviewCycle(c.ctx, b)
		if err != nil {
			return err
		}
		return c.rp.json(200, res)
	}),
	route("GET", "/balances", func(s *Server, c *apiCall) error {
		q := parseQuery(c.query, nil)
		res, err := core.GetBalances(c.ctx, core.BalancesQuery{
			SubscriptionID: str(q.Value("subscription_id")), EntitlementID: str(q.Value("entitlement_id"))})
		if err != nil {
			return err
		}
		return c.rp.json(200, res)
	}),
	route("POST", "/balances", func(s *Server, c *apiCall) error {
		input, err := c.withRequestID()
		if err != nil {
			return err
		}
		res, err := core.RecordBalance(c.ctx, input)
		if err != nil {
			return err
		}
		return c.rp.json(createdStatus(res), res)
	}),

	// ---------- 提醒任务 ----------
	route("GET", "/reminder-jobs", func(s *Server, c *apiCall) error {
		q := parseQuery(c.query, map[string]queryType{"unacknowledged_only": qBoolean, "limit": qNumber})
		if status, ok := q.Value("status").(string); ok {
			parts := strings.Split(status, ",")
			list := make([]any, len(parts))
			for i, p := range parts {
				list[i] = p
			}
			q.Set("status", list)
		}
		res, err := core.ListReminderJobPage(c.ctx, q)
		if err != nil {
			return err
		}
		return c.rp.json(200, res)
	}),
	route("POST", "/reminder-jobs/:id/retry", func(s *Server, c *apiCall) error {
		res, err := core.RetryReminderJob(c.ctx, c.param("id"))
		if err != nil {
			return err
		}
		return c.rp.json(200, res)
	}),
	route("POST", "/reminder-jobs/:id/acknowledge", func(s *Server, c *apiCall) error {
		res, err := core.AcknowledgeReminderJob(c.ctx, c.param("id"))
		if err != nil {
			return err
		}
		return c.rp.json(200, res)
	}),
	route("POST", "/reminder-jobs/:id/unacknowledge", func(s *Server, c *apiCall) error {
		res, err := core.UnacknowledgeReminderJob(c.ctx, c.param("id"))
		if err != nil {
			return err
		}
		return c.rp.json(200, res)
	}),

	// ---------- 设置、令牌、历史、导出 ----------
	route("GET", "/settings", func(s *Server, c *apiCall) error {
		settings, err := core.GetSettings(c.ctx)
		if err != nil {
			return err
		}
		return c.rp.json(200, s.settingsResponse(settings))
	}),
	route("PATCH", "/settings", func(s *Server, c *apiCall) error {
		b, err := c.body()
		if err != nil {
			return err
		}
		settings, err := core.UpdateSettings(c.ctx, b)
		if err != nil {
			return err
		}
		return c.rp.json(200, s.settingsResponse(settings))
	}),

	// ---------- 通知渠道（SV18）：密钥只写不读，响应里没有明文 ----------
	route("GET", "/notification-channels", func(s *Server, c *apiCall) error {
		res, err := core.ListNotificationChannels(c.ctx)
		if err != nil {
			return err
		}
		return c.rp.json(200, res)
	}),
	route("POST", "/notification-channels", func(s *Server, c *apiCall) error {
		b, err := c.body()
		if err != nil {
			return err
		}
		res, err := core.CreateNotificationChannel(c.ctx, b)
		if err != nil {
			return err
		}
		return c.rp.json(201, res)
	}),
	route("GET", "/notification-channels/:id", func(s *Server, c *apiCall) error {
		res, err := core.GetNotificationChannel(c.ctx, c.param("id"))
		if err != nil {
			return err
		}
		return c.rp.json(200, res)
	}),
	route("PATCH", "/notification-channels/:id", func(s *Server, c *apiCall) error {
		b, err := c.body()
		if err != nil {
			return err
		}
		res, err := core.UpdateNotificationChannel(c.ctx, c.param("id"), b)
		if err != nil {
			return err
		}
		return c.rp.json(200, res)
	}),
	route("DELETE", "/notification-channels/:id", func(s *Server, c *apiCall) error {
		if err := core.DeleteNotificationChannel(c.ctx, c.param("id")); err != nil {
			return err
		}
		return c.rp.json(200, jscompat.Obj("deleted", true))
	}),
	unlockedRoute("POST", "/notification-channels/:id/test", func(s *Server, c *apiCall) error {
		// 发送在锁外进行；失败也回 200，结果在 ok / error 里，同时记到渠道的最近结果
		var ch *core.DeliveryChannel
		if err := s.locked(func() error {
			var err error
			ch, err = core.ChannelForDelivery(c.ctx, c.param("id"))
			return err
		}); err != nil {
			return err
		}
		sendErr := s.SendToChannel(c.r.Context(), ch, core.TestMessage(ch.Name, ch.Type))
		var view *core.NotificationChannel
		if err := s.locked(func() error {
			if err := core.RecordChannelResult(c.ctx, ch.ID, sendErr); err != nil {
				return err
			}
			var err error
			view, err = core.GetNotificationChannel(c.ctx, ch.ID)
			return err
		}); err != nil {
			return err
		}
		var message any
		if sendErr != nil {
			message = sendErr.Error()
		}
		return c.rp.json(200, jscompat.Obj("ok", sendErr == nil, "error", message, "channel", view))
	}),
	route("GET", "/tokens", func(s *Server, c *apiCall) error {
		res, err := core.ListAccessTokens(c.ctx)
		if err != nil {
			return err
		}
		return c.rp.json(200, res)
	}),
	route("POST", "/tokens", func(s *Server, c *apiCall) error {
		b, err := c.body()
		if err != nil {
			return err
		}
		res, err := core.CreateAccessToken(c.ctx, b)
		if err != nil {
			return err
		}
		return c.rp.json(201, res)
	}),
	route("POST", "/tokens/:id/revoke", func(s *Server, c *apiCall) error {
		res, err := core.RevokeAccessToken(c.ctx, c.param("id"))
		if err != nil {
			return err
		}
		return c.rp.json(200, res)
	}),
	route("GET", "/app-devices", func(s *Server, c *apiCall) error {
		res, err := core.ListAppDevices(c.ctx)
		if err != nil {
			return err
		}
		return c.rp.json(200, res)
	}),
	route("POST", "/app-devices/:id/revoke", func(s *Server, c *apiCall) error {
		res, err := core.RevokeAppDevice(c.ctx, c.param("id"))
		if err != nil {
			return err
		}
		return c.rp.json(200, res)
	}),
	route("GET", "/audit", func(s *Server, c *apiCall) error {
		res, err := core.ListAuditLog(c.ctx, parseQuery(c.query, map[string]queryType{"limit": qNumber}))
		if err != nil {
			return err
		}
		return c.rp.json(200, res)
	}),
	route("GET", "/export", func(s *Server, c *apiCall) error {
		data, err := core.ExportData(c.ctx)
		if err != nil {
			return err
		}
		c.rp.header.Set("Content-Disposition",
			`attachment; filename="tessera-export-`+jscompat.SliceUTF16(data.ExportedAt, 10)+`.json"`)
		return c.rp.json(200, data)
	}),
	route("POST", "/backup", func(s *Server, c *apiCall) error {
		stamp := strings.NewReplacer(":", "-", ".", "-").Replace(core.FormatInstant(c.ctx.Now()))
		// 与 Node 版相同，用 "/" 拼接备份目录和文件名
		file := s.cfg.BackupDir + "/tessera-" + stamp + ".db"
		backupErr := s.db.Backup(c.ctx.Context(), file)
		// 不论成败都记进备份历史（SV15）；备份失败时返回备份的错误，记录失败只写日志
		rec, err := core.RecordBackup(c.ctx, core.BackupAttempt{Kind: "manual", File: file, SizeBytes: backupSize(file, backupErr), Err: backupErr})
		if backupErr != nil {
			if err != nil {
				s.logger.Printf("记录备份历史失败: %v", err)
			}
			return backupErr
		}
		if err != nil {
			return err
		}
		return c.rp.json(201, jscompat.Obj("file", file, "record", rec,
			"note", "已在服务器数据目录生成完整的数据库副本；访问令牌和会话也包含在副本中，请妥善保管"))
	}),
	route("GET", "/backups", func(s *Server, c *apiCall) error {
		q := parseQuery(c.query, map[string]queryType{"limit": qNumber})
		history, err := core.ListBackups(c.ctx, optional(q.Value("limit")))
		if err != nil {
			return err
		}
		return c.rp.json(200, history)
	}),
}

// settingsResponse 是设置接口的返回：应用设置加上服务端配置里的对外地址 public_url（只读，来自
// TESSERA_PUBLIC_URL，SV17）。它不是应用设置，不进数据库、不进导出。
type settingsResponse struct {
	core.AppSettings
	PublicURL *string `json:"public_url"`
}

func (s *Server) settingsResponse(settings core.AppSettings) settingsResponse {
	out := settingsResponse{AppSettings: settings}
	if s.cfg.PublicURL != "" {
		out.PublicURL = &s.cfg.PublicURL
	}
	return out
}

func createdStatus(res *core.WriteResult) int {
	if res.Replayed != nil && *res.Replayed {
		return 200
	}
	return 201
}

// matchRoute 按路由段匹配（不区分大小写、允许一个结尾斜杠），返回未解码的路径参数。
func matchRoute(rt apiRoute, path string) (map[string]string, bool) {
	p := strings.TrimPrefix(path, "/")
	if strings.HasSuffix(p, "/") {
		p = strings.TrimSuffix(p, "/")
	}
	parts := strings.Split(p, "/")
	if len(parts) != len(rt.segments) {
		return nil, false
	}
	params := map[string]string{}
	for i, seg := range rt.segments {
		if strings.HasPrefix(seg, ":") {
			if parts[i] == "" {
				return nil, false
			}
			params[seg[1:]] = parts[i]
			continue
		}
		if !strings.EqualFold(seg, parts[i]) {
			return nil, false
		}
	}
	return params, true
}

// serveAPI 对应 app.use("/api", 鉴权) → app.use("/api", apiRouter) → app.use("/api", JSON 404)。
func (s *Server) serveAPI(w http.ResponseWriter, q *request, rest string) {
	r := q.r
	rp := newReply()
	var optionsAllow []string
	handled := false
	var deferred func(s *Server, c *apiCall) error
	err := s.locked(func() error {
		if err := s.authorizeAPI(q); err != nil {
			return err
		}
		for _, rt := range apiRoutes {
			raw, ok := matchRoute(rt, rest)
			if !ok {
				continue
			}
			// 路径参数在匹配时就用 decodeURIComponent 解码，失败交给错误处理（500）
			params := map[string]string{}
			for k, v := range raw {
				decoded, err := jscompat.DecodeURIComponent(v)
				if err != nil {
					return err
				}
				params[k] = decoded
			}
			if rt.method != r.Method && !(r.Method == http.MethodHead && rt.method == http.MethodGet) {
				if r.Method == http.MethodOptions {
					optionsAllow = append(optionsAllow, rt.method)
					if rt.method == http.MethodGet {
						optionsAllow = append(optionsAllow, http.MethodHead)
					}
				}
				continue
			}
			q.params = params
			handled = true
			if rt.unlocked {
				deferred = rt.handle
				return nil
			}
			return rt.handle(s, &apiCall{request: q, rp: rp, ctx: s.ownerCtx()})
		}
		return nil
	})
	if err == nil && deferred != nil {
		err = deferred(s, &apiCall{request: q, rp: rp, ctx: s.ownerCtx()})
	}
	switch {
	case err != nil:
		s.sendError(w, r, err)
	case handled:
		send(w, r, rp)
	case len(optionsAllow) > 0:
		sendOptions(w, r, uniqueSorted(optionsAllow))
	default:
		_ = rp.json(404, jscompat.Obj("error", jscompat.Obj("code", "not_found", "message", "接口不存在",
			"retryable", false, "details", jscompat.NewObject())))
		send(w, r, rp)
	}
}

func uniqueSorted(list []string) []string {
	seen := map[string]bool{}
	var out []string
	for _, m := range list {
		if !seen[m] {
			seen[m] = true
			out = append(out, m)
		}
	}
	sort.Strings(out)
	return out
}
