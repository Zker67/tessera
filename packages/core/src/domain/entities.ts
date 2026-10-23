import { and, eq, inArray, ne } from "drizzle-orm";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";
import { z } from "zod";
import * as t from "../db/schema.ts";
import type { Ctx } from "./context.ts";
import {
  AUTO_RENEW,
  BILLING_CYCLE,
  CYCLE_ANCHOR,
  ENTITLEMENT_KIND,
  LINK_KIND,
  PARENT_DEPENDENCY,
  PAYMENT_CONFIRMATION,
  PAYMENT_KIND,
  REFRESH_METHOD,
  REMINDER_CHANNEL,
  REMINDER_EVENT,
  ROLLOVER,
  ROLLOVER_TERM_KIND,
  SOURCE_TYPE,
  SYNC_STATUS,
  TRI_STATE,
  USAGE_STATUS,
  VALIDITY_KIND,
  VALUE_KIND,
} from "./enums.ts";
import { DomainError, notFound, validationError } from "./errors.ts";
import {
  optCurrency,
  optDate,
  optDecimal,
  optEnum,
  optInt,
  optNumber,
  optRefId,
  optText,
  optUrl,
  refId,
  reqText,
} from "./fields.ts";
import { mapLegacyStatus } from "./legacy.ts";
import { currencySchema, decimalSchema, flexDateSchema, newId, toUnits } from "./values.ts";

export const ENTITY_TYPES = [
  "categories",
  "tags",
  "services",
  "accounts",
  "subscriptions",
  "entitlements",
  "balance_observations",
  "credit_batches",
  "payments",
  "links",
  "use_cases",
  "reminder_rules",
  "exchange_rates",
] as const;

export type EntityType = (typeof ENTITY_TYPES)[number];

export type Row = Record<string, unknown> & { id: string; version: number };

export interface Dependency {
  entity_type: EntityType;
  count: number;
  ids: string[];
}

export interface EntityDef {
  type: EntityType;
  label: string;
  prefix: string;
  table: SQLiteTable & Record<string, any>;
  create: z.ZodObject<any>;
  update: z.ZodObject<any>;
  archivable: boolean;
  // 允许在通用列表中按等值筛选的字段
  filters: string[];
  // 写入后需要重算提醒任务
  affectsReminders: boolean;
  normalize?(ctx: Ctx, data: Record<string, unknown>, existing: Row | null): void;
  checkRefs?(ctx: Ctx, row: Record<string, unknown>, existing: Row | null): void;
  // 硬删除前检查：返回阻止删除的依赖
  blockingDependents?(ctx: Ctx, id: string): Dependency[];
  // 硬删除时会一并删除或解除的关联，写进结果说明
  cascadeSummary?(ctx: Ctx, id: string): Dependency[];
  // 不存储在本表的虚拟字段（如服务的 tags）
  virtual?: {
    fields: string[];
    load(ctx: Ctx, rows: Row[]): void;
    save(ctx: Ctx, id: string, data: Record<string, unknown>): void;
  };
}

// ---------- 引用检查工具 ----------

function mustExist(ctx: Ctx, table: any, label: string, id: unknown, field: string) {
  if (id === null || id === undefined) return null;
  const row = ctx.db
    .select()
    .from(table)
    .where(eq(table.id, id as string))
    .get();
  if (!row) throw validationError([{ field, message: `${label} ${id as string} 不存在` }]);
  return row as Row;
}

function dependency(ctx: Ctx, type: EntityType, table: any, column: any, id: string): Dependency {
  const rows = ctx.db.select({ id: table.id }).from(table).where(eq(column, id)).all() as {
    id: string;
  }[];
  return { entity_type: type, count: rows.length, ids: rows.slice(0, 20).map((r) => r.id) };
}

function nonEmpty(deps: Dependency[]) {
  return deps.filter((d) => d.count > 0);
}

