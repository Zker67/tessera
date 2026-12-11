import { describe, expect, test } from "vite-plus/test";
import type { CalendarEntry } from "@/lib/types";
import type { BillingCalendar } from "@/lib/types";
import {
  cellMarks,
  entryActions,
  entryAmount,
  entryStatus,
  summaryView,
  unpaidEntries,
  visibleCalendar,
} from "./calendar-data";

function entry(
  over: Partial<CalendarEntry> & Pick<CalendarEntry, "kind" | "subscription_id">,
): CalendarEntry {
  return {
    date: "2026-12-09",
    service_id: "svc",
    title: "示例服务",
    amount: "20",
    currency: "USD",
    converted: null,
    payment_id: null,
    confirmation: null,
    renewal_mode: "auto",
    auto_charge: false,
    projected: false,
    event_type: null,
    event_label: null,
    preset_key: null,
    icon_key: null,
    brand_color: null,
    ...over,
  };
}

describe("格子标记", () => {
  test("1–3 个订阅全画；已付实色，预计半透明", () => {
    const marks = cellMarks([
      entry({ kind: "payment", subscription_id: "a" }),
      entry({ kind: "scheduled", subscription_id: "b" }),
    ]);
    expect(marks.icons.map((i) => [i.entry.subscription_id, i.planned])).toEqual([
      ["a", false],
      ["b", true],
    ]);
    expect(marks.extra).toBe(0);
    expect(marks.bills).toBe(2);
  });

  test("超过 3 个时画前 2 个 + 「+N」", () => {
    const marks = cellMarks(
      ["a", "b", "c", "d", "e"].map((id) => entry({ kind: "scheduled", subscription_id: id })),
    );
    expect(marks.icons).toHaveLength(2);
    expect(marks.extra).toBe(3);
  });

  test("同一订阅只画一个图标；事件不算账单；有 overdue 时亮红点", () => {
    const marks = cellMarks([
      entry({ kind: "overdue", subscription_id: "a" }),
      entry({ kind: "event", subscription_id: "a", event_label: "到期" }),
      entry({ kind: "event", subscription_id: "b", event_label: "取消截止" }),
    ]);
    expect(marks.icons.map((i) => i.entry.kind)).toEqual(["overdue", "event"]);
    expect(marks.overdue).toBe(true);
    expect(marks.bills).toBe(1);
  });
});

describe("状态胶囊", () => {
  test("付款看确认方式", () => {
    expect(
      entryStatus(entry({ kind: "payment", subscription_id: "a", confirmation: "auto" })).label,
    ).toBe("已自动记账");
    expect(
      entryStatus(entry({ kind: "payment", subscription_id: "a", confirmation: "pending" })).label,
    ).toBe("待核对");
    expect(
      entryStatus(entry({ kind: "payment", subscription_id: "a", confirmation: "user_confirmed" }))
        .label,
    ).toBe("已付款");
  });
  test("预计扣费分自动 / 手动；其他状态", () => {
    expect(
      entryStatus(entry({ kind: "scheduled", subscription_id: "a", auto_charge: true })).label,
    ).toBe("自动扣款");
    expect(entryStatus(entry({ kind: "scheduled", subscription_id: "a" })).label).toBe("手动付款");
    expect(entryStatus(entry({ kind: "overdue", subscription_id: "a" })).tone).toBe("bad");
    expect(entryStatus(entry({ kind: "unconfirmed", subscription_id: "a" })).label).toBe("待确认");
    expect(entryStatus(entry({ kind: "refund", subscription_id: "a" })).label).toBe("退款");
    expect(
      entryStatus(entry({ kind: "event", subscription_id: "a", event_label: "取消截止" })).label,
    ).toBe("取消截止");
  });
});

describe("手动续费（计划支出）", () => {
  test("planned 标为计划支出，已过付款日写明手动续费", () => {
    const planned = entryStatus(
      entry({ kind: "planned", subscription_id: "m", renewal_mode: "manual", projected: true }),
    );
    expect(planned).toMatchObject({ key: "planned", label: "计划支出", tone: "neutral" });
    expect(planned.hint).toContain("按周期推算的付款日");
    expect(
      entryStatus(entry({ kind: "overdue", subscription_id: "m", renewal_mode: "manual" })),
    ).toMatchObject({ label: "已过付款日", tone: "bad" });
    expect(entryStatus(entry({ kind: "overdue", subscription_id: "a" })).label).toBe("已过扣费日");
  });
  test("今天的计划支出可以就地付款，推算的不行；本月待付含计划支出", () => {
    const today = "2026-12-09";
    expect(
      entryActions(entry({ kind: "planned", subscription_id: "m", renewal_mode: "manual" }), today),
    ).toEqual({ paid: true, skip: true });
    expect(
      entryActions(
        entry({ kind: "planned", subscription_id: "m", renewal_mode: "manual", projected: true }),
        today,
      ),
    ).toBeNull();
    const cal = {
      days: [
        {
          date: "2026-12-09",
          entries: [
            entry({ kind: "payment", subscription_id: "p" }),
            entry({ kind: "planned", subscription_id: "m", renewal_mode: "manual" }),
            entry({ kind: "scheduled", subscription_id: "a" }),
          ],
        },
      ],
    } as BillingCalendar;
    expect(unpaidEntries(cal).map((e) => e.kind)).toEqual(["planned", "scheduled"]);
    expect(cellMarks(cal.days[0]!.entries).icons.map((i) => i.planned)).toEqual([
      false,
      true,
      true,
    ]);
  });
});

