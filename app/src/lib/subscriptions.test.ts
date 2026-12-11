import { expect, test } from "vite-plus/test";
import { STATUS_FILTERS, dirLabel } from "./subscriptions";
import type { SubscriptionView } from "./types";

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

test("需核对：与首页数量同一口径，只要有待核对事项就算（可用性正常也算）", () => {
  const review = STATUS_FILTERS.find((f) => f.value === "review")!;
  const noCharge = sub("N", {
    availability: "available",
    attention: [{ code: "next_charge_unknown", message: "自动续费，但下一次扣费日期未知" }],
  });
  const fine = sub("F", { availability: "available", attention: [] });
  expect([noCharge, fine].filter(review.match).map((s) => s.id)).toEqual(["N"]);
});

test("排序方向说明：月均金额默认高到低", () => {
  expect(dirLabel("monthly", "desc")).toBe("高 → 低");
  expect(dirLabel("monthly", "asc")).toBe("低 → 高");
});
