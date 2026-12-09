// 各类记录的表单字段。字段名与后端 schema（GET /api/meta/:type）一一对应，移植自 Node 版 Web 端的 lib/fields.ts（提交 bf6b048）。
// 必填、长度、整数范围以 schema 为准（lib/form.ts 校验）；这里只决定控件、顺序和哪些收进「更多」。
// 订阅的新建与编辑字段多、交互特殊，表单单独写在 pages/subscriptions/subscription-form.tsx。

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

/** 表单里的值：文本类都是字符串（空串表示未填），开关是布尔，标签是字符串数组。 */
export type FieldValue = string | boolean | string[];
export type FormValues = Record<string, FieldValue>;

export interface Option {
  value: string;
  label: string;
  /** 选项后面的淡色补充，例如账号的工作区 */
  detail?: string;
}

export interface FieldSpec {
  name: string;
  kind: FieldKind;
  label?: string;
  /** 补充说明：放进标签旁的 tooltip，不占界面 */
  hint?: string;
  placeholder?: string;
  required?: boolean;
  /** 收进「更多」：只有常用字段直接显示 */
  more?: boolean;
  // 枚举字段对应 labels.ts 中的分组；省略时与字段名相同
  enumGroup?: string;
  /** 枚举里不让手动选的取值（当前值就是它时仍显示） */
  exclude?: string[];
  // 引用字段的候选项；可以依赖当前表单值（例如账号随服务变化）
  options?: Option[] | ((values: FormValues) => Option[]);
  /** 引用字段搜不到时直接新建：传入搜索词，返回新记录的 id（失败时抛错） */
  create?: (query: string, values: FormValues) => Promise<string>;
  // 只在新建时可填（服务、所属订阅等创建后不可修改的字段）
  createOnly?: boolean;
  /** 桌面两列排布时占满一行 */
  wide?: boolean;
  /** 这一项变化后要连带清空的字段（例如换服务后清空账号） */
  resets?: string[];
  /** 数值、日期的快捷值（例如提醒提前天数、cycle_preview 的建议日期） */
  presets?: { value: string; label: string }[];
}

export const categoryFields: FieldSpec[] = [
  { name: "name", kind: "text", required: true, wide: true },
  { name: "description", kind: "textarea", label: "说明", wide: true },
];

export const tagFields: FieldSpec[] = [{ name: "name", kind: "text", required: true, wide: true }];

export function serviceFields(opts: {
  categories: Option[];
  createCategory?: FieldSpec["create"];
  tags: Option[];
}): FieldSpec[] {
  return [
    { name: "name", kind: "text", required: true },
    { name: "category_id", kind: "ref", options: opts.categories, create: opts.createCategory },
    { name: "tags", kind: "tags", wide: true, options: opts.tags, hint: "没有的标签会自动创建" },
    {
      name: "description",
      kind: "textarea",
      wide: true,
      hint: "写清能做什么，MCP 按用途找服务时会用到",
    },
    { name: "website_url", kind: "url", more: true },
    { name: "pricing_url", kind: "url", more: true },
    { name: "notes", kind: "textarea", wide: true, more: true },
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
    { name: "alias", kind: "text", required: true, placeholder: "例如 工作邮箱" },
    {
      name: "identifier_hint",
      kind: "text",
      placeholder: "例如 a***@example.com",
      hint: "只写能辨认的提示，不要填密码",
    },
    { name: "workspace_name", kind: "text", more: true },
    { name: "notes", kind: "textarea", wide: true, more: true },
  ];
}

export function paymentFields(refundOptions: Option[]): FieldSpec[] {
  return [
    { name: "kind", kind: "enum", enumGroup: "payment_kind", required: true },
    {
      name: "confirmation",
      kind: "enum",
      enumGroup: "payment_confirmation",
      required: true,
      exclude: ["auto"],
    },
    {
      name: "amount",
      kind: "decimal",
      required: true,
      hint: "付款和退款填正数；负数只用于调整",
    },
    { name: "currency", kind: "currency" },
    { name: "paid_at", kind: "date" },
    { name: "refund_of_payment_id", kind: "ref", options: refundOptions },
    { name: "coverage_start", kind: "date" },
    { name: "coverage_end", kind: "date" },
    { name: "notes", kind: "textarea", wide: true, more: true },
  ];
}

