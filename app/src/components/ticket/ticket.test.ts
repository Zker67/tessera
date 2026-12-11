import { describe, expect, test } from "vite-plus/test";
import { compactMoney, daysUntil, plainAmount, shortDate } from "@/lib/format";
import type { BalanceView, SubscriptionView } from "@/lib/types";
import { sortTickets, ticketMeter, toTicket } from "./ticket";

const TODAY = "2026-12-02";

function sub(over: Partial<SubscriptionView> = {}): SubscriptionView {
  return {
    id: "sub_1",
    version: 1,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    service_id: "svc_1",
    account_id: null,
    display_name: null,
    plan_name: "Pro",
    source_type: "self_purchase",
    source_name: null,
    parent_subscription_id: null,
    parent_dependency: "independent",
    usage_status: "active",
    renewal_mode: "auto",
    renewal_checked_at: null,
    credit_based: "no",
    claim_deadline: null,
    activation_deadline: null,
    activated_at: null,
    start_at: null,
    end_at: null,
    validity_kind: "finite",
    next_charge_at: null,
    cancel_deadline: null,
    billing_cycle: "monthly",
    billing_cycle_months: null,
    cycle_anchor: null,
    current_price_amount: "20.00",
    current_price_currency: "USD",
    renewal_price_amount: null,
    renewal_price_currency: null,
    list_price_amount: null,
    list_price_currency: null,
    legacy_monthly_fee: null,
    legacy_actual_fee: null,
    legacy_currency: null,
    legacy_status: null,
    legacy_rollover_months: null,
    legacy_url: null,
    status_basis: null,
    rule_source: null,
    rule_checked_at: null,
    notes: null,
    archived_at: null,
    promo_end_at: null,
    service: {
      id: "svc_1",
      name: "Lumen",
      category_id: "cat_1",
      category_name: "AI 工具",
      tags: [],
      archived: false,
      preset_key: null,
      icon_key: null,
      brand_color: null,
    },
    account: null,
    parent: null,
    title: "Lumen · Pro",
    availability: "available",
    availability_basis: "",
    attention: [],
    next_event: { event_type: "charge", label: "预计扣费", at: "2026-12-12" },
    monthly_equivalent: { amount: "20", currency: "USD", basis: "current_price", explanation: "" },
    dates: {},
    auto_charge: false,
    converted_price: null,
    price_breakdown: null,
    ...over,
  };
}

describe("format", () => {
  test("天数按本机日历日计算", () => {
    expect(daysUntil("2026-12-02", TODAY)).toBe(0);
    expect(daysUntil("2026-12-05T08:00", TODAY)).toBe(3);
    expect(daysUntil("2027-01-01", TODAY)).toBe(30);
    expect(daysUntil(null, TODAY)).toBeNull();
  });
  test("短日期：今年只写月日", () => {
    expect(shortDate("2026-12-12", TODAY)).toBe("12-12");
    expect(shortDate("2027-01-31", TODAY)).toBe("2027-01-31");
  });
  test("金额只做格式化，不丢精度", () => {
    expect(plainAmount("1234.500000")).toBe("1,234.5");
    expect(plainAmount("20.00")).toBe("20");
    expect(plainAmount("0.000001")).toBe("0.000001");
    expect(compactMoney("98.00", "CNY")).toBe("¥98");
    expect(compactMoney("5", "SGD")).toBe("5 SGD");
    expect(compactMoney("5", null)).toBe("5（币种未知）");
    expect(compactMoney(null, "USD")).toBe("未知");
  });
});

describe("toTicket", () => {
  test("普通订阅：天数、事件简称、价格、分类", () => {
    const t = toTicket(sub(), TODAY);
    expect(t.stub).toEqual({ kind: "days", days: 10, event: "扣费" });
    expect(t.tone).toBe("normal");
    expect(t.event).toEqual({ label: "扣费", date: "12-12" });
    expect(t.price).toBe("$20/月");
    expect(t.cat).toBe("ai");
    expect(t.initial).toBe("L");
    expect(t.stamp).toBeNull();
  });
  test("3 天内变红，试用变黄，已到期变灰并盖章", () => {
    expect(
      toTicket(sub({ next_event: { event_type: "charge", label: "", at: "2026-12-05" } }), TODAY)
        .tone,
    ).toBe("urgent");
    expect(toTicket(sub({ usage_status: "trial" }), TODAY).tone).toBe("trial");
    const ended = toTicket(
      sub({ usage_status: "expired", next_event: null, end_at: "2026-10-31" }),
      TODAY,
    );
    expect(ended.tone).toBe("muted");
    expect(ended.stub).toEqual({ kind: "ended", date: "10-31" });
    expect(ended.stamp).toEqual({ kind: "ended", text: "已到期" });
  });
  test("需核对盖红章；没有日期显示未知", () => {
    const t = toTicket(sub({ availability: "needs_review", next_event: null }), TODAY);
    expect(t.stamp).toEqual({ kind: "review", text: "需核对" });
    expect(t.stub).toEqual({ kind: "unknown" });
  });
  test("价格未知、赠送、未知分类", () => {
    expect(toTicket(sub({ current_price_amount: null }), TODAY).price).toBe("价格未知");
    expect(toTicket(sub({ current_price_amount: null, source_type: "gift" }), TODAY).price).toBe(
      "赠送",
    );
    const other = toTicket(sub({ service: { ...sub().service, category_name: "游戏" } }), TODAY);
    expect(other.cat).toBe("other");
  });
});

