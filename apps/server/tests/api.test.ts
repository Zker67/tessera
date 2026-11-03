import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import { createCtx, getSubscriptionDetail, openDatabase, OWNER } from "@tessera/core";
import { PASSWORD, startServer, type TestServer } from "./helpers.ts";

let s: TestServer;
beforeAll(async () => {
  s = await startServer();
});
afterAll(() => s.close());

describe("REST API 与界面鉴权", () => {
  test("健康检查无需登录", async () => {
    const res = await fetch(`${s.baseUrl}/api/health`);
    expect(await res.json()).toEqual({ status: "ok", service: "tessera" });
  });

  test("未登录访问业务接口返回 401；密码错误不能登录", async () => {
    const anon = await fetch(`${s.baseUrl}/api/subscriptions`);
    expect(anon.status).toBe(401);
    expect(((await anon.json()) as any).error.code).toBe("unauthorized");
    const wrong = await fetch(`${s.baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "wrong-password" }),
    });
    expect(wrong.status).toBe(401);
    expect(wrong.headers.get("set-cookie")).toBeNull();
  });

  test("会话 Cookie 为 HttpOnly + SameSite=Lax；登出后失效", async () => {
    const login = await fetch(`${s.baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: PASSWORD }),
    });
    const setCookie = login.headers.get("set-cookie")!;
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
    const cookie = setCookie.split(";")[0]!;
    const session = await fetch(`${s.baseUrl}/api/auth/session`, { headers: { Cookie: cookie } });
    expect(await session.json()).toEqual({ authenticated: true, via: "cookie" });
    await fetch(`${s.baseUrl}/api/auth/logout`, { method: "POST", headers: { Cookie: cookie } });
    const after = await fetch(`${s.baseUrl}/api/subscriptions`, { headers: { Cookie: cookie } });
    expect(after.status).toBe(401);
  });

  test("跨站来源的写请求被拒绝", async () => {
    const res = await s.api("/api/records/tags", {
      method: "POST",
      json: { name: "evil" },
      headers: { Origin: "https://evil.example.com" },
    });
    expect(res.status).toBe(403);
  });

  test("通过界面接口新增、读取、更新、版本冲突与幂等重试", async () => {
    const svc = await s.api("/api/records/services", {
      method: "POST",
      json: { name: "示例服务", tags: ["写作"] },
    });
    expect(svc.status).toBe(201);
    const id = svc.body.id;
    const sub = await s.api("/api/records/subscriptions", {
      method: "POST",
      json: { service_id: id, plan_name: "Pro", usage_status: "active", end_at: "2099-12-31" },
      headers: { "Idempotency-Key": "ui-create-1" },
    });
    const retry = await s.api("/api/records/subscriptions", {
      method: "POST",
      json: { service_id: id, plan_name: "Pro", usage_status: "active", end_at: "2099-12-31" },
      headers: { "Idempotency-Key": "ui-create-1" },
    });
    expect(retry.status).toBe(200);
    expect(retry.body.id).toBe(sub.body.id);
    expect(retry.body.replayed).toBe(true);

    const updated = await s.api(`/api/records/subscriptions/${sub.body.id}`, {
      method: "PATCH",
      json: { version: 1, data: { notes: "新备注" } },
    });
    expect(updated.body.changed_fields).toEqual(["notes"]);
    const stale = await s.api(`/api/records/subscriptions/${sub.body.id}`, {
      method: "PATCH",
      json: { version: 1, data: { plan_name: "Max" } },
    });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe("version_conflict");
    expect(stale.body.error.details.current_version).toBe(2);

    const list = await s.api("/api/subscriptions?q=写作");
    expect(list.body.total).toBe(1);
    expect(list.body.items[0].availability).toBe("available");
    const detail = await s.api(`/api/subscriptions/${sub.body.id}`);
    expect(detail.body.subscription.notes).toBe("新备注");
  });

  test("校验失败返回字段级错误", async () => {
    const res = await s.api("/api/records/subscriptions", {
      method: "POST",
      json: { service_id: "svc_nope", end_at: "2027-02-30" },
    });
    expect(res.status).toBe(400);
    const fields = res.body.error.details.issues.map((i: any) => i.field);
    expect(fields).toContain("end_at");
  });

  test("元数据、费用、待处理事项、设置接口可用", async () => {
    const meta = await s.api("/api/meta");
    expect(meta.body.enums.usage_status).toContain("unknown");
    const schema = await s.api("/api/meta/payments");
    expect(schema.body.create_schema.required).toContain("amount");
    expect((await s.api("/api/spending")).body.actual.totals).toEqual([]);
    expect((await s.api("/api/upcoming?days=30")).body.window_days).toBe(30);
    const settings = await s.api("/api/settings", {
      method: "PATCH",
      json: { display_currency: "CNY" },
    });
    expect(settings.body.display_currency).toBe("CNY");
    expect(settings.body.ntfy_configured).toBe(false);
  });

  test("导出不包含访问令牌和会话", async () => {
    await s.token("read", "export-check");
    const res = await s.api("/api/export");
    const text = JSON.stringify(res.body);
    expect(res.body.format).toBe("tessera-export");
    expect(text).not.toContain("token_hash");
    expect(text).not.toContain("tsr_");
    expect(Object.keys(res.body.data)).not.toContain("access_tokens");
  });

  test("令牌列表不返回令牌明文或哈希", async () => {
    const res = await s.api("/api/tokens");
    expect(JSON.stringify(res.body)).not.toMatch(/token_hash|tsr_/);
  });

  test("AC-032：在线备份可以在独立实例中恢复，订阅、关系和提醒配置完整", async () => {
    const svc = await s.api("/api/records/services", {
      method: "POST",
      json: { name: "备份服务" },
    });
    const sub = await s.api("/api/records/subscriptions", {
      method: "POST",
      json: { service_id: svc.body.id, usage_status: "active", end_at: "2099-06-30" },
    });
    await s.api("/api/records/reminder_rules", {
      method: "POST",
      json: { subscription_id: sub.body.id, event_type: "expiry", lead_days: 10 },
    });
    const res = await s.api("/api/backup", { method: "POST" });
    expect(res.status).toBe(201);
    expect(res.body.file).toMatch(/tessera-.*\.db$/);

    // 用备份文件启动一个独立实例
    const restoredDir = mkdtempSync(join(tmpdir(), "tessera-restore-"));
    const restoredFile = join(restoredDir, "tessera.db");
    copyFileSync(res.body.file, restoredFile);
    const restored = openDatabase(restoredFile);
    try {
      const ctx = createCtx(restored, OWNER);
      const detail = getSubscriptionDetail(ctx, sub.body.id);
      expect(detail.subscription.service.name).toBe("备份服务");
      expect(detail.subscription.end_at).toBe("2099-06-30");
      expect(detail.reminder_rules.map((r) => r.lead_days)).toEqual([10]);
      expect(detail.reminder_jobs.some((j) => j.status === "pending")).toBe(true);
    } finally {
      restored.close();
      rmSync(restoredDir, { recursive: true, force: true });
    }
  });
});
