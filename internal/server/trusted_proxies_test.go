package server

import (
	"strings"
	"testing"

	"github.com/Zker67/tessera/internal/jscompat"
)

func TestTrustedProxiesConfig(t *testing.T) {
	cfg, err := LoadConfig(env(map[string]string{"TESSERA_PASSWORD": "12345678"}))
	if err != nil {
		t.Fatal(err)
	}
	tp := cfg.TrustedProxies
	if !tp.Trusts("127.0.0.1") || !tp.Trusts("::1") || !tp.Trusts("::ffff:127.0.0.1") {
		t.Fatal("默认应信任回环地址")
	}
	if tp.Trusts("172.18.0.1") || tp.Trusts("10.0.0.2") || tp.Trusts("203.0.113.9") || tp.Trusts("not-an-ip") {
		t.Fatal("默认只信任回环地址")
	}

	cfg, err = LoadConfig(env(map[string]string{"TESSERA_PASSWORD": "12345678",
		"TESSERA_TRUSTED_PROXIES": " private , 173.245.48.0/20, 2400:cb00::/32,198.51.100.4 "}))
	if err != nil {
		t.Fatal(err)
	}
	tp = cfg.TrustedProxies
	for _, ip := range []string{"172.18.0.1", "192.168.1.5", "10.1.2.3", "fd00::1", "173.245.63.255", "2400:cb00::1", "198.51.100.4"} {
		if !tp.Trusts(ip) {
			t.Errorf("应信任 %s", ip)
		}
	}
	for _, ip := range []string{"127.0.0.1", "173.245.64.0", "198.51.100.5", "8.8.8.8", ""} {
		if tp.Trusts(ip) {
			t.Errorf("不应信任 %q（列表里没写 loopback）", ip)
		}
	}

	for _, raw := range []string{"loopback,10.0.0.0/33", "localhost", "1.2.3"} {
		if _, err := LoadConfig(env(map[string]string{"TESSERA_PASSWORD": "12345678", "TESSERA_TRUSTED_PROXIES": raw})); err == nil {
			t.Errorf("TESSERA_TRUSTED_PROXIES=%q 应报错", raw)
		}
	}
}

// 模拟 Docker 部署：反向代理经由容器网关（私有地址）转发，真实来源在 X-Forwarded-For 里。
// 测试服务的直连地址是 127.0.0.1，把私有地址放进 X-Forwarded-For 的最右边来代表容器网关这一跳。
func TestLoginLimitUsesForwardedClient(t *testing.T) {
	login := func(s *testServer, xff string) int {
		return s.call("/api/auth/login", callInit{method: "POST", json: jscompat.Obj("password", testPassword),
			headers: map[string]string{"X-Forwarded-For": xff}}).status
	}

	t.Run("信任私有地址时按真实来源分别计数", func(t *testing.T) {
		s := startServer(t, map[string]string{"TESSERA_TRUSTED_PROXIES": "loopback,private"})
		for i := 0; i < 10; i++ {
			if code := login(s, "198.51.100.7, 172.18.0.1"); code != 200 {
				t.Fatalf("第 %d 次应成功，实际 %d", i+1, code)
			}
		}
		if code := login(s, "198.51.100.7, 172.18.0.1"); code != 401 {
			t.Fatalf("同一来源第 11 次应被限速，实际 %d", code)
		}
		if code := login(s, "198.51.100.8, 172.18.0.1"); code != 200 {
			t.Fatalf("另一个来源不应受影响，实际 %d", code)
		}
		// 客户端自己伪造的最左边地址不会被采信：从右往左第一个不可信地址仍是 198.51.100.7
		if code := login(s, "203.0.113.1, 198.51.100.7, 172.18.0.1"); code != 401 {
			t.Fatalf("伪造 X-Forwarded-For 不应绕过限速，实际 %d", code)
		}
	})

	t.Run("默认只信任回环时私有网关被当成来源", func(t *testing.T) {
		s := startServer(t, nil)
		// startServer 已登录 1 次，来源是 127.0.0.1，不占这里的计数
		for i := 0; i < 10; i++ {
			login(s, "198.51.100.7, 172.18.0.1")
		}
		res := s.call("/api/auth/login", callInit{method: "POST", json: jscompat.Obj("password", testPassword),
			headers: map[string]string{"X-Forwarded-For": "198.51.100.8, 172.18.0.1"}})
		if res.status != 401 || !strings.Contains(get(res.body, "error.message").(string), "尝试次数过多") {
			t.Fatalf("不同来源经同一网关时共用计数，第 11 次应被限速，实际 %d", res.status)
		}
	})
}
