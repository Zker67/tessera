import { and, desc, eq } from "drizzle-orm";
import * as t from "../db/schema.ts";
import type { Ctx } from "./context.ts";
import { cycleMonths } from "./cycles.ts";
import type { BillingCycle } from "./enums.ts";
import { validationError } from "./errors.ts";
import {
  currencySchema,
  divideUnits,
  flexDateSchema,
  flexToInstant,
  flexToPlainDate,
  fromUnits,
  roundUnits,
  toUnits,
} from "./values.ts";

type Subscription = typeof t.subscriptions.$inferSelect;
type Payment = typeof t.payments.$inferSelect;

export const UNKNOWN_CURRENCY = "(未知币种)";

export interface MonthlyEquivalent {
  amount: string | null;
  currency: string | null;
  basis:
    | "payment_coverage"
    | "current_price"
    | "included_in_parent"
    | "legacy"
    | "one_time"
    | "unknown";
  explanation: string;
}

function isConfirmed(p: Payment) {
  return p.confirmation !== "pending";
}

// 付款净额：退款记为负；adjustment 按填写的正负号
export function signedUnits(p: Payment): bigint {
  const units = toUnits(p.amount);
  return p.kind === "refund" ? -units : units;
}

function monthsBetween(start: string, end: string, tz: string): number {
  const a = flexToPlainDate(start, tz);
  const b = flexToPlainDate(end, tz).add({ days: 1 });
  const months = a.until(b, { largestUnit: "months" });
  const total = months.years * 12 + months.months + (months.days >= 15 ? 1 : 0);
  return Math.max(total, 1);
}

// 月均折算：只是比较指标，不是付款（RULE-007）
export function monthlyEquivalent(
  ctx: Ctx,
  sub: Subscription,
  payments: Payment[],
): MonthlyEquivalent {
  const tz = ctx.settings().time_zone;
  const covered = payments
    .filter((p) => p.kind === "payment" && isConfirmed(p) && p.coverage_start && p.coverage_end)
    .sort((a, b) => (b.paid_at ?? b.coverage_start!).localeCompare(a.paid_at ?? a.coverage_start!));
  const latest = covered[0];
  if (latest) {
    const refunds = payments
      .filter((p) => p.kind === "refund" && p.refund_of_payment_id === latest.id && isConfirmed(p))
      .reduce((sum, p) => sum + toUnits(p.amount), 0n);
    const months = monthsBetween(latest.coverage_start!, latest.coverage_end!, tz);
    const net = toUnits(latest.amount) - refunds;
    return {
      amount: fromUnits(roundUnits(divideUnits(net, months))),
      currency: latest.currency,
      basis: "payment_coverage",
      explanation:
        `最近一笔已确认付款 ${fromUnits(net)} ${latest.currency ?? ""} 覆盖 ${months} 个月`.trim(),
    };
  }
  const months = cycleMonths(sub.billing_cycle as BillingCycle, sub.billing_cycle_months);
  if (sub.current_price_amount && months) {
    return {
      amount: fromUnits(roundUnits(divideUnits(toUnits(sub.current_price_amount), months))),
      currency: sub.current_price_currency,
      basis: "current_price",
      explanation:
        `当前价格 ${sub.current_price_amount} ${sub.current_price_currency ?? ""} / ${months} 个月`.replace(
          "  ",
          " ",
        ),
    };
  }
  if (sub.billing_cycle === "one_time" && sub.current_price_amount) {
    return {
      amount: null,
      currency: sub.current_price_currency,
      basis: "one_time",
      explanation: "一次性付费，不做月均折算",
    };
  }
  if (sub.source_type === "bundle_pass" && sub.parent_subscription_id && payments.length === 0) {
    return {
      amount: "0.00",
      currency: null,
      basis: "included_in_parent",
      explanation: "由权益包获得，额外支付为 0；成本计在父订阅上，不重复统计",
    };
  }
  if (sub.legacy_monthly_fee) {
    return {
      amount: null,
      currency: sub.legacy_currency,
      basis: "legacy",
      explanation: `原台账月费用：${sub.legacy_monthly_fee}${sub.legacy_currency ? ` ${sub.legacy_currency}` : ""}（原值，未参与汇总）`,
    };
  }
  return {
    amount: null,
    currency: null,
    basis: "unknown",
    explanation: "缺少付款覆盖期或价格与计费周期，无法折算",
  };
}

// ---------- 费用摘要 ----------

export interface SpendingQuery {
  from?: string;
  to?: string;
  forecast_days?: number;
  display_currency?: string | null;
}

interface CurrencyTotal {
  currency: string;
  amount: string;
}

function totals(map: Map<string, bigint>): CurrencyTotal[] {
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, units]) => ({ currency, amount: fromUnits(units) }));
}

