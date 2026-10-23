import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCtx, OWNER, type Actor, type Ctx } from "../src/domain/context.ts";
import { openDatabase, type DatabaseHandle } from "../src/db/client.ts";
import { createRecord } from "../src/domain/records.ts";
import { ensureDefaultReminderRules } from "../src/domain/reminders.ts";
import { updateSettings } from "../src/domain/settings.ts";

export interface TestEnv {
  ctx: Ctx;
  handle: DatabaseHandle;
  file: string;
  dir: string;
  clock: { now: Temporal.Instant };
  as(actor: Actor): Ctx;
  reopen(): TestEnv;
  cleanup(): void;
}

// 每个测试一个真实的 SQLite 文件，不 mock 数据库；时间可控
export function setup(now = "2027-01-15T02:00:00Z", dir?: string): TestEnv {
  const root = dir ?? mkdtempSync(join(tmpdir(), "tessera-test-"));
  const file = join(root, "tessera.db");
  const handle = openDatabase(file);
  const clock = { now: Temporal.Instant.from(now) };
  const make = (actor: Actor) => createCtx(handle, actor, { now: () => clock.now });
  const ctx = make(OWNER);
  updateSettings(handle.db, { time_zone: "Asia/Shanghai" });
  ensureDefaultReminderRules(ctx);
  return {
    ctx,
    handle,
    file,
    dir: root,
    clock,
    as: make,
    reopen() {
      handle.close();
      return setup(clock.now.toString(), root);
    },
    cleanup() {
      try {
        handle.close();
      } catch {
        // 已关闭
      }
      rmSync(root, { recursive: true, force: true });
    },
  };
}

export function createService(ctx: Ctx, data: Record<string, unknown> = {}) {
  return createRecord(ctx, "services", { name: "示例服务 A", ...data });
}

export function createSubscription(
  ctx: Ctx,
  serviceId: string,
  data: Record<string, unknown> = {},
) {
  return createRecord(ctx, "subscriptions", { service_id: serviceId, ...data });
}
