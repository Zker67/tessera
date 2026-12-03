import { expect, test } from "vite-plus/test";
import { canConfirmAtOnce, chargePlan, dayBefore, pendingChargeJobs } from "./charge";
import type { ReminderJob } from "./types";

const sub = {
  next_charge_at: "2026-12-05",
  renewal_price_amount: null,
  renewal_price_currency: null,
  current_price_amount: "20.00",
  current_price_currency: "USD",
};
const preview = {
  base: "2026-12-05",
  anchor: "same_day",
  dates: ["2027-01-05", "2027-02-05"],
  note: "",
};

test("一次扣费：没有续费价格时取当前价格，覆盖到下一个扣费日前一天", () => {
  const plan = chargePlan(sub, preview);
  expect(plan).toEqual({
    amount: "20.00",
    currency: "USD",
    chargeDate: "2026-12-05",
    nextDate: "2027-01-05",
    coverageEnd: "2027-01-04",
  });
  expect(canConfirmAtOnce(plan)).toBe(true);
});

test("续费价格优先；任何一项未知都不能一键确认", () => {
  const withRenewal = { ...sub, renewal_price_amount: "25.00", renewal_price_currency: "USD" };
  expect(chargePlan(withRenewal, preview).amount).toBe("25.00");
  expect(canConfirmAtOnce(chargePlan({ ...sub, current_price_currency: null }, preview))).toBe(
    false,
  );
  expect(canConfirmAtOnce(chargePlan(sub, null))).toBe(false);
  expect(canConfirmAtOnce(chargePlan({ ...sub, next_charge_at: null }, preview))).toBe(false);
});

test("前一天跨月、跨年、闰年", () => {
  expect(dayBefore("2027-03-01")).toBe("2027-02-28");
  expect(dayBefore("2028-03-01")).toBe("2028-02-29");
  expect(dayBefore("2027-01-01")).toBe("2026-12-31");
});

test("只取这次扣费对应、已发出且没处理的站内提醒", () => {
  const job = (over: Partial<ReminderJob>): ReminderJob =>
    ({
      id: "rmj",
      event_type: "charge",
      channel: "in_app",
      status: "sent",
      acknowledged_at: null,
      event_at: "2026-12-05",
      ...over,
    }) as ReminderJob;
  const jobs = [
    job({ id: "a" }),
    job({ id: "b", status: "pending" }),
    job({ id: "c", acknowledged_at: "2026-12-01T00:00:00Z" }),
    job({ id: "d", event_at: "2027-01-05" }),
    job({ id: "e", event_type: "expiry" }),
    job({ id: "f", status: "failed" }),
  ];
  expect(pendingChargeJobs(jobs, "2026-12-05").map((j) => j.id)).toEqual(["a", "f"]);
});
