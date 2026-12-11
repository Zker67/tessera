package server

import (
	"bytes"
	"errors"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/Zker67/tessera/internal/core"
	"github.com/Zker67/tessera/internal/jscompat"
	"github.com/Zker67/tessera/internal/store"
)

const sessionCookie = "tessera_session"

// Server 是 HTTP 入口，实现 http.Handler。
//
// Node 版是单线程的：一个请求的领域操作执行完之前不会处理别的请求。Go 版用 mu 把所有领域操作
// 串行化（HTTP、MCP 和调度器共用），响应在锁外写出，保证读改写序列和 Node 版一样不会交错。
type Server struct {
	cfg     *Config
	db      *store.DB
	mu      sync.Mutex
	limiter *loginLimiter
	mcp     http.Handler
	logger  *log.Logger
	// ratesClient 是拉取汇率用的 HTTP 客户端，nil 时用 http.DefaultClient
	ratesClient *http.Client
	// 通知渠道（notify_send.go）：发送用的 HTTP 客户端（nil 时用 http.DefaultClient）和两家固定接口的地址，测试里换成本地服务
	notifyClient *http.Client
	telegramBase string
	feishuBase   string
}

// New 创建服务。db 由调用方打开和关闭。
func New(db *store.DB, cfg *Config) *Server {
	s := &Server{cfg: cfg, db: db, limiter: newLoginLimiter(), logger: log.Default(),
		telegramBase: defaultTelegramBase, feishuBase: defaultFeishuBase}
	s.mcp = s.mcpHandler()
	return s
}

func (s *Server) systemCtx() *core.Ctx { return core.NewCtx(s.db, core.System) }
func (s *Server) ownerCtx() *core.Ctx  { return core.NewCtx(s.db, core.Owner) }

// locked 在核心锁内执行 fn。
func (s *Server) locked(fn func() error) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	return fn()
}

// request 是一次请求在 Node 版路由处理函数里可见的部分。
type request struct {
	r      *http.Request
	path   string           // 原始路径（latin1）
	query  *jscompat.Object // querystring.parse 的结果
	body   any              // JSON 请求体的解析结果；没有解析时为 jscompat.Undefined
	params map[string]string
}

// get 对应 req.get(name)：没有该请求头时为 undefined。
func (q *request) get(name string) any {
	if v, ok := header(q.r, name); ok {
		return v
	}
	return jscompat.Undefined
}

// ServeHTTP 按 Node 版 app.ts 的中间件顺序处理请求：JSON 请求体 → 健康检查 → 登录相关 → /mcp →
// /api（鉴权 → 业务路由 → JSON 404）→ 其他路径的 HTML 404。
func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if !nodeMethods[r.Method] {
		// Node 的 HTTP 解析器不认识的方法直接回 400 并断开连接
		w.Header().Set("Connection", "close")
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	q := &request{r: r, path: rawPath(r), body: jscompat.Undefined}
	body, raw, parsed, err := parseJSONBody(r)
	if err != nil {
		s.sendError(w, r, err)
		return
	}
	if parsed {
		q.body = body
		// /mcp 交给 MCP SDK 处理时重新提供（已解码的）请求体，与 Node 版把 req.body 传给 MCP 处理器一致
		r.Body = io.NopCloser(bytes.NewReader(raw))
		r.ContentLength = int64(len(raw))
		r.Header.Del("Content-Encoding")
	}
	q.query = parseQueryString(rawQuery(r))

	isGet := r.Method == http.MethodGet || r.Method == http.MethodHead
	switch {
	case isGet && routeMatch(q.path, "/api/health"):
		s.respond(w, r, func(rp *reply) error { return rp.json(200, core.GetHealth()) })
		return
	case r.Method == http.MethodPost && routeMatch(q.path, "/api/auth/login"):
		s.respond(w, r, func(rp *reply) error { return s.login(q, rp) })
		return
	case r.Method == http.MethodPost && routeMatch(q.path, "/api/auth/app-token"):
		s.respond(w, r, func(rp *reply) error { return s.appToken(q, rp) })
		return
	case r.Method == http.MethodPost && routeMatch(q.path, "/api/auth/logout"):
		s.respond(w, r, func(rp *reply) error { return s.logout(q, rp) })
		return
	case isGet && routeMatch(q.path, "/api/auth/session"):
		s.respond(w, r, func(rp *reply) error { return s.session(q, rp) })
		return
	case routeMatch(q.path, "/mcp"):
		s.mcp.ServeHTTP(w, r)
		return
	}
	if rest, ok := mountMatch(q.path, "/api"); ok {
		s.serveAPI(w, q, rest)
		return
	}
	sendNotFoundHTML(w, r, q.path)
}

