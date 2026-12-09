// 显示格式（移植自 Node 版 Web 端的 lib/format.ts（提交 bf6b048），末尾补了票根用的日期和金额格式）。
// 原则：未知值显示“未知 / 待补充”，不要把空值显示成 0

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

// ---------- 票根和列表用的日期 ----------

const DATE_ONLY = /^(\d{4}-\d{2}-\d{2})$/;
const LOCAL_DATETIME = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(:\d{2})?$/;

/** 灵活精度日期在本机的日历日（YYYY-MM-DD）：没有时区的取字面日期，带时区的换算成本地。 */
export function localDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const plain = DATE_ONLY.exec(value) ?? LOCAL_DATETIME.exec(value);
  if (plain) return plain[1] ?? null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function dayNumber(isoDate: string): number {
  const [y, m, d] = isoDate.split("-").map(Number);
  return Math.round(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1) / 86_400_000);
}

/** 从 today 到 value 所在日历日的天数（今天为 0，过去为负）；日期未知时为 null。 */
export function daysUntil(value: string | null | undefined, today = todayIso()): number | null {
  const date = localDate(value);
  return date ? dayNumber(date) - dayNumber(today) : null;
}

/** 短日期：今年的写 MM-DD，其他年份写完整日期。 */
export function shortDate(value: string | null | undefined, today = todayIso()): string | null {
  const date = localDate(value);
  if (!date) return null;
  return date.slice(0, 4) === today.slice(0, 4) ? date.slice(5) : date;
}

// ---------- 票根上的金额 ----------

const SYMBOLS: Record<string, string> = {
  USD: "$",
  CNY: "¥",
  EUR: "€",
  GBP: "£",
  HKD: "HK$",
  JPY: "JP¥",
};

/** 十进制字符串加千分位、去掉多余的 0；只做显示，不做运算。 */
export function plainAmount(amount: string): string {
  const negative = amount.startsWith("-");
  const [int = "0", frac = ""] = amount.replace(/^[-+]/, "").split(".");
  const grouped = int.replace(/^0+(?=\d)/, "").replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const trimmed = frac.replace(/0+$/, "");
  return `${negative ? "-" : ""}${grouped}${trimmed ? `.${trimmed}` : ""}`;
}

/** 原币金额：常见币种用符号（$20、¥98），其他写代码（20 SGD）；币种未知时写明。 */
export function compactMoney(
  amount: string | null | undefined,
  currency: string | null | undefined,
): string {
  if (amount === null || amount === undefined) return UNKNOWN;
  const shown = plainAmount(amount);
  if (!currency) return `${shown}（币种未知）`;
  const symbol = SYMBOLS[currency];
  return symbol ? `${symbol}${shown}` : `${shown} ${currency}`;
}

// ---------- 换算价（≈ CN¥xx） ----------

/** 带地区前缀的符号：同一列表里不写代码也能区分人民币和日元、美元和港元。 */
const REGION_SYMBOLS: Record<string, string> = {
  CNY: "CN¥",
  USD: "US$",
  JPY: "JP¥",
  HKD: "HK$",
  TWD: "NT$",
  MOP: "MOP$",
  SGD: "S$",
  AUD: "A$",
  CAD: "C$",
  NZD: "NZ$",
  EUR: "€",
  GBP: "£",
  KRW: "₩",
  INR: "₹",
  RUB: "₽",
  TRY: "₺",
  THB: "฿",
  PHP: "₱",
  VND: "₫",
  UAH: "₴",
  KZT: "₸",
  NGN: "₦",
  BRL: "R$",
  MXN: "MX$",
  ARS: "AR$",
  CHF: "CHF",
  MYR: "RM",
  IDR: "Rp",
  HUF: "Ft",
};

/** 带地区前缀的金额，例如 CN¥145.03、US$20、Ft 2,990；不认识的币种写代码。 */
export function regionMoney(amount: string, currency: string): string {
  const symbol = REGION_SYMBOLS[currency];
  if (!symbol) return `${plainAmount(amount)} ${currency}`;
  // 以字母结尾的符号（CHF、RM、Rp、Ft）和数字之间留空格
  const sep = /[A-Za-z]$/.test(symbol) ? " " : "";
  return `${symbol}${sep}${plainAmount(amount)}`;
}

/** 换算价提示「≈ CN¥145.03」；原币就是展示币种或缺汇率时返回 null（缺汇率不估算）。 */
export function approxText(
  converted: { currency: string; amount: string | null } | null | undefined,
  originalCurrency: string | null | undefined,
): string | null {
  if (!converted || converted.amount === null) return null;
  if (originalCurrency && originalCurrency === converted.currency) return null;
  return `≈ ${regionMoney(converted.amount, converted.currency)}`;
}
