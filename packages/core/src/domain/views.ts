import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import * as t from "../db/schema.ts";
import { buildBalanceViews } from "./balances.ts";
import type { Ctx } from "./context.ts";
import { addCalendarMonths, cycleMonths } from "./cycles.ts";
import {
  AUTO_RENEW,
  REMINDER_CHANNEL,
  REMINDER_JOB_STATUS,
  SOURCE_TYPE,
  TRI_STATE,
  USAGE_STATUS,
  type BillingCycle,
  type CycleAnchor,
} from "./enums.ts";
import { notFound, validationError } from "./errors.ts";
import { monthlyEquivalent, type MonthlyEquivalent } from "./money.ts";
import {
  clampLimit,
  getRecord,
  serialize,
  updateRecord,
  withIdempotency,
  type Page,
} from "./records.ts";
import {
  collectEvents,
  EVENT_LABELS,
  eventInstant,
  listReminderJobs,
  reminderJobFilter,
  type ReminderJob,
} from "./reminders.ts";
import { ENTITIES, type Row } from "./entities.ts";
import { describeDate, flexDateSchema, flexToInstant, flexToPlainDate } from "./values.ts";

type Subscription = typeof t.subscriptions.$inferSelect;
type Service = typeof t.services.$inferSelect;

export type Availability = "available" | "unavailable" | "pending" | "needs_review" | "unknown";

export interface Attention {
  code: string;
  message: string;
}

export interface SubscriptionView extends Subscription {
  service: {
    id: string;
    name: string;
    category_id: string | null;
    category_name: string | null;
    tags: string[];
    archived: boolean;
  };
  account: { id: string; alias: string; workspace_name: string | null } | null;
  parent: { id: string; title: string; end_at: string | null; usage_status: string } | null;
  title: string;
  availability: Availability;
  availability_basis: string;
  attention: Attention[];
  next_event: { event_type: string; label: string; at: string } | null;
  monthly_equivalent: MonthlyEquivalent;
  dates: Record<string, ReturnType<typeof describeDate>>;
}

const DATE_FIELDS = [
  "claim_deadline",
  "activation_deadline",
  "activated_at",
  "start_at",
  "end_at",
  "next_charge_at",
  "cancel_deadline",
] as const;

function isPast(value: string | null, ctx: Ctx, tz: string) {
  if (!value) return false;
  return Temporal.Instant.compare(flexToInstant(value, tz, "end"), ctx.now()) < 0;
}

function hasStarted(value: string | null, ctx: Ctx, tz: string) {
  if (!value) return true;
  return Temporal.Instant.compare(flexToInstant(value, tz, "start"), ctx.now()) <= 0;
}

