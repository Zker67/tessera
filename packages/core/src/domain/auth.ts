import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, eq, isNull, lt } from "drizzle-orm";
import { z } from "zod";
import * as t from "../db/schema.ts";
import type { Ctx } from "./context.ts";
import { APP_PLATFORM, TOKEN_SCOPE, type AppPlatform, type TokenScope } from "./enums.ts";
import { DomainError, notFound, validationError } from "./errors.ts";
import { writeAudit } from "./records.ts";
import { newId } from "./values.ts";

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

// 访问密码比较：先各自取哈希再比较，长度一致，避免时序泄露
export function passwordMatches(input: string, expected: string): boolean {
  const a = Buffer.from(sha256(input), "hex");
  const b = Buffer.from(sha256(expected), "hex");
  return timingSafeEqual(a, b);
}

// ---------- 界面会话 ----------

export const SESSION_DAYS = 30;

export function createSession(ctx: Ctx): { token: string; expires_at: string } {
  const token = randomBytes(32).toString("base64url");
  const now = ctx.now();
  const expires_at = now.add({ hours: 24 * SESSION_DAYS }).toString();
  ctx.db
    .insert(t.sessions)
    .values({ id: newId("ses"), token_hash: sha256(token), created_at: now.toString(), expires_at })
    .run();
  ctx.db.delete(t.sessions).where(lt(t.sessions.expires_at, now.toString())).run();
  return { token, expires_at };
}

export function verifySession(ctx: Ctx, token: string | undefined): boolean {
  if (!token) return false;
  const row = ctx.db
    .select()
    .from(t.sessions)
    .where(eq(t.sessions.token_hash, sha256(token)))
    .get();
  return Boolean(row && row.expires_at > ctx.now().toString());
}

export function deleteSession(ctx: Ctx, token: string | undefined): void {
  if (!token) return;
  ctx.db
    .delete(t.sessions)
    .where(eq(t.sessions.token_hash, sha256(token)))
    .run();
}

// ---------- MCP 访问令牌 ----------

export const createTokenSchema = z
  .object({ name: z.string().trim().min(1).max(80), scope: z.enum(TOKEN_SCOPE) })
  .strict();

