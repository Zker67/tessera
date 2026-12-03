// 计费周期「每 N 月 / 年」与服务端字段的换算（Subnook SF2，按日历月计，不支持天和周）。
//   每 1 月 ↔ monthly；每 1 年 ↔ yearly；其他 ↔ custom + billing_cycle_months（每 N 年 = 12N 个月）。
//   另有一次性、不适用、未知三种。

export type CycleMode = "recurring" | "one_time" | "not_applicable" | "unknown";
export type CycleUnit = "month" | "year";

export interface CycleState {
  mode: CycleMode;
  /** 每几个单位；文本，允许用户临时清空 */
  count: string;
  unit: CycleUnit;
}

export function cycleFromRecord(
  cycle: string | null | undefined,
  months: number | string | null | undefined,
): CycleState {
  const m = months === null || months === undefined || months === "" ? null : Number(months);
  switch (cycle) {
    case "monthly":
      return { mode: "recurring", count: "1", unit: "month" };
    case "yearly":
      return { mode: "recurring", count: "1", unit: "year" };
    case "custom":
      if (m && m % 12 === 0) return { mode: "recurring", count: String(m / 12), unit: "year" };
      return { mode: "recurring", count: m ? String(m) : "", unit: "month" };
    case "one_time":
    case "not_applicable":
      return { mode: cycle, count: "1", unit: "month" };
    default:
      return { mode: "unknown", count: "1", unit: "month" };
  }
}

export type CycleFields =
  | { ok: true; billing_cycle: string; billing_cycle_months: number | null }
  | { ok: false; error: string };

export function cycleToRecord(state: CycleState): CycleFields {
  if (state.mode !== "recurring") {
    return { ok: true, billing_cycle: state.mode, billing_cycle_months: null };
  }
  if (!/^\d{1,3}$/.test(state.count.trim()) || Number(state.count) < 1) {
    return { ok: false, error: "周期写 1 到 999 之间的整数" };
  }
  const n = Number(state.count);
  if (n === 1) {
    return {
      ok: true,
      billing_cycle: state.unit === "month" ? "monthly" : "yearly",
      billing_cycle_months: null,
    };
  }
  return {
    ok: true,
    billing_cycle: "custom",
    billing_cycle_months: state.unit === "year" ? n * 12 : n,
  };
}

/** 周期的简短写法：每月、每年、每 3 个月、每 2 年、一次性、不适用、周期未知。 */
export function cycleLabel(cycle: string | null | undefined, months?: number | null): string {
  const s = cycleFromRecord(cycle, months);
  if (s.mode === "one_time") return "一次性";
  if (s.mode === "not_applicable") return "不适用";
  if (s.mode === "unknown") return "周期未知";
  if (s.count === "") return "自定义周期";
  if (s.count === "1") return s.unit === "month" ? "每月" : "每年";
  return s.unit === "month" ? `每 ${s.count} 个月` : `每 ${s.count} 年`;
}

/** 价格后面的周期后缀：/月、/年、/3 个月；一次性等没有后缀。 */
export function cycleSuffix(cycle: string | null | undefined, months?: number | null): string {
  const s = cycleFromRecord(cycle, months);
  if (s.mode !== "recurring" || s.count === "") return "";
  if (s.count === "1") return s.unit === "month" ? "/月" : "/年";
  return s.unit === "month" ? `/${s.count} 个月` : `/${s.count} 年`;
}
