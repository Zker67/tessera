import { and, asc, eq, inArray, isNull, lte, or } from "drizzle-orm";
import * as t from "../db/schema.ts";
import type { Ctx } from "./context.ts";
import type { ReminderChannel, ReminderEvent } from "./enums.ts";
import { DomainError, notFound } from "./errors.ts";
import { datePrecision, flexToInstant, newId } from "./values.ts";

export interface DomainEvent {
  event_type: ReminderEvent;
  target_type: "subscriptions" | "credit_batches";
  target_id: string;
  subscription_id: string;
  event_at: string;
  title: string;
}

export const EVENT_LABELS: Record<ReminderEvent, string> = {
  charge: "预计扣费",
  expiry: "服务到期",
  claim_deadline: "领取截止",
  activation_deadline: "激活截止",
  cancel_deadline: "取消截止",
  credit_expiry: "额度失效",
};

export const DEFAULT_RULES: { event_type: ReminderEvent; lead_days: number }[] = [
  { event_type: "charge", lead_days: 3 },
  { event_type: "expiry", lead_days: 7 },
  { event_type: "claim_deadline", lead_days: 3 },
  { event_type: "activation_deadline", lead_days: 3 },
  { event_type: "cancel_deadline", lead_days: 2 },
  { event_type: "credit_expiry", lead_days: 3 },
];

const SEEDED_KEY = "reminder_defaults_seeded";

// 首次启动时写入一组全局默认规则；用户之后删除或停用不会被重新加回
export function ensureDefaultReminderRules(ctx: Ctx): void {
  const seeded = ctx.db.select().from(t.settings).where(eq(t.settings.key, SEEDED_KEY)).get();
  if (seeded) return;
  const at = ctx.now().toString();
  for (const rule of DEFAULT_RULES) {
    ctx.db
      .insert(t.reminderRules)
      .values({
        id: newId("rmr"),
        version: 1,
        created_at: at,
        updated_at: at,
        subscription_id: null,
        event_type: rule.event_type,
        lead_days: rule.lead_days,
        channel: "in_app",
        enabled: true,
      })
      .run();
  }
  ctx.db.insert(t.settings).values({ key: SEEDED_KEY, value: true, updated_at: at }).run();
}

function subscriptionTitle(
  serviceName: string,
  sub: { display_name: string | null; plan_name: string | null },
) {
  return sub.display_name ?? [serviceName, sub.plan_name].filter(Boolean).join(" · ");
}

// 从已知日期收集事件。只用已经记录的日期，不推算未知日期
export function collectEvents(ctx: Ctx): DomainEvent[] {
  const rows = ctx.db
    .select({ sub: t.subscriptions, service_name: t.services.name })
    .from(t.subscriptions)
    .innerJoin(t.services, eq(t.subscriptions.service_id, t.services.id))
    .where(and(isNull(t.subscriptions.archived_at), isNull(t.services.archived_at)))
    .all();
  const events: DomainEvent[] = [];
  const ended = new Set(["expired", "revoked"]);
  for (const { sub, service_name } of rows) {
    const title = subscriptionTitle(service_name, sub);
    const push = (event_type: ReminderEvent, at: string | null) => {
      if (!at) return;
      events.push({
        event_type,
        target_type: "subscriptions",
        target_id: sub.id,
        subscription_id: sub.id,
        event_at: at,
        title,
      });
    };
    if (ended.has(sub.usage_status)) continue;
    // 关闭自动续费后不再有预计扣费和取消截止，但到期提醒保留（RULE-018）
    if (sub.auto_renew === "on") {
      push("charge", sub.next_charge_at);
      push("cancel_deadline", sub.cancel_deadline);
    }
    if (sub.validity_kind !== "perpetual") push("expiry", sub.end_at);
    if (sub.usage_status === "pending_claim") push("claim_deadline", sub.claim_deadline);
    if (sub.usage_status === "pending_claim" || sub.usage_status === "pending_activation") {
      push("activation_deadline", sub.activation_deadline);
    }
  }
  const batches = ctx.db
    .select({
      batch: t.creditBatches,
      ent: t.entitlements,
      sub: t.subscriptions,
      service_name: t.services.name,
    })
    .from(t.creditBatches)
    .innerJoin(t.entitlements, eq(t.creditBatches.entitlement_id, t.entitlements.id))
    .innerJoin(t.subscriptions, eq(t.entitlements.subscription_id, t.subscriptions.id))
    .innerJoin(t.services, eq(t.subscriptions.service_id, t.services.id))
    .where(and(isNull(t.subscriptions.archived_at), isNull(t.services.archived_at)))
    .all();
  for (const { batch, ent, sub, service_name } of batches) {
    if (!batch.expires_at) continue;
    if (batch.remaining_amount !== null && batch.remaining_amount <= 0) continue;
    const amount =
      batch.remaining_amount === null
        ? "数量未知"
        : `${batch.remaining_amount} ${ent.unit ?? ""}`.trim();
    events.push({
      event_type: "credit_expiry",
      target_type: "credit_batches",
      target_id: batch.id,
      subscription_id: sub.id,
      event_at: batch.expires_at,
      title: `${subscriptionTitle(service_name, sub)} · ${ent.name}（${amount}）`,
    });
  }
  return events;
}

