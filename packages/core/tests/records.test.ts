import { afterEach, beforeEach, describe, expect, test } from "vite-plus/test";
import { DomainError } from "../src/domain/errors.ts";
import {
  createRecord,
  deleteRecord,
  getRecord,
  listRecords,
  updateRecord,
} from "../src/domain/records.ts";
import { createService, createSubscription, setup, type TestEnv } from "./helpers.ts";
import * as t from "../src/db/schema.ts";
import { eq } from "drizzle-orm";

let env: TestEnv;
beforeEach(() => {
  env = setup();
});
afterEach(() => env.cleanup());

function expectError(fn: () => unknown, code: string) {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(DomainError);
    expect((e as DomainError).code).toBe(code);
    return e as DomainError;
  }
  throw new Error(`应当抛出 ${code}`);
}

describe("通用增删改查", () => {
  test("缺少名称时给出字段级校验提示", () => {
    const err = expectError(
      () => createRecord(env.ctx, "services", { name: "" }),
      "validation_failed",
    );
    expect(JSON.stringify(err.details)).toContain("name");
  });

  test("未知字段被拒绝，而不是被静默忽略", () => {
    const err = expectError(
      () => createRecord(env.ctx, "services", { name: "X", colour: "red" }),
      "validation_failed",
    );
    expect(err.message).toContain("colour");
  });

  test("MCP-A04：只更新备注时，其他字段保持不变", () => {
    const svc = createService(env.ctx);
    const sub = createSubscription(env.ctx, svc.id, {
      plan_name: "Pro",
      end_at: "2027-12-31",
      current_price_amount: "20",
      current_price_currency: "usd",
    });
    const updated = updateRecord(
      env.ctx,
      "subscriptions",
      sub.id,
      { notes: "备注" },
      { version: 1 },
    );
    expect(updated.result).toBe("updated");
    expect(updated.changed_fields).toEqual(["notes"]);
    expect(updated.record!.plan_name).toBe("Pro");
    expect(updated.record!.end_at).toBe("2027-12-31");
    expect(updated.record!.current_price_amount).toBe("20.00");
    expect(updated.record!.current_price_currency).toBe("USD");
  });

  test("显式 null 清空可空字段；相同内容返回 unchanged 且不增加版本", () => {
    const svc = createService(env.ctx, { description: "简介" });
    const cleared = updateRecord(
      env.ctx,
      "services",
      svc.id,
      { description: null },
      { version: 1 },
    );
    expect(cleared.record!.description).toBeNull();
    const again = updateRecord(env.ctx, "services", svc.id, { description: null }, { version: 2 });
    expect(again.result).toBe("unchanged");
    expect(again.version).toBe(2);
  });

  test("必填字段不能被清空", () => {
    const svc = createService(env.ctx);
    expectError(
      () => updateRecord(env.ctx, "services", svc.id, { name: null }, { version: 1 }),
      "validation_failed",
    );
  });

  test("AC-028：基于过期版本的更新返回冲突，不覆盖另一端的新修改", () => {
    const svc = createService(env.ctx);
    updateRecord(env.ctx, "services", svc.id, { notes: "另一端写入" }, { version: 1 });
    const err = expectError(
      () =>
        updateRecord(env.ctx, "services", svc.id, { description: "旧页面提交" }, { version: 1 }),
      "version_conflict",
    );
    expect((err.details.current as any).notes).toBe("另一端写入");
    expect(getRecord(env.ctx, "services", svc.id).description).toBeNull();
  });

  test("MCP-A05 / AC-027：相同 request_id 重试不产生重复记录，返回同一 ID", () => {
    const svc = createService(env.ctx);
    const sub = createSubscription(env.ctx, svc.id);
    const input = {
      subscription_id: sub.id,
      amount: "100",
      currency: "CNY",
      paid_at: "2027-01-02",
    };
    const first = createRecord(env.ctx, "payments", input, { request_id: "pay-1" });
    const retry = createRecord(env.ctx, "payments", input, { request_id: "pay-1" });
    expect(retry.id).toBe(first.id);
    expect(retry.replayed).toBe(true);
    expect(listRecords(env.ctx, "payments", { filters: { subscription_id: sub.id } }).total).toBe(
      1,
    );
  });

  test("MCP-A06：相同 request_id 但内容不同返回冲突，不新增", () => {
    const svc = createService(env.ctx);
    const sub = createSubscription(env.ctx, svc.id);
    createRecord(
      env.ctx,
      "payments",
      { subscription_id: sub.id, amount: "100", currency: "CNY" },
      { request_id: "pay-1" },
    );
    expectError(
      () =>
        createRecord(
          env.ctx,
          "payments",
          { subscription_id: sub.id, amount: "200", currency: "CNY" },
          { request_id: "pay-1" },
        ),
      "idempotency_conflict",
    );
    expect(listRecords(env.ctx, "payments").total).toBe(1);
  });

  test("不同身份使用相同 request_id 互不影响", () => {
    const svc = createService(env.ctx);
    const agent = env.as({ channel: "mcp", id: "tok_1", label: "agent" });
    const a = createRecord(env.ctx, "tags", { name: "a" }, { request_id: "same" });
    const b = createRecord(agent, "tags", { name: "b" }, { request_id: "same" });
    expect(a.id).not.toBe(b.id);
    expect(svc.id).toBeTruthy();
  });

  test("MCP-A11：删除仍被引用的分类时，服务改为未分类而不是被删除", () => {
    const cat = createRecord(env.ctx, "categories", { name: "视频" });
    const svc = createService(env.ctx, { category_id: cat.id });
    const result = deleteRecord(env.ctx, "categories", cat.id, { version: 1 });
    expect(result.result).toBe("deleted");
    expect(result.affected).toEqual([{ entity_type: "services", count: 1, ids: [svc.id] }]);
    expect(getRecord(env.ctx, "services", svc.id).category_id).toBeNull();
  });

  test("删除仍有订阅的账号会被拒绝，并列出依赖", () => {
    const svc = createService(env.ctx);
    const acc = createRecord(env.ctx, "accounts", { service_id: svc.id, alias: "个人" });
    const sub = createSubscription(env.ctx, svc.id, { account_id: acc.id });
    const err = expectError(
      () => deleteRecord(env.ctx, "accounts", acc.id, { version: 1, mode: "delete" }),
      "dependency_conflict",
    );
    expect(JSON.stringify(err.details)).toContain(sub.id);
  });

  test("AC-025：订阅默认归档，可恢复；硬删除会一并删除自己的权益和付款并说明", () => {
    const svc = createService(env.ctx);
    const sub = createSubscription(env.ctx, svc.id);
    createRecord(env.ctx, "entitlements", { subscription_id: sub.id, name: "积分" });
    createRecord(env.ctx, "payments", { subscription_id: sub.id, amount: "1", currency: "USD" });
    const archived = deleteRecord(env.ctx, "subscriptions", sub.id, { version: 1 });
    expect(archived.result).toBe("archived");
    expect(listRecords(env.ctx, "subscriptions").total).toBe(0);
    expect(listRecords(env.ctx, "subscriptions", { include_archived: true }).total).toBe(1);
    const restored = deleteRecord(env.ctx, "subscriptions", sub.id, {
      version: 2,
      mode: "restore",
    });
    expect(restored.result).toBe("restored");
    const deleted = deleteRecord(env.ctx, "subscriptions", sub.id, { version: 3, mode: "delete" });
    expect(deleted.result).toBe("deleted");
    expect(deleted.affected!.map((a) => a.entity_type).sort()).toEqual([
      "entitlements",
      "payments",
    ]);
    expect(listRecords(env.ctx, "payments").total).toBe(0);
  });

  test("AC-026：游标分页不漏项、不重复，末页明确结束", () => {
    for (let i = 0; i < 7; i++) createRecord(env.ctx, "tags", { name: `t${i}` });
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const page = listRecords(env.ctx, "tags", { limit: 3, cursor });
      expect(page.total).toBe(7);
      seen.push(...page.items.map((i) => i.id));
      cursor = page.next_cursor;
      pages++;
      if (!page.has_more) expect(page.next_cursor).toBeNull();
    } while (cursor);
    expect(pages).toBe(3);
    expect(new Set(seen).size).toBe(7);
  });

  test("AC-030：重要写入记录操作者、入口、时间和变更内容", () => {
    const svc = createService(env.ctx);
    const agent = env.as({ channel: "mcp", id: "tok_1", label: "MCP · agent" });
    const sub = createSubscription(agent, svc.id, { end_at: "2027-06-30" });
    updateRecord(
      env.ctx,
      "subscriptions",
      sub.id,
      { end_at: "2027-12-31", auto_renew: "off" },
      { version: 1 },
    );
    const log = env.ctx.db.select().from(t.auditLog).where(eq(t.auditLog.entity_id, sub.id)).all();
    expect(log.map((l) => [l.action, l.channel])).toEqual([
      ["create", "mcp"],
      ["update", "ui"],
    ]);
    expect(log[1]!.changes).toMatchObject({
      end_at: ["2027-06-30", "2027-12-31"],
      auto_renew: ["unknown", "off"],
    });
  });

  test("服务标签按完整列表替换，改名后关系不丢", () => {
    const svc = createService(env.ctx, { tags: ["录屏", "视频"] });
    expect(getRecord(env.ctx, "services", svc.id).tags).toEqual(["录屏", "视频"]);
    const tag = listRecords(env.ctx, "tags").items.find((x) => x.name === "录屏")!;
    updateRecord(env.ctx, "tags", tag.id, { name: "屏幕录制" }, { version: 1 });
    expect(getRecord(env.ctx, "services", svc.id).tags).toEqual(["视频", "屏幕录制"].sort());
    updateRecord(env.ctx, "services", svc.id, { tags: [] }, { version: 1 });
    expect(getRecord(env.ctx, "services", svc.id).tags).toEqual([]);
  });

  test("账号必须属于订阅的服务", () => {
    const a = createService(env.ctx, { name: "A" });
    const b = createService(env.ctx, { name: "B" });
    const acc = createRecord(env.ctx, "accounts", { service_id: b.id, alias: "工作" });
    expectError(
      () => createSubscription(env.ctx, a.id, { account_id: acc.id }),
      "validation_failed",
    );
  });
});
