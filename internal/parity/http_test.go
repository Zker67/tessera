package parity

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/Zker67/tessera/internal/jscompat"
)

// TestHTTPParity 在同一份快照的两个副本上分别启动 Node 服务端（node apps/server/src/index.ts）和
// Go 服务端（cmd/tessera-server），按同样的顺序发送请求（REST 全部路由、鉴权、限速、坏请求，以及通过
// MCP 客户端调用全部 16 个工具），比较状态码、关键响应头和响应体。
// ID、时间戳、令牌、Cookie、备份路径这类易变值在比较前替换成占位符：测试开始之后生成的 ID 按出现顺序
// 编号（<sub#1>），测试开始之后的时间写成 <now>。
func TestHTTPParity(t *testing.T) {
	if os.Getenv("TESSERA_PARITY") != "1" {
		t.Skip("设置 TESSERA_PARITY=1 运行 Node/Go 对照")
	}
	if _, err := exec.LookPath("node"); err != nil {
		t.Skip("找不到 node")
	}
	snapshot := os.Getenv("TESSERA_PARITY_DB")
	if snapshot == "" {
		snapshot = filepath.Join(os.TempDir(), "tessera-parity", "demo-snapshot.db")
	}
	root := repoRoot(t)
	goBin := filepath.Join(t.TempDir(), "tessera-server.exe")
	build := exec.Command("go", "build", "-o", goBin, "./cmd/tessera-server")
	build.Dir = root
	if out, err := build.CombinedOutput(); err != nil {
		t.Fatalf("编译 Go 服务端失败: %v\n%s", err, out)
	}
	t.Run("演示快照", func(t *testing.T) {
		if _, err := os.Stat(snapshot); err != nil {
			t.Skipf("找不到快照 %s", snapshot)
		}
		runHTTPParity(t, root, goBin, snapshot)
	})
	t.Run("Go新建的库", func(t *testing.T) {
		runHTTPParity(t, root, goBin, seedGoDatabase(t))
	})
}

func runHTTPParity(t *testing.T, root, goBin, source string) {
	work := t.TempDir()
	start := time.Now().Add(-time.Second)
	sides := map[string]*target{}
	for _, side := range []string{"node", "go"} {
		dir := filepath.Join(work, side)
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
		copyDatabase(t, source, filepath.Join(dir, "tessera.db"))
		port := freePort(t)
		var cmd *exec.Cmd
		if side == "node" {
			cmd = exec.Command("node", filepath.Join("apps", "server", "src", "index.ts"))
		} else {
			cmd = exec.Command(goBin)
		}
		cmd.Dir = root
		cmd.Env = append(os.Environ(), "TESSERA_PASSWORD="+parityPassword, "TESSERA_DATA_DIR="+dir,
			"PORT="+strconv.Itoa(port), "HOST=127.0.0.1", "TESSERA_SCHEDULER_INTERVAL_MS=3600000",
			"NTFY_URL=", "NTFY_TOKEN=", "COOKIE_SECURE=", "TESSERA_WEB_DIST=")
		var logs bytes.Buffer
		cmd.Stdout = &logs
		cmd.Stderr = &logs
		if err := cmd.Start(); err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() {
			_ = cmd.Process.Kill()
			_, _ = cmd.Process.Wait()
			if t.Failed() {
				t.Logf("%s 服务端日志:\n%s", side, logs.String())
			}
		})
		tg := &target{t: t, side: side, base: fmt.Sprintf("http://127.0.0.1:%d", port), dataDir: dir,
			start: start, ids: map[string]string{}, counters: map[string]int{}}
		tg.waitReady()
		sides[side] = tg
	}
	for _, side := range []string{"node", "go"} {
		runHTTPScenario(sides[side])
	}
	compareHTTP(t, sides["node"], sides["go"])
}

const parityPassword = "parity-password-123"

func freePort(t *testing.T) int {
	t.Helper()
	for {
		ln, err := net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			t.Fatal(err)
		}
		port := ln.Addr().(*net.TCPAddr).Port
		ln.Close()
		if port != 3000 && port != 3001 {
			return port
		}
	}
}

// ---------- 一端的请求与记录 ----------

type record struct {
	name  string
	value *jscompat.Object
}