function strict<T extends z.ZodRawShape>(shape: T) {
  return z.object(shape).strict();
}

// 更新 schema：所有字段可省略（省略 = 不修改），并去掉不允许修改的字段
function updateOf(create: z.ZodObject<any>, immutable: string[] = []) {
  const omit = Object.fromEntries(immutable.map((k) => [k, true]));
  return (create.omit(omit as any) as z.ZodObject<any>).partial().strict();
}

// ---------- 各实体定义 ----------

const categoryCreate = strict({ name: reqText(60), description: optText(500) });

const tagCreate = strict({ name: reqText(40) });

const serviceCreate = strict({
  name: reqText(120),
  category_id: optRefId("cat"),
  description: optText(4000),
  website_url: optUrl(),
  pricing_url: optUrl(),
  notes: optText(4000),
  tags: z.array(reqText(40)).max(50).optional(),
});

const accountCreate = strict({
  service_id: refId("svc"),
  alias: reqText(80),
  identifier_hint: optText(200),
  workspace_name: optText(200),
  notes: optText(2000),
});

const subscriptionCreate = strict({
  service_id: refId("svc"),
  account_id: optRefId("acc"),
  display_name: optText(200),
  plan_name: optText(200),
  source_type: optEnum(SOURCE_TYPE),
  source_name: optText(200),
  parent_subscription_id: optRefId("sub"),
  parent_dependency: optEnum(PARENT_DEPENDENCY),
  usage_status: optEnum(USAGE_STATUS),
  auto_renew: optEnum(AUTO_RENEW),
  auto_renew_checked_at: optDate(),
  credit_based: optEnum(TRI_STATE),
  claim_deadline: optDate(),
  activation_deadline: optDate(),
  activated_at: optDate(),
  start_at: optDate(),
  end_at: optDate(),
  validity_kind: optEnum(VALIDITY_KIND),
  next_charge_at: optDate(),
  cancel_deadline: optDate(),
  billing_cycle: optEnum(BILLING_CYCLE),
  billing_cycle_months: optInt(1),
  cycle_anchor: z.enum(CYCLE_ANCHOR).nullable().optional(),
  current_price_amount: optDecimal(),
  current_price_currency: optCurrency(),
  renewal_price_amount: optDecimal(),
  renewal_price_currency: optCurrency(),
  list_price_amount: optDecimal(),
  list_price_currency: optCurrency(),
  legacy_monthly_fee: optText(100),
  legacy_actual_fee: optText(100),
  legacy_currency: optText(20),
  legacy_status: optText(100),
  legacy_rollover_months: optText(100),
  legacy_url: optUrl(),
  status_basis: optText(500),
  rule_source: optText(2000),
  rule_checked_at: optDate(),
  notes: optText(4000),
});

const entitlementCreate = strict({
  subscription_id: refId("sub"),
  name: reqText(120),
  kind: optEnum(ENTITLEMENT_KIND),
  unit: optText(40),
  grant_amount: optNumber(),
  refresh_method: optEnum(REFRESH_METHOD),
  next_refresh_at: optDate(),
  rollover: optEnum(ROLLOVER),
  rollover_term_kind: optEnum(ROLLOVER_TERM_KIND),
  rollover_months: optInt(0),
  rollover_deadline: optDate(),
  rollover_cap: optNumber(),
  rollover_notes: optText(2000),
  validity_condition: optText(1000),
  deduction_order: optText(1000),
  sync_status: optEnum(SYNC_STATUS),
  sync_error: optText(1000),
  notes: optText(2000),
});

const balanceCreate = strict({
  entitlement_id: refId("ent"),
  value: optNumber(),
  value_kind: optEnum(VALUE_KIND),
  observed_at: optDate(),
  source_note: optText(1000),
});

const batchCreate = strict({
  entitlement_id: refId("ent"),
  label: optText(120),
  granted_at: optDate(),
  granted_amount: optNumber(),
  remaining_amount: optNumber(),
  expires_at: optDate(),
  observed_at: optDate(),
  source_note: optText(1000),
});

