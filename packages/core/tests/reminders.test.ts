import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, test } from "vite-plus/test";
import * as t from "../src/db/schema.ts";
import { createRecord, deleteRecord, updateRecord } from "../src/domain/records.ts";
import {
  dueReminderJobs,
  listReminderJobs,
  markJobFailed,
  markJobSent,
  retryReminderJob,
  syncReminderJobs,
} from "../src/domain/reminders.ts";
import { listReminderJobPage } from "../src/domain/views.ts";
import { createService, createSubscription, setup, type TestEnv } from "./helpers.ts";

let env: TestEnv;
beforeEach(() => {
  env = setup("2027-12-01T00:00:00Z");
});
afterEach(() => env.cleanup());

describe("提醒", () => {
  test("到期前 7 天上午 9 点（默认时区）提醒；同一事件不重复创建", () => {
    const sub = createSubscription(env.ctx, createService(env.ctx).id, {
      usage_status: "active",
      end_at: "2027-12-31",
    });
    syncReminderJobs(env.ctx);
    syncReminderJobs(env.ctx);
    const jobs = listReminderJobs(env.ctx, { subscription_id: sub.id });
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.fire_at).toBe("2027-12-24T01:00:00Z");
    expect(jobs[0]!.status).toBe("pending");
  });

  test("AC-023：提醒任务保存在服务端，重启（重新打开数据库）后仍会执行", () => {
    const sub = createSubscription(env.ctx, createService(env.ctx).id, {
      usage_status: "active",
      end_at: "2027-12-31",
    });
    const reopened = env.reopen();
    env = reopened;
    reopened.clock.now = Temporal.Instant.from("2027-12-24T02:00:00Z");
    const due = dueReminderJobs(reopened.ctx);
    expect(due.map((j) => j.subscription_id)).toEqual([sub.id]);
    markJobSent(reopened.ctx, due[0]!.id);
    expect(dueReminderJobs(reopened.ctx)).toHaveLength(0);
  });

  test("AC-024：改到期日更新未发送任务，失败可重试，已发送历史保留", () => {
    const sub = createSubscription(env.ctx, createService(env.ctx).id, {
      usage_status: "active",
      end_at: "2027-12-31",
      next_charge_at: "2027-12-05",
      auto_renew: "on",
    });
    // 扣费提醒（12-02 09:00）已发送
    env.clock.now = Temporal.Instant.from("2027-12-02T02:00:00Z");
    const charge = dueReminderJobs(env.ctx).find((j) => j.event_type === "charge")!;
    markJobSent(env.ctx, charge.id);
    // 修改到期日
    updateRecord(env.ctx, "subscriptions", sub.id, { end_at: "2028-01-31" }, { version: 1 });
    const all = listReminderJobs(env.ctx, { subscription_id: sub.id });
    const expiry = all.filter((j) => j.event_type === "expiry");
    expect(expiry.map((j) => [j.event_at, j.status])).toEqual([
      ["2027-12-31", "cancelled"],
      ["2028-01-31", "pending"],
    ]);
    expect(all.find((j) => j.id === charge.id)!.status).toBe("sent");

    // 渠道失败 → 记录原因，按退避重试；手动重试立即可执行
    env.clock.now = Temporal.Instant.from("2028-01-24T02:00:00Z");
    const due = dueReminderJobs(env.ctx).find((j) => j.event_type === "expiry")!;
    markJobFailed(env.ctx, due.id, "ntfy 返回 503");
    let job = env.ctx.db.select().from(t.reminderJobs).where(eq(t.reminderJobs.id, due.id)).get()!;
    expect([job.status, job.attempts, job.last_error]).toEqual(["failed", 1, "ntfy 返回 503"]);
    expect(dueReminderJobs(env.ctx)).toHaveLength(0);
    retryReminderJob(env.ctx, due.id);
    expect(dueReminderJobs(env.ctx).map((j) => j.id)).toEqual([due.id]);
    markJobSent(env.ctx, due.id);
    job = env.ctx.db.select().from(t.reminderJobs).where(eq(t.reminderJobs.id, due.id)).get()!;
    expect(job.status).toBe("sent");
  });

  test("订阅级规则覆盖全局规则；停用的订阅级规则表示这一项不提醒", () => {
    const sub = createSubscription(env.ctx, createService(env.ctx).id, {
      usage_status: "active",
      end_at: "2027-12-31",
    });
    createRecord(env.ctx, "reminder_rules", {
      subscription_id: sub.id,
      event_type: "expiry",
      lead_days: 14,
      channel: "ntfy",
    });
    let pending = listReminderJobs(env.ctx, { subscription_id: sub.id, status: ["pending"] });
    expect(pending.map((j) => [j.channel, j.fire_at])).toEqual([["ntfy", "2027-12-17T01:00:00Z"]]);
    const rule = env.ctx.db
      .select()
      .from(t.reminderRules)
      .where(eq(t.reminderRules.subscription_id, sub.id))
      .get()!;
    updateRecord(env.ctx, "reminder_rules", rule.id, { enabled: false }, { version: 1 });
    pending = listReminderJobs(env.ctx, { subscription_id: sub.id, status: ["pending"] });
    expect(pending).toHaveLength(0);
  });

  test("归档订阅后取消其待发送提醒", () => {
    const sub = createSubscription(env.ctx, createService(env.ctx).id, {
      usage_status: "active",
      end_at: "2027-12-31",
    });
    expect(listReminderJobs(env.ctx, { status: ["pending"] })).toHaveLength(1);
    deleteRecord(env.ctx, "subscriptions", sub.id, { version: 1 });
    expect(listReminderJobs(env.ctx, { status: ["pending"] })).toHaveLength(0);
  });

  test("已知额度批次失效生成提醒，剩余 0 的不提醒", () => {
    const sub = createSubscription(env.ctx, createService(env.ctx).id, { usage_status: "active" });
    const e = createRecord(env.ctx, "entitlements", {
      subscription_id: sub.id,
      name: "积分",
      unit: "点",
    });
    createRecord(env.ctx, "credit_batches", {
      entitlement_id: e.id,
      remaining_amount: 40,
      expires_at: "2027-12-20",
    });
    createRecord(env.ctx, "credit_batches", {
      entitlement_id: e.id,
      remaining_amount: 0,
      expires_at: "2027-12-21",
    });
    const jobs = listReminderJobs(env.ctx, { status: ["pending"] }).filter(
      (j) => j.event_type === "credit_expiry",
    );
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.title).toContain("40 点");
  });

  test("提醒任务按渠道筛选、游标分页，倒序翻页不漏项不重复", () => {
    const svc = createService(env.ctx).id;
    for (const end_at of ["2027-12-20", "2027-12-25", "2027-12-31"]) {
      createSubscription(env.ctx, svc, { usage_status: "active", end_at });
    }
    createRecord(env.ctx, "reminder_rules", {
      event_type: "expiry",
      lead_days: 1,
      channel: "ntfy",
    });
    syncReminderJobs(env.ctx);

    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const page = listReminderJobPage(env.ctx, {
        channel: "in_app",
        order: "desc",
        limit: 2,
        cursor,
      });
      expect(page.total).toBe(3);
      expect(page.items.every((j) => j.channel === "in_app")).toBe(true);
      seen.push(...page.items.map((j) => j.fire_at));
      cursor = page.next_cursor;
      pages++;
    } while (cursor);
    expect(pages).toBe(2);
    expect(seen).toEqual([...seen].sort().reverse());
    expect(new Set(seen).size).toBe(3);
    expect(listReminderJobPage(env.ctx, { channel: "ntfy" }).total).toBe(3);
    expect(() => listReminderJobPage(env.ctx, { status: ["done"] })).toThrow();
  });
});