// routeMatch 对应 Node 版的路由匹配：不区分大小写，允许一个结尾斜杠，按未解码的路径比较。
func routeMatch(path, route string) bool {
	return strings.EqualFold(path, route) || strings.EqualFold(path, route+"/")
}

// mountMatch 对应 app.use(prefix)：前缀后必须是 / 或结尾；返回去掉前缀后的路径（至少为 "/"）。
func mountMatch(path, prefix string) (string, bool) {
	if len(path) < len(prefix) || !strings.EqualFold(path[:len(prefix)], prefix) {
		return "", false
	}
	rest := path[len(prefix):]
	if rest == "" {
		return "/", true
	}
	if rest[0] != '/' {
		return "", false
	}
	return rest, true
}

// respond 在核心锁内生成响应，出错时按统一错误格式回复。
func (s *Server) respond(w http.ResponseWriter, r *http.Request, fn func(rp *reply) error) {
	rp := newReply()
	err := s.locked(func() error { return fn(rp) })
	if err != nil {
		s.sendError(w, r, err)
		return
	}
	send(w, r, rp)
}

// sendError 对应 http.ts 的 errorHandler：领域错误按错误码，坏 JSON 回 400，其他错误记日志并回 500。
func (s *Server) sendError(w http.ResponseWriter, r *http.Request, err error) {
	rp := newReply()
	if errors.Is(err, errBodyParse) {
		_ = rp.json(400, jscompat.Obj("error", jscompat.Obj("code", "validation_failed",
			"message", "请求体不是有效的 JSON", "retryable", false, "details", jscompat.NewObject())))
		send(w, r, rp)
		return
	}
	if _, ok := core.AsDomainError(err); !ok {
		s.logger.Printf("请求处理失败 %s %s: %v", r.Method, rawPath(r), err)
	}
	status, body := core.ErrorBodyOf(err)
	if err := rp.json(status, body); err != nil {
		s.logger.Printf("编码错误响应失败: %v", err)
	}
	send(w, r, rp)
}

// ---------- 鉴权 ----------

// bearerToken 对应 app.ts 的 bearerToken：没有 Authorization 头时 present 为 false；
// 头存在但不是 /^Bearer\s+(\S+)$/i 的格式时返回空字符串（按无效令牌处理）。
func bearerToken(r *http.Request) (token string, present bool) {
	h, ok := header(r, "Authorization")
	if !ok {
		return "", false
	}
	t := []rune(jscompat.Trim(h))
	if len(t) < 7 || !strings.EqualFold(string(t[:6]), "bearer") || !jscompat.IsSpace(t[6]) {
		return "", true
	}
	i := 6
	for i < len(t) && jscompat.IsSpace(t[i]) {
		i++
	}
	rest := t[i:]
	if len(rest) == 0 {
		return "", true
	}
	for _, c := range rest {
		if jscompat.IsSpace(c) {
			return "", true
		}
	}
	return string(rest), true
}

// readCookie 对应 http.ts 的 readCookie：按 ";" 分段，取第一个同名项并 decodeURIComponent。
func readCookie(r *http.Request, name string) (string, bool, error) {
	h, ok := header(r, "Cookie")
	if !ok || h == "" {
		return "", false, nil
	}
	for _, part := range strings.Split(h, ";") {
		k, v, _ := strings.Cut(jscompat.Trim(part), "=")
		if k == name {
			decoded, err := jscompat.DecodeURIComponent(v)
			if err != nil {
				return "", false, err
			}
			return decoded, true, nil
		}
	}
	return "", false, nil
}

func (s *Server) cookie(value string, maxAge int) string {
	parts := []string{sessionCookie + "=" + jscompat.EncodeURIComponent(value), "Path=/", "HttpOnly", "SameSite=Lax",
		"Max-Age=" + strconv.Itoa(maxAge)}
	if s.cfg.CookieSecure {
		parts = append(parts, "Secure")
	}
	return strings.Join(parts, "; ")
}

