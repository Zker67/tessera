import { categoryKey, type CategoryKey } from "@/lib/category";
import {
  approxText,
  compactMoney,
  daysUntil,
  plainAmount,
  shortDate,
  todayIso,
} from "@/lib/format";
import { label } from "@/lib/labels";
import { promoText } from "@/lib/promo";
import type { BalanceView, SubscriptionView } from "@/lib/types";

// 票根的显示模型：从服务端的订阅视图推出票根上显示什么（.ui/components.md「票根」）。
// 只做展示层的整理（语气、印章、排序、格式），不推导可用性、金额或日期。

export type TicketTone = "normal" | "urgent" | "trial" | "muted";

export type TicketStub =
  | { kind: "days"; days: number; event: string }
  | { kind: "unknown" }
  | { kind: "ended"; date: string | null };

export type RenewState = "on" | "off" | "unknown" | "none";

export interface TicketModel {
  id: string;
  /** 票面大字：服务名 */
  name: string;
  /** 票面小字：套餐或显示名 */
  plan: string | null;
  /** 首字母方块里的字 */
  initial: string;
  cat: CategoryKey;
  categoryName: string | null;
  tone: TicketTone;
  stamp: { kind: "review" | "ended"; text: string } | null;
  stub: TicketStub;
  /** 下一个事件的胶囊：事件简称 + 短日期 */
  event: { label: string; date: string } | null;
  /** 原币价格和周期，例如 $20/月；未知时写「价格未知」 */
  price: string;
  /** 按展示币种换算的价格，例如「≈ CN¥145」；原币就是展示币种、缺汇率或没有价格时为 null */
  approx: string | null;
  /** 现价低于原价时的原价（划线显示），例如「$37/月」 */
  regular: string | null;
  /** 优惠期内的标记，例如「免费至 09-17」「优惠至 09-17」 */
  promo: string | null;
  /** 服务的预设图标与品牌色 */
  iconKey: string | null;
  brandColor: string | null;
  renew: RenewState;
  pass: boolean;
  creditBased: boolean;
}

const ENDED = new Set(["expired", "revoked"]);
const PENDING = new Set(["trial", "pending_activation", "pending_claim"]);

/** 票根上的事件简称：扣费 / 到期 / 截止 / 失效。 */
export function eventShort(eventType: string): string {
  switch (eventType) {
    case "charge":
      return "扣费";
    case "expiry":
      return "到期";
    case "credit_expiry":
      return "失效";
    case "claim_deadline":
    case "activation_deadline":
    case "cancel_deadline":
      return "截止";
    case "promo_end":
      return "优惠";
    default:
      return "事件";
  }
}

export function ticketTone(sub: SubscriptionView, days: number | null): TicketTone {
  if (ENDED.has(sub.usage_status)) return "muted";
  if (PENDING.has(sub.usage_status)) return "trial";
  if (days !== null && days <= 3) return "urgent";
  return "normal";
}

function cycleSuffix(sub: SubscriptionView): string {
  switch (sub.billing_cycle) {
    case "monthly":
      return "/月";
    case "yearly":
      return "/年";
    case "custom":
      return sub.billing_cycle_months ? `/${sub.billing_cycle_months} 个月` : "";
    case "one_time":
      return " 一次性";
    default:
      return "";
  }
}

function priceText(sub: SubscriptionView): string {
  if (sub.current_price_amount === null) {
    return sub.source_type === "gift" ? "赠送" : "价格未知";
  }
  return compactMoney(sub.current_price_amount, sub.current_price_currency) + cycleSuffix(sub);
}

function renewState(value: string): RenewState {
  if (value === "on" || value === "off" || value === "unknown") return value;
  return "none";
}

