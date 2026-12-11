package core

import (
	"fmt"
	"math"
	"reflect"
	"strconv"
	"strings"
	"time"

	"github.com/Zker67/tessera/internal/jscompat"
)

// DomainEvent 是从已记录的日期收集到的事件。
type DomainEvent struct {
	EventType      string `json:"event_type"`
	TargetType     string `json:"target_type"` // subscriptions | credit_batches
	TargetID       string `json:"target_id"`
	SubscriptionID string `json:"subscription_id"`
	EventAt        string `json:"event_at"`
	Title          string `json:"title"`
	// charge 是扣费事件（charge / manual_renewal）这一次的金额（charge_quote.go），由近期事件带出
	charge *ChargeQuote
}

// noCharge：不用付钱的扣费事件（权益抵扣、免费）。近期页和日历照常显示（带费用性质），
// 但不生成提醒，也不算订阅的「下一个事件」——这一天没有要处理的事（2026-12-11）。
func (e DomainEvent) noCharge() bool { return e.charge != nil && noCharge(e.charge.Cost) }

// EventLabels 是事件类型的中文名。
var EventLabels = map[string]string{
	"charge":              "预计扣费",
	"manual_renewal":      "手动续费",
	"expiry":              "服务到期",
	"claim_deadline":      "领取截止",
	"activation_deadline": "激活截止",
	"cancel_deadline":     "取消截止",
	"credit_expiry":       "额度失效",
	"promo_end":           "优惠结束",
}

// DefaultRule 是一条默认提醒规则。
type DefaultRule struct {
	EventType string
	LeadDays  int64
}

// DefaultRules 是首次启动时写入的全局默认规则。
var DefaultRules = []DefaultRule{
	{"charge", 3},
	{"manual_renewal", 3},
	{"expiry", 7},
	{"claim_deadline", 3},
	{"activation_deadline", 3},
	{"cancel_deadline", 2},
	{"credit_expiry", 3},
	{"promo_end", 7},
}

const seededKey = "reminder_defaults_seeded"

// laterDefaults 是首次初始化之后才加的默认规则：已经初始化过的库各补写一次，用户之后删除不会被重新加回。
var laterDefaults = []struct {
	key  string
	rule DefaultRule
}{
	{"reminder_default_promo_end_seeded", DefaultRule{"promo_end", 7}},
	{"reminder_default_manual_renewal_seeded", DefaultRule{"manual_renewal", 3}},
}

