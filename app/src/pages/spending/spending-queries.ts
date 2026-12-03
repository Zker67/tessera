import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { todayIso } from "@/lib/format";
import { keys } from "@/lib/queries";
import type { Converted, CurrencyTotal, SpendingSummary } from "@/lib/types";

// 花费的几个固定口径（Subnook SP4「同名同口径」）：每个名字只对应一组服务端查询参数，近期页和花费页共用。
//   本月实付、未来 30 天预计：from = 本月 1 日，to = 本月末，forecast_days = 30（一次请求同时给出）
//   今年合计：from = 1 月 1 日，to = 12 月 31 日
//   近 6 个月实付：from = 5 个月前的 1 日，to = 本月末（actual.by_month）
//   某个月的实付：from / to = 那个月的首尾
// 日期按本机日历取；服务端按设置里的时区归月（返回的 range.time_zone）。客户端不做任何加总。

export interface Range {
  from: string;
  to: string;
}

function pad(n: number) {
  return String(n).padStart(2, "0");
}

/** YYYY-MM 加减若干个月。 */
export function addMonths(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}

/** 某个月的首尾日期。 */
export function monthRange(month: string): Range {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y ?? 1970, m ?? 1, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${pad(last)}` };
}

export function currentMonth(today = todayIso()): string {
  return today.slice(0, 7);
}

/** 近 6 个月的窗口；page = 0 是包含本月的 6 个月，1 是再往前 6 个月。 */
export function trendMonths(today = todayIso(), page = 0): string[] {
  const last = addMonths(currentMonth(today), -6 * page);
  return Array.from({ length: 6 }, (_, i) => addMonths(last, i - 5));
}

/** 「2026 年 12 月」 */
export function monthLabel(month: string): string {
  const [y, m] = month.split("-");
  return `${y} 年 ${Number(m)} 月`;
}

function spendingQuery(query: Record<string, string | number>) {
  return {
    queryKey: [...keys.spending, query] as const,
    queryFn: () => api.spending(query),
    placeholderData: keepPreviousData,
  };
}

/** 本月实付 + 未来 30 天预计。 */
export function useThisMonth() {
  const { from, to } = monthRange(currentMonth());
  return useQuery<SpendingSummary>(spendingQuery({ from, to, forecast_days: 30 }));
}

/** 今年合计。 */
export function useThisYear() {
  const year = todayIso().slice(0, 4);
  return useQuery<SpendingSummary>(spendingQuery({ from: `${year}-01-01`, to: `${year}-12-31` }));
}

/** 近 6 个月实付（按月份和币种）。 */
export function useTrend(page: number) {
  const months = trendMonths(todayIso(), page);
  const from = monthRange(months[0]!).from;
  const to = monthRange(months[5]!).to;
  const query = useQuery<SpendingSummary>(spendingQuery({ from, to }));
  return { ...query, months };
}

/** 某一个月的实付（点柱子后显示）。 */
export function useMonthActual(month: string | undefined) {
  const range = month ? monthRange(month) : null;
  return useQuery<SpendingSummary>({
    ...spendingQuery(range ? { from: range.from, to: range.to } : {}),
    enabled: Boolean(range),
  });
}

/** 换算附注只在有别的币种时才有意义：全部已经是展示币种时不显示「折合约」。 */
export function noteFor(totals: CurrencyTotal[], converted: Converted | null): Converted | null {
  if (!converted || totals.length === 0) return null;
  return totals.some((t) => t.currency !== converted.currency) ? converted : null;
}
