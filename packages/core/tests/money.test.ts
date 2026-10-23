import { afterEach, beforeEach, describe, expect, test } from "vite-plus/test";
import { getSpendingSummary } from "../src/domain/money.ts";
import { createRecord, updateRecord } from "../src/domain/records.ts";
import { getSubscriptionDetail } from "../src/domain/views.ts";
import { createService, createSubscription, setup, type TestEnv } from "./helpers.ts";

let env: TestEnv;
beforeEach(() => {
  env = setup("2027-02-10T02:00:00Z");
});
afterEach(() => env.cleanup());

function pay(subscriptionId: string, data: Record<string, unknown>) {
  return createRecord(env.ctx, "payments", {
    subscription_id: subscriptionId,
    currency: "CNY",
    ...data,
  });
}

describe("费用口径", () => {
  test("AC-010：权益包 1200 CNY 只算一次，月均 100；子服务额外支付 0 且不重复计入", () => {
    const pass = createSubscription(env.ctx, createService(env.ctx, { name: "示例权益包" }).id, {
      usage_status: "active",
      source_type: "self_purchase",
      start_at: "2027-01-01",
      end_at: "2027-12-31",
    });
    pay(pass.id, {
      amount: "1200",
      paid_at: "2027-01-01",
      coverage_start: "2027-01-01",
      coverage_end: "2027-12-31",
    });
    const children = [1, 2, 3].map((i) =>
      createSubscription(env.ctx, createService(env.ctx, { name: `子服务 ${i}` }).id, {
        usage_status: "active",
        source_type: "bundle_pass",
        source_name: "示例权益包",
        parent_subscription_id: pass.id,
        parent_dependency: "independent",
      }),
    );
    const summary = getSpendingSummary(env.ctx);
    expect(summary.actual.totals).toEqual([{ currency: "CNY", amount: "1200.00" }]);
    expect(summary.monthly_equivalent.totals).toEqual([{ currency: "CNY", amount: "100.00" }]);
    const child = getSubscriptionDetail(env.ctx, children[0]!.id).subscription;
    expect(child.monthly_equivalent).toMatchObject({ amount: "0.00", basis: "included_in_parent" });
    expect(child.parent!.id).toBe(pass.id);
  });

  test("AC-012：1 月实付 1200，月均 100；预测单独显示，到期也不会变成已付款", () => {
    const sub = createSubscription(env.ctx, createService(env.ctx).id, {
      usage_status: "active",
      auto_renew: "on",
      start_at: "2027-01-01",
      end_at: "2027-12-31",
      next_charge_at: "2028-01-01",
      renewal_price_amount: "1200",
      renewal_price_currency: "CNY",
    });
    pay(sub.id, {
      amount: "1200",
      paid_at: "2027-01-05",
      coverage_start: "2027-01-01",
      coverage_end: "2027-12-31",
    });
    let s = getSpendingSummary(env.ctx);
    expect(s.actual.by_month).toEqual([
      { month: "2027-01", totals: [{ currency: "CNY", amount: "1200.00" }] },
    ]);
    expect(s.monthly_equivalent.totals[0]!.amount).toBe("100.00");
    expect(s.forecast.totals).toEqual([{ currency: "CNY", amount: "1200.00" }]);
    // 时间来到预测扣费日之后：实际支出不变
    env.clock.now = Temporal.Instant.from("2028-01-03T00:00:00Z");
    s = getSpendingSummary(env.ctx);
    expect(s.actual.totals).toEqual([{ currency: "CNY", amount: "1200.00" }]);
  });

  test("AC-013：首期 600、下期 1200、退款 100；改当前价格不改写历史", () => {
    const sub = createSubscription(env.ctx, createService(env.ctx).id, {
      usage_status: "active",
      auto_renew: "on",
      next_charge_at: "2027-06-01",
      current_price_amount: "600",
      current_price_currency: "CNY",
      renewal_price_amount: "1200",
      renewal_price_currency: "CNY",
      billing_cycle: "custom",
      billing_cycle_months: 6,
    });
    const first = pay(sub.id, { amount: "600", paid_at: "2027-01-01" });
    pay(sub.id, {
      kind: "refund",
      amount: "100",
      paid_at: "2027-01-20",
      refund_of_payment_id: first.id,
    });
    updateRecord(env.ctx, "subscriptions", sub.id, { current_price_amount: "800" }, { version: 1 });
    const s = getSpendingSummary(env.ctx);
    expect(s.actual.totals).toEqual([{ currency: "CNY", amount: "500.00" }]);
    expect(s.forecast.items).toMatchObject([{ amount: "1200.00", basis: "renewal_price" }]);
  });

  test("AC-014：无汇率时按币种分别汇总；设置汇率后换算保留原币和汇率依据", () => {
    const sub = createSubscription(env.ctx, createService(env.ctx).id);
    pay(sub.id, { amount: "20", currency: "USD", paid_at: "2027-01-02" });
    pay(sub.id, { amount: "100", currency: "CNY", paid_at: "2027-01-03" });
    let s = getSpendingSummary(env.ctx, { display_currency: "CNY" });
    expect(s.actual.totals).toEqual([
      { currency: "CNY", amount: "100.00" },
      { currency: "USD", amount: "20.00" },
    ]);
    expect(s.actual.converted!.amount).toBeNull();
    expect(s.actual.converted!.missing_rates).toEqual(["USD"]);
    createRecord(env.ctx, "exchange_rates", {
      base_currency: "USD",
      quote_currency: "CNY",
      rate: "7.1",
      as_of: "2027-01-01",
      source: "示例来源",
    });
    s = getSpendingSummary(env.ctx, { display_currency: "CNY" });
    expect(s.actual.converted).toMatchObject({
      amount: "242.00",
      currency: "CNY",
      rates_used: [{ from: "USD", rate: "7.10", as_of: "2027-01-01", source: "示例来源" }],
    });
    expect(s.actual.totals).toHaveLength(2);
  });

  test("AC-015：续费价格未知和续费状态未知列为待确认，不按 0 处理", () => {
    const svc = createService(env.ctx);
    createSubscription(env.ctx, svc.id, {
      usage_status: "active",
      auto_renew: "on",
      next_charge_at: "2027-03-01",
    });
    createSubscription(env.ctx, svc.id, {
      usage_status: "active",
      auto_renew: "unknown",
      next_charge_at: "2027-04-01",
    });
    const s = getSpendingSummary(env.ctx);
    expect(s.forecast.totals).toEqual([]);
    expect(s.forecast.pending.map((p: any) => p.reason)).toEqual([
      "自动续费开启，但续费价格未知",
      "续费状态未知，日期已知",
    ]);
  });

  test("待核对和没有日期的付款不计入实际支出，单独列出", () => {
    const sub = createSubscription(env.ctx, createService(env.ctx).id);
    pay(sub.id, { amount: "50" });
    pay(sub.id, { amount: "30", paid_at: "2027-01-01", confirmation: "pending" });
    const s = getSpendingSummary(env.ctx);
    expect(s.actual.totals).toEqual([]);
    expect(s.actual.undated_payments).toHaveLength(1);
    expect(s.actual.pending_payments).toHaveLength(1);
  });

  test("金额用十进制计算，不产生浮点误差；空币种不默认为 USD 或 CNY", () => {
    const sub = createSubscription(env.ctx, createService(env.ctx).id);
    pay(sub.id, { amount: "0.1", paid_at: "2027-01-01" });
    pay(sub.id, { amount: "0.2", paid_at: "2027-01-02" });
    createRecord(env.ctx, "payments", {
      subscription_id: sub.id,
      amount: "5",
      paid_at: "2027-01-03",
    });
    const s = getSpendingSummary(env.ctx);
    expect(s.actual.totals).toEqual([
      { currency: "(未知币种)", amount: "5.00" },
      { currency: "CNY", amount: "0.30" },
    ]);
  });
});
