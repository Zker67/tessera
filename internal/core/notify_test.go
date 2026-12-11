package core

import (
	"strings"
	"testing"

	"github.com/Zker67/tessera/internal/jscompat"
)

// 通知渠道（SV18）：真实 SQLite 文件上的读写、提醒任务生成和消息内容。发送在 internal/server 测。

func telegramInput(name string, kv ...any) *jscompat.Object {
	return merged(jscompat.Obj("name", name, "type", "telegram",
		"config", jscompat.Obj("bot_token", "123456:SECRET-TOKEN", "chat_id", "10001")), kv...)
}

func channelJobs(t *testing.T, c *Ctx, channel string, status ...string) []ReminderJob {
	t.Helper()
	return must(ListReminderJobs(c, ReminderJobQuery{Channel: channel, Status: status}))(t)
}

func TestNotificationChannelsCRUD(t *testing.T) {
	t.Run("新建时校验类型和必填项，不认识的字段报错", func(t *testing.T) {
		env := setup(t, defaultTestNow)
		_, err := CreateNotificationChannel(env.ctx, jscompat.Obj("name", " ", "type", "ntfy", "config", jscompat.Obj()))
		de, ok := AsDomainError(err)
		if !ok {
			t.Fatalf("应为校验错误，实际 %v", err)
		}
		jsEqual(t, de.Issues(), []FieldIssue{{Field: "name", Message: "不能为空"}, {Field: "type", Message: "应为 telegram、wecom_robot、feishu_app、webhook 之一"}})

		_, err = CreateNotificationChannel(env.ctx, jscompat.Obj("name", "飞书", "type", "feishu_app",
			"config", jscompat.Obj("app_id", "cli_x", "receive_id_type", "phone", "extra", "1")))
		de, _ = AsDomainError(err)
		jsEqual(t, de.Issues(), []FieldIssue{
			{Field: "config.extra", Message: "不认识的字段"},
			{Field: "config.app_secret", Message: "必填"},
			{Field: "config.receive_id_type", Message: "应为 open_id、user_id、union_id、email、chat_id 之一"},
			{Field: "config.receive_id", Message: "必填"},
		})

		_, err = CreateNotificationChannel(env.ctx, jscompat.Obj("name", "钩子", "type", "webhook",
			"config", jscompat.Obj("url", "ftp://x", "headers", jscompat.Obj("Bad Name", "v")), "events", []any{"charge", "nope"}))
		de, _ = AsDomainError(err)
		jsEqual(t, de.Issues(), []FieldIssue{
			{Field: "events.1", Message: "应为 charge、manual_renewal、expiry、claim_deadline、activation_deadline、cancel_deadline、credit_expiry、promo_end 之一"},
			{Field: "config.url", Message: "应为 http:// 或 https:// 开头的地址"},
			{Field: "config.headers", Message: `请求头名 "Bad Name" 无效`},
		})
	})

	t.Run("公开视图不含密钥；默认订阅全部事件；飞书 receive_id_type 默认 open_id", func(t *testing.T) {
		env := setup(t, defaultTestNow)
		tg := must(CreateNotificationChannel(env.ctx, telegramInput("TG")))(t)
		eq(t, tg.Enabled, true)
		jsEqual(t, tg.Events, ReminderEventTypes())
		jsEqual(t, tg.Config, jscompat.Obj("chat_id", "10001"))
		jsEqual(t, tg.Secrets, jscompat.Obj("bot_token", true))

		fs := must(CreateNotificationChannel(env.ctx, jscompat.Obj("name", "飞书", "type", "feishu_app",
			"config", jscompat.Obj("app_id", "cli_x", "app_secret", "S", "receive_id", "ou_1"))))(t)
		jsEqual(t, fs.Config, jscompat.Obj("app_id", "cli_x", "receive_id_type", "open_id", "receive_id", "ou_1"))

		wh := must(CreateNotificationChannel(env.ctx, jscompat.Obj("name", "钩子", "type", "webhook",
			"config", jscompat.Obj("url", "https://example.com/hook"))))(t)
		jsEqual(t, wh.Secrets, jscompat.Obj("headers", false))

		list := must(ListNotificationChannels(env.ctx))(t)
		eq(t, len(list), 3)
		raw := string(jscompat.MustMarshal(list))
		if strings.Contains(raw, "SECRET-TOKEN") {
			t.Fatalf("列表里出现了密钥：%s", raw)
		}
		audit := string(jscompat.MustMarshal(must(ListAuditLog(env.ctx, nil))(t)))
		if strings.Contains(audit, "SECRET-TOKEN") || strings.Contains(audit, `"S"`) {
			t.Fatalf("操作历史里出现了密钥：%s", audit)
		}
	})

	t.Run("修改：密钥留空不改，填了就换；类型不能改；请求头整体替换", func(t *testing.T) {
		env := setup(t, defaultTestNow)
		tg := must(CreateNotificationChannel(env.ctx, telegramInput("TG")))(t)
		must(UpdateNotificationChannel(env.ctx, tg.ID, jscompat.Obj("config", jscompat.Obj("bot_token", "", "chat_id", "20002"))))(t)
		d := must(ChannelForDelivery(env.ctx, tg.ID))(t)
		eq(t, d.Str("bot_token"), "123456:SECRET-TOKEN")
		eq(t, d.Str("chat_id"), "20002")
		must(UpdateNotificationChannel(env.ctx, tg.ID, jscompat.Obj("config", jscompat.Obj("bot_token", "999:NEW"))))(t)
		eq(t, must(ChannelForDelivery(env.ctx, tg.ID))(t).Str("bot_token"), "999:NEW")

		_, err := UpdateNotificationChannel(env.ctx, tg.ID, jscompat.Obj("type", "webhook"))
		de, _ := AsDomainError(err)
		jsEqual(t, de.Issues(), []FieldIssue{{Field: "type", Message: "渠道类型不能修改，请新建一个渠道"}})
		_, err = UpdateNotificationChannel(env.ctx, tg.ID, jscompat.Obj("config", jscompat.Obj("chat_id", "")))
		de, _ = AsDomainError(err)
		jsEqual(t, de.Issues(), []FieldIssue{{Field: "config.chat_id", Message: "必填"}})

		wh := must(CreateNotificationChannel(env.ctx, jscompat.Obj("name", "钩子", "type", "webhook",
			"config", jscompat.Obj("url", "https://example.com/hook", "headers", jscompat.Obj("Authorization", "Bearer A", "X-A", "1")))))(t)
		must(UpdateNotificationChannel(env.ctx, wh.ID, jscompat.Obj("config", jscompat.Obj("headers", jscompat.Obj("X-B", "2")))))(t)
		jsEqual(t, must(ChannelForDelivery(env.ctx, wh.ID))(t).Headers(), map[string]string{"X-B": "2"})
		jsEqual(t, must(ChannelForDelivery(env.ctx, wh.ID))(t).Secrets(), []string{"2"})
	})
}

