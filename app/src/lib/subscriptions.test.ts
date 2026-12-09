import { expect, test } from "vite-plus/test";
import { STATUS_FILTERS, sortSubscriptions } from "./subscriptions";
import type { SubscriptionView } from "./types";

const TODAY = "2026-12-02";

function sub(id: string, over: Partial<SubscriptionView>): SubscriptionView {
  return {
    id,
    title: id,
    usage_status: "active",
    archived_at: null,
    next_event: null,
    updated_at: "2026-12-01T00:00:00Z",
    ...over,
  } as SubscriptionView;
}

const list = [
  sub("B", { next_event: { event_type: "charge", label: "预计扣费", at: "2026-12-20" } }),
  sub("A", { next_event: { event_type: "charge", label: "预计扣费", at: "2026-12-05" } }),
  sub("Z", { usage_status: "expired", updated_at: "2026-12-02T00:00:00Z" }),
  sub("C", { updated_at: "2026-11-01T00:00:00Z" }),
];

test("下一个事件：近到远，没有事件的其后，已到期排最后；倒序只在组内反转", () => {
  expect(sortSubscriptions(list, "next_event", "asc", TODAY).map((s) => s.id)).toEqual([
    "A",
    "B",
    "C",
    "Z",
  ]);
  expect(sortSubscriptions(list, "next_event", "desc", TODAY).map((s) => s.id)).toEqual([
    "B",
    "A",
    "C",
    "Z",
  ]);
});

test("名称和最近修改", () => {
  expect(sortSubscriptions(list, "title", "asc").map((s) => s.id)).toEqual(["A", "B", "C", "Z"]);
  expect(sortSubscriptions(list, "title", "desc").map((s) => s.id)).toEqual(["Z", "C", "B", "A"]);
  expect(sortSubscriptions(list, "updated").map((s) => s.id)[0]).toBe("Z");
});

test("需核对：与首页数量同一口径，只要有待核对事项就算（可用性正常也算）", () => {
  const review = STATUS_FILTERS.find((f) => f.value === "review")!;
  const noCharge = sub("N", {
    availability: "available",
    attention: [{ code: "next_charge_unknown", message: "自动续费开启，但下一次扣费日期未知" }],
  });
  const fine = sub("F", { availability: "available", attention: [] });
  expect([noCharge, fine].filter(review.match).map((s) => s.id)).toEqual(["N"]);
});
