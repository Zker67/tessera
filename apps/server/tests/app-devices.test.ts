import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import { PASSWORD, startServer, type TestServer } from "./helpers.ts";

let s: TestServer;
beforeAll(async () => {
  s = await startServer();
});
afterAll(() => s.close());

interface Res {
  status: number;
  body: any;
}

interface CallInit {
  method?: string;
  json?: unknown;
  token?: string;
  headers?: Record<string, string>;
}

// 不带 Cookie 的请求，模拟原生 App
async function call(path: string, init: CallInit = {}, base = s.baseUrl): Promise<Res> {
  const headers = new Headers(init.headers);
  if (init.token !== undefined) headers.set("Authorization", `Bearer ${init.token}`);
  if (init.json !== undefined) headers.set("Content-Type", "application/json");
  const res = await fetch(`${base}${path}`, {
    method: init.method ?? "GET",
    headers,
    body: init.json !== undefined ? JSON.stringify(init.json) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

function issue(name = "测试手机", platform = "android", base = s.baseUrl): Promise<Res> {
  return call(
    "/api/auth/app-token",
    { method: "POST", json: { password: PASSWORD, device_name: name, platform } },
    base,
  );
}

describe("App 设备令牌", () => {
  test("用访问密码换取 tsa_ 令牌，返回设备信息但不含哈希", async () => {
    const res = await issue("Pixel 测试机", "android");
    expect(res.status).toBe(201);
    expect(res.body.token).toMatch(/^tsa_/);
    expect(res.body.device).toMatchObject({
      name: "Pixel 测试机",
      platform: "android",
      last_used_at: null,
      revoked_at: null,
    });
    expect(res.body.device.id).toMatch(/^dev_/);
    expect(res.body.device).not.toHaveProperty("token_hash");
  });

  test("密码错误返回 401；参数不合法返回 400", async () => {
    const wrong = await call("/api/auth/app-token", {
      method: "POST",
      json: { password: "wrong-password", device_name: "x", platform: "android" },
    });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error.code).toBe("unauthorized");
    const badPlatform = await call("/api/auth/app-token", {
      method: "POST",
      json: { password: PASSWORD, device_name: "x", platform: "ios" },
    });
    expect(badPlatform.status).toBe(400);
    expect(badPlatform.body.error.code).toBe("validation_failed");
    const longName = await call("/api/auth/app-token", {
      method: "POST",
      json: { password: PASSWORD, device_name: "名".repeat(81), platform: "windows" },
    });
    expect(longName.status).toBe(400);
  });

  test("Bearer 令牌可以读写业务接口，写请求不需要 Origin", async () => {
    const { body } = await issue("读写测试", "windows");
    const list = await call("/api/subscriptions", { token: body.token });
    expect(list.status).toBe(200);
    expect(Array.isArray(list.body.items)).toBe(true);
    const created = await call("/api/records/tags", {
      method: "POST",
      token: body.token,
      json: { name: "App 写入" },
    });
    expect(created.status).toBe(201);
    // 即使带了其他站点的 Origin，Bearer 请求也不按 Cookie 规则拦截
    const withOrigin = await call("/api/records/tags", {
      method: "POST",
      token: body.token,
      json: { name: "App 写入 2" },
      headers: { Origin: "https://other.example.com" },
    });
    expect(withOrigin.status).toBe(201);
    // 业务写入的入口记为界面
    const audit = await s.api(`/api/audit?entity_type=tags&entity_id=${created.body.id}`);
    expect(audit.body[0].channel).toBe("ui");
  });

  test("session 返回 via 与 device_id；使用后记录 last_used_at", async () => {
    const { body } = await issue("会话测试", "other");
    const session = await call("/api/auth/session", { token: body.token });
    expect(session.body).toEqual({ authenticated: true, via: "app", device_id: body.device.id });
    const devices = await call("/api/app-devices", { token: body.token });
    const me = devices.body.find((d: any) => d.id === body.device.id);
    expect(me.last_used_at).not.toBeNull();
    const bad = await call("/api/auth/session", { token: "tsa_not-a-real-token" });
    expect(bad.body).toEqual({ authenticated: false, via: null });
    const anon = await call("/api/auth/session");
    expect(anon.body).toEqual({ authenticated: false, via: null });
  });

  test("有 Authorization 头时不回退到 Cookie", async () => {
    const res = await s.api("/api/subscriptions", {
      headers: { Authorization: "Bearer tsa_invalid" },
    });
    expect(res.status).toBe(401);
    expect(res.body.error.message).toContain("访问令牌无效或已吊销");
    const malformed = await s.api("/api/subscriptions", {
      headers: { Authorization: "Basic xyz" },
    });
    expect(malformed.status).toBe(401);
  });

  test("吊销后令牌失效；重复吊销保持原吊销时间；创建和吊销写入操作历史", async () => {
    const { body } = await issue("待吊销", "android");
    const revoked = await s.api(`/api/app-devices/${body.device.id}/revoke`, { method: "POST" });
    expect(revoked.status).toBe(200);
    expect(revoked.body.revoked_at).not.toBeNull();
    const again = await s.api(`/api/app-devices/${body.device.id}/revoke`, { method: "POST" });
    expect(again.body.revoked_at).toBe(revoked.body.revoked_at);
    const after = await call("/api/subscriptions", { token: body.token });
    expect(after.status).toBe(401);
    const audit = await s.api(`/api/audit?entity_type=app_devices&entity_id=${body.device.id}`);
    expect(audit.body.map((e: any) => e.action).sort()).toEqual(["create", "revoke"]);
    const missing = await s.api("/api/app-devices/dev_missing/revoke", { method: "POST" });
    expect(missing.status).toBe(404);
  });

  test("带令牌登出即吊销本设备", async () => {
    const { body } = await issue("登出测试", "windows");
    const out = await call("/api/auth/logout", { method: "POST", token: body.token });
    expect(out.body).toEqual({ authenticated: false });
    const after = await call("/api/subscriptions", { token: body.token });
    expect(after.status).toBe(401);
    const list = await s.api("/api/app-devices");
    expect(list.body.find((d: any) => d.id === body.device.id).revoked_at).not.toBeNull();
  });

  test("MCP 令牌不能访问 /api；App 令牌不能访问 /mcp", async () => {
    const mcpToken = await s.token("write");
    const api = await call("/api/subscriptions", { token: mcpToken });
    expect(api.status).toBe(401);
    const { body } = await issue("越权测试", "android");
    const mcp = await fetch(`${s.baseUrl}/mcp`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${body.token}`,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(mcp.status).toBe(401);
  });

  test("导出不包含 App 设备", async () => {
    await issue("导出测试", "android");
    const res = await s.api("/api/export");
    expect(res.status).toBe(200);
    expect(res.body.data).not.toHaveProperty("app_devices");
    expect(JSON.stringify(res.body)).not.toContain("tsa_");
  });
});

describe("App 换取令牌与界面登录共用限速", () => {
  test("同一来源 10 分钟内合计超过 10 次后被拒绝", async () => {
    // 独立服务实例；startServer 内部已登录 1 次
    const t = await startServer();
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 4; i++) {
        const login = await fetch(`${t.baseUrl}/api/auth/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ password: PASSWORD }),
        });
        statuses.push(login.status);
      }
      for (let i = 0; i < 5; i++) {
        statuses.push((await issue(`限速 ${i}`, "android", t.baseUrl)).status);
      }
      expect(statuses.every((code) => code === 200 || code === 201)).toBe(true);
      // 第 11 次
      const blocked = await issue("限速超额", "android", t.baseUrl);
      expect(blocked.status).toBe(401);
      expect(blocked.body.error.message).toContain("尝试次数过多");
      const blockedLogin = await fetch(`${t.baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: PASSWORD }),
      });
      expect(blockedLogin.status).toBe(401);
    } finally {
      await t.close();
    }
  });
});
