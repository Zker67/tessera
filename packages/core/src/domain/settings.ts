import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client.ts";
import { settings } from "../db/schema.ts";
import { validationError } from "./errors.ts";
import { currencySchema, nowIso } from "./values.ts";

export interface AppSettings {
  // 没有时区的日期按此时区换算；换算结果会标注"时区为推定"
  time_zone: string;
  // 费用摘要的换算展示币种；为空时只按原币分别汇总
  display_currency: string | null;
  // 余额观测超过此天数视为需要核对
  balance_stale_days: number;
}

const DEFAULTS: AppSettings = {
  time_zone: process.env.TESSERA_TIMEZONE ?? "Asia/Shanghai",
  display_currency: null,
  balance_stale_days: 30,
};

function isValidTimeZone(tz: string): boolean {
  try {
    Temporal.Now.zonedDateTimeISO(tz);
    return true;
  } catch {
    return false;
  }
}

export const settingsPatchSchema = z
  .object({
    time_zone: z.string().refine(isValidTimeZone, "无效的 IANA 时区，例如 Asia/Shanghai"),
    display_currency: currencySchema.nullable(),
    balance_stale_days: z.number().int().min(1).max(3650),
  })
  .partial()
  .strict();

export function getSettings(db: Db): AppSettings {
  const rows = db.select().from(settings).all();
  const result: AppSettings = { ...DEFAULTS };
  for (const row of rows) {
    if (row.key in result) (result as unknown as Record<string, unknown>)[row.key] = row.value;
  }
  return result;
}

export function updateSettings(db: Db, patch: unknown): AppSettings {
  const parsed = settingsPatchSchema.safeParse(patch);
  if (!parsed.success) {
    throw validationError(
      parsed.error.issues.map((i) => ({ field: i.path.join(".") || "(root)", message: i.message })),
    );
  }
  const at = nowIso();
  for (const [key, value] of Object.entries(parsed.data)) {
    const existing = db.select().from(settings).where(eq(settings.key, key)).get();
    if (existing)
      db.update(settings).set({ value, updated_at: at }).where(eq(settings.key, key)).run();
    else db.insert(settings).values({ key, value, updated_at: at }).run();
  }
  return getSettings(db);
}
