import { describe, expect, test } from "vite-plus/test";
import type { ReminderJob, UpcomingEvent } from "@/lib/types";
import { groupByDate, reminderRows, visibleEvents, stampCaption } from "./reminder-rows";

const job = (over: Partial<ReminderJob>): ReminderJob =>
  ({
    id: "j",
    event_type: "charge",
    target_type: "subscriptions",
    target_id: "sub_a",
    subscription_id: "sub_a",
    title: "Lumen AI",
    event_at: "2026-12-05",
    channel: "in_app",
    status: "sent",
    acknowledged_at: null,
    last_error: null,
    ...over,
  }) as ReminderJob;

const event = (over: Partial<UpcomingEvent>): UpcomingEvent => ({
  event_type: "charge",
  target_type: "subscriptions",
  target_id: "sub_a",
  subscription_id: "sub_a",
  event_at: "2026-12-05",
  title: "Lumen AI",
  label: "预计扣费",
  days_left: 3,
  date: null,
  charge: null,
  ...over,
});

describe("未处理提醒的行", () => {
  test("同一个事件的多条提醒合成一行，处理时一起标记", () => {
    const rows = reminderRows([job({ id: "a" }), job({ id: "b" })], [], []);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ ackJobIds: ["a", "b"], fromEvent: false, date: "2026-12-05" });
  });

  test("待发送和已处理的不算；不同事件分行", () => {
    const rows = reminderRows(
      [
        job({ id: "a" }),
        job({ id: "p", status: "pending" }),
        job({ id: "k", acknowledged_at: "2026-12-01T00:00:00Z" }),
        job({ id: "e", event_type: "expiry", event_at: "2026-12-07" }),
      ],
      [],
      [],
    );
    expect(rows.map((r) => [r.eventType, r.ackJobIds])).toEqual([
      ["charge", ["a"]],
      ["expiry", ["e"]],
    ]);
  });

  test("发送失败的提醒挂到对应的行上，通知渠道失败的另起一行只能重试", () => {
    const rows = reminderRows(
      [job({ id: "a", status: "failed", last_error: "超时" })],
      [
        job({ id: "a", status: "failed" }),
        job({
          id: "n",
          channel: "ch_telegram",
          status: "failed",
          event_type: "expiry",
          event_at: "2026-12-09",
        }),
      ],
      [],
    );
    expect(rows[0]).toMatchObject({ ackJobIds: ["a"] });
    expect(rows[0]!.failed.map((j) => j.id)).toEqual(["a"]);
    expect(rows[1]).toMatchObject({ eventType: "expiry", ackJobIds: [] });
    expect(rows[1]!.failed.map((j) => j.id)).toEqual(["n"]);
  });

  test("3 天内的扣费事件补进来，已有提醒时不重复；更远的、非扣费的不补", () => {
    const rows = reminderRows(
      [job({ id: "a" })],
      [],
      [
        event({}),
        event({
          subscription_id: "sub_b",
          target_id: "sub_b",
          event_at: "2026-12-04",
          days_left: 2,
        }),
        event({ subscription_id: "sub_c", target_id: "sub_c", days_left: 10 }),
        event({ event_type: "expiry", subscription_id: "sub_d", target_id: "sub_d", days_left: 1 }),
      ],
    );
    expect(rows.map((r) => [r.subscriptionId, r.fromEvent])).toEqual([
      ["sub_b", true],
      ["sub_a", false],
    ]);
  });
});

test("手动续费的付款日和扣费一样补进来、排在同一天的前面", () => {
  const rows = reminderRows(
    [job({ id: "e", event_type: "expiry", event_at: "2026-12-06", title: "Alpha" })],
    [],
    [
      event({
        event_type: "manual_renewal",
        event_at: "2026-12-06",
        subscription_id: "sub_m",
        title: "Zeta",
        days_left: 1,
      }),
      event({
        event_type: "manual_renewal",
        event_at: "2026-12-20",
        subscription_id: "sub_n",
        days_left: 15,
      }),
    ],
  );
  expect(rows.map((r) => [r.eventType, r.fromEvent])).toEqual([
    ["manual_renewal", true],
    ["expiry", false],
  ]);
});

test("时间线按日期分组，日期戳小字", () => {
  const groups = groupByDate([
    event({ event_at: "2026-12-07" }),
    event({ event_at: "2026-12-05" }),
    event({ event_at: "2026-12-07", event_type: "expiry" }),
  ]);
  expect(groups.map((g) => [g.date, g.events.length])).toEqual([
    ["2026-12-05", 1],
    ["2026-12-07", 2],
  ]);
  expect(stampCaption("2026-12-03")).toBe("12月 周四");
});

test("扣费行带上这一次的金额：提醒带的为准，没有提醒时用事件带的", () => {
  const quote = (amount: string) => ({
    date: "2026-12-05",
    amount,
    currency: "USD",
    basis: "renewal_price" as const,
    cost: "paid" as const,
    covered_by: null,
    regular_amount: null,
    regular_currency: null,
    auto_record: true,
  });
  const fromJob = reminderRows(
    [job({ id: "a", charge: quote("12.00") })],
    [],
    [event({ charge: quote("99.00") })],
  );
  expect(fromJob[0]!.charge?.amount).toBe("12.00");
  const fromEvent = reminderRows([], [], [event({ charge: quote("99.00") })]);
  expect(fromEvent[0]!.charge?.amount).toBe("99.00");
});

test("不用付钱的扣费（抵扣、免费）没有要处理的事，不进待处理", () => {
  const covered = {
    date: "2026-12-05",
    amount: "0.00",
    currency: "USD",
    basis: "promo_price" as const,
    cost: "covered" as const,
    covered_by: "示例权益包",
    regular_amount: "37.00",
    regular_currency: "USD",
    auto_record: true,
  };
  expect(reminderRows([], [], [event({ charge: covered })])).toEqual([]);
  expect(reminderRows([], [], [event({ charge: { ...covered, cost: "free" } })])).toEqual([]);
  // 时间线：默认显示，关掉「显示抵扣和免费」时滤掉，其他事件不受影响
  const list = [event({ charge: covered }), event({ event_type: "expiry", charge: null })];
  expect(visibleEvents(list, true)).toHaveLength(2);
  expect(visibleEvents(list, false).map((e) => e.event_type)).toEqual(["expiry"]);
});
