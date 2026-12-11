import { categoryKey, type CategoryKey } from "@/lib/category";
import { compactMoney, regionMoney } from "@/lib/format";
import type {
  AnalyticsBreakdown,
  AnalyticsCategory,
  AnalyticsMonth,
  MoneySummary,
  SpendingAnalytics,
} from "@/lib/types";
import { monthLabel } from "./spending-queries";

// 24 个月统计的纯数据整理（有单元测试）：柱高与分段、环形图弧段与过渡、分类颜色、首次滚动位置。
// 金额都来自服务端；这里只把同一口径下的数字换成几何比例，不跨币种相加。

export const UNKNOWN_CURRENCY = "(未知币种)";

/**
 * 图表口径：有展示币种时用服务端的换算额；没有时只画一个原币种（不同币种不相加）。
 */
export type Basis =
  | { mode: "converted"; currency: string }
  | { mode: "original"; currency: string };

/** 24 个月里出现过的原币种：出现的月份多的在前，同数按代码；币种未知的放最后。 */
export function originalCurrencies(months: AnalyticsMonth[]): string[] {
  const seen = new Map<string, number>();
  for (const m of months) {
    for (const t of m.total.totals) seen.set(t.currency, (seen.get(t.currency) ?? 0) + 1);
  }
  return [...seen.entries()]
    .sort((a, b) => {
      const ua = a[0] === UNKNOWN_CURRENCY;
      const ub = b[0] === UNKNOWN_CURRENCY;
      if (ua !== ub) return ua ? 1 : -1;
      return b[1] - a[1] || a[0].localeCompare(b[0]);
    })
    .map(([c]) => c);
}

/** 选口径：picked 是没有展示币种时用户在图表上选的原币种。 */
export function chartBasis(
  data: Pick<SpendingAnalytics, "display_currency" | "months">,
  picked?: string,
): Basis | null {
  if (data.display_currency) return { mode: "converted", currency: data.display_currency };
  const list = originalCurrencies(data.months);
  const currency = picked && list.includes(picked) ? picked : list[0];
  return currency ? { mode: "original", currency } : null;
}

export interface Amount {
  /** 只用于几何比例 */
  value: number;
  /** 服务端给的十进制字符串，显示用 */
  amount: string;
  /** 缺汇率：只含已换算部分 */
  partial: boolean;
}

/** 一组合计在当前口径下的金额；这个口径下没有时为 null。 */
export function amountOf(s: MoneySummary, basis: Basis): Amount | null {
  if (basis.mode === "converted") {
    const c = s.converted;
    if (!c) return null;
    const amount = c.amount ?? c.partial_amount;
    if (amount === null) return null;
    return { value: Number(amount), amount, partial: c.amount === null };
  }
  const t = s.totals.find((x) => x.currency === basis.currency);
  return t ? { value: Number(t.amount), amount: t.amount, partial: false } : null;
}

/** 当前口径下的金额文字：换算额写 CN¥145.03，原币写 $20。 */
export function basisMoney(a: Amount, basis: Basis): string {
  return basis.mode === "converted"
    ? regionMoney(a.amount, basis.currency)
    : compactMoney(a.amount, basis.currency === UNKNOWN_CURRENCY ? null : basis.currency);
}

/** 缺汇率的币种（显示用）。 */
export function missingRates(s: MoneySummary): string[] {
  return (s.converted?.missing_rates ?? []).map((r) =>
    r === UNKNOWN_CURRENCY ? "币种未知的金额" : r,
  );
}

export interface Bar {
  month: string;
  current: boolean;
  future: boolean;
  paid: Amount | null;
  /** 预计自动扣费 */
  projected: Amount | null;
  /** 手动续费的计划支出 */
  planned: Amount | null;
  total: Amount | null;
  /** 这个口径下没有花费：画虚线底，不当成 0 柱 */
  empty: boolean;
  /** 柱高占最高柱的比例 0..1 */
  height: number;
  /** 柱子里已付部分的比例 0..1 */
  paidShare: number;
  /** 柱子里计划支出的比例 0..1（其余是预计扣费） */
  plannedShare: number;
}

/** 24 根柱子：柱高 = 整月合计（已付 + 预计扣费 + 计划支出），按最高的一根归一。 */
export function monthBars(months: AnalyticsMonth[], basis: Basis): Bar[] {
  const rows = months.map((m) => {
    const paid = amountOf(m.paid, basis);
    const projected = amountOf(m.projected, basis);
    const planned = amountOf(m.planned, basis);
    const total = amountOf(m.total, basis);
    const p = Math.max(paid?.value ?? 0, 0);
    const f = Math.max(projected?.value ?? 0, 0);
    const pl = Math.max(planned?.value ?? 0, 0);
    const sum = p + f + pl;
    const value = Math.max(total?.value ?? 0, 0);
    return {
      month: m.month,
      current: m.is_current,
      future: m.is_future,
      paid,
      projected,
      planned,
      total,
      value,
      empty: value <= 0,
      paidShare: sum > 0 ? p / sum : m.is_future ? 0 : 1,
      plannedShare: sum > 0 ? pl / sum : 0,
    };
  });
  const max = Math.max(0, ...rows.map((r) => r.value));
  return rows.map(({ value, ...r }) => ({ ...r, height: max > 0 ? value / max : 0 }));
}

