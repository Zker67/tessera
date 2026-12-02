import type { ReactNode } from "react";

// 各类记录的表单字段。字段名与后端 schema 一一对应（移植自 apps/web/src/lib/fields.ts）。
// 原来放在 apps/web 表单组件里的字段类型改在这里定义，G5 的表单组件直接使用

export type FieldKind =
  | "text"
  | "textarea"
  | "url"
  | "date"
  | "int"
  | "number"
  | "decimal"
  | "currency"
  | "enum"
  | "bool"
  | "ref"
  | "tags";

export type FormValues = Record<string, string | boolean>;

export interface Option {
  value: string;
  label: string;
}

export interface FieldSpec {
  name: string;
  kind: FieldKind;
  label?: string;
  hint?: string;
  required?: boolean;
  group?: string;
  // 枚举字段对应 labels.ts 中的分组；省略时与字段名相同
  enumGroup?: string;
  // 引用字段的候选项；可以依赖当前表单值（例如账号随服务变化）
  options?: Option[] | ((values: FormValues) => Option[]);
  // 只在新建时可填（服务、所属订阅等创建后不可修改的字段）
  createOnly?: boolean;
  wide?: boolean;
  action?: (ctx: {
    values: FormValues;
    setValue: (name: string, value: string | boolean) => void;
  }) => ReactNode;
}

export interface FieldGroup {
  key: string;
  title: string;
  description?: string;
  defaultOpen?: boolean;
}

export const categoryFields: FieldSpec[] = [
  { name: "name", kind: "text", required: true },
  { name: "description", kind: "textarea", label: "说明" },
];

export const tagFields: FieldSpec[] = [{ name: "name", kind: "text", required: true }];

export function serviceFields(categories: Option[]): FieldSpec[] {
  return [
    { name: "name", kind: "text", required: true },
    { name: "category_id", kind: "ref", options: categories },
    { name: "website_url", kind: "url" },
    { name: "pricing_url", kind: "url" },
    { name: "tags", kind: "tags", wide: true, hint: "提交的是完整列表；不存在的标签会自动创建" },
    { name: "description", kind: "textarea", hint: "写清能做什么，MCP 检索时会用到" },
    { name: "notes", kind: "textarea" },
  ];
}

export function accountFields(services?: Option[]): FieldSpec[] {
  return [
    ...(services
      ? [
          {
            name: "service_id",
            kind: "ref",
            required: true,
            options: services,
            createOnly: true,
          } as FieldSpec,
        ]
      : []),
    { name: "alias", kind: "text", required: true, hint: "例如“工作邮箱”“个人号”" },
    {
      name: "identifier_hint",
      kind: "text",
      hint: "只写能辨认的提示，例如 a***@example.com，不要填密码",
    },
    { name: "workspace_name", kind: "text" },
    { name: "notes", kind: "textarea" },
  ];
}

export const subscriptionGroups: FieldGroup[] = [
  { key: "basic", title: "基本信息", description: "服务、账号、名称和来源", defaultOpen: true },
  {
    key: "status",
    title: "状态与续费",
    description: "使用状态和自动续费分开记录",
    defaultOpen: true,
  },
  { key: "dates", title: "日期", description: "只有日期即可；不知道就留空", defaultOpen: false },
  {
    key: "billing",
    title: "计费与价格",
    description: "金额与币种分开填写，币种不会被默认",
    defaultOpen: false,
  },
  {
    key: "parent",
    title: "权益包关系",
    description: "通过 Pass / 权益包获得时填写",
    defaultOpen: false,
  },
  { key: "rules", title: "规则来源与备注", defaultOpen: false },
  {
    key: "legacy",
    title: "原台账字段",
    description: "从旧表格迁移的原文，保留备查",
    defaultOpen: false,
  },
];

export function subscriptionFields(opts: {
  services: Option[];
  accounts: (values: Record<string, string | boolean>) => Option[];
  parents: Option[];
  serviceAction?: FieldSpec["action"];
  accountAction?: FieldSpec["action"];
}): FieldSpec[] {
  return [
    {
      name: "service_id",
      kind: "ref",
      required: true,
      group: "basic",
      options: opts.services,
      createOnly: true,
      action: opts.serviceAction,
    },
    {
      name: "account_id",
      kind: "ref",
      group: "basic",
      options: opts.accounts,
      action: opts.accountAction,
    },
    { name: "display_name", kind: "text", group: "basic", hint: "留空时用“服务 · 套餐”作为标题" },
    { name: "plan_name", kind: "text", group: "basic" },
    { name: "source_type", kind: "enum", group: "basic" },
    { name: "source_name", kind: "text", group: "basic" },
    { name: "credit_based", kind: "enum", group: "basic" },

    { name: "usage_status", kind: "enum", group: "status" },
    {
      name: "auto_renew",
      kind: "enum",
      group: "status",
      hint: "这里只记录状态，不会去服务商那里操作",
    },
    { name: "auto_renew_checked_at", kind: "date", group: "status" },
    { name: "validity_kind", kind: "enum", group: "status" },

    { name: "start_at", kind: "date", group: "dates" },
    { name: "end_at", kind: "date", group: "dates" },
    { name: "next_charge_at", kind: "date", group: "dates" },
    { name: "cancel_deadline", kind: "date", group: "dates" },
    { name: "claim_deadline", kind: "date", group: "dates" },
    { name: "activation_deadline", kind: "date", group: "dates" },
    { name: "activated_at", kind: "date", group: "dates" },

    { name: "billing_cycle", kind: "enum", group: "billing" },
    { name: "billing_cycle_months", kind: "int", group: "billing", hint: "自定义周期时必填" },
    { name: "cycle_anchor", kind: "enum", group: "billing" },
    { name: "current_price_amount", kind: "decimal", group: "billing" },
    { name: "current_price_currency", kind: "currency", group: "billing" },
    { name: "renewal_price_amount", kind: "decimal", group: "billing" },
    { name: "renewal_price_currency", kind: "currency", group: "billing" },
    { name: "list_price_amount", kind: "decimal", group: "billing" },
    { name: "list_price_currency", kind: "currency", group: "billing" },

    { name: "parent_subscription_id", kind: "ref", group: "parent", options: opts.parents },
    { name: "parent_dependency", kind: "enum", group: "parent" },

    { name: "status_basis", kind: "textarea", group: "rules" },
    { name: "rule_source", kind: "textarea", group: "rules" },
    { name: "rule_checked_at", kind: "date", group: "rules" },
    { name: "notes", kind: "textarea", group: "rules" },

    { name: "legacy_status", kind: "text", group: "legacy" },
    { name: "legacy_monthly_fee", kind: "text", group: "legacy" },
    { name: "legacy_actual_fee", kind: "text", group: "legacy" },
    { name: "legacy_currency", kind: "text", group: "legacy" },
    { name: "legacy_rollover_months", kind: "text", group: "legacy" },
    { name: "legacy_url", kind: "url", group: "legacy" },
  ];
}

