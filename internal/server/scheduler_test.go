package server

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Zker67/tessera/internal/core"
	"github.com/Zker67/tessera/internal/jscompat"
)

// 对应 Node 版服务端测试 scheduler.test.ts（提交 bf6b048）：提醒调度与 ntfy。用一个真实的本地 HTTP 服务充当 ntfy，可以切换成功 / 失败。

type fakeNtfy struct {
	mu       sync.Mutex
	ok       bool
	received []struct{ url, body string }
}

func (f *fakeNtfy) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	body, _ := io.ReadAll(r.Body)
	f.mu.Lock()
	defer f.mu.Unlock()
	if !f.ok {
		w.WriteHeader(503)
		_, _ = io.WriteString(w, "unavailable")
		return
	}
	f.received = append(f.received, struct{ url, body string }{r.RequestURI, string(body)})
	_, _ = io.WriteString(w, "{}")
}

func tomorrowInShanghai(t *testing.T) string {
	t.Helper()
	loc, err := core.LoadZone("Asia/Shanghai")
	if err != nil {
		t.Fatal(err)
	}
	return core.PlainDateOf(time.Now().In(loc)).AddDays(1).String()
}

func mustCreate(t *testing.T, c *core.Ctx, typ string, data *jscompat.Object) string {
	t.Helper()
	res, err := core.CreateRecord(c, typ, data, core.CreateOptions{})
	if err != nil {
		t.Fatal(err)
	}
	return res.ID
}

func TestScheduler(t *testing.T) {
	ntfy := &fakeNtfy{}
	hs := httptest.NewServer(ntfy)
	defer hs.Close()
	s := startServer(t, map[string]string{"NTFY_URL": hs.URL + "/tessera-test"})
	ctx := context.Background()

	t.Run("AC-023 / AC-024：服务端调度发送提醒，渠道失败可追踪并在恢复后重试成功", func(t *testing.T) {
		c := core.NewCtx(s.db, core.Owner)
		svc := mustCreate(t, c, "services", jscompat.Obj("name", "调度服务"))
		// 已经进入提醒窗口的到期事件：明天到期
		tomorrow := tomorrowInShanghai(t)
		sub := mustCreate(t, c, "subscriptions", jscompat.Obj("service_id", svc, "usage_status", "active", "end_at", tomorrow))
		mustCreate(t, c, "reminder_rules", jscompat.Obj("subscription_id", sub, "event_type", "expiry", "lead_days", 3, "channel", "ntfy"))

		deliver := NtfyDeliver(s.cfg, nil)
		first, err := s.srv.RunSchedulerTick(ctx, deliver)
		if err != nil {
			t.Fatal(err)
		}
		expectEqual(t, "first", first, TickResult{Sent: 0, Failed: 1})
		job := ntfyJob(t, c, sub)
		expectEqual(t, "job", []any{job.Status, job.LastError}, []any{"failed", "ntfy 返回 HTTP 503"})

		// 渠道恢复，手动重试
		ntfy.mu.Lock()
		ntfy.ok = true
		ntfy.mu.Unlock()
		if _, err := core.RetryReminderJob(c, job.ID); err != nil {
			t.Fatal(err)
		}
		second, err := s.srv.RunSchedulerTick(ctx, deliver)
		if err != nil {
			t.Fatal(err)
		}
		expectEqual(t, "second", second, TickResult{Sent: 1, Failed: 0})
		expectEqual(t, "status", ntfyJob(t, c, sub).Status, "sent")
		if len(ntfy.received) != 1 {
			t.Fatalf("ntfy 收到 %d 条", len(ntfy.received))
		}
		u, _ := url.Parse("http://x" + ntfy.received[0].url)
		expectEqual(t, "title", u.Query().Get("title"), "Tessera · 服务到期")
		if !strings.Contains(ntfy.received[0].body, tomorrow) {
			t.Fatalf("正文 %q 不含日期", ntfy.received[0].body)
		}

		// 再次调度不会重复发送同一事件
		third, err := s.srv.RunSchedulerTick(ctx, deliver)
		if err != nil {
			t.Fatal(err)
		}
		expectEqual(t, "third", third, TickResult{})
		if len(ntfy.received) != 1 {
			t.Fatalf("ntfy 收到 %d 条", len(ntfy.received))
		}
	})

	t.Run("站内提醒到时间即视为送达，界面可确认处理", func(t *testing.T) {
		c := core.NewCtx(s.db, core.Owner)
		svc := mustCreate(t, c, "services", jscompat.Obj("name", "站内提醒服务"))
		sub := mustCreate(t, c, "subscriptions", jscompat.Obj("service_id", svc, "usage_status", "active", "end_at", tomorrowInShanghai(t)))
		if _, err := s.srv.RunSchedulerTick(ctx, NtfyDeliver(s.cfg, nil)); err != nil {
			t.Fatal(err)
		}
		r := s.api("/api/reminder-jobs?subscription_id="+sub+"&status=sent", callInit{})
		if n := len(items(r.body, "items")); n != 1 {
			t.Fatalf("已发送的提醒 %d 条", n)
		}
		expectEqual(t, "channel", get(r.body, "items.0.channel"), "in_app")
		ack := s.api("/api/reminder-jobs/"+get(r.body, "items.0.id").(string)+"/acknowledge", callInit{method: "POST"})
		if !jscompat.Truthy(get(ack.body, "acknowledged_at")) {
			t.Fatal("acknowledged_at 应有值")
		}
	})
}

func ntfyJob(t *testing.T, c *core.Ctx, sub string) core.ReminderJob {
	t.Helper()
	jobs, err := core.ListReminderJobs(c, core.ReminderJobQuery{SubscriptionID: sub})
	if err != nil {
		t.Fatal(err)
	}
	for _, j := range jobs {
		if j.Channel == "ntfy" {
			return j
		}
	}
	t.Fatal("没有 ntfy 渠道的提醒任务")
	return core.ReminderJob{}
}
