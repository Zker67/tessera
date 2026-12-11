package server

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"github.com/Zker67/tessera/internal/jscompat"
)

// 通知渠道（SV18）的 REST 与发送。四家外部服务不能在测试里真的调用，这里用本地 HTTP 服务按各家官方文档的接口合同
// （请求路径、请求体字段、响应格式）收发：Telegram Bot API sendMessage、企业微信群机器人 webhook/send、
// 飞书 tenant_access_token/internal 与 im/v1/messages、通用 Webhook。真实渠道由用户填自己的机器人后用「发送测试消息」确认。

type recorded struct {
	path    string
	query   string
	headers http.Header
	body    map[string]any
}

// fakeAPI 记录收到的请求，按 respond 返回。
type fakeAPI struct {
	srv     *httptest.Server
	mu      sync.Mutex
	reqs    []recorded
	respond func(r recorded) (int, any)
}

func newFakeAPI(t *testing.T, respond func(r recorded) (int, any)) *fakeAPI {
	t.Helper()
	f := &fakeAPI{respond: respond}
	f.srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		rec := recorded{path: r.URL.Path, query: r.URL.RawQuery, headers: r.Header.Clone(), body: map[string]any{}}
		_ = json.Unmarshal(raw, &rec.body)
		f.mu.Lock()
		f.reqs = append(f.reqs, rec)
		respond := f.respond
		f.mu.Unlock()
		status, body := respond(rec)
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(status)
		_ = json.NewEncoder(w).Encode(body)
	}))
	t.Cleanup(f.srv.Close)
	return f
}

func (f *fakeAPI) URL() string { return f.srv.URL }

func (f *fakeAPI) received() []recorded {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]recorded(nil), f.reqs...)
}

func (f *fakeAPI) setRespond(fn func(r recorded) (int, any)) {
	f.mu.Lock()
	f.respond = fn
	f.reqs = nil
	f.mu.Unlock()
}

// fakeTelegram 按 Bot API 的格式回 {"ok": true, "result": …} 或 {"ok": false, "error_code", "description"}。
type fakeTelegram struct{ *fakeAPI }

func newFakeTelegram(t *testing.T) *fakeTelegram {
	tg := &fakeTelegram{newFakeAPI(t, nil)}
	tg.succeed()
	return tg
}

func (tg *fakeTelegram) succeed() {
	tg.setRespond(func(recorded) (int, any) {
		return 200, map[string]any{"ok": true, "result": map[string]any{"message_id": 1}}
	})
}

func (tg *fakeTelegram) fail(description string) {
	tg.setRespond(func(recorded) (int, any) {
		return 403, map[string]any{"ok": false, "error_code": 403, "description": description}
	})
}

func createChannel(t *testing.T, s *testServer, input *jscompat.Object) string {
	t.Helper()
	r := s.api("/api/notification-channels", callInit{method: "POST", json: input})
	if r.status != 201 {
		t.Fatalf("新建渠道 %d %v", r.status, r.body)
	}
	return get(r.body, "id").(string)
}

func testSend(t *testing.T, s *testServer, id string) res {
	t.Helper()
	r := s.api("/api/notification-channels/"+id+"/test", callInit{method: "POST"})
	if r.status != 200 {
		t.Fatalf("发送测试消息 %d %v", r.status, r.body)
	}
	return r
}