// 可用性推导：保留存储的使用状态，只在日期与状态矛盾时提示核对，不静默改写（RULE-003）
function deriveAvailability(
  ctx: Ctx,
  sub: Subscription,
  parent: Subscription | null,
  tz: string,
): { availability: Availability; basis: string; attention: Attention[] } {
  const attention: Attention[] = [];
  const ended = sub.validity_kind !== "perpetual" && isPast(sub.end_at, ctx, tz);
  const parentEnded =
    parent !== null &&
    (parent.usage_status === "expired" ||
      parent.usage_status === "revoked" ||
      (parent.validity_kind !== "perpetual" && isPast(parent.end_at, ctx, tz)));

  if (parentEnded && sub.parent_dependency === "unknown") {
    attention.push({
      code: "parent_ended_dependency_unknown",
      message: "父项已结束，但本项是否随父项失效未知，请核对",
    });
  }
  if (sub.auto_renew === "on" && !sub.renewal_price_amount && !sub.current_price_amount) {
    attention.push({ code: "renewal_price_unknown", message: "自动续费开启，但续费价格未知" });
  }
  if (sub.auto_renew === "on" && !sub.next_charge_at) {
    attention.push({ code: "next_charge_unknown", message: "自动续费开启，但下一次扣费日期未知" });
  }
  if (
    sub.auto_renew === "unknown" &&
    (sub.next_charge_at || sub.end_at) &&
    !["expired", "revoked"].includes(sub.usage_status)
  ) {
    attention.push({ code: "auto_renew_unknown", message: "续费状态未知，日期已知" });
  }
  if (sub.legacy_status && sub.usage_status === "unknown" && sub.auto_renew === "unknown") {
    attention.push({
      code: "legacy_status_unmapped",
      message: `原状态“${sub.legacy_status}”尚未映射为使用状态和续费设置`,
    });
  }
  if (
    sub.next_charge_at &&
    sub.end_at &&
    sub.auto_renew === "on" &&
    sub.next_charge_at === sub.end_at
  ) {
    // 不是错误，只提醒核对：下一次扣费不能简单复制服务结束日
    attention.push({
      code: "charge_equals_end",
      message: "下一次扣费日与服务结束日相同，请确认是否为实际扣费日",
    });
  }

  switch (sub.usage_status) {
    case "expired":
      return { availability: "unavailable", basis: "使用状态为已到期", attention };
    case "revoked":
      return { availability: "unavailable", basis: "使用状态为已撤销", attention };
    case "paused":
      return { availability: "unavailable", basis: "使用状态为暂停", attention };
    case "pending_claim":
    case "pending_activation": {
      const deadline = sub.activation_deadline ?? sub.claim_deadline;
      if (deadline && isPast(deadline, ctx, tz)) {
        attention.push({
          code: "activation_deadline_passed",
          message: "领取或激活截止已过，请核对是否仍可激活",
        });
      }
      return {
        availability: "pending",
        basis: sub.usage_status === "pending_claim" ? "待领取" : "待激活，有效期从实际激活开始",
        attention,
      };
    }
    case "active":
    case "trial": {
      if (ended) {
        attention.push({
          code: "end_passed_status_active",
          message: "记录的结束日期已过，但使用状态仍为使用中，请核对",
        });
        return { availability: "needs_review", basis: "状态与结束日期矛盾", attention };
      }
      if (parentEnded && sub.parent_dependency === "depends_on_parent") {
        return { availability: "unavailable", basis: "父项已结束，本项随父项失效", attention };
      }
      if (parentEnded && sub.parent_dependency === "unknown") {
        return { availability: "needs_review", basis: "父项已结束，依赖关系未知", attention };
      }
      if (!hasStarted(sub.start_at, ctx, tz)) {
        return { availability: "pending", basis: "尚未到开始日期", attention };
      }
      return {
        availability: "available",
        basis: sub.usage_status === "trial" ? "试用中" : "使用中",
        attention,
      };
    }
    default: {
      if (ended)
        return {
          availability: "unavailable",
          basis: "使用状态未知，记录的结束日期已过",
          attention,
        };
      if (parentEnded && sub.parent_dependency === "depends_on_parent") {
        return { availability: "unavailable", basis: "父项已结束，本项随父项失效", attention };
      }
      return { availability: "unknown", basis: "使用状态未知", attention };
    }
  }
}

function titleOf(service: { name: string }, sub: Subscription) {
  return sub.display_name ?? [service.name, sub.plan_name].filter(Boolean).join(" · ");
}

interface Lookup {
  services: Map<string, Service & { tags: string[] }>;
  categories: Map<string, string>;
  accounts: Map<string, typeof t.accounts.$inferSelect>;
  subs: Map<string, Subscription>;
  payments: Map<string, (typeof t.payments.$inferSelect)[]>;
  events: Map<string, { event_type: string; at: string; instant: Temporal.Instant }[]>;
}

function buildLookup(ctx: Ctx): Lookup {
  const tz = ctx.settings().time_zone;
  const services = serialize(
    ctx,
    ENTITIES.services,
    ctx.db.select().from(t.services).all() as Row[],
  ) as unknown as (Service & {
    tags: string[];
  })[];
  const categories = new Map(
    ctx.db
      .select()
      .from(t.categories)
      .all()
      .map((c) => [c.id, c.name]),
  );
  const accounts = new Map(
    ctx.db
      .select()
      .from(t.accounts)
      .all()
      .map((a) => [a.id, a]),
  );
  const subs = new Map(
    ctx.db
      .select()
      .from(t.subscriptions)
      .all()
      .map((s) => [s.id, s]),
  );
  const payments = new Map<string, (typeof t.payments.$inferSelect)[]>();
  for (const p of ctx.db.select().from(t.payments).all()) {
    payments.set(p.subscription_id, [...(payments.get(p.subscription_id) ?? []), p]);
  }
  const events = new Map<string, { event_type: string; at: string; instant: Temporal.Instant }[]>();
  const now = ctx.now();
  for (const e of collectEvents(ctx)) {
    const instant = eventInstant(e.event_at, tz);
    if (Temporal.Instant.compare(instant, now) < 0) continue;
    events.set(e.subscription_id, [
      ...(events.get(e.subscription_id) ?? []),
      { event_type: e.event_type, at: e.event_at, instant },
    ]);
  }
  return {
    services: new Map(services.map((s) => [s.id, s])),
    categories,
    accounts,
    subs,
    payments,
    events,
  };
}