export const entitlementFields: FieldSpec[] = [
  { name: "name", kind: "text", required: true },
  { name: "kind", kind: "enum", enumGroup: "entitlement_kind" },
  { name: "unit", kind: "text", placeholder: "例如 积分、次、GB" },
  { name: "grant_amount", kind: "number" },
  { name: "refresh_method", kind: "enum" },
  { name: "next_refresh_at", kind: "date" },
  { name: "rollover", kind: "enum", more: true },
  { name: "rollover_term_kind", kind: "enum", more: true },
  { name: "rollover_months", kind: "int", more: true },
  { name: "rollover_deadline", kind: "date", more: true },
  { name: "rollover_cap", kind: "number", more: true },
  { name: "rollover_notes", kind: "textarea", wide: true, more: true },
  { name: "validity_condition", kind: "textarea", wide: true, more: true },
  { name: "deduction_order", kind: "textarea", wide: true, more: true },
  { name: "notes", kind: "textarea", wide: true, more: true },
];

export function linkFields(subscriptions?: Option[]): FieldSpec[] {
  return [
    { name: "kind", kind: "enum", enumGroup: "link_kind", required: true },
    { name: "label", kind: "text", required: true },
    { name: "url", kind: "url", wide: true, hint: "链接和操作说明至少填写一项" },
    ...(subscriptions
      ? [
          {
            name: "subscription_id",
            kind: "ref",
            options: subscriptions,
            label: "只适用于某个订阅",
            wide: true,
          } as FieldSpec,
        ]
      : []),
    { name: "instructions", kind: "textarea", wide: true },
  ];
}

export const useCaseFields: FieldSpec[] = [
  { name: "title", kind: "text", required: true, wide: true },
  { name: "description", kind: "textarea", label: "说明", wide: true },
  { name: "limitations", kind: "textarea", wide: true },
];

/** 提醒提前天数的快捷值（.ui 与 Subnook SF4：扣费 3 天、到期 7 天、取消截止 2 天）。 */
export const LEAD_PRESETS = [0, 1, 3, 7, 14];

export function reminderRuleFields(subscriptions?: Option[]): FieldSpec[] {
  return [
    ...(subscriptions
      ? [
          {
            name: "subscription_id",
            kind: "ref",
            options: subscriptions,
            label: "适用订阅",
            hint: "不选就是全局规则，适用于所有订阅",
            createOnly: true,
            wide: true,
          } as FieldSpec,
        ]
      : []),
    { name: "event_type", kind: "enum", enumGroup: "reminder_event", required: true },
    { name: "channel", kind: "enum", enumGroup: "reminder_channel", required: true },
    {
      name: "lead_days",
      kind: "int",
      required: true,
      wide: true,
      presets: LEAD_PRESETS.map((d) => ({ value: String(d), label: leadLabel(d) })),
    },
    { name: "enabled", kind: "bool" },
  ];
}

export function leadLabel(days: number): string {
  return days === 0 ? "当天" : `${days} 天`;
}

export const exchangeRateFields: FieldSpec[] = [
  { name: "base_currency", kind: "currency", required: true },
  { name: "quote_currency", kind: "currency", required: true },
  { name: "rate", kind: "decimal", required: true, hint: "1 单位原币 = 多少目标币" },
  { name: "as_of", kind: "date", required: true },
  { name: "source", kind: "text", required: true, wide: true, placeholder: "例如 银行牌价" },
];

export function balanceFields(entitlements?: Option[]): FieldSpec[] {
  return [
    ...(entitlements
      ? [
          {
            name: "entitlement_id",
            kind: "ref",
            required: true,
            options: entitlements,
            wide: true,
          } as FieldSpec,
        ]
      : []),
    {
      name: "value",
      kind: "number",
      placeholder: "未知",
      hint: "留空表示看过但不知道具体数值，不会记成 0",
    },
    { name: "value_kind", kind: "enum", required: true },
    { name: "observed_at", kind: "date", required: true },
    { name: "source_note", kind: "text", wide: true, more: true },
  ];
}

export const batchFields: FieldSpec[] = [
  { name: "label", kind: "text" },
  { name: "remaining_amount", kind: "number", placeholder: "未知" },
  { name: "granted_amount", kind: "number", placeholder: "未知" },
  { name: "expires_at", kind: "date" },
  { name: "granted_at", kind: "date", more: true },
  { name: "observed_at", kind: "date", more: true },
  { name: "source_note", kind: "text", wide: true, more: true },
];

export const tokenFields: FieldSpec[] = [
  { name: "name", kind: "text", required: true, wide: true, placeholder: "例如 Claude Code" },
  { name: "scope", kind: "enum", enumGroup: "token_scope", required: true, wide: true },
];
