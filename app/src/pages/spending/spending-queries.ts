import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { todayIso } from "@/lib/format";
import { keys } from "@/lib/queries";
import type { Converted, CurrencyTotal, SpendingAnalytics, SpendingSummary } from "@/lib/types";

// 花费的几个固定口径（Subnook SP4「同名同口径」）：每个名字只对应一组服务端查询参数，近期页和花费页共用。
//   本月实付、未来 30 天预计：from = 本月 1 日，to = 本月末，forecast_days = 30（一次请求同时给出）
//   24 个月统计：months_back = 12，months_forward = 12（/api/spending/analytics，展示币种取设置）
// 日期按本机日历取；服务端按设置里的时区归月（返回的 range.time_zone）。客户端不做任何加总。

export interface Range {
  from: string;
  to: string;
}

function pad(n: number) {
  return String(n).padStart(2, "0");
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

/** 24 个月统计：过去 12 个月 + 本月 + 未来 11 个月，以及未来一年的汇总。 */
export function useSpendingAnalytics() {
  const query = { months_back: 12, months_forward: 12 };
  return useQuery<SpendingAnalytics>({
    queryKey: [...keys.spendingAnalytics, query] as const,
    queryFn: () => api.spendingAnalytics(query),
    placeholderData: keepPreviousData,
  });
}

/** 换算附注只在有别的币种时才有意义：全部已经是展示币种时不显示「折合约」。 */
export function noteFor(totals: CurrencyTotal[], converted: Converted | null): Converted | null {
  if (!converted || totals.length === 0) return null;
  return totals.some((t) => t.currency !== converted.currency) ? converted : null;
}