function toView(ctx: Ctx, sub: Subscription, lk: Lookup): SubscriptionView {
  const tz = ctx.settings().time_zone;
  const service = lk.services.get(sub.service_id)!;
  const account = sub.account_id ? (lk.accounts.get(sub.account_id) ?? null) : null;
  const parent = sub.parent_subscription_id
    ? (lk.subs.get(sub.parent_subscription_id) ?? null)
    : null;
  const derived = deriveAvailability(ctx, sub, parent, tz);
  const upcoming = (lk.events.get(sub.id) ?? []).sort((a, b) =>
    Temporal.Instant.compare(a.instant, b.instant),
  )[0];
  return {
    ...sub,
    title: titleOf(service, sub),
    service: {
      id: service.id,
      name: service.name,
      category_id: service.category_id,
      category_name: service.category_id ? (lk.categories.get(service.category_id) ?? null) : null,
      tags: service.tags,
      archived: Boolean(service.archived_at),
    },
    account: account
      ? { id: account.id, alias: account.alias, workspace_name: account.workspace_name }
      : null,
    parent: parent
      ? {
          id: parent.id,
          title: titleOf(lk.services.get(parent.service_id)!, parent),
          end_at: parent.end_at,
          usage_status: parent.usage_status,
        }
      : null,
    availability: derived.availability,
    availability_basis: derived.basis,
    attention: derived.attention,
    next_event: upcoming
      ? {
          event_type: upcoming.event_type,
          label: EVENT_LABELS[upcoming.event_type as keyof typeof EVENT_LABELS],
          at: upcoming.at,
        }
      : null,
    monthly_equivalent: monthlyEquivalent(ctx, sub, lk.payments.get(sub.id) ?? []),
    dates: Object.fromEntries(DATE_FIELDS.map((f) => [f, describeDate(sub[f], tz)])),
  };
}

// ---------- 订阅列表 ----------

const AVAILABILITY = ["available", "unavailable", "pending", "needs_review", "unknown"] as const;

export const subscriptionQuerySchema = z
  .object({
    q: z.string().max(200).optional(),
    service_id: z.string().optional(),
    account_id: z.string().optional(),
    category_id: z.string().optional(),
    tag: z.string().optional(),
    source_type: z.enum(SOURCE_TYPE).optional(),
    usage_status: z.enum(USAGE_STATUS).optional(),
    auto_renew: z.enum(AUTO_RENEW).optional(),
    credit_based: z.enum(TRI_STATE).optional(),
    availability: z.enum(AVAILABILITY).optional(),
    needs_attention: z.boolean().optional(),
    include_archived: z.boolean().optional(),
    sort: z.enum(["title", "next_event", "updated"]).optional(),
    cursor: z.string().nullable().optional(),
    limit: z.number().int().optional(),
  })
  .strict();

export type SubscriptionQuery = z.infer<typeof subscriptionQuerySchema>;

function matchesText(view: SubscriptionView, extra: string[], q: string) {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  const haystack = [
    view.title,
    view.service.name,
    view.plan_name,
    view.source_name,
    view.notes,
    view.account?.alias,
    view.service.category_name,
    ...view.service.tags,
    ...extra,
  ]
    .filter(Boolean)
    .join("\n")
    .toLowerCase();
  return needle.split(/\s+/).every((part) => haystack.includes(part));
}

function useCaseText(ctx: Ctx) {
  const map = new Map<string, string[]>();
  for (const u of ctx.db.select().from(t.useCases).all()) {
    map.set(u.service_id, [
      ...(map.get(u.service_id) ?? []),
      u.title,
      u.description ?? "",
      u.limitations ?? "",
    ]);
  }
  const svc = new Map<string, string[]>();
  for (const s of ctx.db.select().from(t.services).all())
    svc.set(s.id, [s.description ?? "", s.notes ?? ""]);
  return (serviceId: string) => [...(map.get(serviceId) ?? []), ...(svc.get(serviceId) ?? [])];
}

