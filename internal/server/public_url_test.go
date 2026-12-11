package server

import (
	"testing"

	"github.com/Zker67/tessera/internal/jscompat"
)

// SV17：TESSERA_PUBLIC_URL 校验，并经设置接口只读返回给客户端生成 MCP 配置片段。
func TestPublicURL(t *testing.T) {
	t.Run("配置：去掉结尾的 /；空表示没设置；不合法的拒绝启动", func(t *testing.T) {
		base := map[string]string{"TESSERA_PASSWORD": "12345678"}
		with := func(v string) map[string]string {
			m := map[string]string{"TESSERA_PUBLIC_URL": v}
			for k, x := range base {
				m[k] = x
			}
			return m
		}
		for in, want := range map[string]string{
			"":                             "",
			"https://tessera.example.com/": "https://tessera.example.com",
			" http://192.0.2.10:3000 ":     "http://192.0.2.10:3000",
			"https://example.com/tessera/": "https://example.com/tessera",
		} {
			cfg, err := LoadConfig(env(with(in)))
			if err != nil {
				t.Fatalf("%q 应合法：%v", in, err)
			}
			expectEqual(t, in, cfg.PublicURL, want)
		}
		for _, bad := range []string{"tessera.example.com", "ftp://example.com", "https://", "https://example.com/?a=1",
			"https://example.com/#x", "https://user:pw@example.com"} {
			if _, err := LoadConfig(env(with(bad))); err == nil {
				t.Errorf("%q 应拒绝", bad)
			}
		}
	})

	t.Run("设置接口：没设置时 public_url 为 null", func(t *testing.T) {
		s := startServer(t, nil)
		r := s.api("/api/settings", callInit{})
		expectEqual(t, "public_url", get(r.body, "public_url"), nil)
		if _, has := r.body.(*jscompat.Object).Get("public_url"); !has {
			t.Fatal("应返回 public_url 字段")
		}
	})

	t.Run("设置接口：GET 和 PATCH 都带 public_url；导出里没有", func(t *testing.T) {
		s := startServer(t, map[string]string{"TESSERA_PUBLIC_URL": "https://tessera.example.com/"})
		expectEqual(t, "GET", get(s.api("/api/settings", callInit{}).body, "public_url"), "https://tessera.example.com")
		patched := s.api("/api/settings", callInit{method: "PATCH", json: jscompat.Obj("reminder_time", "08:30")})
		expectEqual(t, "PATCH", get(patched.body, "public_url"), "https://tessera.example.com")
		exported := s.api("/api/export", callInit{})
		if _, has := get(exported.body, "settings").(*jscompat.Object).Get("public_url"); has {
			t.Fatal("导出的设置里不应有 public_url")
		}
		// 只读：不能经 PATCH 修改
		bad := s.api("/api/settings", callInit{method: "PATCH", json: jscompat.Obj("public_url", "https://evil.example.com")})
		expectEqual(t, "不能修改", bad.status, 400)
	})
}
