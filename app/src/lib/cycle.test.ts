import { describe, expect, test } from "vite-plus/test";
import { cycleFromRecord, cycleLabel, cycleSuffix, cycleToRecord } from "./cycle";

describe("计费周期换算", () => {
  test("每 1 月 / 年对应 monthly / yearly", () => {
    expect(cycleToRecord({ mode: "recurring", count: "1", unit: "month" })).toEqual({
      ok: true,
      billing_cycle: "monthly",
      billing_cycle_months: null,
    });
    expect(cycleToRecord({ mode: "recurring", count: "1", unit: "year" })).toMatchObject({
      billing_cycle: "yearly",
    });
  });

  test("其他周期是 custom + 月数，每 N 年 = 12N 个月", () => {
    expect(cycleToRecord({ mode: "recurring", count: "3", unit: "month" })).toMatchObject({
      billing_cycle: "custom",
      billing_cycle_months: 3,
    });
    expect(cycleToRecord({ mode: "recurring", count: "2", unit: "year" })).toMatchObject({
      billing_cycle: "custom",
      billing_cycle_months: 24,
    });
    expect(cycleToRecord({ mode: "recurring", count: "", unit: "month" }).ok).toBe(false);
    expect(cycleToRecord({ mode: "unknown", count: "1", unit: "month" })).toMatchObject({
      billing_cycle: "unknown",
      billing_cycle_months: null,
    });
  });

  test("反向换算和写法", () => {
    expect(cycleFromRecord("custom", 24)).toEqual({ mode: "recurring", count: "2", unit: "year" });
    expect(cycleFromRecord("custom", 6)).toEqual({ mode: "recurring", count: "6", unit: "month" });
    expect(cycleFromRecord("unknown", null).mode).toBe("unknown");
    expect(cycleLabel("custom", 3)).toBe("每 3 个月");
    expect(cycleLabel("yearly")).toBe("每年");
    expect(cycleLabel("one_time")).toBe("一次性");
    expect(cycleSuffix("monthly")).toBe("/月");
    expect(cycleSuffix("custom", 24)).toBe("/2 年");
    expect(cycleSuffix("one_time")).toBe("");
  });
});
