package remote

import (
	"encoding/json/jsontext"
	"encoding/json/v2"
	"errors"
	"net"
	"net/http"
	"strconv"
	"testing"

	"github.com/Zker67/tessera/app/internal/testserver"
)

func TestNormalizeBaseURL(t *testing.T) {
	ok := map[string]string{
		"tessera.example.net":                    "https://tessera.example.net",
		" https://Tessera.Example.net/ ":         "https://tessera.example.net",
		"http://127.0.0.1:3001":                  "http://127.0.0.1:3001",
		"https://example.net/tessera/":           "https://example.net/tessera",
		"https://example.net/api":                "https://example.net",
		"https://example.net/tessera/api/?x=1#y": "https://example.net/tessera",
		"HTTP://LOCALHOST:3001":                  "http://localhost:3001",
	}
	for in, want := range ok {
		got, err := NormalizeBaseURL(in)
		if err != nil || got != want {
			t.Errorf("NormalizeBaseURL(%q) = %q, %v; want %q", in, got, err, want)
		}
	}
	for _, in := range []string{"", "   ", "ftp://example.net", "https://", "https://user:pw@example.net", "http://:3000"} {
		if got, err := NormalizeBaseURL(in); err == nil {
			t.Errorf("NormalizeBaseURL(%q) = %q, want an error", in, got)
		}
	}
}

func TestCheckPath(t *testing.T) {
	for _, p := range []string{
		"/api/subscriptions",
		"/api/subscriptions?limit=100&q=%E5%AD%98%E5%82%A8",
		"/api/records/categories/cat_01",
		"/api/auth/session",
	} {
		if err := CheckPath(p); err != nil {
			t.Errorf("CheckPath(%q) = %v, want nil", p, err)
		}
	}
	for _, p := range []string{
		"", "/", "/mcp", "api/subscriptions", "/api", "/api/../mcp", "/api/records/../../mcp",
		"/api//subscriptions", "https://evil.example/api/x", "//evil.example/api/x", "/api/x#frag",
		"/api/auth/app-token", "/api/auth/login", "/api/auth/logout",
	} {
		if err := CheckPath(p); err == nil {
			t.Errorf("CheckPath(%q) = nil, want an error", p)
		}
	}
}

// TestAgainstServer 对真实服务端跑一遍：健康检查、换取令牌（含错误）、请求、吊销。
func TestAgainstServer(t *testing.T) {
	srv := testserver.Start(t)
	c := New("Tessera-Test")
	ctx := t.Context()

	if err := c.Health(ctx, srv.URL); err != nil {
		t.Fatalf("Health: %v", err)
	}

	_, _, err := c.AppToken(ctx, srv.URL, "not-the-password", "测试设备", PlatformWindows)
	var se *StatusError
	if !errors.As(err, &se) || se.Status != http.StatusUnauthorized || se.Code != "unauthorized" || se.Message == "" {
		t.Fatalf("错误密码: %#v", err)
	}
	_, _, err = c.AppToken(ctx, srv.URL, srv.Password, "", PlatformWindows)
	if !errors.As(err, &se) || se.Status != http.StatusBadRequest || se.Code != "validation_failed" {
		t.Fatalf("空设备名: %#v", err)
	}

	token, device, err := c.AppToken(ctx, srv.URL, srv.Password, "测试设备", PlatformAndroid)
	if err != nil {
		t.Fatalf("AppToken: %v", err)
	}
	if device.ID == "" || device.Name != "测试设备" || device.Platform != "android" {
		t.Fatalf("device = %+v", device)
	}

	res, err := c.Do(ctx, srv.URL, token, Request{Path: "/api/auth/session"})
	if err != nil || res.Status != http.StatusOK {
		t.Fatalf("session: %d %v", res.Status, err)
	}
	var session struct {
		Authenticated bool   `json:"authenticated"`
		Via           string `json:"via"`
		DeviceID      string `json:"device_id"`
	}
	if err := json.Unmarshal(res.Body, &session); err != nil || !session.Authenticated || session.Via != "app" || session.DeviceID != device.ID {
		t.Fatalf("session = %s (%v)", res.Body, err)
	}

	res, err = c.Do(ctx, srv.URL, token, Request{Path: "/api/subscriptions?limit=5"})
	if err != nil || res.Status != http.StatusOK {
		t.Fatalf("subscriptions: %d %v", res.Status, err)
	}
	var page struct {
		Items []jsontext.Value `json:"items"`
		Total *int             `json:"total"`
	}
	if err := json.Unmarshal(res.Body, &page); err != nil || page.Total == nil {
		t.Fatalf("subscriptions = %s (%v)", res.Body, err)
	}

	// 不带令牌：服务端的 401 原样交回，不算请求失败。
	res, err = c.Do(ctx, srv.URL, "", Request{Path: "/api/subscriptions"})
	if err != nil || res.Status != http.StatusUnauthorized {
		t.Fatalf("没有令牌: %d %v", res.Status, err)
	}
	if _, err := c.Do(ctx, srv.URL, token, Request{Method: http.MethodPost, Path: "/api/auth/logout"}); err == nil {
		t.Fatal("页面不应能直接调用 /api/auth/logout")
	}
	if _, err := c.Do(ctx, srv.URL, token, Request{Method: "TRACE", Path: "/api/health"}); err == nil {
		t.Fatal("TRACE 应被拒绝")
	}
	if _, err := c.Do(ctx, srv.URL, token, Request{Method: http.MethodPost, Path: "/api/records/tags", Body: []byte("{")}); err == nil {
		t.Fatal("无效的 JSON 请求体应被拒绝")
	}

	if err := c.Logout(ctx, srv.URL, token); err != nil {
		t.Fatalf("Logout: %v", err)
	}
	res, err = c.Do(ctx, srv.URL, token, Request{Path: "/api/subscriptions"})
	if err != nil || res.Status != http.StatusUnauthorized {
		t.Fatalf("吊销后: %d %v", res.Status, err)
	}
	// 再次登出已吊销的令牌也算成功。
	if err := c.Logout(ctx, srv.URL, token); err != nil {
		t.Fatalf("重复 Logout: %v", err)
	}
}

func TestUnreachable(t *testing.T) {
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := l.Addr().(*net.TCPAddr).Port
	l.Close() // 端口上已经没有服务

	err = New("Tessera-Test").Health(t.Context(), "http://127.0.0.1:"+strconv.Itoa(port))
	var ne *NetError
	if !errors.As(err, &ne) {
		t.Fatalf("Health on a closed port = %v, want *NetError", err)
	}
}
