import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, eq, isNull, lt } from "drizzle-orm";
import { z } from "zod";
import * as t from "../db/schema.ts";
import type { Ctx } from "./context.ts";
import { TOKEN_SCOPE, type TokenScope } from "./enums.ts";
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