func TestNotificationChannelJobs(t *testing.T) {
	const start = "2027-12-01T00:00:00Z"

	t.Run("每条规则一个站内任务，另给订阅了该事件的启用渠道各一个任务", func(t *testing.T) {
		env := setup(t, start)
		svc := createService(t, env.ctx).ID
		createSubscription(t, env.ctx, svc, "usage_status", "active", "end_at", "2027-12-31",
			"next_charge_at", "2027-12-20", "renewal_mode", "auto")
		all := must(CreateNotificationChannel(env.ctx, telegramInput("全部")))(t)
		onlyCharge := must(CreateNotificationChannel(env.ctx, telegramInput("只收扣费", "events", []any{"charge"})))(t)
		off := must(CreateNotificationChannel(env.ctx, telegramInput("停用", "enabled", false)))(t)

		eventsOf := func(channel string) []string {
			var out []string
			for _, j := range channelJobs(t, env.ctx, channel, "pending") {
				out = append(out, j.EventType)
			}
			return out
		}
		jsEqual(t, eventsOf("in_app"), []string{"charge", "expiry"})
		jsEqual(t, eventsOf(all.ID), []string{"charge", "expiry"})
		jsEqual(t, eventsOf(onlyCharge.ID), []string{"charge"})
		eq(t, len(eventsOf(off.ID)), 0)

		// 渠道任务的计划时间和站内一致，去重键以渠道 ID 结尾
		var inApp, tg ReminderJob
		for _, j := range channelJobs(t, env.ctx, "in_app") {
			if j.EventType == "charge" {
				inApp = j
			}
		}
		for _, j := range channelJobs(t, env.ctx, onlyCharge.ID) {
			tg = j
		}
		eq(t, tg.FireAt, inApp.FireAt)
		if !strings.HasSuffix(tg.DedupeKey, "|"+onlyCharge.ID) {
			t.Fatalf("去重键应以渠道 ID 结尾：%s", tg.DedupeKey)
		}
	})

	t.Run("计划时间早于渠道启用时刻的不补发；停用、删除取消待发送，历史保留", func(t *testing.T) {
		env := setup(t, start)
		svc := createService(t, env.ctx).ID
		// 到期日 12-05，默认提前 7 天 → 计划时间 11-28，已经过了：站内照常生成（马上发），新渠道不补
		createSubscription(t, env.ctx, svc, "usage_status", "active", "end_at", "2027-12-05")
		// 到期日 12-31 → 计划时间 12-24，还没到
		createSubscription(t, env.ctx, svc, "usage_status", "active", "end_at", "2027-12-31")
		ch := must(CreateNotificationChannel(env.ctx, telegramInput("TG", "events", []any{"expiry"})))(t)
		eq(t, len(channelJobs(t, env.ctx, "in_app", "pending")), 2)
		pending := channelJobs(t, env.ctx, ch.ID, "pending")
		eq(t, len(pending), 1)
		eq(t, pending[0].EventAt, "2027-12-31")

		// 这一条发送失败过，算历史
		mustOK(t, MarkJobFailed(env.ctx, pending[0].ID, "网络错误"))
		must(UpdateNotificationChannel(env.ctx, ch.ID, jscompat.Obj("enabled", false)))(t)
		jsEqual(t, jobByID(t, env.ctx, pending[0].ID).Status, "cancelled")

		// 重新启用：从这一刻起算，12-24 的计划还没到，恢复待发送
		env.setNow("2027-12-10T00:00:00Z")
		must(UpdateNotificationChannel(env.ctx, ch.ID, jscompat.Obj("enabled", true)))(t)
		eq(t, len(channelJobs(t, env.ctx, ch.ID, "pending")), 1)

		mustOK(t, DeleteNotificationChannel(env.ctx, ch.ID))
		eq(t, len(channelJobs(t, env.ctx, ch.ID, "pending")), 0)
		eq(t, len(channelJobs(t, env.ctx, ch.ID)), 1) // 记录保留
		_, err := GetNotificationChannel(env.ctx, ch.ID)
		if de, ok := AsDomainError(err); !ok || de.Code != CodeNotFound {
			t.Fatalf("删除后应为不存在，实际 %v", err)
		}
	})

	t.Run("消息内容：剩余天数、扣费金额（优惠期内按优惠价）、账号；优惠期内免费的扣费不提醒", func(t *testing.T) {
		env := setup(t, start)
		svc := createService(t, env.ctx, "name", "ChatGPT").ID
		acc := create(t, env.ctx, "accounts", "service_id", svc, "alias", "工作号")
		sub := createSubscription(t, env.ctx, svc, "usage_status", "active", "plan_name", "Plus", "account_id", acc.ID,
			"next_charge_at", "2027-12-03", "renewal_mode", "auto",
			"current_price_amount", "5", "current_price_currency", "USD",
			"renewal_price_amount", "20.00", "renewal_price_currency", "USD", "promo_end_at", "2028-01-01")
		var job ReminderJob
		for _, j := range channelJobs(t, env.ctx, "in_app") {
			if j.EventType == "charge" {
				job = j
			}
		}
		env.setNow("2027-12-02T01:00:00Z") // 上海时间 12-02 09:00
		msg := must(BuildReminderMessage(env.ctx, job))(t)
		eq(t, msg.Title, "Tessera · 预计扣费")
		eq(t, msg.Body, "ChatGPT · Plus")
		eq(t, msg.Level, "warning")
		eq(t, deref(msg.SubscriptionID), sub.ID)
		jsEqual(t, msg.Fields, []MessageField{
			{Label: "日期", Value: "2027-12-03（明天）"},
			{Label: "金额", Value: "5.00 USD"},
			{Label: "账号", Value: "工作号"},
		})

		// 优惠价改成 0：这一次免费，扣费提醒取消；已经生成的提醒里金额写「免费」
		update(t, env.ctx, "subscriptions", sub.ID, int(*sub.Version), "current_price_amount", "0")
		must(SyncReminderJobs(env.ctx))(t)
		eq(t, jobByID(t, env.ctx, job.ID).Status, "cancelled")
		msg = must(BuildReminderMessage(env.ctx, job))(t)
		jsEqual(t, msg.Fields[1], MessageField{Label: "金额", Value: "免费"})
		// 权益包抵扣：金额写抵扣来源
		update(t, env.ctx, "subscriptions", sub.ID, int(*sub.Version)+1, "source_type", "bundle_pass", "source_name", "示例权益包")
		msg = must(BuildReminderMessage(env.ctx, job))(t)
		jsEqual(t, msg.Fields[1], MessageField{Label: "金额", Value: "0（示例权益包 抵扣）"})
	})
}