export function toTicket(sub: SubscriptionView, today = todayIso()): TicketModel {
  const ev = sub.next_event;
  const days = ev ? daysUntil(ev.at, today) : null;
  const ended = ENDED.has(sub.usage_status);
  const name = sub.service.name || sub.title;
  const plan = sub.plan_name ?? sub.display_name ?? null;
  const promo = ended ? null : promoText(sub.price_breakdown, cycleSuffix(sub), today);

  let stub: TicketStub;
  if (ev && days !== null)
    stub = { kind: "days", days: Math.max(days, 0), event: eventShort(ev.event_type) };
  else if (ended) stub = { kind: "ended", date: shortDate(sub.end_at, today) };
  else stub = { kind: "unknown" };

  let stamp: TicketModel["stamp"] = null;
  if (ended) stamp = { kind: "ended", text: label("usage_status", sub.usage_status) };
  else if (sub.availability === "needs_review") stamp = { kind: "review", text: "需核对" };

  return {
    id: sub.id,
    name,
    plan: plan && plan !== name ? plan : null,
    initial: Array.from(name.trim())[0]?.toUpperCase() ?? "?",
    cat: categoryKey(sub.service.category_name),
    categoryName: sub.service.category_name,
    tone: ticketTone(sub, days),
    stamp,
    stub,
    event: ev
      ? { label: eventShort(ev.event_type), date: shortDate(ev.at, today) ?? "日期未知" }
      : null,
    price: priceText(sub),
    regular: promo?.regular ?? null,
    promo: promo?.until ?? null,
    approx:
      sub.current_price_amount === null
        ? null
        : approxText(sub.converted_price?.price, sub.current_price_currency),
    iconKey: sub.service.icon_key ?? null,
    brandColor: sub.service.brand_color ?? null,
    renew: renewState(sub.auto_renew),
    pass: sub.source_type === "bundle_pass",
    creditBased: sub.credit_based === "yes",
  };
}

/**
 * 票根列表的顺序：按下一个事件的剩余天数排，没有日期的其次，已结束的再次，已归档的最后；
 * 同一档里按事件时间、再按标题。
 */
export function sortTickets(subs: SubscriptionView[], today = todayIso()): SubscriptionView[] {
  const rank = (s: SubscriptionView) =>
    s.archived_at ? 3 : ENDED.has(s.usage_status) ? 2 : s.next_event ? 0 : 1;
  const days = (s: SubscriptionView) =>
    s.next_event ? (daysUntil(s.next_event.at, today) ?? 1e9) : 1e9;
  return [...subs].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      days(a) - days(b) ||
      (a.next_event?.at ?? "").localeCompare(b.next_event?.at ?? "") ||
      a.title.localeCompare(b.title, "zh-CN"),
  );
}

// ---------- 余额条（积分制订阅） ----------

export type TicketMeter =
  | {
      kind: "level";
      value: string;
      unit: string | null;
      /** 余额 ÷ 每期发放量，0–1；不知道发放量时为 null，只显示数字 */
      ratio: number | null;
      /** 余额超过发放量（滚存等），余额条变绿并标出 */
      over: boolean;
      stale: boolean;
    }
  | { kind: "unknown"; unit: string | null; stale: boolean }
  | { kind: "unlimited" };

/**
 * 票面上的余额（.ui/components.md「余额表达」）：优先取有余额和每期发放量的权益；
 * 余额未知写「未知」，不显示 0；明确不限量写「不限量」。没有可显示的权益时为 null。
 */
export function ticketMeter(balances: BalanceView[]): TicketMeter | null {
  const measurable = balances.filter((b) => b.entitlement.kind !== "feature");
  const known = measurable.filter((b) => b.latest?.value != null);
  const level = known.find((b) => (b.entitlement.grant_amount ?? 0) > 0) ?? known.at(0);
  const value = level?.latest?.value;
  if (level && value != null) {
    const grant = level.entitlement.grant_amount;
    const ratio = grant && grant > 0 ? value / grant : null;
    return {
      kind: "level",
      value: plainAmount(String(value)),
      unit: level.entitlement.unit,
      ratio: ratio === null ? null : Math.max(0, Math.min(ratio, 1)),
      over: ratio !== null && ratio > 1,
      stale: level.stale,
    };
  }
  const unknown = measurable.find((b) => b.entitlement.kind !== "unlimited");
  if (unknown) return { kind: "unknown", unit: unknown.entitlement.unit, stale: unknown.stale };
  if (measurable.length > 0) return { kind: "unlimited" };
  return null;
}
