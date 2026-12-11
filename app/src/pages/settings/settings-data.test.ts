import { expect, test } from "vite-plus/test";
import { backupStatusText, dateTimeText, reminderTimeOptions, ruleTitle } from "./settings-data";

test("时间写成年月日加 24 小时制", () => {
  const local = new Date(2026, 11, 2, 9, 5).toISOString();
  expect(dateTimeText(local)).toBe("2026-12-02 09:05");
  expect(dateTimeText(null)).toBeNull();
  expect(dateTimeText("不是时间")).toBe("不是时间");
});

test("备份状态只写状态", () => {
  const at = new Date(2026, 11, 2, 21, 30).toISOString();
  expect(backupStatusText({ at, ok: true })).toBe("上次备份 2026-12-02 21:30");
  expect(backupStatusText({ at, ok: false, error: "磁盘已满" })).toBe("上次失败：磁盘已满");
  expect(backupStatusText(null)).toBe("还没有在这台设备上备份过");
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
