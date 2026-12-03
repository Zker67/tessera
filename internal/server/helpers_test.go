package server

import (
	"bytes"
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/Zker67/tessera/internal/core"
	"github.com/Zker67/tessera/internal/jscompat"
	"github.com/Zker67/tessera/internal/store"
)

// 对应 Node 版服务端测试的 helpers.ts（提交 bf6b048）：启动真实 HTTP 服务（随机端口 + 临时 SQLite 文件），不 mock。

const testPassword = "correct-horse-battery"

type testServer struct {
	t       *testing.T
	baseURL string
	srv     *Server
	db      *store.DB
	cfg     *Config
	cookie  string
}

type res struct {
	status int
	body   any
	header http.Header
}

type callInit struct {
	method  string
	json    any
	headers map[string]string
	cookie  string
	token   *string
}

func startServer(t *testing.T, env map[string]string) *testServer {
	t.Helper()
	dir := t.TempDir()
	vars := map[string]string{"TESSERA_PASSWORD": testPassword, "TESSERA_DATA_DIR": dir}
	for k, v := range env {
		vars[k] = v
	}
	cfg, err := LoadConfig(func(k string) (string, bool) { v, ok := vars[k]; return v, ok })
	if err != nil {
		t.Fatal(err)
	}
	db, err := store.Open(cfg.DatabaseFile)
	if err != nil {
		t.Fatal(err)
	}
	if err := core.EnsureDefaultReminderRules(core.NewCtx(db, core.System)); err != nil {
		t.Fatal(err)
	}
	srv := New(db, cfg)
	hs := httptest.NewServer(srv)
	ts := &testServer{t: t, baseURL: hs.URL, srv: srv, db: db, cfg: cfg}
	t.Cleanup(func() {
		hs.Close()
		db.Close()
	})
	login := ts.call("/api/auth/login", callInit{method: "POST", json: jscompat.Obj("password", testPassword)})
	ts.cookie = strings.SplitN(login.header.Get("Set-Cookie"), ";", 2)[0]
	return ts
}

// call 发送请求，不自动带 Cookie（模拟原生 App 或未登录的客户端）。
func (ts *testServer) call(path string, init callInit) res {
	ts.t.Helper()
	method := init.method
	if method == "" {
		method = "GET"
	}
	var body io.Reader
	if init.json != nil {
		body = bytes.NewReader(jscompat.MustMarshal(init.json))
	}
	req, err := http.NewRequest(method, ts.baseURL+fetchEncode(path), body)
	if err != nil {
		ts.t.Fatal(err)
	}
	for k, v := range init.headers {
		req.Header.Set(k, v)
	}
	if init.cookie != "" {
		req.Header.Set("Cookie", init.cookie)
	}
	if init.token != nil {
		req.Header.Set("Authorization", "Bearer "+*init.token)
	}
	if init.json != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		ts.t.Fatal(err)
	}
	defer resp.Body.Close()
	text, err := io.ReadAll(resp.Body)
	if err != nil {
		ts.t.Fatal(err)
	}
	out := res{status: resp.StatusCode, header: resp.Header}
	if len(text) > 0 {
		v, err := jscompat.Decode(text)
		if err != nil {
			ts.t.Fatalf("%s %s 的响应不是 JSON: %s", method, path, text)
		}
		out.body = v
	}
	return out
}

// api 带登录 Cookie 请求界面接口。
func (ts *testServer) api(path string, init callInit) res {
	ts.t.Helper()
	init.cookie = ts.cookie
	return ts.call(path, init)
}

func (ts *testServer) token(scope, name string) string {
	ts.t.Helper()
	r := ts.api("/api/tokens", callInit{method: "POST", json: jscompat.Obj("name", name, "scope", scope)})
	return get(r.body, "token").(string)
}

// bearerTransport 给每个请求加上 Bearer 令牌（对应 TS 客户端的 authProvider）。
type bearerTransport struct{ token string }

func (b bearerTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	req = req.Clone(req.Context())
	req.Header.Set("Authorization", "Bearer "+b.token)
	return http.DefaultTransport.RoundTrip(req)
}

func connectMCP(baseURL, token string) (*mcp.ClientSession, error) {
	client := mcp.NewClient(&mcp.Implementation{Name: "tessera-test", Version: "1.0.0"}, nil)
	return client.Connect(context.Background(), &mcp.StreamableClientTransport{
		Endpoint:             baseURL + "/mcp",
		HTTPClient:           &http.Client{Transport: bearerTransport{token}},
		MaxRetries:           -1,
		DisableStandaloneSSE: true,
	}, nil)
}

func (ts *testServer) mcp(token string) *mcp.ClientSession {
	ts.t.Helper()
	cs, err := connectMCP(ts.baseURL, token)
	if err != nil {
		ts.t.Fatal(err)
	}
	ts.t.Cleanup(func() { cs.Close() })
	return cs
}

// get 按 "a.b.0.c" 取 JSON 值中的字段；不存在时返回 jscompat.Undefined。
func get(v any, path string) any {
	if path == "" {
		return v
	}
	for _, key := range strings.Split(path, ".") {
		switch x := v.(type) {
		case *jscompat.Object:
			v = x.Value(key)
		case []any:
			i, err := strconv.Atoi(key)
			if err != nil || i < 0 || i >= len(x) {
				return jscompat.Undefined
			}
			v = x[i]
		default:
			return jscompat.Undefined
		}
	}
	return v
}

func items(v any, path string) []any {
	a, _ := get(v, path).([]any)
	return a
}

func expectEqual(t *testing.T, label string, got, want any) {
	t.Helper()
	g := string(jscompat.MustMarshal(jscompat.Normalize(got)))
	w := string(jscompat.MustMarshal(jscompat.Normalize(want)))
	if g != w {
		t.Fatalf("%s：期望 %s，实际 %s", label, w, g)
	}
}

func strp(s string) *string { return &s }

// fetchEncode 与 fetch 的 URL 解析相同：路径和查询里的非 ASCII 字符按 UTF-8 百分号编码。
func fetchEncode(path string) string {
	var b strings.Builder
	for i := 0; i < len(path); i++ {
		c := path[i]
		if c >= 0x80 || c == ' ' {
			b.WriteString("%" + strings.ToUpper(strconv.FormatInt(int64(c)|0x100, 16)[1:]))
			continue
		}
		b.WriteByte(c)
	}
	return b.String()
}
