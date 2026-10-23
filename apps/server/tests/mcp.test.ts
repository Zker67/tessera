import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { startServer, structured, type TestServer } from "./helpers.ts";

let s: TestServer;
let writer: Client;
let reader: Client;

beforeAll(async () => {
  s = await startServer();
  writer = await s.mcp(await s.token("write", "codex"));
  reader = await s.mcp(await s.token("read", "readonly-agent"));
});
afterAll(() => s.close());

const call = async (client: Client, name: string, args: Record<string, unknown> = {}) => {
  const result: any = await client.callTool({ name, arguments: args });
  return { isError: Boolean(result.isError), data: structured(result) };
};

describe("通用 MCP", () => {
  test("工具列表包含查询与写入工具，并带只读标注", async () => {
    const { tools } = await reader.listTools();
    const names = tools.map((t) => t.name);
    for (const n of [
      "search_services",
      "list_subscriptions",
      "get_subscription",
      "get_balances",
      "get_upcoming_events",
      "get_spending_summary",
      "get_service_links",
      "create_record",
      "update_record",
      "delete_record",
      "record_balance",
      "set_renewal_status",
      "describe_schema",
    ]) {
      expect(names).toContain(n);
    }
    expect(tools.find((t) => t.name === "list_subscriptions")!.annotations?.readOnlyHint).toBe(
      true,
    );
    expect(tools.find((t) => t.name === "delete_record")!.annotations?.destructiveHint).toBe(true);
  });

  test("无效令牌被拒绝（401）", async () => {
    const client = new Client({ name: "bad", version: "1" });
    await expect(
      client.connect(
        new StreamableHTTPClientTransport(new URL(`${s.baseUrl}/mcp`), {
          authProvider: { token: async () => "tsr_invalid" },
        }),
      ),
    ).rejects.toThrow();
  });

  test("MCP-A07 / AC-029：只读令牌写入被服务端拒绝，查询仍可进行", async () => {
    const write = await call(reader, "create_record", { type: "tags", data: { name: "x" } });
    expect(write.isError).toBe(true);
    expect(write.data.error.code).toBe("forbidden");
    const read = await call(reader, "list_records", { type: "tags" });
    expect(read.isError).toBe(false);
    expect(read.data.items.find((t: any) => t.name === "x")).toBeUndefined();
  });

  test("MCP-A01 / AC-025：Agent 新增服务和订阅，界面接口看到同一记录；更新、归档有明确结果", async () => {
    const svc = await call(writer, "create_record", {
      type: "services",
      data: { name: "MCP 示例服务", tags: ["翻译"] },
    });
    expect(svc.data.result).toBe("created");
    const acc = await call(writer, "create_record", {
      type: "accounts",
      data: { service_id: svc.data.id, alias: "工作账号" },
    });
    const sub = await call(writer, "create_record", {
      type: "subscriptions",
      data: {
        service_id: svc.data.id,
        account_id: acc.data.id,
        plan_name: "Team",
        usage_status: "active",
      },
    });
    const ui = await s.api(`/api/subscriptions/${sub.data.id}`);
    expect(ui.body.subscription.plan_name).toBe("Team");
    expect(ui.body.subscription.account.alias).toBe("工作账号");
    expect(ui.body.history[0].channel).toBe("mcp");
    expect(ui.body.history[0].actor).toBe("MCP · codex");

    const upd = await call(writer, "update_record", {
      type: "subscriptions",
      id: sub.data.id,
      version: 1,
      data: { plan_name: "Enterprise" },
    });
    expect(upd.data).toMatchObject({
      result: "updated",
      version: 2,
      changed_fields: ["plan_name"],
    });
    const archived = await call(writer, "delete_record", {
      type: "subscriptions",
      id: sub.data.id,
      version: 2,
    });
    expect(archived.data.result).toBe("archived");
    expect(archived.data.note).toContain("可以恢复");
    const listed = await s.api(`/api/subscriptions?service_id=${svc.data.id}`);
    expect(listed.body.total).toBe(0);
  });

  test("MCP-A02：维护标签和用途后，搜索立即反映", async () => {
    const svc = await call(writer, "create_record", {
      type: "services",
      data: { name: "录屏工具" },
    });
    await call(writer, "create_record", {
      type: "subscriptions",
      data: { service_id: svc.data.id, usage_status: "active" },
    });
    await call(writer, "create_record", {
      type: "use_cases",
      data: { service_id: svc.data.id, title: "录制会议" },
    });
    const found = await call(reader, "search_services", { q: "录制会议" });
    expect(found.data.items.map((r: any) => r.service.name)).toEqual(["录屏工具"]);
  });

  test("MCP-A03 / AC-026：超过单页上限时可继续取得全部结果，末页明确结束", async () => {
    const svc = await call(writer, "create_record", {
      type: "services",
      data: { name: "分页服务" },
    });
    for (let i = 0; i < 5; i++) {
      await call(writer, "create_record", {
        type: "subscriptions",
        data: { service_id: svc.data.id, display_name: `分页 ${i}` },
      });
    }
    const ids = new Set<string>();
    let cursor: string | null = null;
    let last: any;
    do {
      last = (
        await call(reader, "list_subscriptions", { service_id: svc.data.id, limit: 2, cursor })
      ).data;
      for (const item of last.items) ids.add(item.id);
      cursor = last.next_cursor;
    } while (cursor);
    expect(ids.size).toBe(5);
    expect(last.has_more).toBe(false);
    expect(last.total).toBe(5);
  });

  test("MCP-A05 / A06：付款重试只保留一条；相同 request_id 不同金额返回冲突", async () => {
    const svc = await call(writer, "create_record", {
      type: "services",
      data: { name: "付款服务" },
    });
    const sub = await call(writer, "create_record", {
      type: "subscriptions",
      data: { service_id: svc.data.id },
    });
    const data = {
      subscription_id: sub.data.id,
      amount: "9.99",
      currency: "USD",
      paid_at: "2027-01-01",
    };
    const a = await call(writer, "create_record", {
      type: "payments",
      data,
      request_id: "pay-xyz",
    });
    const b = await call(writer, "create_record", {
      type: "payments",
      data,
      request_id: "pay-xyz",
    });
    expect(b.data.id).toBe(a.data.id);
    expect(b.data.replayed).toBe(true);
    const c = await call(writer, "create_record", {
      type: "payments",
      data: { ...data, amount: "19.99" },
      request_id: "pay-xyz",
    });
    expect(c.isError).toBe(true);
    expect(c.data.error.code).toBe("idempotency_conflict");
    const list = await call(reader, "list_records", {
      type: "payments",
      filters: { subscription_id: sub.data.id },
    });
    expect(list.data.total).toBe(1);
  });

  test("MCP-A04 / A09：只改备注不影响余额；历史余额返回观测时间，不声称实时", async () => {
    const svc = await call(writer, "create_record", {
      type: "services",
      data: { name: "积分服务" },
    });
    const sub = await call(writer, "create_record", {
      type: "subscriptions",
      data: { service_id: svc.data.id },
    });
    const ent = await call(writer, "create_record", {
      type: "entitlements",
      data: { subscription_id: sub.data.id, name: "积分", unit: "credits" },
    });
    await call(writer, "record_balance", {
      entitlement_id: ent.data.id,
      value: 500,
      observed_at: "2027-10-20",
      request_id: "obs-1",
    });
    await call(writer, "update_record", {
      type: "entitlements",
      id: ent.data.id,
      version: 1,
      data: { notes: "改备注" },
    });
    const bal = await call(reader, "get_balances", { entitlement_id: ent.data.id });
    const latest = bal.data.items[0].latest;
    expect([latest.value, latest.observed_at, latest.value_kind]).toEqual([
      500,
      "2027-10-20",
      "user_recorded",
    ]);
    expect(latest.statement).toContain("截至 2027-10-20");
  });

  test("MCP-A08：读取后记录被界面修改，再写入返回版本冲突", async () => {
    const svc = await call(writer, "create_record", {
      type: "services",
      data: { name: "冲突服务" },
    });
    await s.api(`/api/records/services/${svc.data.id}`, {
      method: "PATCH",
      json: { version: 1, data: { notes: "界面改了" } },
    });
    const res = await call(writer, "update_record", {
      type: "services",
      id: svc.data.id,
      version: 1,
      data: { description: "Agent 改" },
    });
    expect(res.isError).toBe(true);
    expect(res.data.error.code).toBe("version_conflict");
    expect(res.data.error.details.current.notes).toBe("界面改了");
  });

  test("MCP-A10 / AC-022：标记关闭自动续费只报告记录更新，不声称服务商已取消", async () => {
    const svc = await call(writer, "create_record", {
      type: "services",
      data: { name: "续费服务" },
    });
    await call(writer, "create_record", {
      type: "links",
      data: {
        service_id: svc.data.id,
        kind: "cancel",
        label: "取消续费",
        url: "https://example.com/cancel",
      },
    });
    const sub = await call(writer, "create_record", {
      type: "subscriptions",
      data: {
        service_id: svc.data.id,
        usage_status: "active",
        auto_renew: "on",
        end_at: "2099-12-31",
      },
    });
    const links = await call(reader, "get_service_links", { subscription_id: sub.data.id });
    expect(links.data.links.find((l: any) => l.kind === "cancel").url).toBe(
      "https://example.com/cancel",
    );
    const res = await call(writer, "set_renewal_status", {
      subscription_id: sub.data.id,
      auto_renew: "off",
      version: 1,
      note: "用户已在官网关闭",
    });
    expect(res.data.vendor_action_performed).toBe(false);
    expect(res.data.note).toContain("没有向服务商执行任何取消操作");
    expect(res.data.record.auto_renew).toBe("off");
    const detail = await call(reader, "get_subscription", { id: sub.data.id });
    expect(detail.data.subscription.availability).toBe("available");
  });

  test("MCP-A11：删除仍被引用的分类时，按规则解除关系并报告", async () => {
    const cat = await call(writer, "create_record", {
      type: "categories",
      data: { name: "待删分类" },
    });
    const svc = await call(writer, "create_record", {
      type: "services",
      data: { name: "分类下的服务", category_id: cat.data.id },
    });
    const del = await call(writer, "delete_record", {
      type: "categories",
      id: cat.data.id,
      version: 1,
    });
    expect(del.data.affected[0]).toMatchObject({ entity_type: "services", count: 1 });
    const after = await call(reader, "get_record", { type: "services", id: svc.data.id });
    expect(after.data.category_id).toBeNull();
  });

  test("MCP-A12：通过 Agent 设置和停用提醒，与界面一致", async () => {
    const svc = await call(writer, "create_record", {
      type: "services",
      data: { name: "提醒服务" },
    });
    const sub = await call(writer, "create_record", {
      type: "subscriptions",
      data: { service_id: svc.data.id, usage_status: "active", end_at: "2099-12-31" },
    });
    const rule = await call(writer, "create_record", {
      type: "reminder_rules",
      data: { subscription_id: sub.data.id, event_type: "expiry", lead_days: 30 },
    });
    let jobs = await call(reader, "list_reminders", {
      subscription_id: sub.data.id,
      status: ["pending"],
    });
    expect(jobs.data.items.map((j: any) => j.event_type)).toEqual(["expiry"]);
    await call(writer, "update_record", {
      type: "reminder_rules",
      id: rule.data.id,
      version: 1,
      data: { enabled: false },
    });
    jobs = await call(reader, "list_reminders", {
      subscription_id: sub.data.id,
      status: ["pending"],
    });
    expect(jobs.data.items).toEqual([]);
    const ui = await s.api(`/api/subscriptions/${sub.data.id}`);
    expect(ui.body.reminder_rules[0].enabled).toBe(false);
  });

  test("describe_schema 返回字段、枚举和写入约定", async () => {
    const all = await call(reader, "describe_schema");
    expect(all.data.conventions.unknown).toContain("不要填 0");
    const subs = await call(reader, "describe_schema", { type: "subscriptions" });
    expect(Object.keys(subs.data.create_schema.properties)).toContain("legacy_monthly_fee");
  });

  test("吊销令牌后不能再访问", async () => {
    const token = await s.token("read", "temp");
    const list = await s.api("/api/tokens");
    const id = list.body.find((t: any) => t.name === "temp").id;
    await s.api(`/api/tokens/${id}/revoke`, { method: "POST" });
    const client = new Client({ name: "revoked", version: "1" });
    await expect(
      client.connect(
        new StreamableHTTPClientTransport(new URL(`${s.baseUrl}/mcp`), {
          authProvider: { token: async () => token },
        }),
      ),
    ).rejects.toThrow();
  });
});
