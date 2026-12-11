import { expect, test } from "vite-plus/test";
import type { BackupRecord } from "@/lib/types";
import {
  backupRecordText,
  backupStatusText,
  dateTimeText,
  reminderTimeOptions,
  ruleTitle,
  sizeText,
} from "./settings-data";

test("时间写成年月日加 24 小时制", () => {
  const local = new Date(2026, 11, 2, 9, 5).toISOString();
  expect(dateTimeText(local)).toBe("2026-12-02 09:05");
  expect(dateTimeText(null)).toBeNull();
  expect(dateTimeText("不是时间")).toBe("不是时间");
});

function record(over: Partial<BackupRecord>): BackupRecord {
  return {
    id: "bak_1",
    created_at: new Date(2026, 11, 2, 21, 30).toISOString(),
    kind: "manual",
    file: "/data/backups/tessera-2026-12-02.db",
    size_bytes: 1536,
    ok: true,
    error: null,
    removed_at: null,
    ...over,
  };
}

test("备份状态只写最近一次的结果", () => {
  const ok = record({});
  const failed = record({ ok: false, error: "磁盘已满", size_bytes: null });
  expect(backupStatusText({ items: [ok], last_success: ok })).toBe("上次备份 2026-12-02 21:30");
  expect(backupStatusText({ items: [failed, ok], last_success: ok })).toBe("上次失败：磁盘已满");
  expect(backupStatusText({ items: [], last_success: null })).toBe("还没有备份过");
  expect(backupStatusText(undefined)).toBeUndefined();
});

test("备份记录：大小、文件名、已清理；失败写原因", () => {
  expect(backupRecordText(record({}))).toBe("1.5 KB · tessera-2026-12-02.db");
  expect(
    backupRecordText(record({ file: "C:\\data\\backups\\a.db", size_bytes: 52_428_800 })),
  ).toBe("50 MB · a.db");
  expect(backupRecordText(record({ removed_at: "2026-12-03T00:00:00Z" }))).toBe(
    "1.5 KB · tessera-2026-12-02.db · 文件已清理",
  );
  expect(backupRecordText(record({ ok: false, error: null }))).toBe("失败：原因未知");
  expect(sizeText(512)).toBe("512 B");
  expect(sizeText(null)).toBeNull();
});

test("提醒规则标题", () => {
  expect(ruleTitle({ event_type: "charge", lead_days: 3 })).toBe("预计扣费 提前 3 天");
  expect(ruleTitle({ event_type: "expiry", lead_days: 0 })).toBe("服务到期 当天");
});

test("提醒时间每半小时一个选项，不在半点上的当前值插到对应位置", () => {
  const all = reminderTimeOptions("09:00").map((o) => o.value);
  expect(all).toHaveLength(48);
  expect(all.slice(0, 3)).toEqual(["00:00", "00:30", "01:00"]);
  expect(all.at(-1)).toBe("23:30");
  const odd = reminderTimeOptions("08:45").map((o) => o.value);
  expect(odd).toHaveLength(49);
  expect(odd.slice(odd.indexOf("08:30"), odd.indexOf("08:30") + 3)).toEqual([
    "08:30",
    "08:45",
    "09:00",
  ]);
});
