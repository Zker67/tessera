import type { BillingCycle, CycleAnchor } from "./enums.ts";

export function cycleMonths(cycle: BillingCycle, customMonths: number | null): number | null {
  if (cycle === "monthly") return 1;
  if (cycle === "yearly") return 12;
  if (cycle === "custom") return customMonths && customMonths > 0 ? customMonths : null;
  return null;
}

// 按日历月推算，不用固定天数（RULE-019、AC-009）。
// same_day：保持基准日，短月取月末；month_end：始终对齐月末。
export function addCalendarMonths(
  base: Temporal.PlainDate,
  months: number,
  anchor: CycleAnchor,
): Temporal.PlainDate {
  const target = base.toPlainYearMonth().add({ months });
  const day = anchor === "month_end" ? target.daysInMonth : Math.min(base.day, target.daysInMonth);
  return target.toPlainDate({ day });
}

export function nextCycleDates(
  base: Temporal.PlainDate,
  stepMonths: number,
  anchor: CycleAnchor,
  count: number,
): Temporal.PlainDate[] {
  const result: Temporal.PlainDate[] = [];
  for (let i = 1; i <= count; i++) result.push(addCalendarMonths(base, stepMonths * i, anchor));
  return result;
}
