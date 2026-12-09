import { expect, test } from "vite-plus/test";
import { monthLabel, monthRange, noteFor } from "./spending-queries";

test("月末按真实天数", () => {
  expect(monthRange("2028-02")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
  expect(monthRange("2026-12")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
  expect(monthLabel("2026-07")).toBe("2026 年 7 月");
});

test("全部已是展示币种时不显示换算附注", () => {
  const converted = {
    currency: "CNY",
    amount: "68.00",
    partial_amount: null,
    missing_rates: [],
    rates_used: [],
    note: "",
  };
  expect(noteFor([{ currency: "CNY", amount: "68.00" }], converted)).toBeNull();
  expect(noteFor([{ currency: "USD", amount: "1.00" }], converted)).toBe(converted);
  expect(noteFor([], converted)).toBeNull();
});