export function paymentFields(refundOptions: Option[]): FieldSpec[] {
  return [
    { name: "kind", kind: "enum", enumGroup: "payment_kind", required: true },
    { name: "confirmation", kind: "enum", enumGroup: "payment_confirmation", required: true },
    { name: "amount", kind: "decimal", required: true, hint: "付款和退款填正数；负数只用于调整" },
    { name: "currency", kind: "currency" },
    { name: "paid_at", kind: "date" },
    { name: "refund_of_payment_id", kind: "ref", options: refundOptions },
    { name: "coverage_start", kind: "date" },
    { name: "coverage_end", kind: "date" },
    { name: "notes", kind: "textarea" },
  ];
}

export const entitlementFields: FieldSpec[] = [
  { name: "name", kind: "text", required: true },
  { name: "kind", kind: "enum", enumGroup: "entitlement_kind" },
  { name: "unit", kind: "text", hint: "例如 credits、次、GB" },
  { name: "grant_amount", kind: "number" },
  { name: "refresh_method", kind: "enum" },
  { name: "next_refresh_at", kind: "date" },
  { name: "rollover", kind: "enum" },
  { name: "rollover_term_kind", kind: "enum" },
  { name: "rollover_months", kind: "int" },
  { name: "rollover_deadline", kind: "date" },
  { name: "rollover_cap", kind: "number" },
  { name: "rollover_notes", kind: "textarea" },
  { name: "validity_condition", kind: "textarea" },
  { name: "deduction_order", kind: "textarea" },
  { name: "notes", kind: "textarea" },
];

export function linkFields(subscriptions?: Option[]): FieldSpec[] {
  return [
    { name: "kind", kind: "enum", enumGroup: "link_kind", required: true },
    { name: "label", kind: "text", required: true },
    { name: "url", kind: "url", wide: true },
    ...(subscriptions
      ? [
          {
            name: "subscription_id",
            kind: "ref",
            options: subscriptions,
            label: "只适用于某个订阅",
          } as FieldSpec,
        ]
      : []),
    { name: "instructions", kind: "textarea", hint: "链接和操作说明至少填写一项" },
  ];
}

export const useCaseFields: FieldSpec[] = [
  { name: "title", kind: "text", required: true, wide: true },
  { name: "description", kind: "textarea", label: "说明" },
  { name: "limitations", kind: "textarea" },
];

export function reminderRuleFields(subscriptions?: Option[]): FieldSpec[] {
  return [
    ...(subscriptions
      ? [
          {
            name: "subscription_id",
            kind: "ref",
            options: subscriptions,
            label: "适用订阅（留空 = 全局规则）",
            createOnly: true,
            wide: true,
          } as FieldSpec,
        ]
      : []),
    { name: "event_type", kind: "enum", enumGroup: "reminder_event", required: true },
    { name: "lead_days", kind: "int", required: true, hint: "0 表示当天提醒" },
    { name: "channel", kind: "enum", enumGroup: "reminder_channel", required: true },
    { name: "enabled", kind: "bool" },
  ];
}

export const exchangeRateFields: FieldSpec[] = [
  { name: "base_currency", kind: "currency", required: true },
  { name: "quote_currency", kind: "currency", required: true },
  { name: "rate", kind: "decimal", required: true, hint: "1 单位原币 = 多少目标币" },
  { name: "as_of", kind: "date", required: true },
  { name: "source", kind: "text", required: true, wide: true, hint: "例如“银行牌价”“手动估算”" },
];

export const balanceFields: FieldSpec[] = [
  { name: "value", kind: "number", hint: "留空表示“看过但不知道具体数值”，不会记成 0" },
  { name: "value_kind", kind: "enum", required: true },
  { name: "observed_at", kind: "date", required: true },
  { name: "source_note", kind: "text", wide: true },
];

export const batchFields: FieldSpec[] = [
  { name: "label", kind: "text" },
  { name: "granted_amount", kind: "number" },
  { name: "remaining_amount", kind: "number" },
  { name: "granted_at", kind: "date" },
  { name: "expires_at", kind: "date" },
  { name: "observed_at", kind: "date" },
  { name: "source_note", kind: "text", wide: true },
];
