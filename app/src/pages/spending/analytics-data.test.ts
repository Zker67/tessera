import { expect, test } from "vite-plus/test";
import { validateSpendingSearch } from "@/lib/search-params";
import type {
  AnalyticsCategory,
  AnalyticsMonth,
  Converted,
  CurrencyTotal,
  MoneySummary,
  SpendingAnalytics,
} from "@/lib/types";
import {
  amountOf,
  arcsOf,
  categoryColor,
  categorySlices,
  chartBasis,
  initialScrollLeft,
  monthBars,
  originalCurrencies,
  rangeOf,
  tweenArcs,
  type Arc,
} from "./analytics-data";

// 虚构数据：只填测试用得到的字段。

function conv(
  amount: string | null,
  partial: string | null = null,
  missing: string[] = [],
): Converted {
  return {
    currency: "CNY",
    amount,
    partial_amount: partial,
    missing_rates: missing,
    rates_used: [],
    note: "",
  };
}

function money(totals: CurrencyTotal[], converted: Converted | null): MoneySummary {
  return { totals, converted };
}

const none = money([], conv("0.00"));

function month(
  m: string,
  opts: {
    paid?: MoneySummary;
    projected?: MoneySummary;
    planned?: MoneySummary;
    total?: MoneySummary;
    current?: boolean;
    future?: boolean;
  },
): AnalyticsMonth {
  return {
    month: m,
    is_current: opts.current ?? false,
    is_future: opts.future ?? false,
    from: `${m}-01`,
    to: `${m}-28`,
    paid: opts.paid ?? none,
    projected: opts.projected ?? none,
    planned: opts.planned ?? none,
    total: opts.total ?? none,
    by_category: [],
    by_subscription: [],
    by_currency: [],
  };
}

const months: AnalyticsMonth[] = [
  month("2026-11", {
    paid: money([{ currency: "USD", amount: "20.00" }], conv("144.00")),
    total: money([{ currency: "USD", amount: "20.00" }], conv("144.00")),
  }),
  month("2026-12", {
    current: true,
    paid: money([{ currency: "CNY", amount: "100.00" }], conv("100.00")),
    projected: money([{ currency: "CNY", amount: "300.00" }], conv("300.00")),
    total: money([{ currency: "CNY", amount: "400.00" }], conv("400.00")),
  }),
  month("2027-01", { future: true }),
  month("2027-02", {
    future: true,
    projected: money([{ currency: "JPY", amount: "1000" }], conv(null, "0.00", ["JPY"])),
    total: money([{ currency: "JPY", amount: "1000" }], conv(null, "0.00", ["JPY"])),
  }),
];

test("柱高按整月合计归一；本月分成已付和预计；没有花费的月份不当成 0 柱", () => {
  const bars = monthBars(months, { mode: "converted", currency: "CNY" });
  expect(bars.map((b) => b.height)).toEqual([0.36, 1, 0, 0]);
  expect(bars[1]?.paidShare).toBe(0.25);
  expect(bars[0]?.paidShare).toBe(1);
  expect(bars[2]).toMatchObject({ empty: true, future: true, paidShare: 0 });
  // 全部缺汇率：已换算部分是 0，也画成空柱，但标出缺汇率
  expect(bars[3]?.empty).toBe(true);
  expect(bars[3]?.total).toEqual({ value: 0, amount: "0.00", partial: true });
});

test("手动续费的计划支出单独成段：柱高含计划，已付 / 计划的比例分开算", () => {
  const bars = monthBars(
    [
      month("2027-03", {
        future: true,
        projected: money([{ currency: "CNY", amount: "10.00" }], conv("10.00")),
        planned: money([{ currency: "CNY", amount: "30.00" }], conv("30.00")),
        total: money([{ currency: "CNY", amount: "40.00" }], conv("40.00")),
      }),
      month("2027-04", {
        future: true,
        planned: money([{ currency: "CNY", amount: "20.00" }], conv("20.00")),
        total: money([{ currency: "CNY", amount: "20.00" }], conv("20.00")),
      }),
    ],
    { mode: "converted", currency: "CNY" },
  );
  expect(bars.map((b) => b.height)).toEqual([1, 0.5]);
  expect(bars[0]).toMatchObject({ paidShare: 0, plannedShare: 0.75 });
  expect(bars[1]).toMatchObject({ paidShare: 0, plannedShare: 1, empty: false });
  expect(bars[0]?.planned).toEqual({ value: 30, amount: "30.00", partial: false });
});

test("没有展示币种时只画一个原币种，不跨币种相加", () => {
  const data = { display_currency: null, months };
  expect(originalCurrencies(months)).toEqual(["CNY", "JPY", "USD"]);
  expect(chartBasis(data)).toEqual({ mode: "original", currency: "CNY" });
  expect(chartBasis(data, "USD")).toEqual({ mode: "original", currency: "USD" });
  expect(chartBasis(data, "EUR")).toEqual({ mode: "original", currency: "CNY" });
  expect(chartBasis({ display_currency: "CNY", months })).toEqual({
    mode: "converted",
    currency: "CNY",
  });
  expect(chartBasis({ display_currency: null, months: [] })).toBeNull();

  const bars = monthBars(months, { mode: "original", currency: "USD" });
  expect(bars.map((b) => b.height)).toEqual([1, 0, 0, 0]);
  expect(amountOf(months[1]!.total, { mode: "original", currency: "USD" })).toBeNull();
});