// appDevice 只按 App 令牌校验；无效返回 nil。
func (s *Server) appDevice(token string) (*core.AppDevice, error) {
	device, err := core.VerifyAppToken(s.systemCtx(), token)
	if err != nil {
		if de, ok := core.AsDomainError(err); ok && de.Code == core.CodeUnauthorized {
			return nil, nil
		}
		return nil, err
	}
	return device, nil
}

func unauthorized(message string) error {
	return core.NewDomainError(core.CodeUnauthorized, message, nil, false)
}

func (s *Server) login(q *request, rp *reply) error {
	if err := s.limiter.hit(clientIP(q.r, s.cfg.TrustedProxies)); err != nil {
		return err
	}
	password := ""
	if obj, ok := q.body.(*jscompat.Object); ok {
		password, _ = obj.Value("password").(string)
	}
	if !core.PasswordMatches(password, s.cfg.Password) {
		return unauthorized("访问密码不正确")
	}
	session, err := core.CreateSession(s.systemCtx())
	if err != nil {
		return err
	}
	rp.header.Set("Set-Cookie", s.cookie(session.Token, core.SessionDays*86400))
	return rp.json(200, jscompat.Obj("authenticated", true, "expires_at", session.ExpiresAt))
}

// appToken：原生 App 用访问密码换取设备令牌，与界面登录共用限速。
func (s *Server) appToken(q *request, rp *reply) error {
	if err := s.limiter.hit(clientIP(q.r, s.cfg.TrustedProxies)); err != nil {
		return err
	}
	input := jscompat.NewObject()
	if obj, ok := q.body.(*jscompat.Object); ok {
		input = obj.Clone()
	}
	password, _ := input.Value("password").(string)
	input.Delete("password")
	if !core.PasswordMatches(password, s.cfg.Password) {
		return unauthorized("访问密码不正确")
	}
	created, err := core.CreateAppDevice(s.ownerCtx(), input)
	if err != nil {
		return err
	}
	return rp.json(201, created)
}

func (s *Server) logout(q *request, rp *reply) error {
	if token, ok := bearerToken(q.r); ok {
		// App 登出即吊销本设备；令牌已无效时直接返回
		device, err := s.appDevice(token)
		if err != nil {
			return err
		}
		if device != nil {
			if _, err := core.RevokeAppDevice(s.ownerCtx(), device.ID); err != nil {
				return err
			}
		}
		return rp.json(200, jscompat.Obj("authenticated", false))
	}
	token, _, err := readCookie(q.r, sessionCookie)
	if err != nil {
		return err
	}
	if err := core.DeleteSession(s.systemCtx(), token); err != nil {
		return err
	}
	rp.header.Set("Set-Cookie", s.cookie("", 0))
	return rp.json(200, jscompat.Obj("authenticated", false))
}

func (s *Server) session(q *request, rp *reply) error {
	if token, ok := bearerToken(q.r); ok {
		device, err := s.appDevice(token)
		if err != nil {
			return err
		}
		if device != nil {
			return rp.json(200, jscompat.Obj("authenticated", true, "via", "app", "device_id", device.ID))
		}
		return rp.json(200, jscompat.Obj("authenticated", false, "via", nil))
	}
	token, _, err := readCookie(q.r, sessionCookie)
	if err != nil {
		return err
	}
	ok, err := core.VerifySession(s.systemCtx(), token)
	if err != nil {
		return err
	}
	var via any
	if ok {
		via = "cookie"
	}
	return rp.json(200, jscompat.Obj("authenticated", ok, "via", via))
}

