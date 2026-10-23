import { randomBytes } from "node:crypto";
import { z } from "zod";

// ---------- 记录标识 ----------

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

// 前缀 + ULID（时间有序），例如 sub_01K8...；Agent 能从 ID 看出对象类型
export function newId(prefix: string): string {
  let time = Date.now();
  let timePart = "";
  for (let i = 0; i < 10; i++) {
    timePart = CROCKFORD[time % 32] + timePart;
    time = Math.floor(time / 32);
  }
  const bytes = randomBytes(16);
  let randomPart = "";
  for (let i = 0; i < 16; i++) randomPart += CROCKFORD[bytes[i]! % 32];
  return `${prefix}_${timePart}${randomPart}`;
}

// ---------- 灵活精度日期 ----------
// 字符串格式本身表达精度：
//   2027-12-31                 只有日期
//   2027-12-31T10:00[:00]      有时间，时区未知
//   2027-12-31T10:00[:00]+08:00 / Z  有明确时区

export type DatePrecision = "date" | "datetime_local" | "datetime_offset";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;
const OFFSET_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

export function datePrecision(value: string): DatePrecision | null {
  if (DATE_RE.test(value)) return "date";
  if (LOCAL_RE.test(value)) return "datetime_local";
  if (OFFSET_RE.test(value)) return "datetime_offset";
  return null;
}

function isValidFlexDate(value: string): boolean {
  const precision = datePrecision(value);
  try {
    if (precision === "date") Temporal.PlainDate.from(value, { overflow: "reject" });
    else if (precision === "datetime_local")
      Temporal.PlainDateTime.from(value, { overflow: "reject" });
    else if (precision === "datetime_offset") Temporal.Instant.from(value);
    else return false;
    return true;
  } catch {
    return false;
  }
}

export const flexDateSchema = z
  .string()
  .refine(isValidFlexDate, "日期格式应为 YYYY-MM-DD、YYYY-MM-DDTHH:mm 或带时区偏移的 ISO 时间");

// 把灵活日期换算成时间点。只有日期时，edge 决定取当天开始还是结束（例如有效期截止取当天结束）
export function flexToInstant(
  value: string,
  timeZone: string,
  edge: "start" | "end" = "start",
): Temporal.Instant {
  const precision = datePrecision(value);
  if (precision === "datetime_offset") return Temporal.Instant.from(value);
  if (precision === "datetime_local") {
    return Temporal.PlainDateTime.from(value).toZonedDateTime(timeZone).toInstant();
  }
  const day = Temporal.PlainDate.from(value);
  const start = day.toZonedDateTime({ timeZone });
  if (edge === "start") return start.toInstant();
  return start.add({ days: 1 }).subtract({ nanoseconds: 1 }).toInstant();
}

export function flexToPlainDate(value: string, timeZone: string): Temporal.PlainDate {
  const precision = datePrecision(value);
  if (precision === "date") return Temporal.PlainDate.from(value);
  if (precision === "datetime_local") return Temporal.PlainDateTime.from(value).toPlainDate();
  return Temporal.Instant.from(value).toZonedDateTimeISO(timeZone).toPlainDate();
}

export function describeDate(value: string | null, defaultTimeZone: string) {
  if (value === null) return null;
  const precision = datePrecision(value);
  return {
    value,
    precision,
    // 没有时区的值，在换算时采用默认时区；这是推定，不是供应商确认的信息
    time_zone_assumed: precision === "datetime_offset" ? null : defaultTimeZone,
  };
}

export function nowIso(): string {
  return Temporal.Now.instant().toString();
}

// ---------- 金额（十进制字符串 + BigInt 定点运算） ----------

const SCALE = 6;
const SCALE_FACTOR = 10n ** BigInt(SCALE);
const DECIMAL_RE = /^-?\d+(\.\d+)?$/;

export const decimalSchema = z
  .union([z.string(), z.number()])
  .transform((v) => (typeof v === "number" ? String(v) : v.trim()))
  .refine((v) => DECIMAL_RE.test(v), "金额应为十进制数字，例如 12.5")
  .refine((v) => (v.split(".")[1]?.length ?? 0) <= SCALE, `小数最多 ${SCALE} 位`)
  .transform((v) => normalizeDecimal(v));

export const currencySchema = z
  .string()
  .transform((v) => v.trim().toUpperCase())
  .refine((v) => /^[A-Z]{3}$/.test(v), "币种应为 ISO 4217 三位代码，例如 USD、CNY");

export function toUnits(value: string): bigint {
  const negative = value.startsWith("-");
  const [intPart, frac = ""] = (negative ? value.slice(1) : value).split(".");
  const units = BigInt(intPart!) * SCALE_FACTOR + BigInt(frac.padEnd(SCALE, "0") || "0");
  return negative ? -units : units;
}

export function fromUnits(units: bigint, minFraction = 2): string {
  const negative = units < 0n;
  const abs = negative ? -units : units;
  const intPart = abs / SCALE_FACTOR;
  let frac = (abs % SCALE_FACTOR).toString().padStart(SCALE, "0").replace(/0+$/, "");
  if (frac.length < minFraction) frac = frac.padEnd(minFraction, "0");
  return `${negative ? "-" : ""}${intPart}${frac ? `.${frac}` : ""}`;
}

export function normalizeDecimal(value: string): string {
  return fromUnits(toUnits(value));
}

// 四舍五入到 digits 位小数（用于月均折算等派生值）
export function roundUnits(units: bigint, digits = 2): bigint {
  const step = 10n ** BigInt(SCALE - digits);
  const half = step / 2n;
  const adjusted = units >= 0n ? units + half : units - half;
  return (adjusted / step) * step;
}

export function divideUnits(units: bigint, divisor: number): bigint {
  const d = BigInt(Math.round(divisor * 1_000_000));
  const scaled = units * 1_000_000n;
  const half = d / 2n;
  return (scaled >= 0n ? scaled + half : scaled - half) / d;
}
