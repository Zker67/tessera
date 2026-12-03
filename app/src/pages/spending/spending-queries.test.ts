import { expect, test } from "vite-plus/test";
import { addMonths, monthLabel, monthRange, noteFor, trendMonths } from "./spending-queries";
import { trendCurrencies } from "./trend-chart";

test("月份加减跨年，月末按真实天数", () => {
  expect(addMonths("2026-12", 1)).toBe("2027-01");
  expect(addMonths("2026-03", -5)).toBe("2025-10");
  expect(monthRange("2028-02")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
  expect(monthRange("2026-12")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
  expect(monthLabel("2026-07")).toBe("2026 年 7 月");
});

test("近 6 个月的窗口：包含本月，往前翻页每次 6 个月", () => {
  expect(trendMonths("2026-12-02")).toEqual([
    "2026-07",
    "2026-08",
    "2026-09",
    "2026-10",
    "2026-11",
    "2026-12",
  ]);
  expect(trendMonths("2026-12-02", 1)).toEqual([
    "2026-01",
    "2026-02",
    "2026-03",
    "2026-04",
    "2026-05",
    "2026-06",
  ]);
});

test("柱状图的币种按第一次出现的顺序，不合并", () => {
  expect(
    trendCurrencies([
      { month: "2026-10", totals: [{ currency: "USD", amount: "20.00" }] },
      {
        month: "2026-11",
        totals: [
          { currency: "CNY", amount: "68.00" },
          { currency: "USD", amount: "12.99" },
        ],
      },
    ]),
  ).toEqual(["USD", "CNY"]);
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