describe("手动续费", () => {
  test("下一个事件是手动续费的付款日：票根写「付款」，续费方式原样带出", () => {
    const t = toTicket(
      sub({
        renewal_mode: "manual",
        next_event: { event_type: "manual_renewal", label: "手动续费", at: "2026-12-12" },
      }),
      TODAY,
    );
    expect(t.stub).toEqual({ kind: "days", days: 10, event: "付款" });
    expect(t.event).toEqual({ label: "付款", date: "12-12" });
    expect(t.renew).toBe("manual");
  });
});

describe("sortTickets", () => {
  test("按剩余天数排，没有日期其次，已结束和已归档最后", () => {
    const list = [
      sub({ id: "archived", archived_at: "2026-01-01", title: "A" }),
      sub({ id: "ended", usage_status: "expired", next_event: null, title: "B" }),
      sub({ id: "none", next_event: null, title: "C" }),
      sub({
        id: "late",
        next_event: { event_type: "expiry", label: "", at: "2027-03-01" },
        title: "D",
      }),
      sub({
        id: "soon",
        next_event: { event_type: "charge", label: "", at: "2026-12-03" },
        title: "E",
      }),
    ];
    expect(sortTickets(list, TODAY).map((s) => s.id)).toEqual([
      "soon",
      "late",
      "none",
      "ended",
      "archived",
    ]);
  });
});

function balance(
  over: Partial<BalanceView["entitlement"]>,
  value: number | null,
  stale = false,
): BalanceView {
  return {
    entitlement: {
      id: "ent_1",
      version: 1,
      created_at: "",
      updated_at: "",
      subscription_id: "sub_1",
      name: "消息",
      kind: "periodic",
      unit: "条",
      grant_amount: 2000,
      refresh_method: "subscription_cycle",
      next_refresh_at: null,
      rollover: "none",
      rollover_term_kind: "unknown",
      rollover_months: null,
      rollover_deadline: null,
      rollover_cap: null,
      rollover_notes: null,
      validity_condition: null,
      deduction_order: null,
      sync_status: "not_configured",
      sync_error: null,
      notes: null,
      ...over,
    },
    latest:
      value === null
        ? null
        : {
            id: "obs_1",
            version: 1,
            created_at: "",
            updated_at: "",
            entitlement_id: "ent_1",
            value,
            value_kind: "measured",
            observed_at: "2026-11-01",
            source_note: null,
            statement: "",
          },
    observation_count: value === null ? 0 : 1,
    history: [],
    batches: [],
    known_expiring: [],
    batch_coverage: "none",
    stale,
    stale_reason: null,
  };
}

describe("ticketMeter", () => {
  test("有余额和发放量：余额条", () => {
    expect(ticketMeter([balance({}, 1460)])).toEqual({
      kind: "level",
      value: "1,460",
      unit: "条",
      ratio: 0.73,
      over: false,
      stale: false,
    });
  });
  test("超过发放量：标出", () => {
    const m = ticketMeter([balance({ grant_amount: 100 }, 150)]);
    expect(m).toMatchObject({ kind: "level", ratio: 1, over: true });
  });
  test("余额未知不显示 0；不限量单独表达", () => {
    expect(ticketMeter([balance({}, null, true)])).toEqual({
      kind: "unknown",
      unit: "条",
      stale: true,
    });
    expect(
      ticketMeter([balance({ kind: "unlimited", unit: null, grant_amount: null }, null)]),
    ).toEqual({
      kind: "unlimited",
    });
    expect(ticketMeter([])).toBeNull();
  });
});

describe("优惠期", () => {
  const breakdown = {
    amount: "0.00",
    currency: "USD",
    free: true,
    regular_amount: "37.00",
    regular_currency: "USD",
    regular_basis: "renewal_price" as const,
    discount_percent: "100",
    promo_end_at: { value: "2027-09-17", precision: "date" as const, time_zone_assumed: null },
    promo_active: true,
    after_amount: "37.00",
    after_currency: "USD",
  };

  test("免费期：票根写现价 $0、划线原价和「免费至」", () => {
    const t = toTicket(
      sub({
        billing_cycle: "monthly",
        current_price_amount: "0.00",
        current_price_currency: "USD",
        price_breakdown: breakdown,
      }),
      TODAY,
    );
    expect(t.price).toBe("$0/月");
    expect(t.regular).toBe("$37/月");
    expect(t.promo).toBe("免费至 2027-09-17");
  });

  test("打折：写「优惠至」；优惠期已过不再显示标记；已到期不显示原价", () => {
    const half = { ...breakdown, amount: "5.00", free: false, discount_percent: "50" };
    expect(toTicket(sub({ price_breakdown: half }), TODAY).promo).toBe("优惠至 2027-09-17");
    expect(toTicket(sub({ price_breakdown: { ...half, promo_active: false } }), TODAY).promo).toBe(
      null,
    );
    expect(
      toTicket(sub({ usage_status: "expired", price_breakdown: half }), TODAY).regular,
    ).toBeNull();
  });
});
