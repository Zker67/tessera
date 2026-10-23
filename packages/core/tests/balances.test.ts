import { afterEach, beforeEach, describe, expect, test } from "vite-plus/test";
import { getBalances, recordBalance } from "../src/domain/balances.ts";
import { createRecord, getRecord, updateRecord } from "../src/domain/records.ts";
import { createService, createSubscription, setup, type TestEnv } from "./helpers.ts";

let env: TestEnv;
let subId: string;
beforeEach(() => {
  env = setup("2027-10-23T02:00:00Z");
  subId = createSubscription(env.ctx, createService(env.ctx).id, { usage_status: "active" }).id;
});
afterEach(() => env.cleanup());

const ent = (data: Record<string, unknown>) =>
  createRecord(env.ctx, "entitlements", { subscription_id: subId, ...data });

describe("额度与余额", () => {
  test("AC-004：余额未知、余额 0、明确不限量分别表达", () => {
    const unknown = ent({ name: "积分 A", kind: "consumable", unit: "credits" });
    const zero = ent({ name: "积分 B", kind: "consumable", unit: "credits" });
    const unlimited = ent({ name: "对话次数", kind: "unlimited" });
    recordBalance(env.ctx, {
      entitlement_id: unknown.id,
      value: null,
      value_kind: "unknown",
      observed_at: null,
    });
    recordBalance(env.ctx, { entitlement_id: zero.id, value: 0, observed_at: "2027-10-22" });
    const views = getBalances(env.ctx, { subscription_id: subId });
    const byName = Object.fromEntries(views.map((v) => [v.entitlement.name, v]));
    expect(byName["积分 A"]!.latest!.value).toBeNull();
    expect(byName["积分 A"]!.latest!.statement).toContain("未知");
    expect(byName["积分 B"]!.latest!.value).toBe(0);
    expect(byName["对话次数"]!.entitlement.kind).toBe("unlimited");
    expect(byName["对话次数"]!.latest).toBeNull();
    expect(byName["对话次数"]!.stale).toBe(false);
    expect(unlimited.id).toBeTruthy();
  });

  test("AC-016：同一订阅的多种权益分别记录单位和规则", () => {
    ent({
      name: "每月积分",
      kind: "periodic",
      unit: "credits",
      grant_amount: 1000,
      refresh_method: "calendar_month",
    });
    ent({ name: "充值余额", kind: "consumable", unit: "credits" });
    ent({ name: "存储空间", kind: "capacity", unit: "GB", grant_amount: 100 });
    ent({ name: "席位", kind: "capacity", unit: "席位", grant_amount: 5 });
    const units = getBalances(env.ctx, { subscription_id: subId }).map((v) => [
      v.entitlement.name,
      v.entitlement.unit,
    ]);
    expect(units).toEqual([
      ["每月积分", "credits"],
      ["充值余额", "credits"],
      ["存储空间", "GB"],
      ["席位", "席位"],
    ]);
  });

  test("AC-017：跨过刷新日但没有新观测，旧观测保留并提示可能已变化，不伪装实时", () => {
    const e = ent({
      name: "月积分",
      kind: "periodic",
      unit: "点",
      grant_amount: 1000,
      refresh_method: "calendar_month",
      next_refresh_at: "2027-10-20",
    });
    recordBalance(env.ctx, {
      entitlement_id: e.id,
      value: 300,
      observed_at: "2027-10-15",
      source_note: "人工查看控制台",
    });
    const v = getBalances(env.ctx, { entitlement_id: e.id })[0]!;
    expect(v.latest!.value).toBe(300);
    expect(v.latest!.observed_at).toBe("2027-10-15");
    expect(v.latest!.statement).toBe("截至 2027-10-15，人工记录余额为 300 点");
    expect(v.stale).toBe(true);
    expect(v.stale_reason).toContain("刷新日");
  });

  test("AC-018：已知批次显示到期量；只有总余额时到期数量为未知", () => {
    const a = ent({ name: "积分", unit: "点" });
    recordBalance(env.ctx, { entitlement_id: a.id, value: 90, observed_at: "2027-10-22" });
    createRecord(env.ctx, "credit_batches", {
      entitlement_id: a.id,
      remaining_amount: 40,
      expires_at: "2027-10-30",
    });
    const b = ent({ name: "积分", unit: "点" });
    recordBalance(env.ctx, { entitlement_id: b.id, value: 90, observed_at: "2027-10-22" });
    const va = getBalances(env.ctx, { entitlement_id: a.id })[0]!;
    const vb = getBalances(env.ctx, { entitlement_id: b.id })[0]!;
    expect(va.known_expiring).toEqual([
      { batch_id: expect.any(String), amount: 40, expires_at: "2027-10-30" },
    ]);
    expect(va.batch_coverage).toBe("partial");
    expect(vb.known_expiring).toEqual([]);
    expect(vb.batch_coverage).toBe("none");
  });

  test("AC-019：滚存期限、上限、生效条件和不适用的充值额度分别保存", () => {
    const monthly = ent({
      name: "月积分",
      rollover: "supported",
      rollover_term_kind: "fixed_duration",
      rollover_months: 2,
      rollover_cap: 2000,
      validity_condition: "订阅失效后不可用",
      rollover_notes: "是否包含发放当月未说明",
    });
    const topup = ent({ name: "充值额度", rollover: "none" });
    const m = getRecord(env.ctx, "entitlements", monthly.id);
    expect([m.rollover_months, m.rollover_cap, m.validity_condition]).toEqual([
      2,
      2000,
      "订阅失效后不可用",
    ]);
    expect(getRecord(env.ctx, "entitlements", topup.id).rollover).toBe("none");
    const zeroMonths = ent({ name: "无滚存", rollover_months: 0 });
    const blank = ent({ name: "未填" });
    expect(getRecord(env.ctx, "entitlements", zeroMonths.id).rollover_months).toBe(0);
    expect(getRecord(env.ctx, "entitlements", blank.id).rollover_months).toBeNull();
  });

  test("AC-020：只改备注不改变余额观测时间；较旧的观测不覆盖较新的", () => {
    const e = ent({ name: "积分", unit: "点" });
    recordBalance(env.ctx, { entitlement_id: e.id, value: 500, observed_at: "2027-10-20" });
    env.clock.now = Temporal.Instant.from("2027-10-23T05:00:00Z");
    updateRecord(env.ctx, "entitlements", e.id, { notes: "补充说明" }, { version: 1 });
    let v = getBalances(env.ctx, { entitlement_id: e.id })[0]!;
    expect(v.latest!.observed_at).toBe("2027-10-20");
    const older = recordBalance(env.ctx, {
      entitlement_id: e.id,
      value: 800,
      observed_at: "2027-10-01",
    });
    expect(older.is_latest).toBe(false);
    v = getBalances(env.ctx, { entitlement_id: e.id })[0]!;
    expect(v.latest!.value).toBe(500);
    expect(v.observation_count).toBe(2);
  });

  test("AC-027：余额观测重试不产生重复快照", () => {
    const e = ent({ name: "积分" });
    const input = {
      entitlement_id: e.id,
      value: 10,
      observed_at: "2027-10-22",
      request_id: "obs-1",
    };
    const a = recordBalance(env.ctx, input);
    const b = recordBalance(env.ctx, input);
    expect(b.id).toBe(a.id);
    expect(b.replayed).toBe(true);
    expect(getBalances(env.ctx, { entitlement_id: e.id })[0]!.observation_count).toBe(1);
  });
});
