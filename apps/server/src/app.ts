import { existsSync } from "node:fs";
import { join } from "node:path";
import express, { type Express, type Request } from "express";
import {
  createCtx,
  createSession,
  deleteSession,
  DomainError,
  getHealth,
  OWNER,
  passwordMatches,
  SESSION_DAYS,
  SYSTEM,
  verifySession,
  type DatabaseHandle,
} from "@tessera/core";
import type { ServerConfig } from "./config.ts";
import { errorHandler, handle, readCookie } from "./http.ts";
import { mcpHandlers } from "./mcp.ts";
import { apiRouter } from "./routes.ts";

const COOKIE = "tessera_session";

export interface AppDeps {
  handle: DatabaseHandle;
  config: ServerConfig;
}

// 登录失败限速：同一来源每 10 分钟最多 10 次
function loginLimiter() {
  const attempts = new Map<string, { count: number; reset: number }>();
  return (req: Request) => {
    const key = req.ip ?? "unknown";
    const now = Date.now();
    const entry = attempts.get(key);
    if (!entry || entry.reset < now) {
      attempts.set(key, { count: 1, reset: now + 10 * 60_000 });
      return;
    }
    entry.count++;
    if (entry.count > 10) {
      throw new DomainError("unauthorized", "尝试次数过多，请 10 分钟后再试", {}, true);
    }
  };
}

export function createApp({ handle: db, config }: AppDeps): Express {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", "loopback");
  app.use(express.json({ limit: "2mb" }));

  app.get("/api/health", (_req, res) => {
    res.json(getHealth());
  });

  // ---------- 界面登录 ----------
  const limit = loginLimiter();
  const systemCtx = () => createCtx(db, SYSTEM);
  const cookie = (value: string, maxAge: number) =>
    [
      `${COOKIE}=${encodeURIComponent(value)}`,
      "Path=/",
      "HttpOnly",
      "SameSite=Lax",
      `Max-Age=${maxAge}`,
      config.cookieSecure ? "Secure" : "",
    ]
      .filter(Boolean)
      .join("; ");

  app.post(
    "/api/auth/login",
    handle((req, res) => {
      limit(req);
      const password = typeof req.body?.password === "string" ? req.body.password : "";
      if (!passwordMatches(password, config.password)) {
        throw new DomainError("unauthorized", "访问密码不正确");
      }
      const session = createSession(systemCtx());
      res.setHeader("Set-Cookie", cookie(session.token, SESSION_DAYS * 86400));
      res.json({ authenticated: true, expires_at: session.expires_at });
    }),
  );
  app.post(
    "/api/auth/logout",
    handle((req, res) => {
      deleteSession(systemCtx(), readCookie(req, COOKIE));
      res.setHeader("Set-Cookie", cookie("", 0));
      res.json({ authenticated: false });
    }),
  );
  app.get(
    "/api/auth/session",
    handle((req, res) => {
      res.json({ authenticated: verifySession(systemCtx(), readCookie(req, COOKIE)) });
    }),
  );

  // ---------- MCP（Bearer 令牌） ----------
  app.all("/mcp", ...mcpHandlers(db));

  // ---------- 界面 API（会话 Cookie） ----------
  app.use("/api", (req, _res, next) => {
    if (!verifySession(systemCtx(), readCookie(req, COOKIE))) {
      return next(new DomainError("unauthorized", "请先登录"));
    }
    // 写操作检查来源，防止其他站点借用会话（SameSite=Lax 之外的第二层保护）
    if (req.method !== "GET" && req.headers.origin) {
      const host = req.headers["x-forwarded-host"] ?? req.headers.host;
      let originHost = "";
      try {
        originHost = new URL(req.headers.origin).host;
      } catch {
        // 无法解析的 Origin 按不一致处理
      }
      if (originHost !== host) return next(new DomainError("forbidden", "请求来源与站点不一致"));
    }
    next();
  });
  app.use(
    "/api",
    apiRouter(() => createCtx(db, OWNER), config),
  );
  app.use("/api", (_req, res) => {
    res
      .status(404)
      .json({ error: { code: "not_found", message: "接口不存在", retryable: false, details: {} } });
  });

  // ---------- 托管前端 ----------
  if (config.webDist && existsSync(join(config.webDist, "index.html"))) {
    const dist = config.webDist;
    app.use(express.static(dist, { index: false, maxAge: "1h" }));
    app.get(/^\/(?!api\/|mcp).*/, (_req, res) => res.sendFile(join(dist, "index.html")));
  }

  app.use(errorHandler);
  return app;
}