// 游标 = 上一页最后一项的排序键 + ID，数据不变时不漏项、不重复。
// 翻页期间如果数据变化，排在游标之前的新记录不会出现在后续页，需要从第一页重新查询。
function sortKey(view: SubscriptionView, sort: string): string {
  if (sort === "next_event") return view.next_event ? `0${view.next_event.at}` : "1";
  if (sort === "updated") return view.updated_at;
  return view.title.toLowerCase();
}

function encodeCursor(key: string, id: string) {
  return Buffer.from(JSON.stringify([key, id])).toString("base64url");
}

function decodeCursor(cursor: string): [string, string] {
  try {
    const value = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    if (Array.isArray(value) && value.length === 2) return value as [string, string];
  } catch {
    // 落到下方的校验错误
  }
  throw validationError([{ field: "cursor", message: "无效的分页游标，请从第一页重新查询" }]);
}

export function paginate<T>(
  items: T[],
  key: (item: T) => string,
  id: (item: T) => string,
  cursor: string | null | undefined,
  limit: number,
  desc_ = false,
): Page<T> {
  const sorted = [...items].sort((a, b) => {
    const c = key(a).localeCompare(key(b)) || id(a).localeCompare(id(b));
    return desc_ ? -c : c;
  });
  let start = 0;
  if (cursor) {
    const [k, i] = decodeCursor(cursor);
    start = sorted.findIndex((item) => {
      const c = key(item).localeCompare(k) || id(item).localeCompare(i);
      return desc_ ? c < 0 : c > 0;
    });
    if (start === -1) start = sorted.length;
  }
  const page = sorted.slice(start, start + limit);
  const hasMore = start + limit < sorted.length;
  const last = page.at(-1);
  return {
    items: page,
    total: sorted.length,
    has_more: hasMore,
    next_cursor: hasMore && last ? encodeCursor(key(last), id(last)) : null,
  };
}

export const reminderJobQuerySchema = z
  .object({
    status: z.array(z.enum(REMINDER_JOB_STATUS)).optional(),
    channel: z.enum(REMINDER_CHANNEL).optional(),
    subscription_id: z.string().optional(),
    unacknowledged_only: z.boolean().optional(),
    order: z.enum(["asc", "desc"]).optional(),
    cursor: z.string().nullable().optional(),
    limit: z.number().int().optional(),
  })
  .strict();

/** 提醒任务分页：按计划时间排序（默认升序），游标与其他列表一致。 */
export function listReminderJobPage(ctx: Ctx, rawQuery: unknown = {}): Page<ReminderJob> {
  const parsed = reminderJobQuerySchema.safeParse(rawQuery);
  if (!parsed.success) {
    throw validationError(
      parsed.error.issues.map((i) => ({ field: i.path.join(".") || "(root)", message: i.message })),
    );
  }
  const q = parsed.data;
  const limit = clampLimit(q.limit);
  const jobs = ctx.db.select().from(t.reminderJobs).where(reminderJobFilter(q)).all();
  return paginate(
    jobs,
    (j) => j.fire_at,
    (j) => j.id,
    q.cursor,
    limit,
    q.order === "desc",
  );
}

export function listSubscriptions(ctx: Ctx, rawQuery: unknown = {}): Page<SubscriptionView> {
  const parsed = subscriptionQuerySchema.safeParse(rawQuery);
  if (!parsed.success) {
    throw validationError(
      parsed.error.issues.map((i) => ({ field: i.path.join(".") || "(root)", message: i.message })),
    );
  }
  const q = parsed.data;
  const limit = clampLimit(q.limit);
  const lk = buildLookup(ctx);
  const text = useCaseText(ctx);
  const views = [...lk.subs.values()]
    .filter(
      (s) => q.include_archived || (!s.archived_at && !lk.services.get(s.service_id)?.archived_at),
    )
    .map((s) => toView(ctx, s, lk))
    .filter((v) => {
      if (q.service_id && v.service_id !== q.service_id) return false;
      if (q.account_id && v.account_id !== q.account_id) return false;
      if (q.category_id && v.service.category_id !== q.category_id) return false;
      if (q.tag && !v.service.tags.includes(q.tag)) return false;
      if (q.source_type && v.source_type !== q.source_type) return false;
      if (q.usage_status && v.usage_status !== q.usage_status) return false;
      if (q.auto_renew && v.auto_renew !== q.auto_renew) return false;
      if (q.credit_based && v.credit_based !== q.credit_based) return false;
      if (q.availability && v.availability !== q.availability) return false;
      if (q.needs_attention !== undefined && v.attention.length > 0 !== q.needs_attention)
        return false;
      if (q.q && !matchesText(v, text(v.service_id), q.q)) return false;
      return true;
    });
  const sort = q.sort ?? "title";
  return paginate(
    views,
    (v) => sortKey(v, sort),
    (v) => v.id,
    q.cursor,
    limit,
    sort === "updated",
  );
}

