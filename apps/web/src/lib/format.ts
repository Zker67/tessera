// 显示格式。原则：未知值显示“未知 / 待补充”，不要把空值显示成 0

export const UNKNOWN = "未知";

export function datePrecisionNote(value: string | null | undefined): string | null {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  if (/[zZ]|[+-]\d{2}:\d{2}$/.test(value)) return null;
  return "时区未知";
}

// 灵活精度日期：只有日期的原样显示；带时区的换算成本地时间
export function formatFlexDate(value: string | null | undefined): string {
  if (!value) return "未记录";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value)) return value.replace("T", " ");
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return formatInstant(value);
}

export function formatInstant(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function relativeDays(days: number): string {
  if (days <= 0) return "今天";
  if (days === 1) return "明天";
  return `${days} 天后`;
}

export function formatMoney(
  amount: string | null | undefined,
  currency: string | null | undefined,
): string {
  if (amount === null || amount === undefined) return UNKNOWN;
  const cur = currency && currency !== "(未知币种)" ? currency : null;
  const n = Number(amount);
  const shown = Number.isFinite(n)
    ? n.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 6 })
    : amount;
  return cur ? `${shown} ${cur}` : `${shown}（币种未知）`;
}

export function formatNumber(value: number | null | undefined, unit?: string | null): string {
  if (value === null || value === undefined) return UNKNOWN;
  const shown = value.toLocaleString("zh-CN", { maximumFractionDigits: 6 });
  return unit ? `${shown} ${unit}` : shown;
}

export function todayIso(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function textOr(value: string | null | undefined, fallback = "未填写"): string {
  return value && value.trim() ? value : fallback;
}
