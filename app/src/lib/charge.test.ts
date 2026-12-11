import { expect, test } from "vite-plus/test";
import {
  canConfirmAtOnce,
  chargeAmountText,
  chargeNote,
  chargePlan,
  dayBefore,
  pendingChargeJobs,
} from "./charge";
import type { ReminderJob } from "./types";

const quote = {
  date: "2026-12-05",
  amount: "20.00",
  currency: "USD",
  basis: "current_price" as const,
  cost: "paid" as const,
  covered_by: null,
  regular_amount: null,
  regular_currency: null,
  auto_record: false,
};
const sub = { next_charge_at: "2026-12-05", next_charge: quote };
const preview = {
  base: "2026-12-05",
  anchor: "same_day",
  dates: ["2027-01-05", "2027-02-05"],
  note: "",
};

test("一次扣费：金额用服务端给的下次扣费金额，覆盖到下一个扣费日前一天", () => {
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

test("任何一项未知都不能一键确认", () => {
  expect(
    canConfirmAtOnce(chargePlan({ ...sub, next_charge: { ...quote, currency: null } }, preview)),
  ).toBe(false);
  expect(canConfirmAtOnce(chargePlan({ ...sub, next_charge: null }, preview))).toBe(false);
  expect(canConfirmAtOnce(chargePlan(sub, null))).toBe(false);
  expect(canConfirmAtOnce(chargePlan({ ...sub, next_charge_at: null }, preview))).toBe(false);
});

test("票面金额：抵扣写「抵扣」，免费写「免费」，金额未知为 null", () => {
  expect(chargeAmountText({ ...quote, amount: "0.00", basis: "promo_price", cost: "free" })).toBe(
    "免费",
  );
  expect(
    chargeAmountText({ ...quote, amount: "0.00", basis: "promo_price", cost: "covered" }),
  ).toBe("抵扣");
  expect(chargeAmountText(quote)).toBe("$20");
  expect(chargeAmountText({ ...quote, amount: null })).toBeNull();
  expect(chargeAmountText(null)).toBeNull();
});

test("票面说明：抵扣写服务端给的来源；只有服务端确认会自动记账时才写「自动记账」", () => {
  const zero = { ...quote, amount: "0.00", basis: "promo_price" as const, auto_record: true };
  expect(chargeNote({ ...zero, cost: "covered", covered_by: "Lenny's Product Pass" }, false)).toBe(
    "Lenny's Product Pass 抵扣，不用付",
  );
  expect(chargeNote({ ...zero, cost: "covered" }, false)).toBe("权益抵扣，不用付");
  expect(chargeNote({ ...zero, cost: "free" }, true)).toBe("这一期免费，不用付");
  expect(chargeNote({ ...quote, auto_record: true }, true)).toBe("到期自动记账");
  expect(chargeNote({ ...quote, auto_record: true }, false)).toBe("已自动记账，没扣可在详情删掉");
  // 价格未知等不会自动记账的：没有说明，由用户确认
  expect(chargeNote(quote, false)).toBeNull();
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