// ---------- 订阅详情 ----------

export function resolveLinks(ctx: Ctx, sub: Subscription) {
  const all = ctx.db.select().from(t.links).where(eq(t.links.service_id, sub.service_id)).all();
  const own = all.filter((l) => l.subscription_id === sub.id);
  const defaults = all.filter((l) => l.subscription_id === null);
  // 订阅自己的入口覆盖服务级同类入口
  const overriddenKinds = new Set(own.map((l) => l.kind));
  const effective = [
    ...own.map((l) => ({ ...l, scope: "subscription" as const })),
    ...defaults
      .filter((l) => !overriddenKinds.has(l.kind))
      .map((l) => ({ ...l, scope: "service" as const })),
  ];
  if (sub.legacy_url && !effective.some((l) => l.url === sub.legacy_url)) {
    effective.push({
      id: `legacy:${sub.id}`,
      version: 0,
      created_at: sub.created_at,
      updated_at: sub.updated_at,
      service_id: sub.service_id,
      subscription_id: sub.id,
      kind: "legacy",
      label: "原订阅地址（用途待确认）",
      url: sub.legacy_url,
      instructions: "来自原台账的订阅地址，尚未确认是功能、定价、管理还是取消入口",
      scope: "subscription",
    });
  }
  return effective;
}

function nextCycleDatesFor(sub: Subscription, tz: string) {
  const months = cycleMonths(sub.billing_cycle as BillingCycle, sub.billing_cycle_months);
  const base = sub.next_charge_at ?? sub.start_at;
  if (!months || !sub.cycle_anchor || !base) return null;
  const start = flexToPlainDate(base, tz);
  return {
    base,
    anchor: sub.cycle_anchor,
    dates: [1, 2, 3].map((i) =>
      addCalendarMonths(start, months * i, sub.cycle_anchor as CycleAnchor).toString(),
    ),
    note: "按计费周期和对齐规则推算的后续日期，仅供参考，不代表供应商已确认",
  };
}

export function getSubscriptionDetail(ctx: Ctx, id: string) {
  const lk = buildLookup(ctx);
  const sub = lk.subs.get(id);
  if (!sub) throw notFound("订阅", id);
  const tz = ctx.settings().time_zone;
  const view = toView(ctx, sub, lk);
  const entitlements = ctx.db
    .select()
    .from(t.entitlements)
    .where(eq(t.entitlements.subscription_id, id))
    .all();
  const balances = buildBalanceViews(ctx, entitlements);
  const payments = (lk.payments.get(id) ?? []).sort((a, b) =>
    (b.paid_at ?? "").localeCompare(a.paid_at ?? ""),
  );
  const children = [...lk.subs.values()]
    .filter((s) => s.parent_subscription_id === id)
    .map((s) => {
      const v = toView(ctx, s, lk);
      return {
        id: v.id,
        title: v.title,
        parent_dependency: v.parent_dependency,
        availability: v.availability,
        end_at: v.end_at,
        monthly_equivalent: v.monthly_equivalent,
      };
    });
  const useCases = ctx.db
    .select()
    .from(t.useCases)
    .where(eq(t.useCases.service_id, sub.service_id))
    .all();
  const rules = ctx.db
    .select()
    .from(t.reminderRules)
    .where(eq(t.reminderRules.subscription_id, id))
    .all();
  const jobs = listReminderJobs(ctx, {
    subscription_id: id,
    status: ["pending", "failed", "sent"],
  }).slice(-20);
  const history = ctx.db
    .select()
    .from(t.auditLog)
    .where(and(eq(t.auditLog.entity_type, "subscriptions"), eq(t.auditLog.entity_id, id)))
    .orderBy(desc(t.auditLog.at))
    .limit(30)
    .all();
  if (balances.some((b) => b.stale)) {
    view.attention.push({ code: "balance_stale", message: "有权益的余额需要核对" });
  }
  if (balances.some((b) => b.batch_coverage === "inconsistent")) {
    view.attention.push({
      code: "batches_inconsistent",
      message: "已知批次合计大于最新总余额，请核对",
    });
  }
  return {
    subscription: view,
    entitlements: balances,
    payments,
    children,
    links: resolveLinks(ctx, sub),
    use_cases: useCases,
    reminder_rules: rules,
    reminder_jobs: jobs,
    cycle_preview: nextCycleDatesFor(sub, tz),
    history,
  };
}

