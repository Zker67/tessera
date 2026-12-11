import { useSyncExternalStore } from "react";
import { leadLabel } from "@/lib/fields";
import { label } from "@/lib/labels";
import type { ReminderRule } from "@/lib/types";

// 设置页的小工具：时间写法、在线备份的上次结果（只存在本机）、提醒规则的标题、提醒时间的选项。

function pad(n: number) {
  return String(n).padStart(2, "0");
}

/** 提醒时间的选项：每半小时一个；当前值不在整点 / 半点上（例如经 API 改过）时也列出来。 */
export function reminderTimeOptions(current: string): { value: string; label: string }[] {
  const values: string[] = [];
  for (let h = 0; h < 24; h++) values.push(`${pad(h)}:00`, `${pad(h)}:30`);
  if (current && !values.includes(current)) values.push(current);
  return values.sort().map((value) => ({ value, label: value }));
}

/** 年月日加 24 小时制：2026-12-02 09:00（本机时区）；无效时原样返回。 */
export function dateTimeText(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// ---------- 在线备份的上次结果 ----------
// 服务端不记录备份历史，客户端把本机最近一次操作的结果存在 localStorage，设置行第二行显示状态。

export interface BackupStatus {
  /** 操作时间（ISO） */
  at: string;
  ok: boolean;
  /** 失败原因 */
  error?: string;
}

const BACKUP_KEY = "tessera.backup-status";
const listeners = new Set<() => void>();

export function readBackupStatus(): BackupStatus | null {
  try {
    const raw = localStorage.getItem(BACKUP_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<BackupStatus>;
    return typeof v.at === "string" && typeof v.ok === "boolean"
      ? { at: v.at, ok: v.ok, error: typeof v.error === "string" ? v.error : undefined }
      : null;
  } catch {
    return null;
  }
}

let cached: BackupStatus | null | undefined;

export function writeBackupStatus(status: BackupStatus) {
  localStorage.setItem(BACKUP_KEY, JSON.stringify(status));
  cached = status;
  for (const l of listeners) l();
}

export function useBackupStatus(): BackupStatus | null {
  return useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    () => {
      if (cached === undefined) cached = readBackupStatus();
      return cached;
    },
  );
}

/** 设置行第二行：「上次备份 2026-12-02 09:00」或「上次失败：原因」。 */
export function backupStatusText(status: BackupStatus | null): string {
  if (!status) return "还没有在这台设备上备份过";
  if (status.ok) return `上次备份 ${dateTimeText(status.at)}`;
  return `上次失败：${status.error ?? "原因未知"}`;
}

// ---------- 提醒规则 ----------

/** 「扣费 提前 3 天」「到期 当天」。 */
export function ruleTitle(rule: Pick<ReminderRule, "event_type" | "lead_days">): string {
  const event = label("reminder_event", rule.event_type);
  return rule.lead_days === 0 ? `${event} 当天` : `${event} 提前 ${leadLabel(rule.lead_days)}`;
}

/** 新建提醒规则时按事件给的默认提前天数（扣费 3 天、手动续费 3 天、到期 7 天、取消截止 2 天）。 */
export const DEFAULT_LEAD: Record<string, number> = {
  charge: 3,
  manual_renewal: 3,
  expiry: 7,
  cancel_deadline: 2,
  claim_deadline: 3,
  activation_deadline: 3,
  credit_expiry: 7,
  promo_end: 7,
};