// authorizeAPI 对应 app.use("/api") 的鉴权中间件。
func (s *Server) authorizeAPI(q *request) error {
	// 带 Authorization 头时只按 App 令牌校验，不回退到 Cookie；不涉及 Cookie，所以不做来源检查
	if token, ok := bearerToken(q.r); ok {
		device, err := s.appDevice(token)
		if err != nil {
			return err
		}
		if device == nil {
			return unauthorized("访问令牌无效或已吊销")
		}
		return nil
	}
	token, _, err := readCookie(q.r, sessionCookie)
	if err != nil {
		return err
	}
	ok, err := core.VerifySession(s.systemCtx(), token)
	if err != nil {
		return err
	}
	if !ok {
		return unauthorized("请先登录")
	}
	// 写操作检查来源，防止其他站点借用会话（SameSite=Lax 之外的第二层保护）
	if origin, _ := header(q.r, "Origin"); q.r.Method != http.MethodGet && origin != "" {
		host, hasHost := header(q.r, "X-Forwarded-Host")
		if !hasHost {
			host, hasHost = header(q.r, "Host")
		}
		originHost, parsed := whatwgHost(origin)
		if !parsed || !hasHost || originHost != host {
			return core.NewDomainError(core.CodeForbidden, "请求来源与站点不一致", nil, false)
		}
	}
	return nil
}

// defaultPorts 是 WHATWG URL 里特殊协议的默认端口，host 里不写出来。
var defaultPorts = map[string]string{"http": "80", "https": "443", "ws": "80", "wss": "443", "ftp": "21"}

// whatwgHost 近似 new URL(origin).host：协议和主机名转小写，去掉默认端口；无法解析时 ok 为 false。
func whatwgHost(origin string) (string, bool) {
	u, err := url.Parse(jscompat.Trim(origin))
	if err != nil || u.Scheme == "" {
		return "", false
	}
	scheme := strings.ToLower(u.Scheme)
	if _, special := defaultPorts[scheme]; special && u.Host == "" {
		return "", false
	}
	host := u.Hostname()
	if _, special := defaultPorts[scheme]; special {
		host = strings.ToLower(host)
	}
	if strings.Contains(host, ":") {
		host = "[" + host + "]"
	}
	if port := u.Port(); port != "" {
		if p, err := strconv.Atoi(port); err == nil {
			port = strconv.Itoa(p)
		}
		if port != defaultPorts[scheme] {
			host += ":" + port
		}
	}
	return host, true
}

// ---------- 登录限速 ----------

// loginLimiter：同一来源每 10 分钟最多 10 次（登录和换取 App 令牌合计，成功的也计数）。
// 只在核心锁内调用（login、appToken 经 respond），不需要自己的锁。
type loginLimiter struct {
	attempts map[string]*limitEntry
	now      func() time.Time
	// nextSweep 是下次清理过期条目的时刻（毫秒）：每个窗口最多扫一遍，表里只留最近一两个窗口的来源
	nextSweep int64
}

type limitEntry struct {
	count int
	reset int64 // 毫秒
}

const limitWindowMs = 10 * 60_000

func newLoginLimiter() *loginLimiter {
	return &loginLimiter{attempts: map[string]*limitEntry{}, now: time.Now}
}

func (l *loginLimiter) hit(key string) error {
	now := l.now().UnixMilli()
	if now >= l.nextSweep {
		for k, e := range l.attempts {
			if e.reset < now {
				delete(l.attempts, k)
			}
		}
		l.nextSweep = now + limitWindowMs
	}
	entry := l.attempts[key]
	if entry == nil || entry.reset < now {
		l.attempts[key] = &limitEntry{count: 1, reset: now + limitWindowMs}
		return nil
	}
	entry.count++
	if entry.count > 10 {
		return core.NewDomainError(core.CodeUnauthorized, "尝试次数过多，请 10 分钟后再试", nil, true)
	}
	return nil
}

// clientIP 对应 Node 版的 req.ip（默认 trust proxy = "loopback"）：从直连地址开始，沿 X-Forwarded-For
// 从右往左跳过可信代理（TESSERA_TRUSTED_PROXIES），返回第一个不可信的地址。
func clientIP(r *http.Request, trusted *TrustedProxies) string {
	socket := r.RemoteAddr
	if host, _, err := net.SplitHostPort(socket); err == nil {
		socket = host
	}
	addrs := []string{socket}
	if xff, ok := header(r, "X-Forwarded-For"); ok {
		parts := strings.Split(xff, ",")
		for i := len(parts) - 1; i >= 0; i-- {
			addrs = append(addrs, strings.TrimSpace(parts[i]))
		}
	}
	for i := 0; i < len(addrs)-1; i++ {
		if !trusted.Trusts(addrs[i]) {
			return addrs[i]
		}
	}
	return addrs[len(addrs)-1]
}
