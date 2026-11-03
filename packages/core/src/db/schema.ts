import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

// 列名与 API 字段名一致（snake_case），领域层不做名称映射。
// 日期列保存灵活精度字符串（见 domain/values.ts），金额列保存十进制字符串。

const base = {
  id: text("id").primaryKey(),
  version: integer("version").notNull().default(1),
  created_at: text("created_at").notNull(),
  updated_at: text("updated_at").notNull(),
};

export const categories = sqliteTable("categories", {
  ...base,
  name: text("name").notNull().unique(),
  description: text("description"),
});

export const tags = sqliteTable("tags", {
  ...base,
  name: text("name").notNull().unique(),
});

export const services = sqliteTable("services", {
  ...base,
  name: text("name").notNull(),
  category_id: text("category_id").references(() => categories.id, { onDelete: "set null" }),
  description: text("description"),
  website_url: text("website_url"),
  pricing_url: text("pricing_url"),
  notes: text("notes"),
  archived_at: text("archived_at"),
});

export const serviceTags = sqliteTable(
  "service_tags",
  {
    service_id: text("service_id")
      .notNull()
      .references(() => services.id, { onDelete: "cascade" }),
    tag_id: text("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.service_id, t.tag_id] })],
);

export const useCases = sqliteTable("use_cases", {
  ...base,
  service_id: text("service_id")
    .notNull()
    .references(() => services.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  description: text("description"),
  limitations: text("limitations"),
});

export const accounts = sqliteTable("accounts", {
  ...base,
  service_id: text("service_id")
    .notNull()
    .references(() => services.id, { onDelete: "restrict" }),
  alias: text("alias").notNull(),
  identifier_hint: text("identifier_hint"),
  workspace_name: text("workspace_name"),
  notes: text("notes"),
  archived_at: text("archived_at"),
});

export const subscriptions = sqliteTable(
  "subscriptions",
  {
    ...base,
    service_id: text("service_id")
      .notNull()
      .references(() => services.id, { onDelete: "restrict" }),
    account_id: text("account_id").references(() => accounts.id, { onDelete: "restrict" }),
    display_name: text("display_name"),
    plan_name: text("plan_name"),
    source_type: text("source_type").notNull().default("unknown"),
    source_name: text("source_name"),
    parent_subscription_id: text("parent_subscription_id"),
    parent_dependency: text("parent_dependency").notNull().default("unknown"),
    usage_status: text("usage_status").notNull().default("unknown"),
    auto_renew: text("auto_renew").notNull().default("unknown"),
    auto_renew_checked_at: text("auto_renew_checked_at"),
    credit_based: text("credit_based").notNull().default("unknown"),
    claim_deadline: text("claim_deadline"),
    activation_deadline: text("activation_deadline"),
    activated_at: text("activated_at"),
    start_at: text("start_at"),
    end_at: text("end_at"),
    validity_kind: text("validity_kind").notNull().default("unknown"),
    next_charge_at: text("next_charge_at"),
    cancel_deadline: text("cancel_deadline"),
    billing_cycle: text("billing_cycle").notNull().default("unknown"),
    billing_cycle_months: integer("billing_cycle_months"),
    cycle_anchor: text("cycle_anchor"),
    current_price_amount: text("current_price_amount"),
    current_price_currency: text("current_price_currency"),
    renewal_price_amount: text("renewal_price_amount"),
    renewal_price_currency: text("renewal_price_currency"),
    list_price_amount: text("list_price_amount"),
    list_price_currency: text("list_price_currency"),
    // 原台账字段原样保留，不被新计算值覆盖
    legacy_monthly_fee: text("legacy_monthly_fee"),
    legacy_actual_fee: text("legacy_actual_fee"),
    legacy_currency: text("legacy_currency"),
    legacy_status: text("legacy_status"),
    legacy_rollover_months: text("legacy_rollover_months"),
    legacy_url: text("legacy_url"),
    status_basis: text("status_basis"),
    rule_source: text("rule_source"),
    rule_checked_at: text("rule_checked_at"),
    notes: text("notes"),
    archived_at: text("archived_at"),
  },
  (t) => [index("subscriptions_service_idx").on(t.service_id)],
);

export const entitlements = sqliteTable("entitlements", {
  ...base,
  subscription_id: text("subscription_id")
    .notNull()
    .references(() => subscriptions.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  kind: text("kind").notNull().default("unknown"),
  unit: text("unit"),
  grant_amount: real("grant_amount"),
  refresh_method: text("refresh_method").notNull().default("unknown"),
  next_refresh_at: text("next_refresh_at"),
  rollover: text("rollover").notNull().default("unknown"),
  rollover_term_kind: text("rollover_term_kind").notNull().default("unknown"),
  rollover_months: integer("rollover_months"),
  rollover_deadline: text("rollover_deadline"),
  rollover_cap: real("rollover_cap"),
  rollover_notes: text("rollover_notes"),
  validity_condition: text("validity_condition"),
  deduction_order: text("deduction_order"),
  sync_status: text("sync_status").notNull().default("not_configured"),
  sync_error: text("sync_error"),
  notes: text("notes"),
});

export const balanceObservations = sqliteTable(
  "balance_observations",
  {
    ...base,
    entitlement_id: text("entitlement_id")
      .notNull()
      .references(() => entitlements.id, { onDelete: "cascade" }),
    value: real("value"),
    value_kind: text("value_kind").notNull().default("user_recorded"),
    observed_at: text("observed_at"),
    source_note: text("source_note"),
  },
  (t) => [index("balance_observations_entitlement_idx").on(t.entitlement_id)],
);

export const creditBatches = sqliteTable("credit_batches", {
  ...base,
  entitlement_id: text("entitlement_id")
    .notNull()
    .references(() => entitlements.id, { onDelete: "cascade" }),
  label: text("label"),
  granted_at: text("granted_at"),
  granted_amount: real("granted_amount"),
  remaining_amount: real("remaining_amount"),
  expires_at: text("expires_at"),
  observed_at: text("observed_at"),
  source_note: text("source_note"),
});

export const payments = sqliteTable(
  "payments",
  {
    ...base,
    subscription_id: text("subscription_id")
      .notNull()
      .references(() => subscriptions.id, { onDelete: "cascade" }),
    kind: text("kind").notNull().default("payment"),
    amount: text("amount").notNull(),
    currency: text("currency"),
    paid_at: text("paid_at"),
    coverage_start: text("coverage_start"),
    coverage_end: text("coverage_end"),
    confirmation: text("confirmation").notNull().default("user_confirmed"),
    refund_of_payment_id: text("refund_of_payment_id"),
    notes: text("notes"),
  },
  (t) => [index("payments_subscription_idx").on(t.subscription_id)],
);

export const links = sqliteTable("links", {
  ...base,
  service_id: text("service_id")
    .notNull()
    .references(() => services.id, { onDelete: "cascade" }),
  // 非空时表示该入口只适用于某个订阅（覆盖服务级默认入口）
  subscription_id: text("subscription_id").references(() => subscriptions.id, {
    onDelete: "cascade",
  }),
  kind: text("kind").notNull(),
  label: text("label").notNull(),
  url: text("url"),
  instructions: text("instructions"),
});

export const exchangeRates = sqliteTable("exchange_rates", {
  ...base,
  base_currency: text("base_currency").notNull(),
  quote_currency: text("quote_currency").notNull(),
  rate: text("rate").notNull(),
  as_of: text("as_of").notNull(),
  source: text("source").notNull(),
});

export const reminderRules = sqliteTable("reminder_rules", {
  ...base,
  // 为空表示全局默认规则；非空时只作用于该订阅，并覆盖同类型的全局规则
  subscription_id: text("subscription_id").references(() => subscriptions.id, {
    onDelete: "cascade",
  }),
  event_type: text("event_type").notNull(),
  lead_days: integer("lead_days").notNull(),
  channel: text("channel").notNull().default("in_app"),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
});

export const reminderJobs = sqliteTable(
  "reminder_jobs",
  {
    id: text("id").primaryKey(),
    dedupe_key: text("dedupe_key").notNull(),
    rule_id: text("rule_id"),
    event_type: text("event_type").notNull(),
    target_type: text("target_type").notNull(),
    target_id: text("target_id").notNull(),
    subscription_id: text("subscription_id"),
    title: text("title").notNull(),
    event_at: text("event_at").notNull(),
    fire_at: text("fire_at").notNull(),
    channel: text("channel").notNull(),
    status: text("status").notNull(),
    attempts: integer("attempts").notNull().default(0),
    next_attempt_at: text("next_attempt_at"),
    last_error: text("last_error"),
    sent_at: text("sent_at"),
    acknowledged_at: text("acknowledged_at"),
    created_at: text("created_at").notNull(),
    updated_at: text("updated_at").notNull(),
  },
  (t) => [
    uniqueIndex("reminder_jobs_dedupe_idx").on(t.dedupe_key),
    index("reminder_jobs_status_idx").on(t.status, t.fire_at),
  ],
);

export const auditLog = sqliteTable(
  "audit_log",
  {
    id: text("id").primaryKey(),
    at: text("at").notNull(),
    actor: text("actor").notNull(),
    channel: text("channel").notNull(),
    action: text("action").notNull(),
    entity_type: text("entity_type").notNull(),
    entity_id: text("entity_id").notNull(),
    changes: text("changes", { mode: "json" }),
  },
  (t) => [index("audit_log_entity_idx").on(t.entity_type, t.entity_id)],
);

export const idempotencyKeys = sqliteTable("idempotency_keys", {
  key: text("key").primaryKey(),
  request_hash: text("request_hash").notNull(),
  response: text("response", { mode: "json" }).notNull(),
  created_at: text("created_at").notNull(),
});

export const accessTokens = sqliteTable("access_tokens", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  token_hash: text("token_hash").notNull().unique(),
  scope: text("scope").notNull(),
  created_at: text("created_at").notNull(),
  last_used_at: text("last_used_at"),
  revoked_at: text("revoked_at"),
});

// 原生 App 的设备令牌（tsa_ 前缀）。与 MCP 令牌分表，两种令牌互不越权
export const appDevices = sqliteTable("app_devices", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  platform: text("platform").notNull(),
  token_hash: text("token_hash").notNull().unique(),
  created_at: text("created_at").notNull(),
  last_used_at: text("last_used_at"),
  revoked_at: text("revoked_at"),
});

export const sessions = sqliteTable("sessions", {
  id: text("id").primaryKey(),
  token_hash: text("token_hash").notNull().unique(),
  created_at: text("created_at").notNull(),
  expires_at: text("expires_at").notNull(),
});

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value", { mode: "json" }),
  updated_at: text("updated_at").notNull(),
});