const paymentCreate = strict({
  subscription_id: refId("sub"),
  kind: optEnum(PAYMENT_KIND),
  amount: decimalSchema,
  currency: optCurrency(),
  paid_at: optDate(),
  coverage_start: optDate(),
  coverage_end: optDate(),
  confirmation: optEnum(PAYMENT_CONFIRMATION),
  refund_of_payment_id: optRefId("pay"),
  notes: optText(2000),
});

const linkCreate = strict({
  service_id: refId("svc"),
  subscription_id: optRefId("sub"),
  kind: z.enum(LINK_KIND),
  label: reqText(120),
  url: optUrl(),
  instructions: optText(2000),
});

const useCaseCreate = strict({
  service_id: refId("svc"),
  title: reqText(200),
  description: optText(2000),
  limitations: optText(2000),
});

const reminderRuleCreate = strict({
  subscription_id: optRefId("sub"),
  event_type: z.enum(REMINDER_EVENT),
  lead_days: z.number().int().min(0).max(365),
  channel: optEnum(REMINDER_CHANNEL),
  enabled: z.boolean().optional(),
});

const exchangeRateCreate = strict({
  base_currency: currencySchema,
  quote_currency: currencySchema,
  rate: decimalSchema.refine((v) => toUnits(v) > 0n, "汇率必须大于 0"),
  as_of: flexDateSchema,
  source: reqText(200),
});

