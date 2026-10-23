import { createHash } from "node:crypto";
import { and, asc, count, desc, eq, gt, isNull, lt, type SQL } from "drizzle-orm";
import { auditLog, idempotencyKeys } from "../db/schema.ts";
import type { Ctx } from "./context.ts";
import { entityDef, loadRow, type Dependency, type EntityDef, type Row } from "./entities.ts";
import { DomainError, validationError } from "./errors.ts";
import { syncReminderJobs } from "./reminders.ts";
import { newId } from "./values.ts";

export type WriteResultKind =
  | "created"
  | "updated"
  | "unchanged"
  | "archived"
  | "restored"
  | "deleted";

export interface WriteResult {
  result: WriteResultKind;
  entity_type: string;
  id: string;
  version: number | null;
  record: Row | null;
  changed_fields?: string[];
  affected?: Dependency[];
  // 同一 request_id 重试时为 true：返回的是第一次执行的结果，没有再次写入
  replayed?: boolean;
  note?: string;
}

// ---------- 事务、幂等、操作历史 ----------

export function inTx<T>(ctx: Ctx, fn: () => T): T {
  return ctx.handle.sqlite.transaction(fn)();
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export const IDEMPOTENCY_RETENTION_DAYS = 7;

// 相同授权身份 + 相同 request_id：内容相同返回原结果，内容不同返回冲突（MCP-008）
export function withIdempotency<T extends object>(
  ctx: Ctx,
  requestId: string | undefined,
  op: string,
  payload: unknown,
  fn: () => T,
): T & { replayed?: boolean } {
  if (!requestId) return fn();
  if (requestId.length > 200) {
    throw validationError([{ field: "request_id", message: "最长 200 个字符" }]);
  }
  const key = `${ctx.actor.id}:${requestId}`;
  const hash = createHash("sha256").update(stableStringify({ op, payload })).digest("hex");
  return inTx(ctx, () => {
    const existing = ctx.db
      .select()
      .from(idempotencyKeys)
      .where(eq(idempotencyKeys.key, key))
      .get();
    if (existing) {
      if (existing.request_hash !== hash) {
        throw new DomainError(
          "idempotency_conflict",
          `request_id ${requestId} 已用于另一份不同内容的请求；如果是新操作，请换一个 request_id`,
          { request_id: requestId },
        );
      }
      return { ...(existing.response as T), replayed: true };
    }
    const response = fn();
    ctx.db
      .insert(idempotencyKeys)
      .values({ key, request_hash: hash, response, created_at: ctx.now().toString() })
      .run();
    return response;
  });
}

export function purgeIdempotencyKeys(ctx: Ctx): number {
  const cutoff = ctx
    .now()
    .subtract({ hours: 24 * IDEMPOTENCY_RETENTION_DAYS })
    .toString();
  return ctx.db.delete(idempotencyKeys).where(lt(idempotencyKeys.created_at, cutoff)).run().changes;
}

export function writeAudit(
  ctx: Ctx,
  action: string,
  entityType: string,
  entityId: string,
  changes: unknown,
): void {
  ctx.db
    .insert(auditLog)
    .values({
      id: newId("aud"),
      at: ctx.now().toString(),
      actor: ctx.actor.label,
      channel: ctx.actor.channel,
      action,
      entity_type: entityType,
      entity_id: entityId,
      changes: changes as object,
    })
    .run();
}

export function listAuditLog(
  ctx: Ctx,
  query: { entity_type?: unknown; entity_id?: unknown; limit?: unknown } = {},
) {
  const limit = typeof query.limit === "number" ? Math.min(Math.max(query.limit, 1), 500) : 100;
  return ctx.db
    .select()
    .from(auditLog)
    .where(
      and(
        typeof query.entity_type === "string"
          ? eq(auditLog.entity_type, query.entity_type)
          : undefined,
        typeof query.entity_id === "string" ? eq(auditLog.entity_id, query.entity_id) : undefined,
      ),
    )
    .orderBy(desc(auditLog.at))
    .limit(limit)
    .all();
}

// ---------- 序列化 ----------

export function serialize(ctx: Ctx, def: EntityDef, rows: Row[]): Row[] {
  const copies = rows.map((r) => ({ ...r }));
  def.virtual?.load(ctx, copies);
  return copies;
}

export function getRecord(ctx: Ctx, type: string, id: string): Row {
  const def = entityDef(type);
  return serialize(ctx, def, [loadRow(ctx, def, id)])[0]!;
}

function parse(def: EntityDef, schema: EntityDef["create"], input: unknown) {
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    throw validationError([{ field: "(root)", message: "应为对象" }]);
  }
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw validationError(
      parsed.error.issues.map((i) => ({
        field: i.path.join(".") || "(root)",
        message:
          i.code === "unrecognized_keys"
            ? `${def.label}没有这些字段：${(i as any).keys.join(", ")}`
            : i.message,
      })),
    );
  }
  return parsed.data as Record<string, unknown>;
}