type target struct {
	t          *testing.T
	side       string
	base       string
	dataDir    string
	start      time.Time
	cookie     string
	lastCookie string // 最近一次响应的 Set-Cookie 原文
	records    []record
	ids        map[string]string
	counters   map[string]int
	mcpExtra   []string // 记录但不比较的协议信息（协商的版本等）
}

func (tg *target) waitReady() {
	deadline := time.Now().Add(60 * time.Second)
	for time.Now().Before(deadline) {
		res, err := http.Get(tg.base + "/api/health")
		if err == nil {
			res.Body.Close()
			if res.StatusCode == 200 {
				return
			}
		}
		time.Sleep(200 * time.Millisecond)
	}
	tg.t.Fatalf("%s 服务端没有启动", tg.side)
}

type reqOpts struct {
	auth    string // "cookie"（默认）| "none" | 其他值作为 Authorization 头
	json    any
	raw     string // 原样发送的请求体
	ctype   string
	headers map[string]string
}

var keptHeaders = []string{"Content-Type", "Set-Cookie", "WWW-Authenticate", "Allow", "Content-Disposition",
	"X-Content-Type-Options", "Content-Security-Policy", "ETag", "Content-Length"}

// req 发送一个 HTTP 请求并记录结果，返回解析后的响应体（不是 JSON 时为字符串）。
func (tg *target) req(name, method, path string, o reqOpts) any {
	tg.t.Helper()
	var body io.Reader
	switch {
	case o.json != nil:
		body = bytes.NewReader(jscompat.MustMarshal(o.json))
		if o.ctype == "" {
			o.ctype = "application/json"
		}
	case o.raw != "":
		body = strings.NewReader(o.raw)
	}
	req, err := http.NewRequest(method, tg.base+path, body)
	if err != nil {
		tg.t.Fatal(err)
	}
	if o.ctype != "" {
		req.Header.Set("Content-Type", o.ctype)
	}
	switch o.auth {
	case "", "cookie":
		if tg.cookie != "" {
			req.Header.Set("Cookie", tg.cookie)
		}
	case "none":
	default:
		req.Header.Set("Authorization", o.auth)
	}
	for k, v := range o.headers {
		req.Header.Set(k, v)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		tg.t.Fatalf("%s %s: %v", tg.side, name, err)
	}
	defer res.Body.Close()
	text, _ := io.ReadAll(res.Body)
	if sc := res.Header.Get("Set-Cookie"); sc != "" {
		tg.lastCookie = sc
	}
	var decoded any = string(text)
	if v, err := jscompat.Decode(text); err == nil && len(text) > 0 {
		decoded = v
	}
	headers := jscompat.NewObject()
	for _, h := range keptHeaders {
		if v := res.Header.Values(h); len(v) > 0 {
			value := strings.Join(v, "\n")
			switch h {
			case "Set-Cookie":
				value = regexp.MustCompile(`tessera_session=[^;]+`).ReplaceAllString(value, "tessera_session=<session>")
			case "ETag":
				value = "<etag>"
			case "Content-Length":
				value = "<length>"
			}
			headers.Set(h, value)
		}
	}
	tg.records = append(tg.records, record{name: name, value: jscompat.Obj(
		"status", res.StatusCode, "headers", headers, "body", tg.canon(decoded))})
	return decoded
}

func (tg *target) note(name string, v any) {
	tg.records = append(tg.records, record{name: name, value: jscompat.Obj("value", tg.canon(v))})
}

var (
	idPattern      = regexp.MustCompile(`\b([a-z]{2,4})_([0-9A-HJKMNP-TV-Z]{10})([0-9A-HJKMNP-TV-Z]{16})\b`)
	instantPattern = regexp.MustCompile(`\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z`)
	tokenPattern   = regexp.MustCompile(`\b(tsr|tsa)_[A-Za-z0-9_-]{20,}`)
	backupPattern  = regexp.MustCompile(`tessera-[0-9T-]+Z\.db`)
)

const crockford = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"

func idTime(part string) time.Time {
	var ms int64
	for _, c := range part {
		ms = ms*32 + int64(strings.IndexRune(crockford, c))
	}
	return time.UnixMilli(ms)
}

