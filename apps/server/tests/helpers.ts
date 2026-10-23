import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import {
  createCtx,
  ensureDefaultReminderRules,
  openDatabase,
  SYSTEM,
  type DatabaseHandle,
} from "@tessera/core";
import { createApp } from "../src/app.ts";
import { loadConfig, type ServerConfig } from "../src/config.ts";

export const PASSWORD = "correct-horse-battery";

export interface TestServer {
  baseUrl: string;
  handle: DatabaseHandle;
  config: ServerConfig;
  cookie: string;
  api(
    path: string,
    init?: RequestInit & { json?: unknown },
  ): Promise<{ status: number; body: any }>;
  token(scope: "read" | "write", name?: string): Promise<string>;
  mcp(token: string): Promise<Client>;
  close(): Promise<void>;
}

// 启动真实 HTTP 服务（随机端口 + 临时 SQLite 文件），不 mock Express 或数据库
export async function startServer(env: Record<string, string> = {}): Promise<TestServer> {
  const dir = mkdtempSync(join(tmpdir(), "tessera-server-"));
  const config = loadConfig({ TESSERA_PASSWORD: PASSWORD, TESSERA_DATA_DIR: dir, ...env });
  const handle = openDatabase(config.databaseFile);
  ensureDefaultReminderRules(createCtx(handle, SYSTEM));
  const server: Server = createApp({ handle, config }).listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;
  const clients: Client[] = [];

  const raw = async (path: string, init: RequestInit & { json?: unknown } = {}, cookie = "") => {
    const headers = new Headers(init.headers);
    if (cookie) headers.set("Cookie", cookie);
    if (init.json !== undefined) headers.set("Content-Type", "application/json");
    const res = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers,
      body: init.json !== undefined ? JSON.stringify(init.json) : init.body,
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null, headers: res.headers };
  };

  const login = await raw("/api/auth/login", { method: "POST", json: { password: PASSWORD } });
  const cookie = login.headers.get("set-cookie")!.split(";")[0]!;

  const ts: TestServer = {
    baseUrl,
    handle,
    config,
    cookie,
    api: (path, init) => raw(path, init, cookie),
    async token(scope, name = `${scope}-agent`) {
      const res = await raw("/api/tokens", { method: "POST", json: { name, scope } }, cookie);
      return res.body.token as string;
    },
    async mcp(token) {
      const client = new Client({ name: "tessera-test", version: "1.0.0" });
      await client.connect(
        new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
          authProvider: { token: async () => token },
        }),
      );
      clients.push(client);
      return client;
    },
    async close() {
      await Promise.allSettled(clients.map((c) => c.close()));
      await new Promise<void>((resolve) => server.close(() => resolve()));
      handle.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
  return ts;
}

export function structured(result: any): any {
  return result.structuredContent;
}
