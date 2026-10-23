import { eq, inArray } from "drizzle-orm";
import { z } from "zod";
import * as t from "../db/schema.ts";
import type { Ctx } from "./context.ts";
import { VALUE_KIND } from "./enums.ts";
import { validationError } from "./errors.ts";
import { createRecord, withIdempotency, type WriteResult } from "./records.ts";
import { flexDateSchema, flexToInstant } from "./values.ts";

type Entitlement = typeof t.entitlements.$inferSelect;
type Observation = typeof t.balanceObservations.$inferSelect;
type Batch = typeof t.creditBatches.$inferSelect;

// 观测排序：有观测时间的按时间，越新越靠前；时间未知的排在所有已知时间之后（RULE-013）
function compareObservations(a: Observation, b: Observation, tz: string) {
  if (a.observed_at && b.observed_at) {
    const c = Temporal.Instant.compare(
      flexToInstant(b.observed_at, tz),
      flexToInstant(a.observed_at, tz),
    );
    if (c !== 0) return c;
  } else if (a.observed_at) return -1;
  else if (b.observed_at) return 1;
  return b.created_at.localeCompare(a.created_at);
}

export function latestObservation(observations: Observation[], tz: string): Observation | null {
  return [...observations].sort((a, b) => compareObservations(a, b, tz))[0] ?? null;
}

export interface BalanceView {
  entitlement: Entitlement;
  latest: (Observation & { statement: string }) | null;
  observation_count: number;
  history: Observation[];
  batches: Batch[];
  known_expiring: { batch_id: string; amount: number | null; expires_at: string }[];
  batch_coverage: "none" | "complete" | "partial" | "inconsistent" | "unknown_total";
  stale: boolean;
  stale_reason: string | null;
}

function statement(ent: Entitlement, obs: Observation): string {
  const unit = ent.unit ?? "";
  const value = obs.value === null ? "未知" : `${obs.value}${unit ? ` ${unit}` : ""}`;
  const when = obs.observed_at ? `截至 ${obs.observed_at}` : "观测时间未知";
  const kind = {
    measured: "实测",
    user_recorded: "人工记录",
    estimated: "估算",
    unknown: "性质未知",
  }[obs.value_kind as (typeof VALUE_KIND)[number]];
  return `${when}，${kind}余额为 ${value}`;
}