export interface Range {
  /** 选中的月份；null 是默认的「未来一年」 */
  month: string | null;
  label: string;
  breakdown: AnalyticsBreakdown;
}

/** 下方面板的范围：地址里的月份在 24 个月内时用那个月，否则是未来一年。 */
export function rangeOf(data: SpendingAnalytics, month: string | undefined): Range {
  const m = month ? data.months.find((x) => x.month === month) : undefined;
  if (m) return { month: m.month, label: monthLabel(m.month), breakdown: m };
  return { month: null, label: "未来一年", breakdown: data.next_year };
}

/** 首次打开时的横向位置：目标列停在容器左侧约 22% 处，不超出两端。 */
export function initialScrollLeft(colLeft: number, viewport: number, content: number): number {
  const max = Math.max(content - viewport, 0);
  return Math.round(Math.min(Math.max(colLeft - viewport * 0.22, 0), max));
}

// ---------- 分类颜色 ----------

// 没有指定配色的分类按名称散列到这几套（不含「其他」，避免和未分类撞色）；同名永远同色，切月不跳变
const HASHED: CategoryKey[] = ["ai", "dev", "design", "storage", "media", "net", "eff"];

/** 分类名 → 配色：认识的名称用对应配色，未分类用「其他」，其余按名称确定性散列。 */
export function categoryColor(name: string | null | undefined): CategoryKey {
  if (!name || name === "未分类") return "other";
  const known = categoryKey(name);
  if (known !== "other" || name.replace(/\s+/g, "") === "其他") return known;
  let h = 2166136261; // FNV-1a
  for (const ch of name) {
    h ^= ch.codePointAt(0) ?? 0;
    h = Math.imul(h, 16777619);
  }
  return HASHED[(h >>> 0) % HASHED.length] ?? "other";
}

// ---------- 环形图 ----------

export interface Slice {
  key: string;
  category: AnalyticsCategory;
  color: CategoryKey;
  amount: Amount | null;
}

/** 分类在当前口径下的金额（换算额或单一原币）。 */
export function categorySlices(cats: AnalyticsCategory[], basis: Basis): Slice[] {
  return cats.map((c) => {
    let amount: Amount | null = null;
    if (basis.mode === "converted") {
      const v = c.converted;
      if (v?.amount != null)
        amount = { value: Number(v.amount), amount: v.amount, partial: v.missing };
    } else {
      const t = c.totals.find((x) => x.currency === basis.currency);
      if (t) amount = { value: Number(t.amount), amount: t.amount, partial: false };
    }
    return {
      key: c.category_id ?? "\u0000none",
      category: c,
      color: categoryColor(c.name),
      amount,
    };
  });
}

/** 一段弧：起点和长度都是整圈的比例。 */
export interface Arc {
  key: string;
  color: CategoryKey;
  start: number;
  size: number;
}

/** 金额为正的分类按顺序首尾相接排成一圈。 */
export function arcsOf(slices: Slice[]): Arc[] {
  const positive = slices.filter((s) => (s.amount?.value ?? 0) > 0);
  const sum = positive.reduce((n, s) => n + (s.amount?.value ?? 0), 0);
  if (sum <= 0) return [];
  let start = 0;
  return positive.map((s) => {
    const size = (s.amount?.value ?? 0) / sum;
    const arc = { key: s.key, color: s.color, start, size };
    start += size;
    return arc;
  });
}

/**
 * 两组弧之间的中间态（t = 0..1）。新出现的分类从目标位置长出来，消失的分类在原位收起；
 * 中途切换时传入当前画面上的弧作为起点，从当前态接着过渡。
 */
export function tweenArcs(from: Arc[], to: Arc[], t: number): Arc[] {
  const lerp = (a: number, b: number) => a + (b - a) * t;
  const before = new Map(from.map((a) => [a.key, a]));
  const after = new Set(to.map((a) => a.key));
  const out: Arc[] = to.map((b) => {
    const a = before.get(b.key) ?? { ...b, size: 0 };
    return {
      key: b.key,
      color: b.color,
      start: lerp(a.start, b.start),
      size: lerp(a.size, b.size),
    };
  });
  for (const a of from) {
    if (!after.has(a.key)) out.push({ ...a, size: lerp(a.size, 0) });
  }
  return out.filter((a) => a.size > 0.0005);
}