describe("就地操作", () => {
  const today = "2026-12-09";
  test("已过扣费日、待确认、今天的下次扣费日可以操作", () => {
    expect(
      entryActions(entry({ kind: "overdue", subscription_id: "a", date: "2026-12-01" }), today),
    ).toEqual({ paid: true, skip: true });
    expect(
      entryActions(entry({ kind: "unconfirmed", subscription_id: "a", date: "2026-12-20" }), today),
    ).not.toBeNull();
    expect(entryActions(entry({ kind: "scheduled", subscription_id: "a" }), today)).not.toBeNull();
  });
  test("推算的、以后的、已付的不能操作；自动记账的只能「这期没扣」", () => {
    expect(
      entryActions(entry({ kind: "scheduled", subscription_id: "a", projected: true }), today),
    ).toBeNull();
    expect(
      entryActions(entry({ kind: "scheduled", subscription_id: "a", date: "2026-12-10" }), today),
    ).toBeNull();
    expect(entryActions(entry({ kind: "payment", subscription_id: "a" }), today)).toBeNull();
    expect(
      entryActions(entry({ kind: "scheduled", subscription_id: "a", auto_charge: true }), today),
    ).toEqual({ paid: false, skip: true });
  });
});

describe("金额", () => {
  test("价格未知不写 0，币种未知写明", () => {
    expect(entryAmount({ amount: null, currency: null })).toBe("价格未知");
    expect(entryAmount({ amount: "12.50", currency: null })).toBe("12.5（币种未知）");
    expect(entryAmount({ amount: "145.03", currency: "CNY" })).toBe("CN¥145.03");
  });

  test("有展示币种时显示换算，缺汇率时列出来", () => {
    const view = summaryView({
      totals: [
        { currency: "USD", amount: "20" },
        { currency: "HUF", amount: "2990" },
      ],
      converted: {
        currency: "CNY",
        amount: null,
        partial_amount: "145.03",
        missing_rates: ["HUF"],
        rates_used: [],
        note: "",
      },
    });
    expect(view).toEqual({ kind: "converted", text: "CN¥145.03", missing: ["HUF"] });
  });

  test("没有展示币种时按币种分列，不相加；没有金额时不写 0", () => {
    expect(
      summaryView({
        totals: [
          { currency: "USD", amount: "20" },
          { currency: "CNY", amount: "98" },
        ],
        converted: null,
      }),
    ).toEqual({ kind: "lines", lines: ["US$20", "CN¥98"], missing: [] });
    expect(summaryView({ totals: [], converted: null })).toEqual({ kind: "none" });
  });
});

describe("费用性质：抵扣和免费", () => {
  const covered = {
    amount: "0.00",
    cost: "covered" as const,
    covered_by: "Lenny's Product Pass",
    regular_amount: "37.00",
    regular_currency: "USD",
  };

  test("照常画出来，带角标；不算账单笔数", () => {
    const marks = cellMarks([
      entry({ kind: "scheduled", subscription_id: "a", ...covered }),
      entry({ kind: "scheduled", subscription_id: "b", cost: "paid" }),
    ]);
    expect(marks.icons.map((i) => [i.entry.subscription_id, i.noCharge])).toEqual([
      ["a", true],
      ["b", false],
    ]);
    expect(marks.bills).toBe(1);
  });

  test("胶囊写抵扣来源，金额位写「抵扣」，没有操作按钮", () => {
    const future = entry({ kind: "scheduled", subscription_id: "a", ...covered });
    expect(entryStatus(future)).toMatchObject({
      key: "covered",
      label: "Lenny's Product Pass 抵扣",
      tone: "ok",
    });
    expect(entryStatus(future).hint).toContain("原价 $37");
    expect(entryAmount(future)).toBe("抵扣");
    expect(entryActions(future, "2026-12-09")).toBeNull();
    // 过去记的 0 元抵扣
    const past = entry({ kind: "payment", subscription_id: "a", confirmation: "auto", ...covered });
    expect(entryStatus(past).label).toBe("Lenny's Product Pass 抵扣");
    expect(entryStatus(past).hint).toContain("不计入已付");
    // 免费：没有来源
    const free = entry({ kind: "scheduled", subscription_id: "c", amount: "0.00", cost: "free" });
    expect(entryStatus(free)).toMatchObject({ key: "free", label: "免费" });
    expect(entryAmount(free)).toBe("免费");
  });

  test("不进本月待付；关掉显示时从格子和明细里滤掉", () => {
    const cal = {
      days: [
        {
          date: "2026-12-17",
          entries: [
            entry({ kind: "scheduled", subscription_id: "a", date: "2026-12-17", ...covered }),
            entry({ kind: "scheduled", subscription_id: "b", date: "2026-12-17", cost: "paid" }),
          ],
        },
        {
          date: "2026-12-20",
          entries: [
            entry({ kind: "scheduled", subscription_id: "a", date: "2026-12-20", ...covered }),
          ],
        },
      ],
    } as BillingCalendar;
    expect(unpaidEntries(cal).map((e) => e.subscription_id)).toEqual(["b"]);
    expect(visibleCalendar(cal, true)).toBe(cal);
    const hidden = visibleCalendar(cal, false);
    expect(hidden.days.map((d) => [d.date, d.entries.map((e) => e.subscription_id)])).toEqual([
      ["2026-12-17", ["b"]],
    ]);
  });
});