// 只有日期的事件，在提前 N 天当天上午 9 点（默认时区）提醒
export function fireInstant(eventAt: string, leadDays: number, timeZone: string): Temporal.Instant {
  if (datePrecision(eventAt) === "date") {
    return Temporal.PlainDate.from(eventAt)
      .subtract({ days: leadDays })
      .toZonedDateTime({ timeZone, plainTime: "09:00" })
      .toInstant();
  }
  return flexToInstant(eventAt, timeZone).subtract({ hours: 24 * leadDays });
}

export function eventInstant(eventAt: string, timeZone: string): Temporal.Instant {
  return flexToInstant(eventAt, timeZone, "end");
}

interface DesiredJob {
  dedupe_key: string;
  rule_id: string;
  event: DomainEvent;
  fire_at: string;
  channel: ReminderChannel;
}

// 按当前数据重算待发送任务（RULE-018）：
// - 去重键 = 事件类型 + 对象 + 事件日期 + 提前量 + 渠道，日期变化会产生新键
// - 不再需要的待发送任务标记为 cancelled；已发送、失败的历史保留
export function syncReminderJobs(ctx: Ctx): { created: number; cancelled: number } {
  const { time_zone } = ctx.settings();
  const now = ctx.now();
  const rules = ctx.db.select().from(t.reminderRules).all();
  const globalRules = rules.filter((r) => r.subscription_id === null);
  const desired = new Map<string, DesiredJob>();
  for (const event of collectEvents(ctx)) {
    if (Temporal.Instant.compare(eventInstant(event.event_at, time_zone), now) < 0) continue;
    const own = rules.filter(
      (r) => r.subscription_id === event.subscription_id && r.event_type === event.event_type,
    );
    // 订阅自己的同类规则存在时覆盖全局规则（包括被停用的，表示"这一项不提醒"）
    const effective =
      own.length > 0 ? own : globalRules.filter((r) => r.event_type === event.event_type);
    for (const rule of effective) {
      if (!rule.enabled) continue;
      const key = [
        event.event_type,
        event.target_id,
        event.event_at,
        rule.lead_days,
        rule.channel,
      ].join("|");
      desired.set(key, {
        dedupe_key: key,
        rule_id: rule.id,
        event,
        fire_at: fireInstant(event.event_at, rule.lead_days, time_zone).toString(),
        channel: rule.channel as ReminderChannel,
      });
    }
  }
  const existing = ctx.db.select().from(t.reminderJobs).all();
  const byKey = new Map(existing.map((j) => [j.dedupe_key, j]));
  const at = now.toString();
  let created = 0;
  let cancelled = 0;
  for (const job of existing) {
    if ((job.status === "pending" || job.status === "failed") && !desired.has(job.dedupe_key)) {
      ctx.db
        .update(t.reminderJobs)
        .set({ status: "cancelled", updated_at: at })
        .where(eq(t.reminderJobs.id, job.id))
        .run();
      cancelled++;
    }
  }
  for (const job of desired.values()) {
    const found = byKey.get(job.dedupe_key);
    if (found) {
      if (found.status === "cancelled") {
        ctx.db
          .update(t.reminderJobs)
          .set({ status: "pending", fire_at: job.fire_at, title: job.event.title, updated_at: at })
          .where(eq(t.reminderJobs.id, found.id))
          .run();
        created++;
      } else if (found.status === "pending" && found.title !== job.event.title) {
        ctx.db
          .update(t.reminderJobs)
          .set({ title: job.event.title, updated_at: at })
          .where(eq(t.reminderJobs.id, found.id))
          .run();
      }
      continue;
    }
    ctx.db
      .insert(t.reminderJobs)
      .values({
        id: newId("rmj"),
        dedupe_key: job.dedupe_key,
        rule_id: job.rule_id,
        event_type: job.event.event_type,
        target_type: job.event.target_type,
        target_id: job.event.target_id,
        subscription_id: job.event.subscription_id,
        title: job.event.title,
        event_at: job.event.event_at,
        fire_at: job.fire_at,
        channel: job.channel,
        status: "pending",
        attempts: 0,
        created_at: at,
        updated_at: at,
      })
      .run();
    created++;
  }
  return { created, cancelled };
}