function add(map: Map<string, bigint>, currency: string | null, units: bigint) {
  const key = currency ?? UNKNOWN_CURRENCY;
  map.set(key, (map.get(key) ?? 0n) + units);
}

function latestRate(ctx: Ctx, from: string, to: string) {
  const direct = ctx.db
    .select()
    .from(t.exchangeRates)
    .where(and(eq(t.exchangeRates.base_currency, from), eq(t.exchangeRates.quote_currency, to)))
    .orderBy(desc(t.exchangeRates.as_of))
    .get();
  if (direct) return { rate: toUnits(direct.rate), inverse: false, record: direct };
  const inverse = ctx.db
    .select()
    .from(t.exchangeRates)
    .where(and(eq(t.exchangeRates.base_currency, to), eq(t.exchangeRates.quote_currency, from)))
    .orderBy(desc(t.exchangeRates.as_of))
    .get();
  if (inverse) return { rate: toUnits(inverse.rate), inverse: true, record: inverse };
  return null;
}

// 换算只用于展示：原币金额保留，汇率、日期和来源一并返回（RULE-008、AC-014）
function convert(ctx: Ctx, list: CurrencyTotal[], target: string | null) {
  if (!target) return null;
  let sum = 0n;
  const used: unknown[] = [];
  const missing: string[] = [];
  for (const item of list) {
    if (item.currency === target) {
      sum += toUnits(item.amount);
      continue;
    }
    if (item.currency === UNKNOWN_CURRENCY) {
      missing.push(item.currency);
      continue;
    }
    const rate = latestRate(ctx, item.currency, target);
    if (!rate) {
      missing.push(item.currency);
      continue;
    }
    const units = toUnits(item.amount);
    const converted = rate.inverse
      ? (units * 1_000_000n) / rate.rate
      : (units * rate.rate) / 1_000_000n;
    sum += converted;
    used.push({
      from: item.currency,
      to: target,
      rate: rate.record.rate,
      inverse: rate.inverse,
      as_of: rate.record.as_of,
      source: rate.record.source,
    });
  }
  return {
    currency: target,
    amount: missing.length === 0 ? fromUnits(roundUnits(sum)) : null,
    partial_amount: missing.length > 0 ? fromUnits(roundUnits(sum)) : null,
    missing_rates: missing,
    rates_used: used,
    note:
      missing.length > 0
        ? `缺少 ${missing.join("、")} 的汇率，无法给出完整换算合计；partial_amount 只包含已有汇率的部分`
        : "换算仅用于展示，原币金额和付款记录不变",
  };
}

function inRange(value: string, tz: string, from?: string, to?: string) {
  const day = flexToPlainDate(value, tz);
  if (from && Temporal.PlainDate.compare(day, flexToPlainDate(from, tz)) < 0) return false;
  if (to && Temporal.PlainDate.compare(day, flexToPlainDate(to, tz)) > 0) return false;
  return true;
}

