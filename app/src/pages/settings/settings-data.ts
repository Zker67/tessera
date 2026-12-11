import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { leadLabel } from "@/lib/fields";
import { label } from "@/lib/labels";
import { keys } from "@/lib/queries";
import type { BackupHistory, BackupRecord, ReminderRule } from "@/lib/types";

// 设置页的小工具：时间写法、在线备份的记录（服务端）、提醒规则的标题、提醒时间的选项。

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

// ---------- 在线备份的记录（服务端记录，SV15） ----------

// 以前「上次备份」只存在本机 localStorage，改由服务端记录后清掉这个旧键
try {
  localStorage.removeItem("tessera.backup-status");
} catch {
  // 拿不到 localStorage（例如测试环境）时不用清
}

/** 设置页显示的备份记录条数。 */
export const BACKUP_LIST_LIMIT = 10;

export function useBackups() {
  return useQuery<BackupHistory>({
    queryKey: keys.backups,
    queryFn: () => api.backups(BACKUP_LIST_LIMIT),
  });
}

/** 设置行第二行：最近一次是成功还是失败。 */
export function backupStatusText(history: BackupHistory | undefined): string | undefined {
  if (!history) return undefined;
  const latest = history.items[0];
  if (!latest) return "还没有备份过";
  if (latest.ok) return `上次备份 ${dateTimeText(latest.created_at)}`;
  return `上次失败：${latest.error ?? "原因未知"}`;
}

/** 1536 → 「1.5 KB」；不知道大小时为 null。 */
export function sizeText(bytes: number | null): string | null {
  if (bytes == null) return null;
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return `${value >= 100 ? Math.round(value) : Number(value.toFixed(1))} ${units[i]}`;
}

/** 备份记录的第二行：成功写大小和文件名（被清理的标出来），失败写原因。 */
export function backupRecordText(r: BackupRecord): string {
  if (!r.ok) return `失败：${r.error ?? "原因未知"}`;
  const name = r.file.split(/[\\/]/).pop() ?? r.file;
  return [sizeText(r.size_bytes), name, r.removed_at ? "文件已清理" : null]
    .filter(Boolean)
    .join(" · ");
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