// canonString 替换字符串里的易变值。
func (tg *target) canonString(s string) string {
	s = strings.ReplaceAll(s, tg.dataDir, "<data>")
	s = strings.ReplaceAll(s, filepath.ToSlash(tg.dataDir), "<data>")
	s = backupPattern.ReplaceAllString(s, "tessera-<stamp>.db")
	s = tokenPattern.ReplaceAllString(s, "<$1>")
	s = idPattern.ReplaceAllStringFunc(s, func(id string) string {
		m := idPattern.FindStringSubmatch(id)
		if idTime(m[2]).Before(tg.start) {
			return id // 快照里已有的记录，两端相同
		}
		if c, ok := tg.ids[id]; ok {
			return c
		}
		tg.counters[m[1]]++
		c := fmt.Sprintf("<%s#%d>", m[1], tg.counters[m[1]])
		tg.ids[id] = c
		return c
	})
	return instantPattern.ReplaceAllStringFunc(s, func(v string) string {
		if ts, err := time.Parse(time.RFC3339Nano, v); err == nil && !ts.Before(tg.start) {
			return "<now>"
		}
		return v
	})
}

func (tg *target) canon(v any) any {
	switch x := v.(type) {
	case *jscompat.Object:
		out := jscompat.NewObject()
		for _, k := range x.Keys() {
			out.Set(tg.canonString(k), tg.canon(x.Value(k)))
		}
		return out
	case []any:
		out := make([]any, len(x))
		for i, e := range x {
			out[i] = tg.canon(e)
		}
		return out
	case string:
		return tg.canonString(x)
	}
	return v
}

// ---------- MCP ----------

type bearerRT struct{ token string }

func (b bearerRT) RoundTrip(req *http.Request) (*http.Response, error) {
	req = req.Clone(req.Context())
	req.Header.Set("Authorization", "Bearer "+b.token)
	return http.DefaultTransport.RoundTrip(req)
}

func (tg *target) connect(name, token string) *mcp.ClientSession {
	tg.t.Helper()
	client := mcp.NewClient(&mcp.Implementation{Name: "parity", Version: "1.0.0"}, nil)
	cs, err := client.Connect(context.Background(), &mcp.StreamableClientTransport{
		Endpoint: tg.base + "/mcp", HTTPClient: &http.Client{Transport: bearerRT{token}},
		MaxRetries: -1, DisableStandaloneSSE: true,
	}, nil)
	if err != nil {
		tg.note(name, jscompat.Obj("connect_error", true))
		return nil
	}
	tg.mcpExtra = append(tg.mcpExtra, name+" 协商版本 "+cs.InitializeResult().ProtocolVersion)
	tg.note(name, jscompat.Obj("connected", true, "server", cs.InitializeResult().ServerInfo.Name,
		"instructions", cs.InitializeResult().Instructions))
	return cs
}

// tool 通过 MCP 客户端调用工具并记录：isError、文本内容（按 JSON 解析，保留键顺序）和 structuredContent。
func (tg *target) tool(name string, cs *mcp.ClientSession, tool string, args *jscompat.Object) any {
	tg.t.Helper()
	res, err := cs.CallTool(context.Background(), &mcp.CallToolParams{Name: tool, Arguments: json.RawMessage(jscompat.MustMarshal(args))})
	if err != nil {
		tg.note(name, jscompat.Obj("rpc_error", err.Error()))
		return nil
	}
	var text any
	if len(res.Content) > 0 {
		if tc, ok := res.Content[0].(*mcp.TextContent); ok {
			text = tc.Text
			if v, err := jscompat.Decode([]byte(tc.Text)); err == nil {
				// 文本必须是 JSON.stringify(x, null, 2) 的格式
				pretty, _ := jscompat.MarshalIndent(v, "  ")
				text = jscompat.Obj("json", v, "pretty", string(pretty) == tc.Text)
			}
		}
	}
	var structured any
	if res.StructuredContent != nil {
		b, _ := json.Marshal(res.StructuredContent)
		structured, _ = jscompat.Decode(b)
	}
	tg.note(name, jscompat.Obj("isError", res.IsError, "content_count", len(res.Content), "text", text,
		"structured", unordered(tg.canon(structured))))
	return structured
}