test("币种未知的放在最后", () => {
  const ms = [
    month("2026-11", { total: money([{ currency: "(未知币种)", amount: "1" }], null) }),
    month("2026-12", { total: money([{ currency: "(未知币种)", amount: "1" }], null) }),
    month("2027-01", { total: money([{ currency: "USD", amount: "1" }], null) }),
  ];
  expect(originalCurrencies(ms)).toEqual(["USD", "(未知币种)"]);
});

test("下方面板的范围：24 个月内的月份，否则是未来一年", () => {
  const data = {
    description: "",
    display_currency: "CNY",
    today: "2026-12-09",
    months,
    next_year: { ...months[2]!, from: "2026-12-09", to: "2027-12-08" },
    overview: null,
  } as unknown as SpendingAnalytics;
  expect(rangeOf(data, "2026-11")).toMatchObject({ month: "2026-11", label: "2026 年 11 月" });
  expect(rangeOf(data, "2020-01")).toMatchObject({ month: null, label: "未来一年" });
  expect(rangeOf(data, undefined).breakdown).toBe(data.next_year);
});

test("首次滚动：目标列停在左侧约 22%，不超出两端", () => {
  expect(initialScrollLeft(528, 400, 1056)).toBe(440);
  expect(initialScrollLeft(44, 400, 1056)).toBe(0);
  expect(initialScrollLeft(1012, 400, 1056)).toBe(656);
  expect(initialScrollLeft(300, 1200, 1056)).toBe(0);
});

test("分类颜色按名称固定：认识的名称用对应配色，其余确定性散列", () => {
  expect(categoryColor("AI 工具")).toBe("ai");
  expect(categoryColor("开发")).toBe("dev");
  expect(categoryColor(null)).toBe("other");
  expect(categoryColor("未分类")).toBe("other");
  expect(categoryColor("其他")).toBe("other");
  const a = categoryColor("游戏");
  expect(categoryColor("游戏")).toBe(a);
  expect(a).not.toBe("other");
  // 不同月份里出现顺序不同，同一分类颜色也不变
  const names = ["游戏", "学习", "健身", "阅读", "云服务"];
  const first = names.map(categoryColor);
  expect([...names].reverse().map(categoryColor)).toEqual([...first].reverse());
});

function cat(
  id: string | null,
  name: string,
  amount: string | null,
  percent: number | null,
): AnalyticsCategory {
  return {
    category_id: id,
    name,
    count: 1,
    totals: [{ currency: "USD", amount: "1.00" }],
    converted: amount === null ? null : { currency: "CNY", amount, as_of: null, missing: false },
    percent,
  };
}

test("环形图：金额为正的分类首尾相接排成一圈", () => {
  const slices = categorySlices(
    [
      cat("c1", "AI 工具", "75.00", 75),
      cat("c2", "开发", "25.00", 25),
      cat(null, "未分类", "0.00", 0),
    ],
    { mode: "converted", currency: "CNY" },
  );
  expect(slices.map((s) => s.color)).toEqual(["ai", "dev", "other"]);
  const arcs = arcsOf(slices);
  expect(arcs).toEqual([
    { key: "c1", color: "ai", start: 0, size: 0.75 },
    { key: "c2", color: "dev", start: 0.75, size: 0.25 },
  ]);
});

test("环形图过渡：留下的弧插值，新的从零长出，消失的在原位收起", () => {
  const from: Arc[] = [
    { key: "a", color: "ai", start: 0, size: 0.5 },
    { key: "b", color: "dev", start: 0.5, size: 0.5 },
  ];
  const to: Arc[] = [
    { key: "a", color: "ai", start: 0, size: 0.8 },
    { key: "c", color: "net", start: 0.8, size: 0.2 },
  ];
  expect(tweenArcs(from, to, 0)).toEqual([
    { key: "a", color: "ai", start: 0, size: 0.5 },
    { key: "b", color: "dev", start: 0.5, size: 0.5 },
  ]);
  const mid = tweenArcs(from, to, 0.5);
  expect(mid.find((a) => a.key === "a")?.size).toBeCloseTo(0.65);
  expect(mid.find((a) => a.key === "c")).toMatchObject({ start: 0.8, size: 0.1 });
  expect(mid.find((a) => a.key === "b")?.size).toBeCloseTo(0.25);
  expect(tweenArcs(from, to, 1)).toEqual(to);
});

test("地址里的 ?month= 只接受合法的 YYYY-MM", () => {
  expect(validateSpendingSearch({ month: "2026-12" })).toEqual({ month: "2026-12" });
  expect(validateSpendingSearch({ month: "2026-13" })).toEqual({ month: undefined });
  expect(validateSpendingSearch({ month: "2026-00" })).toEqual({ month: undefined });
  expect(validateSpendingSearch({ month: "2026-1" })).toEqual({ month: undefined });
  expect(validateSpendingSearch({ month: 202612 })).toEqual({ month: undefined });
  expect(validateSpendingSearch({})).toEqual({ month: undefined });
});
