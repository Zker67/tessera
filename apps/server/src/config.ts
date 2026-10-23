import { resolve } from "node:path";

export interface ServerConfig {
  port: number;
  host: string;
  // 访问密码：界面登录用。只放在环境变量或 .env 里，不入库
  password: string;
  databaseFile: string;
  backupDir: string;
  // 部署在 HTTPS 反向代理后面时设为 true，会话 Cookie 带 Secure
  cookieSecure: boolean;
  // apps/web 的构建产物目录；存在时由服务端托管
  webDist: string | null;
  ntfy: { url: string; token: string | null } | null;
  // 提醒调度间隔
  schedulerIntervalMs: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const password = env.TESSERA_PASSWORD ?? "";
  if (password.length < 8) {
    throw new Error(
      "请设置环境变量 TESSERA_PASSWORD（访问密码，至少 8 个字符），见 docs/operations.md",
    );
  }
  const dataDir = resolve(env.TESSERA_DATA_DIR ?? "data");
  return {
    port: Number(env.PORT ?? 3000),
    host: env.HOST ?? "127.0.0.1",
    password,
    databaseFile: resolve(dataDir, "tessera.db"),
    backupDir: resolve(dataDir, "backups"),
    cookieSecure: env.COOKIE_SECURE === "true",
    webDist: env.TESSERA_WEB_DIST ? resolve(env.TESSERA_WEB_DIST) : null,
    ntfy: env.NTFY_URL ? { url: env.NTFY_URL, token: env.NTFY_TOKEN ?? null } : null,
    schedulerIntervalMs: Number(env.TESSERA_SCHEDULER_INTERVAL_MS ?? 60_000),
  };
}