function splitVirtual(def: EntityDef, data: Record<string, unknown>) {
  const columns: Record<string, unknown> = {};
  const virtual: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v === undefined) continue;
    if (def.virtual?.fields.includes(k)) virtual[k] = v;
    else columns[k] = v;
  }
  return { columns, virtual };
}

function afterWrite(ctx: Ctx, def: EntityDef) {
  if (def.affectsReminders) syncReminderJobs(ctx);
}

// ---------- 通用写操作 ----------

export interface CreateOptions {
  request_id?: string;
}

export function createRecord(
  ctx: Ctx,
  type: string,
  input: unknown,
  options: CreateOptions = {},
): WriteResult {
  const def = entityDef(type);
  return withIdempotency(ctx, options.request_id, `create:${type}`, input, () =>
    inTx(ctx, () => {
      const data = parse(def, def.create, input);
      def.normalize?.(ctx, data, null);
      const { columns, virtual } = splitVirtual(def, data);
      def.checkRefs?.(ctx, columns, null);
      const at = ctx.now().toString();
      const row = { ...columns, id: newId(def.prefix), version: 1, created_at: at, updated_at: at };
      ctx.db.insert(def.table).values(row).run();
      def.virtual?.save(ctx, row.id, virtual);
      const record = getRecord(ctx, type, row.id);
      writeAudit(ctx, "create", type, row.id, { after: record });
      afterWrite(ctx, def);
      return {
        result: "created",
        entity_type: type,
        id: row.id,
        version: 1,
        record,
      } satisfies WriteResult;
    }),
  );
}

export interface UpdateOptions {
  // 读取时拿到的版本；与当前版本不一致时拒绝写入（MCP-009）
  version: number;
}

function requireVersion(version: unknown): number {
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
    throw validationError([
      { field: "version", message: "需要提供读取时的记录版本 version（正整数）" },
    ]);
  }
  return version;
}

function versionConflict(ctx: Ctx, def: EntityDef, current: Row, expected: number): DomainError {
  return new DomainError(
    "version_conflict",
    `${def.label} ${current.id} 已被其他操作修改（当前版本 ${current.version}，提交的版本 ${expected}）。请重新读取后再修改`,
    { current: serialize(ctx, def, [current])[0], current_version: current.version },
  );
}

function sameValue(a: unknown, b: unknown) {
  return stableStringify(a ?? null) === stableStringify(b ?? null);
}

export function updateRecord(
  ctx: Ctx,
  type: string,
  id: string,
  patch: unknown,
  options: UpdateOptions,
): WriteResult {
  const def = entityDef(type);
  const expected = requireVersion(options.version);
  return inTx(ctx, () => {
    const current = loadRow(ctx, def, id);
    if (current.version !== expected) throw versionConflict(ctx, def, current, expected);
    const data = parse(def, def.update, patch);
    def.normalize?.(ctx, data, current);
    const { columns, virtual } = splitVirtual(def, data);
    const before = serialize(ctx, def, [current])[0]!;
    const changed = [
      ...Object.keys(columns).filter((k) => !sameValue(columns[k], current[k])),
      ...Object.keys(virtual).filter(
        (k) => !sameValue([...(virtual[k] as string[])].sort(), before[k]),
      ),
    ];
    if (changed.length === 0) {
      return {
        result: "unchanged",
        entity_type: type,
        id,
        version: current.version,
        record: before,
        changed_fields: [],
      };
    }
    const merged = { ...current, ...columns };
    def.checkRefs?.(ctx, merged, current);
    const version = current.version + 1;
    const res = ctx.db
      .update(def.table)
      .set({ ...columns, version, updated_at: ctx.now().toString() })
      .where(and(eq(def.table.id, id), eq(def.table.version, expected)))
      .run();
    if (res.changes === 0) throw versionConflict(ctx, def, loadRow(ctx, def, id), expected);
    def.virtual?.save(ctx, id, virtual);
    const record = getRecord(ctx, type, id);
    const diff = Object.fromEntries(
      changed.map((k) => [k, [before[k] ?? null, record[k] ?? null]]),
    );
    writeAudit(ctx, "update", type, id, diff);
    afterWrite(ctx, def);
    return { result: "updated", entity_type: type, id, version, record, changed_fields: changed };
  });
}

export type DeleteMode = "archive" | "restore" | "delete";

export interface DeleteOptions {
  version: number;
  mode?: DeleteMode;
}