export function buildBalanceViews(ctx: Ctx, entitlements: Entitlement[]): BalanceView[] {
  if (entitlements.length === 0) return [];
  const { time_zone: tz, balance_stale_days } = ctx.settings();
  const ids = entitlements.map((e) => e.id);
  const observations = ctx.db
    .select()
    .from(t.balanceObservations)
    .where(inArray(t.balanceObservations.entitlement_id, ids))
    .all();
  const batches = ctx.db
    .select()
    .from(t.creditBatches)
    .where(inArray(t.creditBatches.entitlement_id, ids))
    .all();
  const now = ctx.now();
  return entitlements.map((ent) => {
    const own = observations
      .filter((o) => o.entitlement_id === ent.id)
      .sort((a, b) => compareObservations(a, b, tz));
    const latest = own[0] ?? null;
    const ownBatches = batches.filter((b) => b.entitlement_id === ent.id);
    const known_expiring = ownBatches
      .filter((b) => b.expires_at && (b.remaining_amount === null || b.remaining_amount > 0))
      .map((b) => ({ batch_id: b.id, amount: b.remaining_amount, expires_at: b.expires_at! }))
      .sort((a, b) => a.expires_at.localeCompare(b.expires_at));

    // 批次与总余额的关系：只知道部分批次时明确标为部分明细（RULE-012）
    let batch_coverage: BalanceView["batch_coverage"] = "none";
    if (ownBatches.length > 0) {
      const known = ownBatches.map((b) => b.remaining_amount);
      if (!latest || latest.value === null) batch_coverage = "unknown_total";
      else if (known.some((v) => v === null)) batch_coverage = "partial";
      else {
        const sum = (known as number[]).reduce((a, b) => a + b, 0);
        batch_coverage =
          Math.abs(sum - latest.value) < 1e-9
            ? "complete"
            : sum < latest.value
              ? "partial"
              : "inconsistent";
      }
    }

    let stale = false;
    let stale_reason: string | null = null;
    if (ent.kind !== "feature" && ent.kind !== "unlimited") {
      if (!latest) {
        stale = true;
        stale_reason = "还没有余额观测";
      } else if (!latest.observed_at) {
        stale = true;
        stale_reason = "最近一次观测的时间未知";
      } else {
        const observed = flexToInstant(latest.observed_at, tz);
        if (Temporal.Instant.compare(observed.add({ hours: 24 * balance_stale_days }), now) < 0) {
          stale = true;
          stale_reason = `超过 ${balance_stale_days} 天没有新的观测`;
        } else if (ent.next_refresh_at) {
          const refresh = flexToInstant(ent.next_refresh_at, tz);
          if (
            Temporal.Instant.compare(refresh, now) < 0 &&
            Temporal.Instant.compare(observed, refresh) < 0
          ) {
            stale = true;
            stale_reason = "已经过了刷新日，但还没有刷新后的观测；当前余额可能已变化";
          }
        }
      }
    }
    return {
      entitlement: ent,
      latest: latest ? { ...latest, statement: statement(ent, latest) } : null,
      observation_count: own.length,
      history: own.slice(0, 20),
      batches: ownBatches,
      known_expiring,
      batch_coverage,
      stale,
      stale_reason,
    };
  });
}

export function getBalances(
  ctx: Ctx,
  query: { subscription_id?: string; entitlement_id?: string },
) {
  if (!query.subscription_id && !query.entitlement_id) {
    throw validationError([
      { field: "subscription_id", message: "subscription_id 和 entitlement_id 至少提供一个" },
    ]);
  }
  const ents = ctx.db
    .select()
    .from(t.entitlements)
    .where(
      query.entitlement_id
        ? eq(t.entitlements.id, query.entitlement_id)
        : eq(t.entitlements.subscription_id, query.subscription_id!),
    )
    .all();
  return buildBalanceViews(ctx, ents);
}

export const recordBalanceSchema = z
  .object({
    entitlement_id: z.string(),
    value: z.number().finite().nullable(),
    value_kind: z.enum(VALUE_KIND).optional(),
    observed_at: flexDateSchema.nullable(),
    source_note: z.string().max(1000).nullable().optional(),
    request_id: z.string().max(200).optional(),
  })
  .strict();

// 追加一次余额观测。observed_at 是实际看到数值的时间，不是录入时间；
// 比现有最新观测更旧的记录会进入历史，但不会成为"当前余额"
export function recordBalance(
  ctx: Ctx,
  input: unknown,
): WriteResult & { is_latest: boolean; current: unknown } {
  const parsed = recordBalanceSchema.safeParse(input);
  if (!parsed.success) {
    throw validationError(
      parsed.error.issues.map((i) => ({ field: i.path.join(".") || "(root)", message: i.message })),
    );
  }
  const { request_id, ...data } = parsed.data;
  return withIdempotency(ctx, request_id, "record_balance", data, () => {
    const result = createRecord(ctx, "balance_observations", {
      value_kind: "user_recorded",
      ...data,
    });
    const ent = ctx.db
      .select()
      .from(t.entitlements)
      .where(eq(t.entitlements.id, data.entitlement_id))
      .get()!;
    const view = buildBalanceViews(ctx, [ent])[0]!;
    const isLatest = view.latest?.id === result.id;
    return {
      ...result,
      is_latest: isLatest,
      current: view.latest,
      note: isLatest
        ? "已记录，这是该权益目前最新的余额观测"
        : "已记录到历史；它比现有观测更旧，当前余额仍以较新的观测为准",
    };
  });
}