// listToolsRaw 直接 POST tools/list（2026-07-28 协议），保留原始 JSON 的键顺序。
func (tg *target) listToolsRaw(token string) {
	body := `{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{"_meta":{"io.modelcontextprotocol/clientCapabilities":{},` +
		`"io.modelcontextprotocol/clientInfo":{"name":"parity","version":"1"},"io.modelcontextprotocol/protocolVersion":"2026-07-28"}}}`
	req, _ := http.NewRequest("POST", tg.base+"/mcp", strings.NewReader(body))
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json, text/event-stream")
	req.Header.Set("Mcp-Method", "tools/list")
	req.Header.Set("Mcp-Protocol-Version", "2026-07-28")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		tg.t.Fatal(err)
	}
	defer res.Body.Close()
	text, _ := io.ReadAll(res.Body)
	v, err := jscompat.Decode(text)
	if err != nil {
		tg.note("tools/list 原始响应", string(text))
		return
	}
	tools := items(v, "result.tools")
	sort.Slice(tools, func(i, j int) bool {
		return pick(tools[i], "name").(string) < pick(tools[j], "name").(string)
	})
	for _, tool := range tools {
		o := tool.(*jscompat.Object)
		tg.note("tools/list "+o.Value("name").(string), jscompat.Obj(
			"description", o.Value("description"), "inputSchema", o.Value("inputSchema"), "annotations", o.Value("annotations")))
	}
	tg.mcpExtra = append(tg.mcpExtra, "tools/list 顺序 "+fmt.Sprint(len(tools)))
}

// ---------- 取值 ----------

func pick(v any, path string) any {
	for _, key := range strings.Split(path, ".") {
		switch x := v.(type) {
		case *jscompat.Object:
			v = x.Value(key)
		case map[string]any:
			v = x[key]
		case []any:
			i, err := strconv.Atoi(key)
			if err != nil || i >= len(x) {
				return nil
			}
			v = x[i]
		default:
			return nil
		}
	}
	return v
}

func items(v any, path string) []any {
	a, _ := pick(v, path).([]any)
	return a
}

func pstr(v any, path string) string {
	s, _ := pick(v, path).(string)
	return s
}

// ---------- 比较 ----------

// explainedHTTPDiffs 是已知并在 README 里说明的差异，不算失败。
var explainedHTTPDiffs = map[string]string{
	"未知工具": "JSON-RPC 错误码和文字相同；go-sdk 按 2026-07-28 协议把 InvalidParams 映射成 HTTP 400，TS SDK 仍回 200",
}

func compareHTTP(t *testing.T, node, gov *target) {
	t.Helper()
	if len(node.records) != len(gov.records) {
		t.Errorf("记录条数不同：Node %d，Go %d", len(node.records), len(gov.records))
	}
	same, orderOnly, explained, differ := 0, 0, 0, 0
	for i := 0; i < len(node.records) && i < len(gov.records); i++ {
		n, g := node.records[i], gov.records[i]
		if n.name != g.name {
			t.Fatalf("第 %d 条记录名称不同：%s / %s", i, n.name, g.name)
		}
		a, b := string(jscompat.MustMarshal(n.value)), string(jscompat.MustMarshal(g.value))
		switch {
		case a == b:
			same++
		case fmt.Sprint(unordered(n.value)) == fmt.Sprint(unordered(g.value)):
			orderOnly++
			t.Logf("仅键顺序不同 %s: %s", n.name, firstDiff("", n.value, g.value))
		case explainedHTTPDiffs[n.name] != "":
			explained++
			t.Logf("已说明的差异 %s（%s）: %s", n.name, explainedHTTPDiffs[n.name], firstDiff("", n.value, g.value))
		default:
			differ++
			t.Errorf("不一致 %s: %s", n.name, firstDiff("", n.value, g.value))
		}
	}
	t.Logf("HTTP 层对照：共 %d 条，完全一致 %d，仅键顺序不同 %d，已说明的差异 %d，不一致 %d",
		len(node.records), same, orderOnly, explained, differ)
	t.Logf("Node MCP：%v", node.mcpExtra)
	t.Logf("Go   MCP：%v", gov.mcpExtra)
	if out := os.Getenv("TESSERA_PARITY_OUT"); out != "" {
		for _, tg := range []*target{node, gov} {
			list := []any{}
			for _, r := range tg.records {
				list = append(list, jscompat.Obj("name", r.name, "value", r.value))
			}
			name := strings.NewReplacer("/", "-").Replace(t.Name())
			if err := os.WriteFile(filepath.Join(out, name+"."+tg.side+".json"), jscompat.MustMarshal(list), 0o644); err != nil {
				t.Fatal(err)
			}
		}
	}
}
