// 账单日历的日期排版（纯函数，见 calendar-dates.test.ts）。
// 只负责把一个自然月排成「周一到周日」的 6 × 7 格子、切月、写标题；订阅的扣费日期全部来自服务端，这里不推算扣费。
// 日期都是 YYYY-MM-DD 字符串，按 UTC 计算，避免本机时区把日期挪一天。

/** 周一起始的表头。 */
export const WEEKDAYS = ["一", "二", "三", "四", "五", "六", "日"] as const;

const WEEKDAY_NAMES = ["星期一", "星期二", "星期三", "星期四", "星期五", "星期六", "星期日"];

/** 月历固定 6 行：切月时高度不跳。 */
export const GRID_WEEKS = 6;

const pad = (n: number) => String(n).padStart(2, "0");

function utc(year: number, monthIndex: number, day: number): Date {
  return new Date(Date.UTC(year, monthIndex, day));
}

function iso(d: Date): string {
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

function monthParts(month: string): [number, number] {
  const [y, m] = month.split("-").map(Number);
  return [y ?? 1970, (m ?? 1) - 1];
}

/** YYYY-MM 是否合法（月份 01–12）。 */
export function isMonth(value: string | null | undefined): value is string {
  return typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

/** YYYY-MM-DD 是否是真实存在的日期（2027-02-29 不算）。 */
export function isDay(value: string | null | undefined): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  return iso(utc(y ?? 0, (m ?? 0) - 1, d ?? 0)) === value;
}

/** 日期所在的月份 YYYY-MM。 */
export function monthOf(date: string): string {
  return date.slice(0, 7);
}

/** 往前 / 往后切 delta 个月。 */
export function shiftMonth(month: string, delta: number): string {
  const [y, m] = monthParts(month);
  return iso(utc(y, m + delta, 1)).slice(0, 7);
}

/** 这个月有几天。 */
export function daysInMonth(month: string): number {
  const [y, m] = monthParts(month);
  return utc(y, m + 1, 0).getUTCDate();
}

/** 星期几：0 = 周一 … 6 = 周日。 */
export function weekdayIndex(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return (utc(y ?? 1970, (m ?? 1) - 1, d ?? 1).getUTCDay() + 6) % 7;
}

export interface GridCell {
  /** YYYY-MM-DD */
  date: string;
  /** 几号 */
  day: number;
  /** 是否属于当前月（前后补位的是上月末、下月初） */
  inMonth: boolean;
}

/** 月历格子：6 行 × 7 列，周一起始，前后用上月末、下月初补齐。 */
export function monthGrid(month: string): GridCell[][] {
  const [y, m] = monthParts(month);
  const first = iso(utc(y, m, 1));
  const lead = weekdayIndex(first);
  const weeks: GridCell[][] = [];
  for (let w = 0; w < GRID_WEEKS; w++) {
    const row: GridCell[] = [];
    for (let i = 0; i < 7; i++) {
      const d = utc(y, m, 1 - lead + w * 7 + i);
      row.push({ date: iso(d), day: d.getUTCDate(), inMonth: d.getUTCMonth() === m });
    }
    weeks.push(row);
  }
  return weeks;
}

/** 「2026 年 12 月」 */
export function monthTitle(month: string): string {
  const [y, m] = monthParts(month);
  return `${y} 年 ${m + 1} 月`;
}

/** 「12 月 5 日 星期六」 */
export function dayTitle(date: string): string {
  const [, m, d] = date.split("-").map(Number);
  return `${m} 月 ${d} 日 ${WEEKDAY_NAMES[weekdayIndex(date)]}`;
}

/**
 * 选中的日期：地址里有且属于这个月就用它；否则这个月包含今天就选今天；
 * 再否则选这个月第一个有账单的日子；都没有时选 1 号。
 */
export function resolveDay(
  month: string,
  day: string | undefined,
  today: string,
  billDays: readonly string[] = [],
): string {
  if (day && isDay(day) && monthOf(day) === month) return day;
  if (monthOf(today) === month) return today;
  const first = billDays.find((d) => monthOf(d) === month);
  return first ?? `${month}-01`;
}

/**
 * 手机上左右滑动切月：水平位移超过阈值、且明显大于竖直位移才算（竖着滑是滚动页面）。
 * 往左滑（dx < 0）看下个月，返回 1；往右滑返回 -1；不算滑动返回 0。
 */
export function swipeStep(dx: number, dy: number, threshold = 56): -1 | 0 | 1 {
  if (Math.abs(dx) < threshold || Math.abs(dx) < Math.abs(dy) * 1.5) return 0;
  return dx < 0 ? 1 : -1;
}
