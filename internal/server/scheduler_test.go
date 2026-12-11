package server

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/Zker67/tessera/internal/core"
	"github.com/Zker67/tessera/internal/jscompat"
)

// 对应 Node 版服务端测试 scheduler.test.ts（提交 bf6b048）：提醒调度与外部渠道。
// 2026-12-11 起外部渠道从 ntfy 改为通知渠道（SV18），这里用本地的 Telegram 合同服务（notify_api_test.go）切换成功 / 失败。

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

// backdateChannel 把渠道的启用时刻挪到很早以前，表示渠道早就配好了：已经进入提醒窗口的事件也会发给它。
func backdateChannel(t *testing.T, s *testServer, id string) {
	t.Helper()
	if _, err := s.db.SQL().Exec(`UPDATE notification_channels SET active_since = '2000-01-01T00:00:00Z' WHERE id = ?`, id); err != nil {
		t.Fatal(err)
	}
}

func TestScheduler(t *testing.T) {
	ctx := context.Background()

	t.Run("AC-023 / AC-024：服务端调度发送提醒，渠道失败可追踪并在恢复后重试成功", func(t *testing.T) {
		tg := newFakeTelegram(t)
		s := startServer(t, nil)
		s.srv.telegramBase = tg.URL()
		c := core.NewCtx(s.db, core.Owner)
		chID := createChannel(t, s, jscompat.Obj("name", "TG", "type", "telegram",
			"config", jscompat.Obj("bot_token", "111:TOKEN", "chat_id", "42")))
		backdateChannel(t, s, chID)
		svc := mustCreate(t, c, "services", jscompat.Obj("name", "调度服务"))
		// 已经进入提醒窗口的到期事件：明天到期
		tomorrow := tomorrowInShanghai(t)
		sub := mustCreate(t, c, "subscriptions", jscompat.Obj("service_id", svc, "usage_status", "active", "end_at", tomorrow))
		mustCreate(t, c, "reminder_rules", jscompat.Obj("subscription_id", sub, "event_type", "expiry", "lead_days", 3))

		tg.fail("Forbidden: bot was blocked by the user")
		first, err := s.srv.RunSchedulerTick(ctx, s.srv.SendToChannel)
		if err != nil {
			t.Fatal(err)
		}
		// 站内一条照常送达，渠道一条失败
		expectEqual(t, "first", first, TickResult{Sent: 1, Failed: 1})
		job := channelJob(t, c, sub, chID)
		expectEqual(t, "job", []any{job.Status, job.LastError}, []any{"failed", "Telegram 返回错误：Forbidden: bot was blocked by the user"})
		ch := s.api("/api/notification-channels/"+chID, callInit{})
		expectEqual(t, "last_error", get(ch.body, "last_error"), "Telegram 返回错误：Forbidden: bot was blocked by the user")

		// 渠道恢复，手动重试
		tg.succeed()
		if _, err := core.RetryReminderJob(c, job.ID); err != nil {
			t.Fatal(err)
		}
		second, err := s.srv.RunSchedulerTick(ctx, s.srv.SendToChannel)
		if err != nil {
			t.Fatal(err)
		}
		expectEqual(t, "second", second, TickResult{Sent: 1, Failed: 0})
		expectEqual(t, "status", channelJob(t, c, sub, chID).Status, "sent")
		got := tg.received()
		if len(got) != 1 {
			t.Fatalf("Telegram 收到 %d 条", len(got))
		}
		text, _ := got[0].body["text"].(string)
		if !strings.Contains(text, "<b>Tessera · 服务到期</b>") || !strings.Contains(text, tomorrow+"（明天）") {
			t.Fatalf("消息内容 %q", text)
		}
		if !jscompat.Truthy(get(s.api("/api/notification-channels/"+chID, callInit{}).body, "last_sent_at")) {
			t.Fatal("last_sent_at 应有值")
		}

		// 再次调度不会重复发送同一事件
		third, err := s.srv.RunSchedulerTick(ctx, s.srv.SendToChannel)
		if err != nil {
			t.Fatal(err)
		}
		expectEqual(t, "third", third, TickResult{})
		if n := len(tg.received()); n != 1 {
			t.Fatalf("Telegram 收到 %d 条", n)
		}
	})

	t.Run("站内提醒到时间即视为送达，界面可确认处理；没有渠道时不发外部消息", func(t *testing.T) {
		s := startServer(t, nil)
		c := core.NewCtx(s.db, core.Owner)
		svc := mustCreate(t, c, "services", jscompat.Obj("name", "站内提醒服务"))
		sub := mustCreate(t, c, "subscriptions", jscompat.Obj("service_id", svc, "usage_status", "active", "end_at", tomorrowInShanghai(t)))
		called := 0
		deliver := func(context.Context, *core.DeliveryChannel, core.ReminderMessage) error { called++; return nil }
		if _, err := s.srv.RunSchedulerTick(ctx, deliver); err != nil {
			t.Fatal(err)
		}
		expectEqual(t, "外部发送次数", called, 0)
		r := s.api("/api/reminder-jobs?subscription_id="+sub+"&status=sent", callInit{})
		if n := len(items(r.body, "items")); n != 1 {
			t.Fatalf("已发送的提醒 %d 条", n)
		}
		expectEqual(t, "channel", get(r.body, "items.0.channel"), "in_app")
		ack := s.api("/api/reminder-jobs/"+get(r.body, "items.0.id").(string)+"/acknowledge", callInit{method: "POST"})
		if !jscompat.Truthy(get(ack.body, "acknowledged_at")) {
			t.Fatal("acknowledged_at 应有值")
		}
		pendingURL := "/api/reminder-jobs?subscription_id=" + sub + "&channel=in_app&unacknowledged_only=true"
		if n := len(items(s.api(pendingURL, callInit{}).body, "items")); n != 0 {
			t.Fatalf("已处理后待处理还有 %d 条", n)
		}

		// 撤销「已处理」：回到待处理；重复撤销不报错
		jobURL := "/api/reminder-jobs/" + get(r.body, "items.0.id").(string)
		for range 2 {
			un := s.api(jobURL+"/unacknowledge", callInit{method: "POST"})
			expectEqual(t, "unacknowledge", []any{un.status, get(un.body, "acknowledged_at"), get(un.body, "status")}, []any{200, nil, "sent"})
		}
		if n := len(items(s.api(pendingURL, callInit{}).body, "items")); n != 1 {
			t.Fatalf("撤销后待处理有 %d 条", n)
		}
		missing := s.api("/api/reminder-jobs/rjb_missing/unacknowledge", callInit{method: "POST"})
		expectEqual(t, "不存在的任务", missing.status, 404)
	})

	t.Run("渠道停用后待发送的任务取消，不再发送", func(t *testing.T) {
		s := startServer(t, nil)
		c := core.NewCtx(s.db, core.Owner)
		chID := createChannel(t, s, jscompat.Obj("name", "钩子", "type", "webhook", "config", jscompat.Obj("url", "http://127.0.0.1:9/hook")))
		backdateChannel(t, s, chID)
		svc := mustCreate(t, c, "services", jscompat.Obj("name", "停用服务"))
		sub := mustCreate(t, c, "subscriptions", jscompat.Obj("service_id", svc, "usage_status", "active", "end_at", tomorrowInShanghai(t)))
		if _, err := core.SyncReminderJobs(c); err != nil {
			t.Fatal(err)
		}
		expectEqual(t, "pending", channelJob(t, c, sub, chID).Status, "pending")
		s.api("/api/notification-channels/"+chID, callInit{method: "PATCH", json: jscompat.Obj("enabled", false)})
		called := 0
		deliver := func(context.Context, *core.DeliveryChannel, core.ReminderMessage) error { called++; return nil }
		if _, err := s.srv.RunSchedulerTick(ctx, deliver); err != nil {
			t.Fatal(err)
		}
		expectEqual(t, "外部发送次数", called, 0)
		expectEqual(t, "status", channelJob(t, c, sub, chID).Status, "cancelled")
	})
}

func channelJob(t *testing.T, c *core.Ctx, sub, channel string) core.ReminderJob {
	t.Helper()
	jobs, err := core.ListReminderJobs(c, core.ReminderJobQuery{SubscriptionID: sub, Channel: channel})
	if err != nil {
		t.Fatal(err)
	}
	// 订阅级规则覆盖默认规则前生成的任务已取消，不算
	var live []core.ReminderJob
	for _, j := range jobs {
		if j.Status != "cancelled" || len(jobs) == 1 {
			live = append(live, j)
		}
	}
	if len(live) != 1 {
		t.Fatalf("渠道 %s 的提醒任务有 %d 条", channel, len(live))
	}
	return live[0]
}