// EnsureDefaultReminderRules 首次启动时写入一组全局默认规则，之后加的默认规则在已有的库里各补写一次；
// 用户之后删除或停用不会被重新加回。
func EnsureDefaultReminderRules(c *Ctx) error {
	return c.InTx(func() error {
		seeded, err := queryFirst[settingRow](c, tblSettings, `WHERE "settings"."key" = ?`, seededKey)
		if err != nil {
			return err
		}
		at := c.nowString()
		insertRule := func(rule DefaultRule) error {
			_, err := c.exec(`INSERT INTO "reminder_rules" ("id", "version", "created_at", "updated_at", "subscription_id", "event_type", "lead_days", "channel", "enabled") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				NewID("rmr"), 1, at, at, nil, rule.EventType, rule.LeadDays, "in_app", 1)
			return err
		}
		markSeeded := func(key string) error {
			_, err := c.exec(`INSERT INTO "settings" ("key", "value", "updated_at") VALUES (?, ?, ?)`, key, "true", at)
			return err
		}
		if seeded != nil {
			// 已经初始化过：只补写后来加的默认规则
			for _, later := range laterDefaults {
				done, err := queryFirst[settingRow](c, tblSettings, `WHERE "settings"."key" = ?`, later.key)
				if err != nil {
					return err
				}
				if done != nil {
					continue
				}
				if err := insertRule(later.rule); err != nil {
					return err
				}
				if err := markSeeded(later.key); err != nil {
					return err
				}
			}
			return nil
		}
		for _, rule := range DefaultRules {
			if err := insertRule(rule); err != nil {
				return err
			}
		}
		for _, later := range laterDefaults {
			if err := markSeeded(later.key); err != nil {
				return err
			}
		}
		return markSeeded(seededKey)
	})
}

// subscriptionTitle：有显示名用显示名，否则为"服务名 · 套餐名"。
func subscriptionTitle(serviceName string, sub *Subscription) string {
	if sub.DisplayName != nil {
		return *sub.DisplayName
	}
	return joinTruthy(" · ", serviceName, deref(sub.PlanName))
}

// joinTruthy 对应 [a, b, …].filter(Boolean).join(sep)（只用于字符串）。
func joinTruthy(sep string, parts ...string) string {
	kept := make([]string, 0, len(parts))
	for _, p := range parts {
		if p != "" {
			kept = append(kept, p)
		}
	}
	return strings.Join(kept, sep)
}

// truthy 判断可空字符串在 JavaScript 里是否为真值（非 null 且非空串）。
func truthy(s *string) bool { return s != nil && *s != "" }

// scanJoined 依次把一行扫描进多个结构体，最后的 extra 是额外的单列目标。
func scanJoined(rows interface{ Scan(...any) error }, parts []joinPart, extra ...any) error {
	var dest []any
	for _, p := range parts {
		dest = append(dest, p.table.scanDest(reflect.ValueOf(p.dst).Elem())...)
	}
	dest = append(dest, extra...)
	return rows.Scan(dest...)
}

type joinPart struct {
	table *tableInfo
	dst   any // 指向结构体的指针
}

type subWithService struct {
	sub         Subscription
	serviceName string
}

// querySubsWithService 对应 select({ sub: subscriptions, service_name: services.name })
// .from(subscriptions).innerJoin(services, …)，where 为空时不加条件。
func querySubsWithService(c *Ctx, where string) ([]subWithService, error) {
	q := "SELECT " + tblSubscriptions.qualified() + `, "services"."name" FROM "subscriptions" INNER JOIN "services" ON "subscriptions"."service_id" = "services"."id"`
	if where != "" {
		q += " " + where
	}
	rows, err := c.q().QueryContext(c.goctx, q)
	if err != nil {
		return nil, fmt.Errorf("查询订阅失败: %w", err)
	}
	defer rows.Close()
	out := []subWithService{}
	for rows.Next() {
		var r subWithService
		if err := scanJoined(rows, []joinPart{{tblSubscriptions, &r.sub}}, &r.serviceName); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// CollectEvents 从已知日期收集事件，只用已经记录的日期，不推算未知日期。对应 collectEvents。
func CollectEvents(c *Ctx) ([]DomainEvent, error) {
	subs, err := querySubsWithService(c, `WHERE ("subscriptions"."archived_at" IS NULL AND "services"."archived_at" IS NULL)`)
	if err != nil {
		return nil, err
	}
	settings, err := getSettings(c)
	if err != nil {
		return nil, err
	}
	tz := settings.TimeZone
	events := []DomainEvent{}
	for i := range subs {
		sub := &subs[i].sub
		title := subscriptionTitle(subs[i].serviceName, sub)
		push := func(eventType string, at *string) {
			if !truthy(at) {
				return
			}
			events = append(events, DomainEvent{
				EventType: eventType, TargetType: "subscriptions", TargetID: sub.ID,
				SubscriptionID: sub.ID, EventAt: *at, Title: title,
			})
		}
		// 扣费日：带上这一次的金额和费用性质；抵扣、免费的一次照常是事件（近期页显示），提醒时跳过（noCharge）
		pushCharge := func(eventType string) error {
			quote, err := quoteChargeAt(sub, sub.NextChargeAt, tz)
			if err != nil || quote == nil {
				return err
			}
			push(eventType, sub.NextChargeAt)
			events[len(events)-1].charge = quote
			return nil
		}
		if sub.UsageStatus == "expired" || sub.UsageStatus == "revoked" {
			continue
		}
		// 自动续费：扣费日和取消截止；手动续费：到付款日提醒自己去付（SV12）。
		// 不再续费后没有扣费和取消截止，但到期提醒保留（RULE-018）
		switch sub.RenewalMode {
		case RenewalAuto:
			if err := pushCharge("charge"); err != nil {
				return nil, err
			}
			push("cancel_deadline", sub.CancelDeadline)
		case RenewalManual:
			if err := pushCharge("manual_renewal"); err != nil {
				return nil, err
			}
		}
		if renews(sub) {
			// 优惠结束：这一天起按续费价格付款，提前提醒方便决定是否继续（不续费时到期提醒已经覆盖）
			push("promo_end", sub.PromoEndAt)
		}
		if sub.ValidityKind != "perpetual" {
			push("expiry", sub.EndAt)
		}
		if sub.UsageStatus == "pending_claim" {
			push("claim_deadline", sub.ClaimDeadline)
		}
		if sub.UsageStatus == "pending_claim" || sub.UsageStatus == "pending_activation" {
			push("activation_deadline", sub.ActivationDeadline)
		}
	}

	q := "SELECT " + tblCreditBatches.qualified() + ", " + tblEntitlements.qualified() + ", " + tblSubscriptions.qualified() +
		`, "services"."name" FROM "credit_batches"` +
		` INNER JOIN "entitlements" ON "credit_batches"."entitlement_id" = "entitlements"."id"` +
		` INNER JOIN "subscriptions" ON "entitlements"."subscription_id" = "subscriptions"."id"` +
		` INNER JOIN "services" ON "subscriptions"."service_id" = "services"."id"` +
		` WHERE ("subscriptions"."archived_at" IS NULL AND "services"."archived_at" IS NULL)`
	rows, err := c.q().QueryContext(c.goctx, q)
	if err != nil {
		return nil, fmt.Errorf("查询额度批次失败: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var batch CreditBatch
		var ent Entitlement
		var sub Subscription
		var serviceName string
		if err := scanJoined(rows, []joinPart{{tblCreditBatches, &batch}, {tblEntitlements, &ent}, {tblSubscriptions, &sub}}, &serviceName); err != nil {
			return nil, err
		}
		if !truthy(batch.ExpiresAt) {
			continue
		}
		if batch.RemainingAmount != nil && *batch.RemainingAmount <= 0 {
			continue
		}
		amount := "数量未知"
		if batch.RemainingAmount != nil {
			amount = jscompat.Trim(jscompat.NumberToString(*batch.RemainingAmount) + " " + deref(ent.Unit))
		}
		events = append(events, DomainEvent{
			EventType: "credit_expiry", TargetType: "credit_batches", TargetID: batch.ID,
			SubscriptionID: sub.ID, EventAt: *batch.ExpiresAt,
			Title: subscriptionTitle(serviceName, &sub) + " · " + ent.Name + "（" + amount + "）",
		})
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return events, nil
}

// FireInstant 计算提醒时间：只有日期的事件在提前 N 天当天上午 9 点（默认时区）提醒；
// 有时间的事件提前 N×24 小时。对应 fireInstant。
func FireInstant(eventAt string, leadDays int64, timeZone string) (time.Time, error) {
	return FireInstantAt(eventAt, leadDays, timeZone, 9, 0)
}

// FireInstantAt 同 FireInstant，只有日期的事件改在提前 N 天当天的 hour:minute 提醒（设置里的提醒时间）。
func FireInstantAt(eventAt string, leadDays int64, timeZone string, hour, minute int) (time.Time, error) {
	if p, _ := DatePrecisionOf(eventAt); p == PrecisionDate {
		d, err := ParsePlainDate(eventAt)
		if err != nil {
			return time.Time{}, err
		}
		return zonedAt(timeZone, d.AddDays(-int(leadDays)), hour, minute)
	}
	t, err := FlexToInstant(eventAt, timeZone, EdgeStart)
	if err != nil {
		return time.Time{}, err
	}
	return t.Add(-time.Duration(24*leadDays) * time.Hour), nil
}

// EventInstant 是事件发生的时间点；只有日期时取当天结束。对应 eventInstant。
func EventInstant(eventAt, timeZone string) (time.Time, error) {
	return FlexToInstant(eventAt, timeZone, EdgeEnd)
}

type desiredJob struct {
	dedupeKey string
	ruleID    string
	event     DomainEvent
	fireAt    string
	channel   string
}

// SyncResult 是提醒任务重算的结果。
type SyncResult struct {
	Created   int `json:"created"`
	Cancelled int `json:"cancelled"`
}

// SyncReminderJobs 按当前数据重算待发送任务（RULE-018）：
//   - 每条生效的规则生成一个站内任务，另给每个启用且订阅了该事件的通知渠道各生成一个任务（notify.go）；
//     计划时间早于渠道 active_since 的不生成（新建、重新启用渠道时不补发旧提醒）
//   - 去重键 = 事件类型 + 对象 + 事件日期 + 提前量 + 渠道（站内为 in_app，外部为渠道 ID），日期变化会产生新键
//   - 不再需要的待发送任务标记为 cancelled；已发送、失败的历史保留
//   - 还没发出的任务，计划时间跟着设置里的提醒时间和时区变
func SyncReminderJobs(c *Ctx) (SyncResult, error) {
	return inTxValue(c, func() (SyncResult, error) { return syncReminderJobs(c) })
}

func syncReminderJobs(c *Ctx) (SyncResult, error) {
	settings, err := getSettings(c)
	if err != nil {
		return SyncResult{}, err
	}
	tz := settings.TimeZone
	hour, minute, ok := ParseClock(settings.ReminderTime)
	if !ok {
		hour, minute, _ = ParseClock(DefaultReminderTime)
	}
	now := c.Now()
	rules, err := queryRows[ReminderRule](c, tblReminderRules, "")
	if err != nil {
		return SyncResult{}, err
	}
	var globalRules []ReminderRule
	for _, r := range rules {
		if r.SubscriptionID == nil {
			globalRules = append(globalRules, r)
		}
	}
	channels, err := activeChannels(c)
	if err != nil {
		return SyncResult{}, err
	}
	// desired 保持首次出现的顺序（与 JavaScript Map 相同：覆盖已有键不改变位置）
	var desiredKeys []string
	desired := map[string]desiredJob{}
	events, err := CollectEvents(c)
	if err != nil {
		return SyncResult{}, err
	}
	for _, event := range events {
		if event.noCharge() {
			// 抵扣、免费的扣费不用付钱，不提醒；优惠结束另有「优惠结束」提醒
			continue
		}
		at, err := EventInstant(event.EventAt, tz)
		if err != nil {
			return SyncResult{}, err
		}
		if at.Before(now) {
			continue
		}
		var own []ReminderRule
		for _, r := range rules {
			if r.SubscriptionID != nil && *r.SubscriptionID == event.SubscriptionID && r.EventType == event.EventType {
				own = append(own, r)
			}
		}
		// 订阅自己的同类规则存在时覆盖全局规则（包括被停用的，表示"这一项不提醒"）
		effective := own
		if len(own) == 0 {
			for _, r := range globalRules {
				if r.EventType == event.EventType {
					effective = append(effective, r)
				}
			}
		}
		for _, rule := range effective {
			if !rule.Enabled {
				continue
			}
			fire, err := FireInstantAt(event.EventAt, rule.LeadDays, tz, hour, minute)
			if err != nil {
				return SyncResult{}, err
			}
			want := func(channel string) {
				key := strings.Join([]string{event.EventType, event.TargetID, event.EventAt,
					strconv.FormatInt(rule.LeadDays, 10), channel}, "|")
				if _, ok := desired[key]; !ok {
					desiredKeys = append(desiredKeys, key)
				}
				desired[key] = desiredJob{dedupeKey: key, ruleID: rule.ID, event: event, fireAt: FormatInstant(fire), channel: channel}
			}
			want(rule.Channel)
			for _, ch := range channels {
				if ch.events[event.EventType] && !fire.Before(ch.activeSince) {
					want(ch.id)
				}
			}
		}
	}
	existing, err := queryRows[ReminderJob](c, tblReminderJobs, "")
	if err != nil {
		return SyncResult{}, err
	}
	byKey := map[string]ReminderJob{}
	for _, j := range existing {
		byKey[j.DedupeKey] = j
	}
	at := FormatInstant(now)
	var result SyncResult
	for _, job := range existing {
		if _, want := desired[job.DedupeKey]; (job.Status == "pending" || job.Status == "failed") && !want {
			if _, err := c.exec(`UPDATE "reminder_jobs" SET "status" = ?, "updated_at" = ? WHERE "reminder_jobs"."id" = ?`,
				"cancelled", at, job.ID); err != nil {
				return SyncResult{}, err
			}
			result.Cancelled++
		}
	}
	for _, key := range desiredKeys {
		job := desired[key]
		if found, ok := byKey[key]; ok {
			if found.Status == "cancelled" {
				if _, err := c.exec(`UPDATE "reminder_jobs" SET "status" = ?, "fire_at" = ?, "title" = ?, "updated_at" = ? WHERE "reminder_jobs"."id" = ?`,
					"pending", job.fireAt, job.event.Title, at, found.ID); err != nil {
					return SyncResult{}, err
				}
				result.Created++
			} else if found.Status == "pending" && (found.Title != job.event.Title || found.FireAt != job.fireAt) {
				// 标题变了，或者提醒时间 / 时区改了：还没发出的任务跟着改
				if _, err := c.exec(`UPDATE "reminder_jobs" SET "title" = ?, "fire_at" = ?, "updated_at" = ? WHERE "reminder_jobs"."id" = ?`,
					job.event.Title, job.fireAt, at, found.ID); err != nil {
					return SyncResult{}, err
				}
			}
			continue
		}
		if _, err := c.exec(`INSERT INTO "reminder_jobs" ("id", "dedupe_key", "rule_id", "event_type", "target_type", "target_id", "subscription_id", "title", "event_at", "fire_at", "channel", "status", "attempts", "created_at", "updated_at") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			NewID("rmj"), job.dedupeKey, job.ruleID, job.event.EventType, job.event.TargetType, job.event.TargetID,
			job.event.SubscriptionID, job.event.Title, job.event.EventAt, job.fireAt, job.channel, "pending", 0, at, at); err != nil {
			return SyncResult{}, err
		}
		result.Created++
	}
	return result, nil
}

// MaxAttempts 是自动重试的最多次数。
const MaxAttempts = 5

// DueReminderJobs 返回到期待发送的任务：pending 且到了计划时间，或 failed 且到了重试时间；
// 尝试次数达到上限的不再自动发送。对应 dueReminderJobs。
func DueReminderJobs(c *Ctx) ([]ReminderJob, error) {
	now := c.nowString()
	jobs, err := queryRows[ReminderJob](c, tblReminderJobs,
		`WHERE (("reminder_jobs"."status" = ? AND "reminder_jobs"."fire_at" <= ?) OR ("reminder_jobs"."status" = ? AND "reminder_jobs"."next_attempt_at" <= ?)) ORDER BY "reminder_jobs"."fire_at" ASC`,
		"pending", now, "failed", now)
	if err != nil {
		return nil, err
	}
	out := []ReminderJob{}
	for _, j := range jobs {
		if j.Attempts < MaxAttempts {
			out = append(out, j)
		}
	}
	return out, nil
}

// MarkJobSent 标记发送成功。
func MarkJobSent(c *Ctx, id string) error {
	at := c.nowString()
	_, err := c.exec(`UPDATE "reminder_jobs" SET "status" = ?, "sent_at" = ?, "last_error" = ?, "next_attempt_at" = ?, "updated_at" = ? WHERE "reminder_jobs"."id" = ?`,
		"sent", at, nil, nil, at, id)
	return err
}

// MarkJobFailed 记录发送失败：按 2^n 分钟退避重试，最多 MaxAttempts 次；之后需要手动重试。
// 错误信息最多保留 1000 个 UTF-16 码元（与 Node 版 slice(0, 1000) 相同）。
func MarkJobFailed(c *Ctx, id, message string) error {
	job, err := queryFirst[ReminderJob](c, tblReminderJobs, whereID(tblReminderJobs), id)
	if err != nil || job == nil {
		return err
	}
	attempts := job.Attempts + 1
	now := c.Now()
	var next any
	if attempts < MaxAttempts {
		next = FormatInstant(now.Add(time.Duration(math.Pow(2, float64(attempts))) * time.Minute))
	}
	_, err = c.exec(`UPDATE "reminder_jobs" SET "status" = ?, "attempts" = ?, "last_error" = ?, "next_attempt_at" = ?, "updated_at" = ? WHERE "reminder_jobs"."id" = ?`,
		"failed", attempts, jscompat.SliceUTF16(message, 1000), next, FormatInstant(now), id)
	return err
}

func loadJob(c *Ctx, id string) (*ReminderJob, error) {
	job, err := queryFirst[ReminderJob](c, tblReminderJobs, whereID(tblReminderJobs), id)
	if err != nil {
		return nil, err
	}
	if job == nil {
		return nil, NotFound("提醒任务", id)
	}
	return job, nil
}

// RetryReminderJob 把失败的任务重新排入发送（清零尝试次数，立即重试）。
func RetryReminderJob(c *Ctx, id string) (*ReminderJob, error) {
	job, err := loadJob(c, id)
	if err != nil {
		return nil, err
	}
	if job.Status != "failed" {
		return nil, NewDomainError(CodeValidationFailed, "只有失败的提醒任务可以重试", jscompat.Obj("issues", []FieldIssue{
			{Field: "status", Message: "当前状态为 " + job.Status},
		}), false)
	}
	at := c.nowString()
	if _, err := c.exec(`UPDATE "reminder_jobs" SET "status" = ?, "attempts" = ?, "next_attempt_at" = ?, "updated_at" = ? WHERE "reminder_jobs"."id" = ?`,
		"failed", 0, at, at, id); err != nil {
		return nil, err
	}
	return loadJob(c, id)
}

// AcknowledgeReminderJob 标记任务已读。
func AcknowledgeReminderJob(c *Ctx, id string) (*ReminderJob, error) {
	if _, err := loadJob(c, id); err != nil {
		return nil, err
	}
	at := c.nowString()
	if _, err := c.exec(`UPDATE "reminder_jobs" SET "acknowledged_at" = ?, "updated_at" = ? WHERE "reminder_jobs"."id" = ?`,
		at, at, id); err != nil {
		return nil, err
	}
	return loadJob(c, id)
}

// UnacknowledgeReminderJob 取消「已处理」：清空 acknowledged_at，任务回到待处理（点错了或撤销付款时用）。
// 本来就没处理过的任务保持不变。
func UnacknowledgeReminderJob(c *Ctx, id string) (*ReminderJob, error) {
	job, err := loadJob(c, id)
	if err != nil {
		return nil, err
	}
	if job.AcknowledgedAt == nil {
		return job, nil
	}
	if _, err := c.exec(`UPDATE "reminder_jobs" SET "acknowledged_at" = NULL, "updated_at" = ? WHERE "reminder_jobs"."id" = ?`,
		c.nowString(), id); err != nil {
		return nil, err
	}
	return loadJob(c, id)
}

// ReminderJobQuery 是提醒任务的筛选条件。Limit 为 nil 时取 200，最多 500。
type ReminderJobQuery struct {
	Status             []string
	Channel            string
	SubscriptionID     string
	UnacknowledgedOnly bool
	Limit              *int
}

// reminderJobFilter 对应 Node 版 reminderJobFilter：空值不参与筛选。
func reminderJobFilter(q ReminderJobQuery) (string, []any) {
	var conds []string
	var args []any
	if len(q.Status) > 0 {
		conds = append(conds, `"reminder_jobs"."status" IN (`+placeholders(len(q.Status))+`)`)
		for _, s := range q.Status {
			args = append(args, s)
		}
	}
	if q.Channel != "" {
		conds = append(conds, `"reminder_jobs"."channel" = ?`)
		args = append(args, q.Channel)
	}
	if q.SubscriptionID != "" {
		conds = append(conds, `"reminder_jobs"."subscription_id" = ?`)
		args = append(args, q.SubscriptionID)
	}
	if q.UnacknowledgedOnly {
		conds = append(conds, `"reminder_jobs"."acknowledged_at" IS NULL`)
	}
	if len(conds) == 0 {
		return "", nil
	}
	return "WHERE (" + strings.Join(conds, " AND ") + ")", args
}

// ListReminderJobs 按计划时间升序列出提醒任务（不分页）。对应 listReminderJobs。
func ListReminderJobs(c *Ctx, q ReminderJobQuery) ([]ReminderJob, error) {
	limit := 200
	if q.Limit != nil {
		limit = *q.Limit
	}
	limit = min(limit, 500)
	where, args := reminderJobFilter(q)
	rest := strings.TrimSpace(where + ` ORDER BY "reminder_jobs"."fire_at" ASC LIMIT ?`)
	return queryRows[ReminderJob](c, tblReminderJobs, rest, append(args, limit)...)
}