// ---------- 按用途找服务 ----------

export const searchServicesSchema = z
  .object({
    q: z.string().max(200).optional(),
    tag: z.string().optional(),
    category_id: z.string().optional(),
    available_only: z.boolean().optional(),
    include_archived: z.boolean().optional(),
    cursor: z.string().nullable().optional(),
    limit: z.number().int().optional(),
  })
  .strict();

export function searchServices(ctx: Ctx, rawQuery: unknown = {}) {
  const parsed = searchServicesSchema.safeParse(rawQuery);
  if (!parsed.success) {
    throw validationError(
      parsed.error.issues.map((i) => ({ field: i.path.join(".") || "(root)", message: i.message })),
    );
  }
  const q = parsed.data;
  const availableOnly = q.available_only ?? true;
  const lk = buildLookup(ctx);
  const useCases = ctx.db.select().from(t.useCases).all();
  const links = ctx.db.select().from(t.links).all();
  const results = [];
  for (const service of lk.services.values()) {
    if (service.archived_at && !q.include_archived) continue;
    if (q.tag && !service.tags.includes(q.tag)) continue;
    if (q.category_id && service.category_id !== q.category_id) continue;
    const own = useCases.filter((u) => u.service_id === service.id);
    const needle = q.q?.trim().toLowerCase() ?? "";
    const matchedUseCases = needle
      ? own.filter((u) =>
          [u.title, u.description, u.limitations]
            .filter(Boolean)
            .join("\n")
            .toLowerCase()
            .includes(needle),
        )
      : own;
    const serviceText = [
      service.name,
      service.description,
      service.notes,
      ...service.tags,
      service.category_id ? lk.categories.get(service.category_id) : "",
    ]
      .filter(Boolean)
      .join("\n")
      .toLowerCase();
    if (needle && matchedUseCases.length === 0 && !serviceText.includes(needle)) continue;
    const subs = [...lk.subs.values()]
      .filter((s) => s.service_id === service.id && !s.archived_at)
      .map((s) => toView(ctx, s, lk));
    const relevant = availableOnly ? subs.filter((s) => s.availability === "available") : subs;
    if (availableOnly && relevant.length === 0) continue;
    const ents = buildBalanceViews(
      ctx,
      ctx.db
        .select()
        .from(t.entitlements)
        .where(inArray(t.entitlements.subscription_id, relevant.map((s) => s.id).concat(["-"])))
        .all(),
    );
    results.push({
      service: {
        id: service.id,
        name: service.name,
        description: service.description,
        tags: service.tags,
        category_name: service.category_id
          ? (lk.categories.get(service.category_id) ?? null)
          : null,
      },
      matched_use_cases: matchedUseCases,
      subscriptions: relevant.map((s) => ({
        id: s.id,
        title: s.title,
        account: s.account,
        availability: s.availability,
        availability_basis: s.availability_basis,
        end_at: s.end_at,
        balances: ents
          .filter((b) => b.entitlement.subscription_id === s.id)
          .map((b) => ({
            entitlement_id: b.entitlement.id,
            name: b.entitlement.name,
            unit: b.entitlement.unit,
            latest: b.latest,
            stale: b.stale,
          })),
      })),
      feature_links: links.filter(
        (l) => l.service_id === service.id && l.kind === "feature" && l.subscription_id === null,
      ),
    });
  }
  const limit = clampLimit(q.limit, 20);
  const page = paginate(
    results,
    (r) => r.service.name.toLowerCase(),
    (r) => r.service.id,
    q.cursor,
    limit,
  );
  return { ...page, filters_applied: { available_only: availableOnly } };
}

// ---------- 操作入口 ----------

