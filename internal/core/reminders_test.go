package core

import (
	"sort"
	"testing"

	"github.com/Zker67/tessera/internal/jscompat"
)

func jobByID(t *testing.T, c *Ctx, id string) *ReminderJob {
	t.Helper()
	job := must(queryFirst[ReminderJob](c, tblReminderJobs, whereID(tblReminderJobs), id))(t)
	if job == nil {
		t.Fatalf("提醒任务 %s 不存在", id)
	}
	return job
}

// 对应 Node 版核心测试 reminders.test.ts「提醒」（提交 bf6b048）。
func TestReminders(t *testing.T) {
	const start = "2027-12-01T00:00:00Z"

	t.Run("到期前 7 天上午 9 点（默认时区）提醒；同一事件不重复创建", func(t *testing.T) {
		env := setup(t, start)
		sub := createSubscription(t, env.ctx, createService(t, env.ctx).ID, "usage_status", "active", "end_at", "2027-12-31")
		must(SyncReminderJobs(env.ctx))(t)
		must(SyncReminderJobs(env.ctx))(t)
		jobs := must(ListReminderJobs(env.ctx, ReminderJobQuery{SubscriptionID: sub.ID}))(t)
		eq(t, len(jobs), 1)
		eq(t, jobs[0].FireAt, "2027-12-24T01:00:00Z")
		eq(t, jobs[0].Status, "pending")
	})

	t.Run("AC-023：提醒任务保存在服务端，重启（重新打开数据库）后仍会执行", func(t *testing.T) {
		env := setup(t, start)
		sub := createSubscription(t, env.ctx, createService(t, env.ctx).ID, "usage_status", "active", "end_at", "2027-12-31")
		reopened := env.reopen()
		reopened.setNow("2027-12-24T02:00:00Z")
		due := must(DueReminderJobs(reopened.ctx))(t)
		var subs []string
		for _, j := range due {
			subs = append(subs, deref(j.SubscriptionID))
		}
		jsEqual(t, subs, []string{sub.ID})
		mustOK(t, MarkJobSent(reopened.ctx, due[0].ID))
		eq(t, len(must(DueReminderJobs(reopened.ctx))(t)), 0)
	})

	t.Run("AC-024：改到期日更新未发送任务，失败可重试，已发送历史保留", func(t *testing.T) {
		env := setup(t, start)
		sub := createSubscription(t, env.ctx, createService(t, env.ctx).ID,
			"usage_status", "active", "end_at", "2027-12-31", "next_charge_at", "2027-12-05", "renewal_mode", "auto")
		// 扣费提醒（12-02 09:00）已发送
		env.setNow("2027-12-02T02:00:00Z")
		var charge *ReminderJob
		for _, j := range must(DueReminderJobs(env.ctx))(t) {
			if j.EventType == "charge" {
				charge = &j
				break
			}
		}
		if charge == nil {
			t.Fatalf("应当有到期的扣费提醒")
		}
		mustOK(t, MarkJobSent(env.ctx, charge.ID))
		// 修改到期日
		update(t, env.ctx, "subscriptions", sub.ID, 1, "end_at", "2028-01-31")
		all := must(ListReminderJobs(env.ctx, ReminderJobQuery{SubscriptionID: sub.ID}))(t)
		var expiry [][]string
		for _, j := range all {
			if j.EventType == "expiry" {
				expiry = append(expiry, []string{j.EventAt, j.Status})
			}
		}
		jsEqual(t, expiry, [][]string{{"2027-12-31", "cancelled"}, {"2028-01-31", "pending"}})
		for _, j := range all {
			if j.ID == charge.ID {
				eq(t, j.Status, "sent")
			}
		}

		// 渠道失败 → 记录原因，按退避重试；手动重试立即可执行
		env.setNow("2028-01-24T02:00:00Z")
		var due *ReminderJob
		for _, j := range must(DueReminderJobs(env.ctx))(t) {
			if j.EventType == "expiry" {
				due = &j
				break
			}
		}
		if due == nil {
			t.Fatalf("应当有到期的到期提醒")
		}
		mustOK(t, MarkJobFailed(env.ctx, due.ID, "ntfy 返回 503"))
		job := jobByID(t, env.ctx, due.ID)
		jsEqual(t, []any{job.Status, job.Attempts, job.LastError}, []any{"failed", 1, "ntfy 返回 503"})
		eq(t, len(must(DueReminderJobs(env.ctx))(t)), 0)
		must(RetryReminderJob(env.ctx, due.ID))(t)
		var ids []string
		for _, j := range must(DueReminderJobs(env.ctx))(t) {
			ids = append(ids, j.ID)
		}
		jsEqual(t, ids, []string{due.ID})
		mustOK(t, MarkJobSent(env.ctx, due.ID))
		eq(t, jobByID(t, env.ctx, due.ID).Status, "sent")
	})

	t.Run("订阅级规则覆盖全局规则；停用的订阅级规则表示这一项不提醒", func(t *testing.T) {
		env := setup(t, start)
		sub := createSubscription(t, env.ctx, createService(t, env.ctx).ID, "usage_status", "active", "end_at", "2027-12-31")
		create(t, env.ctx, "reminder_rules", "subscription_id", sub.ID, "event_type", "expiry", "lead_days", 14)
		pending := must(ListReminderJobs(env.ctx, ReminderJobQuery{SubscriptionID: sub.ID, Status: []string{"pending"}}))(t)
		var got [][]string
		for _, j := range pending {
			got = append(got, []string{j.Channel, j.FireAt})
		}
		jsEqual(t, got, [][]string{{"in_app", "2027-12-17T01:00:00Z"}})
		rule := val(t, must(queryFirst[ReminderRule](env.ctx, tblReminderRules, `WHERE "reminder_rules"."subscription_id" = ?`, sub.ID))(t))
		update(t, env.ctx, "reminder_rules", rule.ID, 1, "enabled", false)
		pending = must(ListReminderJobs(env.ctx, ReminderJobQuery{SubscriptionID: sub.ID, Status: []string{"pending"}}))(t)
		eq(t, len(pending), 0)
	})

	t.Run("归档订阅后取消其待发送提醒", func(t *testing.T) {
		env := setup(t, start)
		sub := createSubscription(t, env.ctx, createService(t, env.ctx).ID, "usage_status", "active", "end_at", "2027-12-31")
		eq(t, len(must(ListReminderJobs(env.ctx, ReminderJobQuery{Status: []string{"pending"}}))(t)), 1)
		must(DeleteRecord(env.ctx, "subscriptions", sub.ID, DeleteOptions{Version: 1}))(t)
		eq(t, len(must(ListReminderJobs(env.ctx, ReminderJobQuery{Status: []string{"pending"}}))(t)), 0)
	})

	t.Run("已知额度批次失效生成提醒，剩余 0 的不提醒", func(t *testing.T) {
		env := setup(t, start)
		sub := createSubscription(t, env.ctx, createService(t, env.ctx).ID, "usage_status", "active")
		e := create(t, env.ctx, "entitlements", "subscription_id", sub.ID, "name", "积分", "unit", "点")
		create(t, env.ctx, "credit_batches", "entitlement_id", e.ID, "remaining_amount", 40, "expires_at", "2027-12-20")
		create(t, env.ctx, "credit_batches", "entitlement_id", e.ID, "remaining_amount", 0, "expires_at", "2027-12-21")
		var jobs []ReminderJob
		for _, j := range must(ListReminderJobs(env.ctx, ReminderJobQuery{Status: []string{"pending"}}))(t) {
			if j.EventType == "credit_expiry" {
				jobs = append(jobs, j)
			}
		}
		eq(t, len(jobs), 1)
		contains(t, jobs[0].Title, "40 点")
	})

	t.Run("提醒任务按渠道筛选、游标分页，倒序翻页不漏项不重复", func(t *testing.T) {
		env := setup(t, start)
		svc := createService(t, env.ctx).ID
		for _, endAt := range []string{"2027-12-20", "2027-12-25", "2027-12-31"} {
			createSubscription(t, env.ctx, svc, "usage_status", "active", "end_at", endAt)
		}
		// 默认规则给每个到期日生成一个站内任务；渠道订阅全部事件，再各生成一个渠道任务
		ch := must(CreateNotificationChannel(env.ctx, jscompat.Obj("name", "群", "type", "wecom_robot",
			"config", jscompat.Obj("webhook_url", "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=k"))))(t)
		must(SyncReminderJobs(env.ctx))(t)

		var seen []string
		var cursor any
		pages := 0
		for {
			page := must(ListReminderJobPage(env.ctx, jscompat.Obj("channel", "in_app", "order", "desc", "limit", 2, "cursor", cursor)))(t)
			eq(t, page.Total, 3)
			for _, j := range page.Items {
				eq(t, j.Channel, "in_app")
				seen = append(seen, j.FireAt)
			}
			pages++
			if page.NextCursor == nil {
				break
			}
			cursor = *page.NextCursor
		}
		eq(t, pages, 2)
		sorted := append([]string(nil), seen...)
		sort.Sort(sort.Reverse(sort.StringSlice(sorted)))
		jsEqual(t, seen, sorted)
		unique := map[string]bool{}
		for _, s := range seen {
			unique[s] = true
		}
		eq(t, len(unique), 3)
		eq(t, must(ListReminderJobPage(env.ctx, jscompat.Obj("channel", ch.ID)))(t).Total, 3)
		if _, err := ListReminderJobPage(env.ctx, jscompat.Obj("status", []any{"done"})); err == nil {
			t.Fatalf("status 为 done 时应当报错")
		}
	})
}

