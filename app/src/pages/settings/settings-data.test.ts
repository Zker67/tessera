import { expect, test } from "vite-plus/test";
import { backupStatusText, dateTimeText, ruleTitle } from "./settings-data";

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
