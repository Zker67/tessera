import { existsSync } from "node:fs";
import { join } from "node:path";
import express, { type Express, type Request } from "express";
import {
  createAppDevice,
  createCtx,
  createSession,
  deleteSession,
  DomainError,
  getHealth,
  OWNER,
  passwordMatches,
  revokeAppDevice,
  SESSION_DAYS,
  SYSTEM,
  verifyAppToken,
  verifySession,
  type AppDevice,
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

// 读取 Authorization 头里的 Bearer 令牌。头存在但格式不对时返回空字符串，按无效令牌处理
function bearerToken(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (header === undefined) return undefined;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return match?.[1] ?? "";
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
  const ownerCtx = () => createCtx(db, OWNER);
  // 带 Bearer 时只按 App 令牌校验；无效返回 undefined
  const appDevice = (token: string): AppDevice | undefined => {
    try {
      return verifyAppToken(systemCtx(), token);
    } catch (err) {
      if (err instanceof DomainError && err.code === "unauthorized") return undefined;
      throw err;
    }
  };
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
  // 原生 App：用访问密码换取设备令牌，与界面登录共用限速
  app.post(
    "/api/auth/app-token",
    handle((req, res) => {
      limit(req);
      const raw: Record<string, unknown> =
        req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {};
      const { password, ...input } = raw;
      if (!passwordMatches(typeof password === "string" ? password : "", config.password)) {
        throw new DomainError("unauthorized", "访问密码不正确");
      }
      res.status(201).json(createAppDevice(ownerCtx(), input));
    }),
  );
  app.post(
    "/api/auth/logout",
    handle((req, res) => {
      const token = bearerToken(req);
      if (token !== undefined) {
        // App 登出即吊销本设备；令牌已无效时直接返回
        const device = appDevice(token);
        if (device) revokeAppDevice(ownerCtx(), device.id);
        res.json({ authenticated: false });
        return;
      }
      deleteSession(systemCtx(), readCookie(req, COOKIE));
      res.setHeader("Set-Cookie", cookie("", 0));
      res.json({ authenticated: false });
    }),
  );
  app.get(
    "/api/auth/session",
    handle((req, res) => {
      const token = bearerToken(req);
      if (token !== undefined) {
        const device = appDevice(token);
        res.json(
          device
            ? { authenticated: true, via: "app", device_id: device.id }
            : { authenticated: false, via: null },
        );
        return;
      }
      const ok = verifySession(systemCtx(), readCookie(req, COOKIE));
      res.json({ authenticated: ok, via: ok ? "cookie" : null });
    }),
  );

  // ---------- MCP（Bearer 令牌） ----------
  app.all("/mcp", ...mcpHandlers(db));

  // ---------- 界面 API（会话 Cookie 或 App 令牌） ----------
  app.use("/api", (req, _res, next) => {
    // 带 Authorization 头时只按 App 令牌校验，不回退到 Cookie；不涉及 Cookie，所以不做来源检查
    const token = bearerToken(req);
    if (token !== undefined) {
      return appDevice(token)
        ? next()
        : next(new DomainError("unauthorized", "访问令牌无效或已吊销"));
    }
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
  app.use("/api", apiRouter(ownerCtx, config));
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
