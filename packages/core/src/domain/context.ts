import type { DatabaseHandle, Db } from "../db/client.ts";
import { getSettings, type AppSettings } from "./settings.ts";

export type Channel = "ui" | "mcp" | "system";

export interface Actor {
  channel: Channel;
  // 幂等与操作历史使用的身份：界面为 "owner"，MCP 为令牌 ID
  id: string;
  label: string;
}

export interface Ctx {
  handle: DatabaseHandle;
  db: Db;
  actor: Actor;
  now(): Temporal.Instant;
  settings(): AppSettings;
}

export interface CtxOptions {
  now?: () => Temporal.Instant;
}

export function createCtx(handle: DatabaseHandle, actor: Actor, options: CtxOptions = {}): Ctx {
  const ctx: Ctx = {
    handle,
    db: handle.db,
    actor,
    now: options.now ?? (() => Temporal.Now.instant()),
    settings: () => getSettings(handle.db),
  };
  return ctx;
}

export const OWNER: Actor = { channel: "ui", id: "owner", label: "本人（界面）" };
export const SYSTEM: Actor = { channel: "system", id: "system", label: "系统" };