export function getSpendingSummary(ctx: Ctx, query: SpendingQuery = {}) {
  for (const field of ["from", "to"] as const) {
    const v = query[field];
    if (v !== undefined && !flexDateSchema.safeParse(v).success) {
      throw validationError([{ field, message: "日期格式应为 YYYY-MM-DD" }]);
    }
  }
  const settings = ctx.settings();
  const tz = settings.time_zone;
  const displayCurrency =
    query.display_currency === undefined ? settings.display_currency : query.display_currency;
  if (displayCurrency && !currencySchema.safeParse(displayCurrency).success) {
    throw validationError([{ field: "display_currency", message: "币种应为三位代码" }]);
  }
  const subs = ctx.db
    .select({ sub: t.subscriptions, service_name: t.services.name })
    .from(t.subscriptions)
    .innerJoin(t.services, eq(t.subscriptions.service_id, t.services.id))
    .all();
  const subById = new Map(subs.map((s) => [s.sub.id, s]));
  const payments = ctx.db.select().from(t.payments).all();
  const paymentsBySub = new Map<string, Payment[]>();
  for (const p of payments)
    paymentsBySub.set(p.subscription_id, [...(paymentsBySub.get(p.subscription_id) ?? []), p]);

  // 1. 实际支出：已确认付款按发生日期计入，减去退款（RULE-007）
  const actual = new Map<string, bigint>();
  const byMonth = new Map<string, Map<string, bigint>>();
  const undated: unknown[] = [];
  const pending: unknown[] = [];
  for (const p of payments) {
    const owner = subById.get(p.subscription_id);
    const label = owner ? (owner.sub.display_name ?? owner.service_name) : p.subscription_id;
    if (!isConfirmed(p)) {
      pending.push({
        payment_id: p.id,
        subscription_id: p.subscription_id,
        title: label,
        amount: p.amount,
        currency: p.currency,
        kind: p.kind,
      });
      continue;
    }
    if (!p.paid_at) {
      undated.push({
        payment_id: p.id,
        subscription_id: p.subscription_id,
        title: label,
        amount: p.amount,
        currency: p.currency,
        kind: p.kind,
      });
      continue;
    }
    if (!inRange(p.paid_at, tz, query.from, query.to)) continue;
    const units = signedUnits(p);
    add(actual, p.currency, units);
    const month = flexToPlainDate(p.paid_at, tz).toPlainYearMonth().toString();
    const monthMap = byMonth.get(month) ?? new Map<string, bigint>();
    add(monthMap, p.currency, units);
    byMonth.set(month, monthMap);
  }
  const actualTotals = totals(actual);

  // 2. 月均折算：仍在使用中的订阅
  const monthly = new Map<string, bigint>();
  const monthlyItems: unknown[] = [];
  const monthlyUnknown: unknown[] = [];
  for (const { sub, service_name } of subs) {
    if (sub.archived_at || sub.usage_status === "expired" || sub.usage_status === "revoked")
      continue;
    const eq_ = monthlyEquivalent(ctx, sub, paymentsBySub.get(sub.id) ?? []);
    const item = { subscription_id: sub.id, title: sub.display_name ?? service_name, ...eq_ };
    if (eq_.amount !== null && eq_.basis !== "included_in_parent") {
      add(monthly, eq_.currency, toUnits(eq_.amount));
      monthlyItems.push(item);
    } else if (eq_.basis === "included_in_parent") {
      monthlyItems.push(item);
    } else {
      monthlyUnknown.push(item);
    }
  }
  const monthlyTotals = totals(monthly);

  // 3. 预计自动续费：只算开启了自动续费、已知扣费日的订阅；价格或状态未知列为待确认
  const now = ctx.now();
  const horizon = now.add({ hours: 24 * (query.forecast_days ?? 365) });
  const forecast = new Map<string, bigint>();
  const forecastItems: unknown[] = [];
  const forecastPending: unknown[] = [];
  for (const { sub, service_name } of subs) {
    if (sub.archived_at || sub.usage_status === "expired" || sub.usage_status === "revoked")
      continue;
    const title = sub.display_name ?? service_name;
    if (sub.auto_renew === "on") {
      if (!sub.next_charge_at) {
        forecastPending.push({
          subscription_id: sub.id,
          title,
          reason: "自动续费开启，但下一次扣费日期未知",
        });
        continue;
      }
      const at = flexToInstant(sub.next_charge_at, tz);
      if (Temporal.Instant.compare(at, now) < 0 || Temporal.Instant.compare(at, horizon) > 0)
        continue;
      const amount = sub.renewal_price_amount ?? sub.current_price_amount;
      const currency = sub.renewal_price_amount
        ? sub.renewal_price_currency
        : sub.current_price_currency;
      if (!amount) {
        forecastPending.push({
          subscription_id: sub.id,
          title,
          next_charge_at: sub.next_charge_at,
          reason: "自动续费开启，但续费价格未知",
        });
        continue;
      }
      add(forecast, currency, toUnits(amount));
      forecastItems.push({
        subscription_id: sub.id,
        title,
        next_charge_at: sub.next_charge_at,
        amount,
        currency,
        basis: sub.renewal_price_amount ? "renewal_price" : "current_price",
      });
    } else if (sub.auto_renew === "unknown" && sub.next_charge_at) {
      forecastPending.push({
        subscription_id: sub.id,
        title,
        next_charge_at: sub.next_charge_at,
        reason: "续费状态未知，日期已知",
      });
    }
  }
  const forecastTotals = totals(forecast);

  return {
    range: { from: query.from ?? null, to: query.to ?? null, time_zone: tz },
    actual: {
      description: "已确认付款按付款日期计入，退款抵减；待核对和没有日期的付款不计入",
      totals: actualTotals,
      by_month: [...byMonth.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([month, m]) => ({ month, totals: totals(m) })),
      converted: convert(ctx, actualTotals, displayCurrency),
      undated_payments: undated,
      pending_payments: pending,
    },
    monthly_equivalent: {
      description: "按付款覆盖期或当前价格折算的比较指标，不是付款；由权益包获得的子服务不重复计入",
      totals: monthlyTotals,
      converted: convert(ctx, monthlyTotals, displayCurrency),
      items: monthlyItems,
      unknown: monthlyUnknown,
    },
    forecast: {
      description: "预计自动续费扣费；到期后也不会自动变成已付款，需要另行确认付款",
      horizon_days: query.forecast_days ?? 365,
      totals: forecastTotals,
      converted: convert(ctx, forecastTotals, displayCurrency),
      items: forecastItems,
      pending: forecastPending,
    },
  };
}
