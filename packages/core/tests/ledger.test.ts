import { afterEach, beforeEach, describe, expect, test } from "vite-plus/test";
import { addCalendarMonths, nextCycleDates } from "../src/domain/cycles.ts";
import { createRecord, getRecord, updateRecord } from "../src/domain/records.ts";
import { listReminderJobs } from "../src/domain/reminders.ts";
import { describeDate } from "../src/domain/values.ts";
import {
  getServiceLinks,
  getSubscriptionDetail,
  getUpcomingEvents,
  listSubscriptions,
  searchServices,
  setRenewalStatus,
} from "../src/domain/views.ts";
import { getSpendingSummary } from "../src/domain/money.ts";
import { createService, createSubscription, setup, type TestEnv } from "./helpers.ts";

let env: TestEnv;
beforeEach(() => {
  env = setup("2027-01-15T02:00:00Z");
});
afterEach(() => env.cleanup());

describe("订阅台账", () => {
  test("AC-001：完整信息保存后重新读取不丢失；没有额度的服务也能独立保存", () => {
    const cat = createRecord(env.ctx, "categories", { name: "效率" });
    const svc = createService(env.ctx, { category_id: cat.id, tags: ["录屏"] });
    createRecord(env.ctx, "use_cases", {
      service_id: svc.id,
      title: "录制产品演示视频",
      limitations: "免费版 5 分钟",
    });
    for (const kind of ["feature", "manage", "cancel"] as const) {
      createRecord(env.ctx, "links", {
        service_id: svc.id,
        kind,
        label: `${kind} 入口`,
        url: `https://example.com/${kind}`,
      });
    }
    const sub = createSubscription(env.ctx, svc.id, {
      plan_name: "Pro",
      start_at: "2027-01-01",
      end_at: "2027-12-31",
      usage_status: "active",
    });
    createRecord(env.ctx, "entitlements", {
      subscription_id: sub.id,
      name: "每月积分",
      kind: "periodic",
      unit: "credits",
      grant_amount: 1000,
    });
    const plain = createSubscription(env.ctx, createService(env.ctx, { name: "无额度服务" }).id);

    const detail = getSubscriptionDetail(env.ctx, sub.id);
    expect(detail.subscription.plan_name).toBe("Pro");
    expect(detail.subscription.service.category_name).toBe("效率");
    expect(detail.use_cases[0]!.title).toBe("录制产品演示视频");
    expect(detail.links.map((l) => l.kind).sort()).toEqual(["cancel", "feature", "manage"]);
    expect(detail.entitlements[0]!.entitlement.unit).toBe("credits");
    expect(getSubscriptionDetail(env.ctx, plain.id).entitlements).toEqual([]);
    expect(listSubscriptions(env.ctx, { category_id: cat.id }).total).toBe(1);
    expect(listSubscriptions(env.ctx, { q: "产品演示" }).total).toBe(1);
  });

  test("AC-002：同一服务的两个账号分别展示，修改一个不影响另一个", () => {
    const svc = createService(env.ctx);
    const personal = createRecord(env.ctx, "accounts", { service_id: svc.id, alias: "个人账号" });
    const work = createRecord(env.ctx, "accounts", { service_id: svc.id, alias: "工作账号" });
    const a = createSubscription(env.ctx, svc.id, {
      account_id: personal.id,
      plan_name: "Plus",
      end_at: "2027-06-30",
    });
    const b = createSubscription(env.ctx, svc.id, {
      account_id: work.id,
      plan_name: "Team",
      end_at: "2027-12-31",
    });
    updateRecord(env.ctx, "subscriptions", a.id, { end_at: "2027-07-31" }, { version: 1 });
    const list = listSubscriptions(env.ctx, { service_id: svc.id });
    expect(list.total).toBe(2);
    expect(getRecord(env.ctx, "subscriptions", b.id).end_at).toBe("2027-12-31");
    expect(
      listSubscriptions(env.ctx, { account_id: work.id }).items.map((i) => i.plan_name),
    ).toEqual(["Team"]);
  });

  test("AC-004：到期日未知与明确长期有效分别表达，空结束日不当作永久", () => {
    const svc = createService(env.ctx);
    const unknownEnd = createSubscription(env.ctx, svc.id, { usage_status: "active" });
    const perpetual = createSubscription(env.ctx, svc.id, {
      usage_status: "active",
      validity_kind: "perpetual",
    });
    const u = getSubscriptionDetail(env.ctx, unknownEnd.id).subscription;
    const p = getSubscriptionDetail(env.ctx, perpetual.id).subscription;
    expect(u.end_at).toBeNull();
    expect(u.validity_kind).toBe("unknown");
    expect(p.validity_kind).toBe("perpetual");
  });

  test("AC-006：有效期内关闭自动续费，仍可用；保留到期提醒，不再列为预计扣费", () => {
    const svc = createService(env.ctx);
    const sub = createSubscription(env.ctx, svc.id, {
      usage_status: "active",
      auto_renew: "on",
      start_at: "2027-01-01",
      end_at: "2027-12-31",
      next_charge_at: "2027-12-31",
      renewal_price_amount: "100",
      renewal_price_currency: "CNY",
    });
    expect(getSpendingSummary(env.ctx).forecast.items).toHaveLength(1);
    const res = setRenewalStatus(env.ctx, sub.id, { auto_renew: "off", version: 1 });
    expect(res.vendor_action_performed).toBe(false);
    expect(res.note).toContain("没有向服务商执行任何取消操作");
    const view = getSubscriptionDetail(env.ctx, sub.id).subscription;
    expect(view.availability).toBe("available");
    expect(view.end_at).toBe("2027-12-31");
    expect(getSpendingSummary(env.ctx).forecast.items).toHaveLength(0);
    const pending = listReminderJobs(env.ctx, { subscription_id: sub.id, status: ["pending"] });
    expect(pending.map((j) => j.event_type)).toEqual(["expiry"]);
  });

  test("AC-007：待激活不提前开始有效期；记录激活日期后才按明确规则处理", () => {
    const svc = createService(env.ctx);
    const sub = createSubscription(env.ctx, svc.id, {
      usage_status: "pending_activation",
      activation_deadline: "2027-03-31",
    });
    let view = getSubscriptionDetail(env.ctx, sub.id).subscription;
    expect(view.availability).toBe("pending");
    expect(view.start_at).toBeNull();
    expect(view.end_at).toBeNull();
    expect(
      listReminderJobs(env.ctx, { subscription_id: sub.id, status: ["pending"] }).map(
        (j) => j.event_type,
      ),
    ).toEqual(["activation_deadline"]);
    updateRecord(
      env.ctx,
      "subscriptions",
      sub.id,
      { usage_status: "active", activated_at: "2027-02-01", start_at: "2027-02-01" },
      { version: 1 },
    );
    view = getSubscriptionDetail(env.ctx, sub.id).subscription;
    expect(view.end_at).toBeNull();
    expect(
      listReminderJobs(env.ctx, { subscription_id: sub.id, status: ["pending"] }),
    ).toHaveLength(0);
  });

  test("AC-008：有效期、扣费、刷新和批次到期分别保存，改一个不覆盖其他", () => {
    const svc = createService(env.ctx);
    const sub = createSubscription(env.ctx, svc.id, {
      usage_status: "active",
      auto_renew: "on",
      start_at: "2027-01-01",
      end_at: "2027-12-31",
      next_charge_at: "2027-12-20",
    });
    const ent = createRecord(env.ctx, "entitlements", {
      subscription_id: sub.id,
      name: "月积分",
      refresh_method: "calendar_month",
      next_refresh_at: "2027-02-01",
    });
    createRecord(env.ctx, "credit_batches", {
      entitlement_id: ent.id,
      label: "充值",
      remaining_amount: 50,
      expires_at: "2027-03-15",
    });
    updateRecord(
      env.ctx,
      "subscriptions",
      sub.id,
      { next_charge_at: "2027-12-25" },
      { version: 1 },
    );
    const s = getRecord(env.ctx, "subscriptions", sub.id);
    expect([s.end_at, s.next_charge_at]).toEqual(["2027-12-31", "2027-12-25"]);
    expect(getRecord(env.ctx, "entitlements", ent.id).next_refresh_at).toBe("2027-02-01");
    const events = getUpcomingEvents(env.ctx, { days: 365 }).events.map((e) => e.event_type);
    expect(events).toEqual(["credit_expiry", "charge", "expiry"]);
  });

  test("AC-009：日历月月末对齐，不简单加 30 天；无时区日期标记采用的默认时区", () => {
    const base = Temporal.PlainDate.from("2027-01-31");
    expect(nextCycleDates(base, 1, "month_end", 2).map(String)).toEqual([
      "2027-02-28",
      "2027-03-31",
    ]);
    expect(addCalendarMonths(base, 1, "same_day").toString()).toBe("2027-02-28");
    expect(
      addCalendarMonths(Temporal.PlainDate.from("2028-01-31"), 1, "month_end").toString(),
    ).toBe("2028-02-29");
    expect(describeDate("2027-03-01", "Asia/Shanghai")).toEqual({
      value: "2027-03-01",
      precision: "date",
      time_zone_assumed: "Asia/Shanghai",
    });
    expect(describeDate("2027-03-01T10:00+09:00", "Asia/Shanghai")!.time_zone_assumed).toBeNull();

    const svc = createService(env.ctx);
    const sub = createSubscription(env.ctx, svc.id, {
      billing_cycle: "monthly",
      cycle_anchor: "month_end",
      next_charge_at: "2027-01-31",
    });
    expect(getSubscriptionDetail(env.ctx, sub.id).cycle_preview!.dates).toEqual([
      "2027-02-28",
      "2027-03-31",
      "2027-04-30",
    ]);
  });

  test("原台账状态按 RULE-003 映射，原值保留；矛盾时提示核对", () => {
    const svc = createService(env.ctx);
    const stopped = createSubscription(env.ctx, svc.id, {
      legacy_status: "已停止自动续费",
      end_at: "2027-12-31",
    });
    const rec = getRecord(env.ctx, "subscriptions", stopped.id);
    expect([rec.auto_renew, rec.legacy_status]).toEqual(["off", "已停止自动续费"]);
    const conflict = createSubscription(env.ctx, svc.id, {
      usage_status: "active",
      end_at: "2026-12-31",
    });
    const v = getSubscriptionDetail(env.ctx, conflict.id).subscription;
    expect(v.availability).toBe("needs_review");
    expect(v.usage_status).toBe("active");
    expect(v.attention.map((a) => a.code)).toContain("end_passed_status_active");
  });

  test("AC-011：父项到期时，子项按各自依赖规则处理，未知的进入待核对", () => {
    const pass = createService(env.ctx, { name: "示例权益包" });
    const parent = createSubscription(env.ctx, pass.id, {
      usage_status: "expired",
      end_at: "2026-12-31",
      source_type: "self_purchase",
    });
    const svc = createService(env.ctx, { name: "子服务" });
    const mk = (dep: string, end?: string) =>
      createSubscription(env.ctx, svc.id, {
        usage_status: "active",
        source_type: "bundle_pass",
        parent_subscription_id: parent.id,
        parent_dependency: dep,
        end_at: end,
      });
    const independent = mk("independent", "2027-06-30");
    const depends = mk("depends_on_parent");
    const unknown = mk("unknown");
    const av = (id: string) => getSubscriptionDetail(env.ctx, id).subscription.availability;
    expect(av(independent.id)).toBe("available");
    expect(av(depends.id)).toBe("unavailable");
    expect(av(unknown.id)).toBe("needs_review");
    expect(getSubscriptionDetail(env.ctx, parent.id).children).toHaveLength(3);
  });

  test("AC-021：按用途找服务，默认不混入已到期的服务", () => {
    const a = createService(env.ctx, { name: "服务 A" });
    const b = createService(env.ctx, { name: "服务 B" });
    createRecord(env.ctx, "use_cases", { service_id: a.id, title: "录屏" });
    createRecord(env.ctx, "use_cases", { service_id: b.id, title: "录屏" });
    createRecord(env.ctx, "links", {
      service_id: a.id,
      kind: "feature",
      label: "开始录屏",
      url: "https://a.example.com/record",
    });
    createSubscription(env.ctx, a.id, { usage_status: "active", end_at: "2027-12-31" });
    createSubscription(env.ctx, b.id, { usage_status: "expired", end_at: "2026-12-31" });
    const found = searchServices(env.ctx, { q: "录屏" });
    expect(found.items.map((r) => r.service.name)).toEqual(["服务 A"]);
    expect(found.items[0]!.feature_links[0]!.url).toBe("https://a.example.com/record");
    expect(searchServices(env.ctx, { q: "录屏", available_only: false }).items).toHaveLength(2);
  });

  test("订阅级入口覆盖服务级同类入口；原订阅地址作为待确认入口保留", () => {
    const svc = createService(env.ctx);
    createRecord(env.ctx, "links", {
      service_id: svc.id,
      kind: "manage",
      label: "默认管理页",
      url: "https://example.com/manage",
    });
    const sub = createSubscription(env.ctx, svc.id, { legacy_url: "https://example.com/old" });
    createRecord(env.ctx, "links", {
      service_id: svc.id,
      subscription_id: sub.id,
      kind: "manage",
      label: "工作区管理",
      url: "https://example.com/ws/manage",
    });
    const links = getServiceLinks(env.ctx, { subscription_id: sub.id }).links;
    expect(links.filter((l) => l.kind === "manage").map((l) => l.url)).toEqual([
      "https://example.com/ws/manage",
    ]);
    expect(links.find((l) => l.kind === "legacy")!.url).toBe("https://example.com/old");
  });
});