// 提醒时间（2026-12-11）：只有日期的提醒在设置里的时间发出；改了之后还没发出的任务跟着改，已发送的不动。
func TestReminderTime(t *testing.T) {
	const start = "2027-12-01T00:00:00Z"

	t.Run("默认 09:00；格式不对时拒绝", func(t *testing.T) {
		env := setup(t, start)
		eq(t, must(GetSettings(env.ctx))(t).ReminderTime, "09:00")
		for _, bad := range []any{"9:00", "24:00", "09:60", "0900", "", 900, nil} {
			_, err := UpdateSettings(env.ctx, jscompat.Obj("reminder_time", bad))
			expectError(t, err, CodeValidationFailed)
		}
		eq(t, must(UpdateSettings(env.ctx, jscompat.Obj("reminder_time", "23:59")))(t).ReminderTime, "23:59")
	})

	t.Run("改提醒时间：待发送任务的计划时间跟着改，已发送的不动；有具体时间的事件不受影响", func(t *testing.T) {
		env := setup(t, start)
		svc := createService(t, env.ctx).ID
		// 到期提醒提前 7 天：12-24 09:00（上海）= 01:00Z
		later := createSubscription(t, env.ctx, svc, "usage_status", "active", "end_at", "2027-12-31")
		// 有具体时间的到期：提前 7×24 小时，与提醒时间无关
		timed := createSubscription(t, env.ctx, svc, "usage_status", "active", "end_at", "2027-12-31T15:30:00+08:00")
		// 12-03 的到期提醒（11-26）已过；改用扣费提前 3 天 = 12-02，并让它先发出
		sent := createSubscription(t, env.ctx, svc, "usage_status", "active", "renewal_mode", "auto", "next_charge_at", "2027-12-05")
		must(SyncReminderJobs(env.ctx))(t)
		env.setNow("2027-12-02T02:00:00Z")
		var sentJob *ReminderJob
		for _, j := range must(DueReminderJobs(env.ctx))(t) {
			if deref(j.SubscriptionID) == sent.ID && j.EventType == "charge" {
				sentJob = &j
			}
		}
		if sentJob == nil {
			t.Fatal("扣费提醒应已到期")
		}
		mustOK(t, MarkJobSent(env.ctx, sentJob.ID))
		timedBefore := must(ListReminderJobs(env.ctx, ReminderJobQuery{SubscriptionID: timed.ID, Channel: "in_app"}))(t)
		eq(t, len(timedBefore), 1)

		must(UpdateSettings(env.ctx, jscompat.Obj("reminder_time", "20:30")))(t)

		jobs := must(ListReminderJobs(env.ctx, ReminderJobQuery{SubscriptionID: later.ID, Channel: "in_app"}))(t)
		eq(t, len(jobs), 1)
		eq(t, jobs[0].Status, "pending")
		eq(t, jobs[0].FireAt, "2027-12-24T12:30:00Z")
		eq(t, jobByID(t, env.ctx, sentJob.ID).FireAt, sentJob.FireAt)
		eq(t, jobByID(t, env.ctx, sentJob.ID).Status, "sent")
		eq(t, jobByID(t, env.ctx, timedBefore[0].ID).FireAt, timedBefore[0].FireAt)

		// 时区改了也一样跟着改：东京 20:30 = 11:30Z
		must(UpdateSettings(env.ctx, jscompat.Obj("time_zone", "Asia/Tokyo")))(t)
		eq(t, jobByID(t, env.ctx, jobs[0].ID).FireAt, "2027-12-24T11:30:00Z")
	})
}
