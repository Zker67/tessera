package server

import (
	"bytes"
	"net/http"
	"regexp"
	"sort"
	"strings"
	"testing"

	"github.com/Zker67/tessera/internal/jscompat"
)

// 对应 Node 版服务端测试 app-devices.test.ts（提交 bf6b048）：App 设备令牌。

func (ts *testServer) issue(name, platform string) res {
	ts.t.Helper()
	return ts.call("/api/auth/app-token", callInit{method: "POST",
		json: jscompat.Obj("password", testPassword, "device_name", name, "platform", platform)})
}

func TestAppDevices(t *testing.T) {
	s := startServer(t, nil)

	t.Run("用访问密码换取 tsa_ 令牌，返回设备信息但不含哈希", func(t *testing.T) {
		r := s.issue("Pixel 测试机", "android")
		expectEqual(t, "status", r.status, 201)
		if !strings.HasPrefix(get(r.body, "token").(string), "tsa_") {
			t.Fatalf("token = %v", get(r.body, "token"))
		}
		expectEqual(t, "name", get(r.body, "device.name"), "Pixel 测试机")
		expectEqual(t, "platform", get(r.body, "device.platform"), "android")
		expectEqual(t, "last_used_at", get(r.body, "device.last_used_at"), nil)
		expectEqual(t, "revoked_at", get(r.body, "device.revoked_at"), nil)
		if !strings.HasPrefix(get(r.body, "device.id").(string), "dev_") {
			t.Fatal("设备 ID 应以 dev_ 开头")
		}
		if get(r.body, "device").(*jscompat.Object).Has("token_hash") {
			t.Fatal("设备信息不应包含 token_hash")
		}
	})

	t.Run("密码错误返回 401；参数不合法返回 400", func(t *testing.T) {
		wrong := s.call("/api/auth/app-token", callInit{method: "POST",
			json: jscompat.Obj("password", "wrong-password", "device_name", "x", "platform", "android")})
		expectEqual(t, "status", wrong.status, 401)
		expectEqual(t, "code", get(wrong.body, "error.code"), "unauthorized")
		bad := s.call("/api/auth/app-token", callInit{method: "POST",
			json: jscompat.Obj("password", testPassword, "device_name", "x", "platform", "ios")})
		expectEqual(t, "status", bad.status, 400)
		expectEqual(t, "code", get(bad.body, "error.code"), "validation_failed")
		long := s.call("/api/auth/app-token", callInit{method: "POST",
			json: jscompat.Obj("password", testPassword, "device_name", strings.Repeat("名", 81), "platform", "windows")})
		expectEqual(t, "status", long.status, 400)
	})

	t.Run("Bearer 令牌可以读写业务接口，写请求不需要 Origin", func(t *testing.T) {
		token := get(s.issue("读写测试", "windows").body, "token").(string)
		list := s.call("/api/subscriptions", callInit{token: &token})
		expectEqual(t, "status", list.status, 200)
		if _, ok := get(list.body, "items").([]any); !ok {
			t.Fatal("items 应为数组")
		}
		created := s.call("/api/records/tags", callInit{method: "POST", token: &token, json: jscompat.Obj("name", "App 写入")})
		expectEqual(t, "status", created.status, 201)
		// 即使带了其他站点的 Origin，Bearer 请求也不按 Cookie 规则拦截
		withOrigin := s.call("/api/records/tags", callInit{method: "POST", token: &token, json: jscompat.Obj("name", "App 写入 2"),
			headers: map[string]string{"Origin": "https://other.example.com"}})
		expectEqual(t, "status", withOrigin.status, 201)
		// 业务写入的入口记为界面
		audit := s.api("/api/audit?entity_type=tags&entity_id="+get(created.body, "id").(string), callInit{})
		expectEqual(t, "channel", get(audit.body, "0.channel"), "ui")
	})

	t.Run("session 返回 via 与 device_id；使用后记录 last_used_at", func(t *testing.T) {
		issued := s.issue("会话测试", "other")
		token := get(issued.body, "token").(string)
		deviceID := get(issued.body, "device.id")
		session := s.call("/api/auth/session", callInit{token: &token})
		expectEqual(t, "session", session.body, jscompat.Obj("authenticated", true, "via", "app", "device_id", deviceID))
		devices := s.call("/api/app-devices", callInit{token: &token})
		var me any
		for _, d := range items(devices.body, "") {
			if get(d, "id") == deviceID {
				me = d
			}
		}
		if get(me, "last_used_at") == nil {
			t.Fatal("last_used_at 应已记录")
		}
		bad := s.call("/api/auth/session", callInit{token: strp("tsa_not-a-real-token")})
		expectEqual(t, "bad", bad.body, jscompat.Obj("authenticated", false, "via", nil))
		anon := s.call("/api/auth/session", callInit{})
		expectEqual(t, "anon", anon.body, jscompat.Obj("authenticated", false, "via", nil))
	})

	t.Run("有 Authorization 头时不回退到 Cookie", func(t *testing.T) {
		r := s.api("/api/subscriptions", callInit{headers: map[string]string{"Authorization": "Bearer tsa_invalid"}})
		expectEqual(t, "status", r.status, 401)
		if !strings.Contains(get(r.body, "error.message").(string), "访问令牌无效或已吊销") {
			t.Fatal(get(r.body, "error.message"))
		}
		malformed := s.api("/api/subscriptions", callInit{headers: map[string]string{"Authorization": "Basic xyz"}})
		expectEqual(t, "status", malformed.status, 401)
	})

	t.Run("吊销后令牌失效；重复吊销保持原吊销时间；创建和吊销写入操作历史", func(t *testing.T) {
		issued := s.issue("待吊销", "android")
		token := get(issued.body, "token").(string)
		id := get(issued.body, "device.id").(string)
		revoked := s.api("/api/app-devices/"+id+"/revoke", callInit{method: "POST"})
		expectEqual(t, "status", revoked.status, 200)
		if get(revoked.body, "revoked_at") == nil {
			t.Fatal("revoked_at 应有值")
		}
		again := s.api("/api/app-devices/"+id+"/revoke", callInit{method: "POST"})
		expectEqual(t, "revoked_at", get(again.body, "revoked_at"), get(revoked.body, "revoked_at"))
		after := s.call("/api/subscriptions", callInit{token: &token})
		expectEqual(t, "status", after.status, 401)
		audit := s.api("/api/audit?entity_type=app_devices&entity_id="+id, callInit{})
		var actions []string
		for _, e := range items(audit.body, "") {
			actions = append(actions, get(e, "action").(string))
		}
		sort.Strings(actions)
		expectEqual(t, "actions", actions, []any{"create", "revoke"})
		missing := s.api("/api/app-devices/dev_missing/revoke", callInit{method: "POST"})
		expectEqual(t, "status", missing.status, 404)
	})

	t.Run("带令牌登出即吊销本设备", func(t *testing.T) {
		issued := s.issue("登出测试", "windows")
		token := get(issued.body, "token").(string)
		out := s.call("/api/auth/logout", callInit{method: "POST", token: &token})
		expectEqual(t, "logout", out.body, jscompat.Obj("authenticated", false))
		after := s.call("/api/subscriptions", callInit{token: &token})
		expectEqual(t, "status", after.status, 401)
		list := s.api("/api/app-devices", callInit{})
		for _, d := range items(list.body, "") {
			if get(d, "id") == get(issued.body, "device.id") && get(d, "revoked_at") == nil {
				t.Fatal("登出后设备应已吊销")
			}
		}
	})

	t.Run("MCP 令牌不能访问 /api；App 令牌不能访问 /mcp", func(t *testing.T) {
		mcpToken := s.token("write", "write-agent")
		api := s.call("/api/subscriptions", callInit{token: &mcpToken})
		expectEqual(t, "status", api.status, 401)
		appToken := get(s.issue("越权测试", "android").body, "token").(string)
		req, _ := http.NewRequest("POST", s.baseURL+"/mcp",
			bytes.NewReader([]byte(`{"jsonrpc":"2.0","id":1,"method":"tools/list"}`)))
		req.Header.Set("Authorization", "Bearer "+appToken)
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Accept", "application/json, text/event-stream")
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		resp.Body.Close()
		expectEqual(t, "status", resp.StatusCode, 401)
	})

	t.Run("导出不包含 App 设备", func(t *testing.T) {
		s.issue("导出测试", "android")
		r := s.api("/api/export", callInit{})
		expectEqual(t, "status", r.status, 200)
		if get(r.body, "data").(*jscompat.Object).Has("app_devices") {
			t.Fatal("导出包含 app_devices")
		}
		if regexp.MustCompile(`tsa_`).Match(jscompat.MustMarshal(r.body)) {
			t.Fatal("导出包含 App 令牌")
		}
	})
}

func TestAppTokenSharesLoginLimit(t *testing.T) {
	// 独立服务实例；startServer 内部已登录 1 次
	s := startServer(t, nil)
	var statuses []int
	for i := 0; i < 4; i++ {
		statuses = append(statuses, s.call("/api/auth/login", callInit{method: "POST", json: jscompat.Obj("password", testPassword)}).status)
	}
	for i := 0; i < 5; i++ {
		statuses = append(statuses, s.issue("限速", "android").status)
	}
	for _, code := range statuses {
		if code != 200 && code != 201 {
			t.Fatalf("前 10 次都应成功: %v", statuses)
		}
	}
	// 第 11 次
	blocked := s.issue("限速超额", "android")
	expectEqual(t, "status", blocked.status, 401)
	if !strings.Contains(get(blocked.body, "error.message").(string), "尝试次数过多") {
		t.Fatal(get(blocked.body, "error.message"))
	}
	blockedLogin := s.call("/api/auth/login", callInit{method: "POST", json: jscompat.Obj("password", testPassword)})
	expectEqual(t, "status", blockedLogin.status, 401)
}
