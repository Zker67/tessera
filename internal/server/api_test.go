package server

import (
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"github.com/Zker67/tessera/internal/core"
	"github.com/Zker67/tessera/internal/jscompat"
	"github.com/Zker67/tessera/internal/store"
)

// 对应 Node 版服务端测试 api.test.ts（提交 bf6b048）：REST API 与界面鉴权。
func TestAPI(t *testing.T) {
	s := startServer(t, nil)

	t.Run("健康检查无需登录", func(t *testing.T) {
		r := s.call("/api/health", callInit{})
		expectEqual(t, "health", r.body, jscompat.Obj("status", "ok", "service", "tessera"))
	})

	t.Run("未登录访问业务接口返回 401；密码错误不能登录", func(t *testing.T) {
		anon := s.call("/api/subscriptions", callInit{})
		expectEqual(t, "status", anon.status, 401)
		expectEqual(t, "code", get(anon.body, "error.code"), "unauthorized")
		wrong := s.call("/api/auth/login", callInit{method: "POST", json: jscompat.Obj("password", "wrong-password")})
		expectEqual(t, "status", wrong.status, 401)
		if wrong.header.Get("Set-Cookie") != "" {
			t.Fatal("密码错误时不应设置 Cookie")
		}
	})

	t.Run("会话 Cookie 为 HttpOnly + SameSite=Lax；登出后失效", func(t *testing.T) {
		login := s.call("/api/auth/login", callInit{method: "POST", json: jscompat.Obj("password", testPassword)})
		setCookie := login.header.Get("Set-Cookie")
		if !strings.Contains(setCookie, "HttpOnly") || !strings.Contains(setCookie, "SameSite=Lax") {
			t.Fatalf("Set-Cookie = %q", setCookie)
		}
		cookie := strings.SplitN(setCookie, ";", 2)[0]
		session := s.call("/api/auth/session", callInit{cookie: cookie})
		expectEqual(t, "session", session.body, jscompat.Obj("authenticated", true, "via", "cookie"))
		s.call("/api/auth/logout", callInit{method: "POST", cookie: cookie})
		after := s.call("/api/subscriptions", callInit{cookie: cookie})
		expectEqual(t, "status", after.status, 401)
	})

	t.Run("跨站来源的写请求被拒绝", func(t *testing.T) {
		r := s.api("/api/records/tags", callInit{method: "POST", json: jscompat.Obj("name", "evil"),
			headers: map[string]string{"Origin": "https://evil.example.com"}})
		expectEqual(t, "status", r.status, 403)
	})

	t.Run("通过界面接口新增、读取、更新、版本冲突与幂等重试", func(t *testing.T) {
		svc := s.api("/api/records/services", callInit{method: "POST", json: jscompat.Obj("name", "示例服务", "tags", []any{"写作"})})
		expectEqual(t, "status", svc.status, 201)
		id := get(svc.body, "id")
		data := jscompat.Obj("service_id", id, "plan_name", "Pro", "usage_status", "active", "end_at", "2099-12-31")
		key := map[string]string{"Idempotency-Key": "ui-create-1"}
		sub := s.api("/api/records/subscriptions", callInit{method: "POST", json: data, headers: key})
		retry := s.api("/api/records/subscriptions", callInit{method: "POST", json: data, headers: key})
		expectEqual(t, "retry status", retry.status, 200)
		expectEqual(t, "retry id", get(retry.body, "id"), get(sub.body, "id"))
		expectEqual(t, "replayed", get(retry.body, "replayed"), true)

		subID := get(sub.body, "id").(string)
		updated := s.api("/api/records/subscriptions/"+subID, callInit{method: "PATCH",
			json: jscompat.Obj("version", 1, "data", jscompat.Obj("notes", "新备注"))})
		expectEqual(t, "changed_fields", get(updated.body, "changed_fields"), []any{"notes"})
		stale := s.api("/api/records/subscriptions/"+subID, callInit{method: "PATCH",
			json: jscompat.Obj("version", 1, "data", jscompat.Obj("plan_name", "Max"))})
		expectEqual(t, "stale status", stale.status, 409)
		expectEqual(t, "code", get(stale.body, "error.code"), "version_conflict")
		expectEqual(t, "current_version", get(stale.body, "error.details.current_version"), 2)

		list := s.api("/api/subscriptions?q=写作", callInit{})
		expectEqual(t, "total", get(list.body, "total"), 1)
		expectEqual(t, "availability", get(list.body, "items.0.availability"), "available")
		detail := s.api("/api/subscriptions/"+subID, callInit{})
		expectEqual(t, "notes", get(detail.body, "subscription.notes"), "新备注")
	})

	t.Run("校验失败返回字段级错误", func(t *testing.T) {
		r := s.api("/api/records/subscriptions", callInit{method: "POST",
			json: jscompat.Obj("service_id", "svc_nope", "end_at", "2027-02-30")})
		expectEqual(t, "status", r.status, 400)
		found := false
		for _, is := range items(r.body, "error.details.issues") {
			if get(is, "field") == "end_at" {
				found = true
			}
		}
		if !found {
			t.Fatalf("问题列表里没有 end_at: %s", jscompat.MustMarshal(r.body))
		}
	})

	t.Run("元数据、费用、待处理事项、设置接口可用", func(t *testing.T) {
		meta := s.api("/api/meta", callInit{})
		if !contains(items(meta.body, "enums.usage_status"), "unknown") {
			t.Fatal("usage_status 枚举缺少 unknown")
		}
		schema := s.api("/api/meta/payments", callInit{})
		if !contains(items(schema.body, "create_schema.required"), "amount") {
			t.Fatal("payments 的必填字段缺少 amount")
		}
		expectEqual(t, "totals", get(s.api("/api/spending", callInit{}).body, "actual.totals"), []any{})
		expectEqual(t, "window_days", get(s.api("/api/upcoming?days=30", callInit{}).body, "window_days"), 30)
		settings := s.api("/api/settings", callInit{method: "PATCH", json: jscompat.Obj("display_currency", "CNY")})
		expectEqual(t, "display_currency", get(settings.body, "display_currency"), "CNY")
		// 2026-12-11 删除 ntfy：设置里不再有 ntfy_configured
		if _, has := settings.body.(*jscompat.Object).Get("ntfy_configured"); has {
			t.Fatal("设置里不应再有 ntfy_configured")
		}
		// 提醒时间（2026-12-11）：默认 09:00，可改，格式不对 400
		expectEqual(t, "reminder_time", get(settings.body, "reminder_time"), "09:00")
		changed := s.api("/api/settings", callInit{method: "PATCH", json: jscompat.Obj("reminder_time", "21:30")})
		expectEqual(t, "reminder_time", get(changed.body, "reminder_time"), "21:30")
		bad := s.api("/api/settings", callInit{method: "PATCH", json: jscompat.Obj("reminder_time", "9:30")})
		expectEqual(t, "bad reminder_time", []any{bad.status, get(bad.body, "error.details.issues.0.field")}, []any{400, "reminder_time"})
	})

	t.Run("导出不包含访问令牌和会话", func(t *testing.T) {
		s.token("read", "export-check")
		r := s.api("/api/export", callInit{})
		text := string(jscompat.MustMarshal(r.body))
		expectEqual(t, "format", get(r.body, "format"), "tessera-export")
		if strings.Contains(text, "token_hash") || strings.Contains(text, "tsr_") {
			t.Fatal("导出包含令牌")
		}
		if get(r.body, "data").(*jscompat.Object).Has("access_tokens") {
			t.Fatal("导出包含 access_tokens")
		}
	})

	t.Run("令牌列表不返回令牌明文或哈希", func(t *testing.T) {
		r := s.api("/api/tokens", callInit{})
		if regexp.MustCompile(`token_hash|tsr_`).Match(jscompat.MustMarshal(r.body)) {
			t.Fatal("令牌列表包含明文或哈希")
		}
	})

	t.Run("AC-032：在线备份可以在独立实例中恢复，订阅、关系和提醒配置完整", func(t *testing.T) {
		svc := s.api("/api/records/services", callInit{method: "POST", json: jscompat.Obj("name", "备份服务")})
		sub := s.api("/api/records/subscriptions", callInit{method: "POST",
			json: jscompat.Obj("service_id", get(svc.body, "id"), "usage_status", "active", "end_at", "2099-06-30")})
		subID := get(sub.body, "id").(string)
		s.api("/api/records/reminder_rules", callInit{method: "POST",
			json: jscompat.Obj("subscription_id", subID, "event_type", "expiry", "lead_days", 10)})
		r := s.api("/api/backup", callInit{method: "POST"})
		expectEqual(t, "status", r.status, 201)
		file := get(r.body, "file").(string)
		if !regexp.MustCompile(`tessera-.*\.db$`).MatchString(file) {
			t.Fatalf("备份文件名 %q", file)
		}

		// 用备份文件启动一个独立实例
		restoredFile := filepath.Join(t.TempDir(), "tessera.db")
		copyFile(t, file, restoredFile)
		restored, err := store.Open(restoredFile)
		if err != nil {
			t.Fatal(err)
		}
		defer restored.Close()
		detail, err := core.GetSubscriptionDetail(core.NewCtx(restored, core.Owner), subID)
		if err != nil {
			t.Fatal(err)
		}
		d := jscompat.MustMarshal(detail)
		v, _ := jscompat.Decode(d)
		expectEqual(t, "service", get(v, "subscription.service.name"), "备份服务")
		expectEqual(t, "end_at", get(v, "subscription.end_at"), "2099-06-30")
		var leads []any
		for _, rule := range items(v, "reminder_rules") {
			leads = append(leads, get(rule, "lead_days"))
		}
		expectEqual(t, "lead_days", leads, []any{10})
		pending := false
		for _, j := range items(v, "reminder_jobs") {
			if get(j, "status") == "pending" {
				pending = true
			}
		}
		if !pending {
			t.Fatal("恢复后的库里没有待发送的提醒")
		}
	})
}

func contains(list []any, v any) bool {
	for _, x := range list {
		if x == v {
			return true
		}
	}
	return false
}

func copyFile(t *testing.T, src, dst string) {
	t.Helper()
	in, err := os.Open(src)
	if err != nil {
		t.Fatal(err)
	}
	defer in.Close()
	out, err := os.Create(dst)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := io.Copy(out, in); err != nil {
		t.Fatal(err)
	}
	if err := out.Close(); err != nil {
		t.Fatal(err)
	}
}
