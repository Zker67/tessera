import { expect, test } from "vite-plus/test";
import type { SpendingSummary, SubscriptionView } from "@/lib/types";
import { mosaicData, UNKNOWN_CURRENCY } from "./mosaic-data";

type Monthly = SpendingSummary["monthly_equivalent"];

const item = (
  id: string,
  amount: string | null,
  currency: string | null,
  basis: Monthly["items"][number]["basis"],
) => ({ subscription_id: id, title: `T-${id}`, amount, currency, basis, explanation: `说明${id}` });

const subs = new Map<string, SubscriptionView>([
  [
    "a",
    {
      plan_name: "Pro",
      service: { name: "Lumen AI", category_name: "AI 工具" },
    } as unknown as SubscriptionView,
  ],
]);

test("每个币种一块，合计取服务端；未知和权益包承担单列；不同币种不合并", () => {
  const monthly: Monthly = {
    description: "",
    totals: [
      { currency: "CNY", amount: "93.25" },
      { currency: "USD", amount: "32.00" },
    ],
    converted: null,
    items: [
      item("a", "20.00", "USD", "payment_coverage"),
      item("b", "12.00", "USD", "legacy"),
      item("c", "68.00", "CNY", "current_price"),
      item("d", "0.00", null, "included_in_parent"),
      item("e", "5.00", null, "current_price"),
    ],
    unknown: [item("f", null, null, "unknown")],
  };
  const data = mosaicData(monthly, subs);
  expect(data.blocks.map((b) => [b.currency, b.total, b.tiles.map((t) => t.id)])).toEqual([
    ["CNY", "93.25", ["c"]],
    ["USD", "32.00", ["a", "b"]],
    [UNKNOWN_CURRENCY, null, ["e"]],
  ]);
  const usd = data.blocks[1]!;
  expect(usd.tiles[0]).toMatchObject({ name: "Lumen AI", plan: "Pro", cat: "ai", legacy: false });
  expect(usd.tiles[1]).toMatchObject({ name: "T-b", cat: "other", legacy: true });
  expect(data.viaParent.map((r) => r.id)).toEqual(["d"]);
  expect(data.unknown.map((r) => r.id)).toEqual(["f"]);
});