export const ENTITIES: Record<EntityType, EntityDef> = {
  categories: {
    type: "categories",
    label: "分类",
    prefix: "cat",
    table: t.categories,
    create: categoryCreate,
    update: updateOf(categoryCreate),
    archivable: false,
    filters: [],
    affectsReminders: false,
    checkRefs(ctx, row, existing) {
      const clash = ctx.db
        .select({ id: t.categories.id })
        .from(t.categories)
        .where(
          and(
            eq(t.categories.name, row.name as string),
            existing ? ne(t.categories.id, existing.id) : undefined,
          ),
        )
        .get();
      if (clash) throw validationError([{ field: "name", message: "已存在同名分类" }]);
    },
    cascadeSummary: (ctx, id) => [
      // 删除分类不会删除服务，只把这些服务改为未分类
      dependency(ctx, "services", t.services, t.services.category_id, id),
    ],
  },
  tags: {
    type: "tags",
    label: "标签",
    prefix: "tag",
    table: t.tags,
    create: tagCreate,
    update: updateOf(tagCreate),
    archivable: false,
    filters: [],
    affectsReminders: false,
    checkRefs(ctx, row, existing) {
      const clash = ctx.db
        .select({ id: t.tags.id })
        .from(t.tags)
        .where(
          and(
            eq(t.tags.name, row.name as string),
            existing ? ne(t.tags.id, existing.id) : undefined,
          ),
        )
        .get();
      if (clash) throw validationError([{ field: "name", message: "已存在同名标签" }]);
    },
    cascadeSummary: (ctx, id) => {
      const rows = ctx.db.select().from(t.serviceTags).where(eq(t.serviceTags.tag_id, id)).all();
      return [{ entity_type: "services", count: rows.length, ids: rows.map((r) => r.service_id) }];
    },
  },
  services: {
    type: "services",
    label: "服务",
    prefix: "svc",
    table: t.services,
    create: serviceCreate,
    update: updateOf(serviceCreate),
    archivable: true,
    filters: ["category_id"],
    affectsReminders: true,
    checkRefs(ctx, row) {
      mustExist(ctx, t.categories, "分类", row.category_id, "category_id");
    },
    blockingDependents: (ctx, id) =>
      nonEmpty([
        dependency(ctx, "subscriptions", t.subscriptions, t.subscriptions.service_id, id),
        dependency(ctx, "accounts", t.accounts, t.accounts.service_id, id),
      ]),
    cascadeSummary: (ctx, id) =>
      nonEmpty([
        dependency(ctx, "links", t.links, t.links.service_id, id),
        dependency(ctx, "use_cases", t.useCases, t.useCases.service_id, id),
      ]),
    virtual: {
      fields: ["tags"],
      load(ctx, rows) {
        if (rows.length === 0) return;
        const ids = rows.map((r) => r.id);
        const pairs = ctx.db
          .select({ service_id: t.serviceTags.service_id, name: t.tags.name })
          .from(t.serviceTags)
          .innerJoin(t.tags, eq(t.serviceTags.tag_id, t.tags.id))
          .where(inArray(t.serviceTags.service_id, ids))
          .all();
        const byService = new Map<string, string[]>();
        for (const p of pairs) {
          const list = byService.get(p.service_id) ?? [];
          list.push(p.name);
          byService.set(p.service_id, list);
        }
        for (const r of rows) r.tags = (byService.get(r.id) ?? []).sort();
      },
      save(ctx, id, data) {
        if (data.tags === undefined) return;
        // 提交完整列表 = 替换；不存在的标签自动创建
        const names = [...new Set((data.tags as string[]).map((n) => n.trim()))];
        ctx.db.delete(t.serviceTags).where(eq(t.serviceTags.service_id, id)).run();
        for (const name of names) {
          let tag = ctx.db.select().from(t.tags).where(eq(t.tags.name, name)).get();
          if (!tag) {
            const at = ctx.now().toString();
            tag = { id: newId("tag"), name, version: 1, created_at: at, updated_at: at };
            ctx.db.insert(t.tags).values(tag).run();
          }
          ctx.db.insert(t.serviceTags).values({ service_id: id, tag_id: tag.id }).run();
        }
      },
    },
  },
  accounts: {
    type: "accounts",
    label: "账号",
    prefix: "acc",
    table: t.accounts,
    create: accountCreate,
    update: updateOf(accountCreate, ["service_id"]),
    archivable: true,
    filters: ["service_id"],
    affectsReminders: false,
    checkRefs(ctx, row) {
      mustExist(ctx, t.services, "服务", row.service_id, "service_id");
    },
    blockingDependents: (ctx, id) =>
      nonEmpty([dependency(ctx, "subscriptions", t.subscriptions, t.subscriptions.account_id, id)]),
  },
  subscriptions: {
    type: "subscriptions",
    label: "订阅",
    prefix: "sub",
    table: t.subscriptions,
    create: subscriptionCreate,
    update: updateOf(subscriptionCreate, ["service_id"]),
    archivable: true,
    filters: ["service_id", "account_id", "parent_subscription_id"],
    affectsReminders: true,
    normalize(_ctx, data, existing) {
      // 只给了原台账状态、没给拆分后的状态时，按 RULE-003 映射，并记录映射依据
      if (!existing && typeof data.legacy_status === "string") {
        const mapped = mapLegacyStatus(data.legacy_status);
        if (mapped) {
          if (data.usage_status === undefined) data.usage_status = mapped.usage_status;
          if (data.auto_renew === undefined) data.auto_renew = mapped.auto_renew;
          if (data.status_basis === undefined) data.status_basis = mapped.basis;
        }
      }
    },
    checkRefs(ctx, row, existing) {
      mustExist(ctx, t.services, "服务", row.service_id, "service_id");
      const account = mustExist(ctx, t.accounts, "账号", row.account_id, "account_id");
      if (account && account.service_id !== row.service_id) {
        throw validationError([{ field: "account_id", message: "账号不属于该服务" }]);
      }
      if (row.parent_subscription_id) {
        if (existing && row.parent_subscription_id === existing.id) {
          throw validationError([
            { field: "parent_subscription_id", message: "不能把自己设为父订阅" },
          ]);
        }
        mustExist(
          ctx,
          t.subscriptions,
          "父订阅",
          row.parent_subscription_id,
          "parent_subscription_id",
        );
        // 防止形成循环
        let cursor = row.parent_subscription_id as string | null;
        const seen = new Set<string>();
        while (cursor) {
          if (existing && cursor === existing.id) {
            throw validationError([
              { field: "parent_subscription_id", message: "父子关系形成了循环" },
            ]);
          }
          if (seen.has(cursor)) break;
          seen.add(cursor);
          const parent = ctx.db
            .select({ parent: t.subscriptions.parent_subscription_id })
            .from(t.subscriptions)
            .where(eq(t.subscriptions.id, cursor))
            .get();
          cursor = parent?.parent ?? null;
        }
      }
      if (row.billing_cycle === "custom" && !row.billing_cycle_months) {
        // 自定义周期必须说明月数，否则无法折算（RULE-007）
        if (row.current_price_amount) {
          throw validationError([
            {
              field: "billing_cycle_months",
              message: "自定义计费周期需要填写周期月数，才能折算月均成本",
            },
          ]);
        }
      }
    },
    blockingDependents: (ctx, id) =>
      nonEmpty([
        dependency(
          ctx,
          "subscriptions",
          t.subscriptions,
          t.subscriptions.parent_subscription_id,
          id,
        ),
      ]),
    cascadeSummary: (ctx, id) =>
      nonEmpty([
        dependency(ctx, "entitlements", t.entitlements, t.entitlements.subscription_id, id),
        dependency(ctx, "payments", t.payments, t.payments.subscription_id, id),
        dependency(ctx, "links", t.links, t.links.subscription_id, id),
        dependency(ctx, "reminder_rules", t.reminderRules, t.reminderRules.subscription_id, id),
      ]),
  },
  entitlements: {
    type: "entitlements",
    label: "权益",
    prefix: "ent",
    table: t.entitlements,
    create: entitlementCreate,
    update: updateOf(entitlementCreate, ["subscription_id"]),
    archivable: false,
    filters: ["subscription_id", "kind"],
    affectsReminders: true,
    checkRefs(ctx, row) {
      mustExist(ctx, t.subscriptions, "订阅", row.subscription_id, "subscription_id");
    },
    cascadeSummary: (ctx, id) =>
      nonEmpty([
        dependency(
          ctx,
          "balance_observations",
          t.balanceObservations,
          t.balanceObservations.entitlement_id,
          id,
        ),
        dependency(ctx, "credit_batches", t.creditBatches, t.creditBatches.entitlement_id, id),
      ]),
  },
  balance_observations: {
    type: "balance_observations",
    label: "余额观测",
    prefix: "bal",
    table: t.balanceObservations,
    create: balanceCreate,
    update: updateOf(balanceCreate, ["entitlement_id"]),
    archivable: false,
    filters: ["entitlement_id"],
    affectsReminders: false,
    checkRefs(ctx, row) {
      mustExist(ctx, t.entitlements, "权益", row.entitlement_id, "entitlement_id");
    },
  },
  credit_batches: {
    type: "credit_batches",
    label: "额度批次",
    prefix: "bat",
    table: t.creditBatches,
    create: batchCreate,
    update: updateOf(batchCreate, ["entitlement_id"]),
    archivable: false,
    filters: ["entitlement_id"],
    affectsReminders: true,
    checkRefs(ctx, row) {
      mustExist(ctx, t.entitlements, "权益", row.entitlement_id, "entitlement_id");
    },
  },
  payments: {
    type: "payments",
    label: "付款记录",
    prefix: "pay",
    table: t.payments,
    create: paymentCreate,
    update: updateOf(paymentCreate, ["subscription_id"]),
    archivable: false,
    filters: ["subscription_id", "kind", "confirmation"],
    affectsReminders: false,
    checkRefs(ctx, row) {
      mustExist(ctx, t.subscriptions, "订阅", row.subscription_id, "subscription_id");
      const amount = toUnits(row.amount as string);
      if (row.kind !== "adjustment" && amount < 0n) {
        throw validationError([
          {
            field: "amount",
            message: "付款和退款金额填正数；退款用 kind=refund 表示，负数只用于 adjustment",
          },
        ]);
      }
      const original = mustExist(
        ctx,
        t.payments,
        "原付款",
        row.refund_of_payment_id,
        "refund_of_payment_id",
      );
      if (original && original.subscription_id !== row.subscription_id) {
        throw validationError([{ field: "refund_of_payment_id", message: "原付款不属于同一订阅" }]);
      }
    },
    blockingDependents: (ctx, id) =>
      nonEmpty([dependency(ctx, "payments", t.payments, t.payments.refund_of_payment_id, id)]),
  },
  links: {
    type: "links",
    label: "入口",
    prefix: "lnk",
    table: t.links,
    create: linkCreate,
    update: updateOf(linkCreate, ["service_id"]),
    archivable: false,
    filters: ["service_id", "subscription_id", "kind"],
    affectsReminders: false,
    checkRefs(ctx, row) {
      mustExist(ctx, t.services, "服务", row.service_id, "service_id");
      const sub = mustExist(ctx, t.subscriptions, "订阅", row.subscription_id, "subscription_id");
      if (sub && sub.service_id !== row.service_id) {
        throw validationError([{ field: "subscription_id", message: "订阅不属于该服务" }]);
      }
      if (!row.url && !row.instructions) {
        throw validationError([{ field: "url", message: "链接和操作说明至少填写一项" }]);
      }
    },
  },
  use_cases: {
    type: "use_cases",
    label: "用途场景",
    prefix: "use",
    table: t.useCases,
    create: useCaseCreate,
    update: updateOf(useCaseCreate, ["service_id"]),
    archivable: false,
    filters: ["service_id"],
    affectsReminders: false,
    checkRefs(ctx, row) {
      mustExist(ctx, t.services, "服务", row.service_id, "service_id");
    },
  },
  reminder_rules: {
    type: "reminder_rules",
    label: "提醒规则",
    prefix: "rmr",
    table: t.reminderRules,
    create: reminderRuleCreate,
    update: updateOf(reminderRuleCreate, ["subscription_id"]),
    archivable: false,
    filters: ["subscription_id", "event_type", "channel"],
    affectsReminders: true,
    checkRefs(ctx, row) {
      mustExist(ctx, t.subscriptions, "订阅", row.subscription_id, "subscription_id");
    },
  },
  exchange_rates: {
    type: "exchange_rates",
    label: "汇率",
    prefix: "fx",
    table: t.exchangeRates,
    create: exchangeRateCreate,
    update: updateOf(exchangeRateCreate),
    archivable: false,
    filters: ["base_currency", "quote_currency"],
    affectsReminders: false,
    checkRefs(_ctx, row) {
      if (row.base_currency === row.quote_currency) {
        throw validationError([{ field: "quote_currency", message: "两种币种不能相同" }]);
      }
    },
  },
};

export function entityDef(type: string): EntityDef {
  if (!(ENTITY_TYPES as readonly string[]).includes(type)) {
    throw new DomainError("validation_failed", `未知的对象类型 ${type}`, {
      issues: [{ field: "type", message: `可选值：${ENTITY_TYPES.join(", ")}` }],
    });
  }
  return ENTITIES[type as EntityType];
}

export function entityByPrefix(id: string): EntityDef | null {
  const prefix = id.split("_")[0];
  return Object.values(ENTITIES).find((e) => e.prefix === prefix) ?? null;
}

export function loadRow(ctx: Ctx, def: EntityDef, id: string): Row {
  const row = ctx.db.select().from(def.table).where(eq(def.table.id, id)).get() as Row | undefined;
  if (!row) throw notFound(def.label, id);
  return row;
}