func TestNotificationChannelAPI(t *testing.T) {
	t.Run("增删改查：响应里没有密钥明文", func(t *testing.T) {
		s := startServer(t, nil)
		id := createChannel(t, s, jscompat.Obj("name", "TG", "type", "telegram", "events", []any{"charge", "expiry"},
			"config", jscompat.Obj("bot_token", "111:TOKEN", "chat_id", "42")))
		list := s.api("/api/notification-channels", callInit{})
		expectEqual(t, "数量", len(list.body.([]any)), 1)
		if strings.Contains(string(jscompat.MustMarshal(list.body)), "111:TOKEN") {
			t.Fatal("列表里出现了密钥")
		}
		expectEqual(t, "secrets", get(list.body, "0.secrets"), jscompat.Obj("bot_token", true))
		expectEqual(t, "events", get(list.body, "0.events"), []any{"charge", "expiry"})

		patched := s.api("/api/notification-channels/"+id, callInit{method: "PATCH",
			json: jscompat.Obj("name", "我的 TG", "config", jscompat.Obj("bot_token", "", "chat_id", "43"))})
		expectEqual(t, "patch", []any{patched.status, get(patched.body, "name"), get(patched.body, "config.chat_id")}, []any{200, "我的 TG", "43"})

		bad := s.api("/api/notification-channels", callInit{method: "POST", json: jscompat.Obj("name", "x", "type", "ntfy")})
		expectEqual(t, "ntfy 已删除", []any{bad.status, get(bad.body, "error.code")}, []any{400, "validation_failed"})

		del := s.api("/api/notification-channels/"+id, callInit{method: "DELETE"})
		expectEqual(t, "delete", del.status, 200)
		expectEqual(t, "删除后", s.api("/api/notification-channels/"+id, callInit{}).status, 404)
	})

	t.Run("Telegram：sendMessage 请求格式，失败原因写回渠道，错误信息里没有 Bot Token", func(t *testing.T) {
		tg := newFakeTelegram(t)
		s := startServer(t, nil)
		s.srv.telegramBase = tg.URL()
		id := createChannel(t, s, jscompat.Obj("name", "TG <家>", "type", "telegram",
			"config", jscompat.Obj("bot_token", "111:TOKEN", "chat_id", "-100200")))

		r := testSend(t, s, id)
		expectEqual(t, "ok", []any{get(r.body, "ok"), get(r.body, "error")}, []any{true, nil})
		if !jscompat.Truthy(get(r.body, "channel.last_sent_at")) {
			t.Fatal("last_sent_at 应有值")
		}
		got := tg.received()
		expectEqual(t, "path", got[0].path, "/bot111:TOKEN/sendMessage")
		expectEqual(t, "chat_id", got[0].body["chat_id"], "-100200")
		expectEqual(t, "parse_mode", got[0].body["parse_mode"], "HTML")
		expectEqual(t, "text", got[0].body["text"], "<b>Tessera · 测试消息</b>\n通知渠道「TG &lt;家&gt;」（Telegram）可以正常接收提醒。")

		tg.fail("Bad Request: chat not found")
		r = testSend(t, s, id)
		expectEqual(t, "fail", []any{get(r.body, "ok"), get(r.body, "error"), get(r.body, "channel.last_error")},
			[]any{false, "Telegram 返回错误：Bad Request: chat not found", "Telegram 返回错误：Bad Request: chat not found"})

		// 连不上：Go 的网络错误默认带完整地址（含 Bot Token），这里不能出现
		tg.srv.Close()
		r = testSend(t, s, id)
		msg := get(r.body, "error").(string)
		if !strings.HasPrefix(msg, "请求失败：") || strings.Contains(msg, "111:TOKEN") {
			t.Fatalf("错误信息 %q", msg)
		}
	})

	t.Run("企业微信群机器人：markdown 消息，errcode 非 0 视为失败", func(t *testing.T) {
		wecom := newFakeAPI(t, func(recorded) (int, any) { return 200, map[string]any{"errcode": 0, "errmsg": "ok"} })
		s := startServer(t, nil)
		hook := wecom.URL() + "/cgi-bin/webhook/send?key=SECRET-KEY"
		id := createChannel(t, s, jscompat.Obj("name", "群", "type", "wecom_robot", "config", jscompat.Obj("webhook_url", hook)))
		if strings.Contains(string(jscompat.MustMarshal(s.api("/api/notification-channels/"+id, callInit{}).body)), "SECRET-KEY") {
			t.Fatal("Webhook 地址带着 key，属于密钥，不能回传")
		}
		r := testSend(t, s, id)
		expectEqual(t, "ok", get(r.body, "ok"), true)
		got := wecom.received()
		expectEqual(t, "请求", []any{got[0].path, got[0].query, got[0].body["msgtype"]}, []any{"/cgi-bin/webhook/send", "key=SECRET-KEY", "markdown"})
		content := got[0].body["markdown"].(map[string]any)["content"].(string)
		expectEqual(t, "content", content, "**Tessera · 测试消息**\n通知渠道「群」（企业微信群机器人）可以正常接收提醒。")

		wecom.setRespond(func(recorded) (int, any) {
			return 200, map[string]any{"errcode": 93000, "errmsg": "invalid webhook url"}
		})
		r = testSend(t, s, id)
		expectEqual(t, "fail", []any{get(r.body, "ok"), get(r.body, "error")}, []any{false, "企业微信返回错误 93000：invalid webhook url"})
	})

	t.Run("飞书应用机器人：先换 tenant_access_token，再发交互卡片", func(t *testing.T) {
		feishu := newFakeAPI(t, func(r recorded) (int, any) {
			if r.path == "/open-apis/auth/v3/tenant_access_token/internal" {
				return 200, map[string]any{"code": 0, "msg": "ok", "tenant_access_token": "t-abc", "expire": 7200}
			}
			if r.headers.Get("Authorization") != "Bearer t-abc" {
				return 400, map[string]any{"code": 99991663, "msg": "token invalid"}
			}
			return 200, map[string]any{"code": 0, "msg": "success", "data": map[string]any{"message_id": "om_1"}}
		})
		s := startServer(t, nil)
		s.srv.feishuBase = feishu.URL()
		id := createChannel(t, s, jscompat.Obj("name", "飞书", "type", "feishu_app",
			"config", jscompat.Obj("app_id", "cli_a", "app_secret", "APP-SECRET", "receive_id", "ou_me")))
		r := testSend(t, s, id)
		expectEqual(t, "ok", []any{get(r.body, "ok"), get(r.body, "error")}, []any{true, nil})
		got := feishu.received()
		expectEqual(t, "token 请求", got[0].body, map[string]any{"app_id": "cli_a", "app_secret": "APP-SECRET"})
		expectEqual(t, "发消息", []any{got[1].path, got[1].query, got[1].body["receive_id"], got[1].body["msg_type"]},
			[]any{"/open-apis/im/v1/messages", "receive_id_type=open_id", "ou_me", "interactive"})
		var card map[string]any
		if err := json.Unmarshal([]byte(got[1].body["content"].(string)), &card); err != nil {
			t.Fatalf("content 应为卡片 JSON 字符串：%v", err)
		}
		expectEqual(t, "卡片标题", card["header"].(map[string]any)["title"].(map[string]any)["content"], "Tessera · 测试消息")

		feishu.setRespond(func(recorded) (int, any) { return 200, map[string]any{"code": 10014, "msg": "app secret invalid"} })
		r = testSend(t, s, id)
		expectEqual(t, "fail", get(r.body, "error"), "飞书获取 tenant_access_token 失败 10014：app secret invalid")
	})

	t.Run("通用 Webhook：POST 统一消息 JSON，带自定义请求头；非 2xx 视为失败", func(t *testing.T) {
		hook := newFakeAPI(t, func(recorded) (int, any) { return 204, nil })
		s := startServer(t, nil)
		id := createChannel(t, s, jscompat.Obj("name", "自动化", "type", "webhook",
			"config", jscompat.Obj("url", hook.URL()+"/in", "headers", jscompat.Obj("Authorization", "Bearer HOOK-SECRET"))))
		r := testSend(t, s, id)
		expectEqual(t, "ok", get(r.body, "ok"), true)
		got := hook.received()
		expectEqual(t, "header", got[0].headers.Get("Authorization"), "Bearer HOOK-SECRET")
		expectEqual(t, "payload", []any{got[0].body["source"], got[0].body["event"], got[0].body["test"], got[0].body["title"],
			got[0].body["channel"].(map[string]any)["id"]}, []any{"tessera", "test", true, "Tessera · 测试消息", id})

		hook.setRespond(func(recorded) (int, any) { return 500, map[string]any{"error": "boom"} })
		r = testSend(t, s, id)
		expectEqual(t, "fail", []any{get(r.body, "ok"), get(r.body, "error")}, []any{false, "Webhook 返回 HTTP 500"})
	})
}