export function deleteRecord(
  ctx: Ctx,
  type: string,
  id: string,
  options: DeleteOptions,
): WriteResult {
  const def = entityDef(type);
  const expected = requireVersion(options.version);
  const mode: DeleteMode = options.mode ?? (def.archivable ? "archive" : "delete");
  return inTx(ctx, () => {
    const current = loadRow(ctx, def, id);
    if (current.version !== expected) throw versionConflict(ctx, def, current, expected);

    if (mode === "archive" || mode === "restore") {
      if (!def.archivable) {
        throw validationError([
          { field: "mode", message: `${def.label}不支持归档，只能删除录错的记录（mode=delete）` },
        ]);
      }
      const archived = mode === "archive";
      if (Boolean(current.archived_at) === archived) {
        return {
          result: "unchanged",
          entity_type: type,
          id,
          version: current.version,
          record: serialize(ctx, def, [current])[0]!,
          note: archived ? "记录已经是归档状态" : "记录没有归档",
        };
      }
      const at = ctx.now().toString();
      ctx.db
        .update(def.table)
        .set({ archived_at: archived ? at : null, version: current.version + 1, updated_at: at })
        .where(eq(def.table.id, id))
        .run();
      writeAudit(ctx, mode, type, id, {
        archived_at: [current.archived_at ?? null, archived ? at : null],
      });
      afterWrite(ctx, def);
      return {
        result: archived ? "archived" : "restored",
        entity_type: type,
        id,
        version: current.version + 1,
        record: getRecord(ctx, type, id),
        note: archived ? "已归档：默认列表和提醒不再包含它，数据和历史都保留，可以恢复" : "已恢复",
      };
    }

    const blocking = def.blockingDependents?.(ctx, id) ?? [];
    if (blocking.length > 0) {
      throw new DomainError(
        "dependency_conflict",
        `${def.label} ${id} 仍被其他记录引用，不能删除。${def.archivable ? "可以改用归档（mode=archive），或" : "请"}先处理这些引用`,
        { dependents: blocking },
      );
    }
    const affected = def.cascadeSummary?.(ctx, id).filter((d) => d.count > 0) ?? [];
    const before = serialize(ctx, def, [current])[0]!;
    ctx.db.delete(def.table).where(eq(def.table.id, id)).run();
    writeAudit(ctx, "delete", type, id, { before, affected });
    afterWrite(ctx, def);
    return {
      result: "deleted",
      entity_type: type,
      id,
      version: null,
      record: null,
      affected,
      note: affected.length
        ? `已删除，并按规则处理了关联记录：${affected.map((a) => `${a.entity_type} ${a.count} 条`).join("，")}`
        : "已删除",
    };
  });
}

// ---------- 通用列表 ----------

export interface ListOptions {
  filters?: Record<string, string>;
  include_archived?: boolean;
  cursor?: string | null;
  limit?: number;
}

export interface Page<T> {
  items: T[];
  total: number;
  next_cursor: string | null;
  has_more: boolean;
}

export const MAX_PAGE_SIZE = 100;

export function clampLimit(limit: number | undefined, fallback = 50): number {
  if (limit === undefined) return fallback;
  if (!Number.isInteger(limit) || limit < 1) {
    throw validationError([{ field: "limit", message: `应为 1–${MAX_PAGE_SIZE} 的整数` }]);
  }
  return Math.min(limit, MAX_PAGE_SIZE);
}

// 按记录 ID（时间有序）做游标分页：数据不变时不漏项、不重复；
// 翻页期间新增的记录排在最后，会出现在后续页
export function listRecords(ctx: Ctx, type: string, options: ListOptions = {}): Page<Row> {
  const def = entityDef(type);
  const limit = clampLimit(options.limit);
  const conditions: (SQL | undefined)[] = [];
  for (const [field, value] of Object.entries(options.filters ?? {})) {
    if (!def.filters.includes(field)) {
      throw validationError([
        {
          field: `filters.${field}`,
          message: `${def.label}可筛选字段：${def.filters.join(", ") || "无"}`,
        },
      ]);
    }
    conditions.push(eq(def.table[field], value));
  }
  if (def.archivable && !options.include_archived) conditions.push(isNull(def.table.archived_at));
  const where = and(...conditions);
  const total = ctx.db.select({ n: count() }).from(def.table).where(where).get()!.n;
  const rows = ctx.db
    .select()
    .from(def.table)
    .where(and(where, options.cursor ? gt(def.table.id, options.cursor) : undefined))
    .orderBy(asc(def.table.id))
    .limit(limit + 1)
    .all() as Row[];
  const hasMore = rows.length > limit;
  const items = serialize(ctx, def, rows.slice(0, limit));
  return { items, total, has_more: hasMore, next_cursor: hasMore ? items.at(-1)!.id : null };
}