export interface TokenInfo {
  id: string;
  name: string;
  scope: TokenScope;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

function publicToken(row: typeof t.accessTokens.$inferSelect): TokenInfo {
  // 不返回 token_hash；明文令牌只在创建时返回一次
  return {
    id: row.id,
    name: row.name,
    scope: row.scope as TokenScope,
    created_at: row.created_at,
    last_used_at: row.last_used_at,
    revoked_at: row.revoked_at,
  };
}

export function createAccessToken(ctx: Ctx, input: unknown): TokenInfo & { token: string } {
  const parsed = createTokenSchema.safeParse(input);
  if (!parsed.success) {
    throw validationError(
      parsed.error.issues.map((i) => ({ field: i.path.join(".") || "(root)", message: i.message })),
    );
  }
  const token = `tsr_${randomBytes(24).toString("base64url")}`;
  const row = {
    id: newId("tok"),
    name: parsed.data.name,
    scope: parsed.data.scope,
    token_hash: sha256(token),
    created_at: ctx.now().toString(),
    last_used_at: null,
    revoked_at: null,
  };
  ctx.db.insert(t.accessTokens).values(row).run();
  writeAudit(ctx, "create", "access_tokens", row.id, { name: row.name, scope: row.scope });
  return { ...publicToken(row), token };
}

export function listAccessTokens(ctx: Ctx): TokenInfo[] {
  return ctx.db.select().from(t.accessTokens).all().map(publicToken);
}

export function revokeAccessToken(ctx: Ctx, id: string): TokenInfo {
  const row = ctx.db.select().from(t.accessTokens).where(eq(t.accessTokens.id, id)).get();
  if (!row) throw notFound("访问令牌", id);
  if (!row.revoked_at) {
    ctx.db
      .update(t.accessTokens)
      .set({ revoked_at: ctx.now().toString() })
      .where(eq(t.accessTokens.id, id))
      .run();
    writeAudit(ctx, "revoke", "access_tokens", id, { name: row.name });
  }
  return publicToken(ctx.db.select().from(t.accessTokens).where(eq(t.accessTokens.id, id)).get()!);
}

export function verifyAccessToken(ctx: Ctx, token: string): TokenInfo {
  const row = ctx.db
    .select()
    .from(t.accessTokens)
    .where(and(eq(t.accessTokens.token_hash, sha256(token)), isNull(t.accessTokens.revoked_at)))
    .get();
  if (!row) throw new DomainError("unauthorized", "访问令牌无效或已吊销");
  ctx.db
    .update(t.accessTokens)
    .set({ last_used_at: ctx.now().toString() })
    .where(eq(t.accessTokens.id, row.id))
    .run();
  return publicToken(row);
}

export function requireWriteScope(scope: TokenScope): void {
  if (scope !== "write") {
    throw new DomainError("forbidden", "当前令牌只有读取权限，不能修改数据");
  }
}

// ---------- 原生 App 设备令牌 ----------

export const APP_TOKEN_PREFIX = "tsa_";

export const createAppDeviceSchema = z
  .object({ device_name: z.string().trim().min(1).max(80), platform: z.enum(APP_PLATFORM) })
  .strict();

export interface AppDevice {
  id: string;
  name: string;
  platform: AppPlatform;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

function publicDevice(row: typeof t.appDevices.$inferSelect): AppDevice {
  // 不返回 token_hash；明文令牌只在换取时返回一次
  return {
    id: row.id,
    name: row.name,
    platform: row.platform as AppPlatform,
    created_at: row.created_at,
    last_used_at: row.last_used_at,
    revoked_at: row.revoked_at,
  };
}

function getDeviceRow(ctx: Ctx, id: string) {
  return ctx.db.select().from(t.appDevices).where(eq(t.appDevices.id, id)).get();
}

// 访问密码由入口层校验，这里只登记设备并签发令牌
export function createAppDevice(ctx: Ctx, input: unknown): { token: string; device: AppDevice } {
  const parsed = createAppDeviceSchema.safeParse(input);
  if (!parsed.success) {
    throw validationError(
      parsed.error.issues.map((i) => ({ field: i.path.join(".") || "(root)", message: i.message })),
    );
  }
  const token = `${APP_TOKEN_PREFIX}${randomBytes(24).toString("base64url")}`;
  const row = {
    id: newId("dev"),
    name: parsed.data.device_name,
    platform: parsed.data.platform,
    token_hash: sha256(token),
    created_at: ctx.now().toString(),
    last_used_at: null,
    revoked_at: null,
  };
  ctx.db.insert(t.appDevices).values(row).run();
  writeAudit(ctx, "create", "app_devices", row.id, { name: row.name, platform: row.platform });
  return { token, device: publicDevice(row) };
}

// 最近使用时间最多每分钟写一次，避免每个请求都写库
const LAST_USED_INTERVAL_MS = 60_000;

export function verifyAppToken(ctx: Ctx, token: string | undefined): AppDevice {
  const row =
    token && token.startsWith(APP_TOKEN_PREFIX)
      ? ctx.db
          .select()
          .from(t.appDevices)
          .where(and(eq(t.appDevices.token_hash, sha256(token)), isNull(t.appDevices.revoked_at)))
          .get()
      : undefined;
  if (!row) throw new DomainError("unauthorized", "访问令牌无效或已吊销");
  const now = ctx.now();
  const stale =
    !row.last_used_at ||
    now.epochMilliseconds - Temporal.Instant.from(row.last_used_at).epochMilliseconds >=
      LAST_USED_INTERVAL_MS;
  if (stale) {
    const last_used_at = now.toString();
    ctx.db.update(t.appDevices).set({ last_used_at }).where(eq(t.appDevices.id, row.id)).run();
    return publicDevice({ ...row, last_used_at });
  }
  return publicDevice(row);
}

export function listAppDevices(ctx: Ctx): AppDevice[] {
  return ctx.db
    .select()
    .from(t.appDevices)
    .all()
    .map(publicDevice)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
}

export function revokeAppDevice(ctx: Ctx, id: string): AppDevice {
  const row = getDeviceRow(ctx, id);
  if (!row) throw notFound("App 设备", id);
  if (!row.revoked_at) {
    ctx.db
      .update(t.appDevices)
      .set({ revoked_at: ctx.now().toString() })
      .where(eq(t.appDevices.id, id))
      .run();
    writeAudit(ctx, "revoke", "app_devices", id, { name: row.name });
  }
  return publicDevice(getDeviceRow(ctx, id)!);
}