export function getServiceLinks(
  ctx: Ctx,
  query: { service_id?: string; subscription_id?: string },
) {
  if (query.subscription_id) {
    const sub = ctx.db
      .select()
      .from(t.subscriptions)
      .where(eq(t.subscriptions.id, query.subscription_id))
      .get();
    if (!sub) throw notFound("订阅", query.subscription_id);
    return { subscription_id: sub.id, service_id: sub.service_id, links: resolveLinks(ctx, sub) };
  }
  if (query.service_id) {
    const service = ctx.db
      .select()
      .from(t.services)
      .where(eq(t.services.id, query.service_id))
      .get();
    if (!service) throw notFound("服务", query.service_id);
    const links = ctx.db.select().from(t.links).where(eq(t.links.service_id, service.id)).all();
    return {
      service_id: service.id,
      subscription_id: null,
      links: links.map((l) => ({ ...l, scope: l.subscription_id ? "subscription" : "service" })),
    };
  }
  throw validationError([
    { field: "service_id", message: "service_id 和 subscription_id 至少提供一个" },
  ]);
}

// ---------- 待处理事项 ----------

export function getUpcomingEvents(ctx: Ctx, query: { days?: number } = {}) {
  const days = query.days ?? 30;
  if (!Number.isInteger(days) || days < 1 || days > 3650) {
    throw validationError([{ field: "days", message: "应为 1–3650 的整数" }]);
  }
  const tz = ctx.settings().time_zone;
  const now = ctx.now();
  const horizon = now.add({ hours: 24 * days });
  const events = collectEvents(ctx)
    .map((e) => ({ ...e, instant: eventInstant(e.event_at, tz) }))
    .filter(
      (e) =>
        Temporal.Instant.compare(e.instant, now) >= 0 &&
        Temporal.Instant.compare(e.instant, horizon) <= 0,
    )
    .sort((a, b) => Temporal.Instant.compare(a.instant, b.instant))
    .map(({ instant, ...e }) => ({
      ...e,
      label: EVENT_LABELS[e.event_type],
      days_left: Math.floor(now.until(instant, { largestUnit: "hours" }).hours / 24),
      date: describeDate(e.event_at, tz),
    }));
  const page = listSubscriptions(ctx, { needs_attention: true, limit: 100 });
  const review = page.items.map((v) => ({
    subscription_id: v.id,
    title: v.title,
    availability: v.availability,
    attention: v.attention,
  }));
  const lk = ctx.db.select().from(t.entitlements).all();
  const staleBalances = buildBalanceViews(ctx, lk)
    .filter((b) => b.stale)
    .map((b) => ({
      entitlement_id: b.entitlement.id,
      subscription_id: b.entitlement.subscription_id,
      name: b.entitlement.name,
      reason: b.stale_reason,
      latest: b.latest,
    }));
  return { window_days: days, events, review_items: review, stale_balances: staleBalances };
}

// ---------- 续费记录 ----------

export const renewalSchema = z
  .object({
    auto_renew: z.enum(AUTO_RENEW),
    checked_at: flexDateSchema.optional(),
    note: z.string().max(1000).optional(),
    version: z.number().int(),
    request_id: z.string().max(200).optional(),
  })
  .strict();

// 只更新本系统里的续费记录。打开取消入口、在这里标记关闭、向供应商真正取消是三件事（RULE-014）
export function setRenewalStatus(ctx: Ctx, subscriptionId: string, input: unknown) {
  const parsed = renewalSchema.safeParse(input);
  if (!parsed.success) {
    throw validationError(
      parsed.error.issues.map((i) => ({ field: i.path.join(".") || "(root)", message: i.message })),
    );
  }
  const { request_id, version, checked_at, note, auto_renew } = parsed.data;
  return withIdempotency(ctx, request_id, `renewal:${subscriptionId}`, parsed.data, () => {
    const patch: Record<string, unknown> = {
      auto_renew,
      auto_renew_checked_at:
        checked_at ??
        ctx.now().toZonedDateTimeISO(ctx.settings().time_zone).toPlainDate().toString(),
    };
    if (note) {
      const current = getRecord(ctx, "subscriptions", subscriptionId);
      patch.notes = [current.notes, note].filter(Boolean).join("\n");
    }
    const result = updateRecord(ctx, "subscriptions", subscriptionId, patch, { version });
    return {
      ...result,
      vendor_action_performed: false,
      note:
        auto_renew === "off"
          ? "只更新了本系统的续费记录：没有向服务商执行任何取消操作。有效期内仍显示可用，到期提醒保留，预计扣费不再包含此项"
          : "只更新了本系统的续费记录，没有对服务商执行任何操作",
    };
  });
}