export const MAX_ATTEMPTS = 5;

export type ReminderJob = typeof t.reminderJobs.$inferSelect;

export function dueReminderJobs(ctx: Ctx): ReminderJob[] {
  const now = ctx.now().toString();
  return ctx.db
    .select()
    .from(t.reminderJobs)
    .where(
      or(
        and(eq(t.reminderJobs.status, "pending"), lte(t.reminderJobs.fire_at, now)),
        and(eq(t.reminderJobs.status, "failed"), lte(t.reminderJobs.next_attempt_at, now)),
      ),
    )
    .orderBy(asc(t.reminderJobs.fire_at))
    .all()
    .filter((j) => j.attempts < MAX_ATTEMPTS);
}

export function markJobSent(ctx: Ctx, id: string): void {
  const at = ctx.now().toString();
  ctx.db
    .update(t.reminderJobs)
    .set({ status: "sent", sent_at: at, last_error: null, next_attempt_at: null, updated_at: at })
    .where(eq(t.reminderJobs.id, id))
    .run();
}

// 失败后按 2^n 分钟退避重试，最多 MAX_ATTEMPTS 次；之后需要手动重试
export function markJobFailed(ctx: Ctx, id: string, error: string): void {
  const job = ctx.db.select().from(t.reminderJobs).where(eq(t.reminderJobs.id, id)).get();
  if (!job) return;
  const attempts = job.attempts + 1;
  const now = ctx.now();
  ctx.db
    .update(t.reminderJobs)
    .set({
      status: "failed",
      attempts,
      last_error: error.slice(0, 1000),
      next_attempt_at:
        attempts < MAX_ATTEMPTS ? now.add({ minutes: 2 ** attempts }).toString() : null,
      updated_at: now.toString(),
    })
    .where(eq(t.reminderJobs.id, id))
    .run();
}

export function retryReminderJob(ctx: Ctx, id: string): ReminderJob {
  const job = ctx.db.select().from(t.reminderJobs).where(eq(t.reminderJobs.id, id)).get();
  if (!job) throw notFound("提醒任务", id);
  if (job.status !== "failed") {
    throw new DomainError("validation_failed", "只有失败的提醒任务可以重试", {
      issues: [{ field: "status", message: `当前状态为 ${job.status}` }],
    });
  }
  const at = ctx.now().toString();
  ctx.db
    .update(t.reminderJobs)
    .set({ status: "failed", attempts: 0, next_attempt_at: at, updated_at: at })
    .where(eq(t.reminderJobs.id, id))
    .run();
  return ctx.db.select().from(t.reminderJobs).where(eq(t.reminderJobs.id, id)).get()!;
}

export function acknowledgeReminderJob(ctx: Ctx, id: string): ReminderJob {
  const job = ctx.db.select().from(t.reminderJobs).where(eq(t.reminderJobs.id, id)).get();
  if (!job) throw notFound("提醒任务", id);
  const at = ctx.now().toString();
  ctx.db
    .update(t.reminderJobs)
    .set({ acknowledged_at: at, updated_at: at })
    .where(eq(t.reminderJobs.id, id))
    .run();
  return ctx.db.select().from(t.reminderJobs).where(eq(t.reminderJobs.id, id)).get()!;
}

export interface ReminderJobQuery {
  status?: string[];
  channel?: string;
  subscription_id?: string;
  unacknowledged_only?: boolean;
  limit?: number;
}

export function reminderJobFilter(query: Omit<ReminderJobQuery, "limit">) {
  return and(
    query.status?.length ? inArray(t.reminderJobs.status, query.status) : undefined,
    query.channel ? eq(t.reminderJobs.channel, query.channel) : undefined,
    query.subscription_id ? eq(t.reminderJobs.subscription_id, query.subscription_id) : undefined,
    query.unacknowledged_only ? isNull(t.reminderJobs.acknowledged_at) : undefined,
  );
}

export function listReminderJobs(ctx: Ctx, query: ReminderJobQuery = {}): ReminderJob[] {
  return ctx.db
    .select()
    .from(t.reminderJobs)
    .where(reminderJobFilter(query))
    .orderBy(asc(t.reminderJobs.fire_at))
    .limit(Math.min(query.limit ?? 200, 500))
    .all();
}
