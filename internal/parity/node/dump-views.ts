// 对照工具的 Node 端：在指定数据库上按 internal/parity/cases.json 调用 Node 版 @tessera/core，
// 把每个用例的结果写成 JSON，由 Go 端（internal/parity/parity_test.go）逐项比对。
//
//   node internal/parity/node/dump-views.ts <数据库文件> <固定的当前时间> <输出文件>
//
// 数据库文件必须是副本：openDatabase 会切换到 WAL 并执行迁移检查。
/// <reference lib="esnext" />
import { readFileSync, writeFileSync } from "node:fs";
import * as core from "../../../packages/core/src/index.ts";

const [dbPath, now, outPath] = process.argv.slice(2);
if (!dbPath || !now || !outPath) {
  console.error("用法：node dump-views.ts <数据库文件> <当前时间> <输出文件>");
  process.exit(2);
}

type Args = Record<string, unknown>;
interface Case {
  name: string;
  fn: string;
  args?: Args;
  each?: "subscriptions" | "services" | "entity_types";
  pages?: boolean;
}
const spec = JSON.parse(readFileSync(new URL("../cases.json", import.meta.url), "utf8")) as {
  cases: Case[];
};

const handle = core.openDatabase(dbPath);
const ctx = core.createCtx(handle, core.OWNER, { now: () => Temporal.Instant.from(now) });

function call(fn: string, args: Args): unknown {
  switch (fn) {
    case "list_subscriptions":
      return core.listSubscriptions(ctx, args);
    case "subscription_detail":
      return core.getSubscriptionDetail(ctx, args.id as string);
    case "spending_summary":
      return core.getSpendingSummary(ctx, args);
    case "upcoming_events":
      return core.getUpcomingEvents(ctx, args);
    case "search_services":
      return core.searchServices(ctx, args);
    case "balances":
      return core.getBalances(ctx, args);
    case "service_links":
      return core.getServiceLinks(ctx, args);
    case "reminder_job_page":
      return core.listReminderJobPage(ctx, args);
    case "list_records": {
      const { type, ...options } = args;
      return core.listRecords(ctx, type as string, options);
    }
    case "describe_all":
      return core.describeAll();
    case "settings":
      return ctx.settings();
    case "audit_log":
      return core.listAuditLog(ctx, args);
    case "due_reminder_jobs":
      return core.dueReminderJobs(ctx);
    case "collect_events":
      return core.collectEvents(ctx);
    case "export":
      return core.exportData(ctx);
    case "migrations":
      return handle.sqlite
        .prepare(
          `select id, hash, created_at, typeof(created_at) as created_at_type from "__drizzle_migrations" order by created_at`,
        )
        .all();
  }
  throw new Error(`未知的调用 ${fn}`);
}

// 与 Go 端 core.ErrorBodyOf 相同的错误结构；非领域错误只比较错误码
function guarded(fn: string, args: Args): unknown {
  try {
    return call(fn, args);
  } catch (e) {
    if (e instanceof core.DomainError) {
      return {
        error: { code: e.code, message: e.message, retryable: e.retryable, details: e.details },
      };
    }
    return { error: { code: "internal" } };
  }
}

function paged(fn: string, args: Args): unknown {
  const pages: unknown[] = [];
  let cursor: unknown = undefined;
  for (let i = 0; i < 50; i++) {
    const page = guarded(fn, cursor === undefined ? args : { ...args, cursor }) as {
      next_cursor?: string | null;
    };
    pages.push(page);
    if (!page.next_cursor) break;
    cursor = page.next_cursor;
  }
  return pages;
}

function ids(kind: string): string[] {
  if (kind === "entity_types") return [...core.ENTITY_TYPES];
  const table = kind === "services" ? "services" : "subscriptions";
  return (
    handle.sqlite.prepare(`select id from ${table} order by id`).all() as { id: string }[]
  ).map((r) => r.id);
}

function eachArgs(c: Case, id: string): Args {
  const base = c.args ?? {};
  if (c.fn === "subscription_detail") return { ...base, id };
  if (c.fn === "list_records") return { ...base, type: id };
  if (c.each === "services") return { ...base, service_id: id };
  return { ...base, subscription_id: id };
}

const results: Record<string, unknown> = {};
for (const c of spec.cases) {
  const run = (args: Args) => (c.pages ? paged(c.fn, args) : guarded(c.fn, args));
  if (c.each) {
    results[c.name] = Object.fromEntries(ids(c.each).map((id) => [id, run(eachArgs(c, id))]));
  } else {
    results[c.name] = run(c.args ?? {});
  }
}
handle.close();
writeFileSync(outPath, JSON.stringify({ results }));
