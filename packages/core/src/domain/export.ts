import * as t from "../db/schema.ts";
import type { Ctx } from "./context.ts";

// 导出全部业务数据（JSON）。不包含访问令牌、会话和幂等记录等凭证类数据
export function exportData(ctx: Ctx) {
  const db = ctx.db;
  return {
    format: "tessera-export",
    format_version: 1,
    exported_at: ctx.now().toString(),
    settings: ctx.settings(),
    data: {
      categories: db.select().from(t.categories).all(),
      tags: db.select().from(t.tags).all(),
      services: db.select().from(t.services).all(),
      service_tags: db.select().from(t.serviceTags).all(),
      use_cases: db.select().from(t.useCases).all(),
      accounts: db.select().from(t.accounts).all(),
      subscriptions: db.select().from(t.subscriptions).all(),
      entitlements: db.select().from(t.entitlements).all(),
      balance_observations: db.select().from(t.balanceObservations).all(),
      credit_batches: db.select().from(t.creditBatches).all(),
      payments: db.select().from(t.payments).all(),
      links: db.select().from(t.links).all(),
      exchange_rates: db.select().from(t.exchangeRates).all(),
      reminder_rules: db.select().from(t.reminderRules).all(),
      reminder_jobs: db.select().from(t.reminderJobs).all(),
      audit_log: db.select().from(t.auditLog).all(),
    },
  };
}
