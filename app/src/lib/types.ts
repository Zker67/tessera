// 与服务端返回结构对应的前端类型（移植自 Node 版 Web 端的 lib/types.ts（提交 bf6b048），合同见 docs/api.md）。
// 只声明界面用到的字段

export type EntityType =
  | "categories"
  | "tags"
  | "services"
  | "accounts"
  | "subscriptions"
  | "entitlements"
  | "balance_observations"
  | "credit_batches"
  | "payments"
  | "links"
  | "use_cases"
  | "reminder_rules"
  | "exchange_rates";

export type Row = Record<string, unknown> & {
  id: string;
  version: number;
  created_at: string;
  updated_at: string;
};

export interface Page<T> {
  items: T[];
  total: number;
  next_cursor: string | null;
  has_more: boolean;
}

/** 订阅列表的状态数量：按当前搜索和其他筛选，不按使用状态和待核对筛选。usage_status 列出全部取值。 */
export interface StatusCounts {
  all: number;
  usage_status: Record<
    | "pending_claim"
    | "pending_activation"
    | "trial"
    | "active"
    | "paused"
    | "expired"
    | "revoked"
    | "unknown",
    number
  >;
  needs_attention: number;
}

/** 一次在线备份的记录（SV15）：手动或定时，成功或失败都有。 */
export interface BackupRecord {
  id: string;
  created_at: string;
  kind: "manual" | "auto";
  /** 服务器上的备份文件路径 */
  file: string;
  size_bytes: number | null;
  ok: boolean;
  error: string | null;
  /** 定时备份超出保留份数、文件被删除的时间 */
  removed_at: string | null;
}

export interface BackupHistory {
  items: BackupRecord[];
  last_success: BackupRecord | null;
}

export interface SubscriptionPage extends Page<SubscriptionView> {
  status_counts: StatusCounts;
}

export interface Dependency {
  entity_type: string;
  count: number;
  ids: string[];
}

export interface WriteResult {
  result: "created" | "updated" | "unchanged" | "archived" | "restored" | "deleted";
  entity_type: string;
  id: string;
  version: number | null;
  record: Row | null;
  changed_fields?: string[];
  affected?: Dependency[];
  replayed?: boolean;
  note?: string;
}

export interface DateInfo {
  value: string;
  precision: "date" | "datetime_local" | "datetime_offset" | null;
  time_zone_assumed: string | null;
}

export type Availability = "available" | "unavailable" | "pending" | "needs_review" | "unknown";

export interface Attention {
  code: string;
  message: string;
}

export interface MonthlyEquivalent {
  amount: string | null;
  currency: string | null;
  basis:
    | "payment_coverage"
    | "current_price"
    | "included_in_parent"
    | "legacy"
    | "one_time"
    | "unknown";
  explanation: string;
}

export interface Category extends Row {
  name: string;
  description: string | null;
}

export interface Tag extends Row {
  name: string;
}

/** 列表带 with_counts=true 时每条记录附带的使用次数（SV16）：被几个服务、账号、订阅引用，含已归档。 */
export interface UsageCounts {
  services?: number;
  accounts?: number;
  subscriptions?: number;
}

export type WithUsage<T> = T & { usage_counts: UsageCounts };

export interface Service extends Row {
  name: string;
  category_id: string | null;
  description: string | null;
  website_url: string | null;
  pricing_url: string | null;
  notes: string | null;
  archived_at: string | null;
  tags: string[];
  /** 来自哪个预设、用哪个预设图标、品牌色（#RRGGBB）；都可空 */
  preset_key: string | null;
  icon_key: string | null;
  brand_color: string | null;
}

/** 服务的视觉标识：订阅视图、排行、日历里统一带上。 */
export interface ServiceVisual {
  preset_key: string | null;
  icon_key: string | null;
  brand_color: string | null;
}

/** 一笔金额换算到展示币种：缺汇率时 amount 为 null、missing 为 true（不按 1:1 估算）。 */
export interface ConvertedAmount {
  currency: string;
  amount: string | null;
  as_of: string | null;
  missing: boolean;
}

export interface Account extends Row {
  service_id: string;
  alias: string;
  identifier_hint: string | null;
  workspace_name: string | null;
  notes: string | null;
  archived_at: string | null;
}

/**
 * 续费方式：auto 自动续费（预计扣费，自动记账）；manual 手动续费（每期自己付，计入计划支出）；
 * none 不再续费；not_applicable 无需续费；unknown 不知道。
 */
export type RenewalMode = "auto" | "manual" | "none" | "not_applicable" | "unknown";

export interface Subscription extends Row {
  service_id: string;
  account_id: string | null;
  display_name: string | null;
  plan_name: string | null;
  source_type: string;
  source_name: string | null;
  parent_subscription_id: string | null;
  parent_dependency: string;
  usage_status: string;
  renewal_mode: RenewalMode;
  renewal_checked_at: string | null;
  credit_based: string;
  claim_deadline: string | null;
  activation_deadline: string | null;
  activated_at: string | null;
  start_at: string | null;
  end_at: string | null;
  validity_kind: string;
  next_charge_at: string | null;
  cancel_deadline: string | null;
  billing_cycle: string;
  billing_cycle_months: number | null;
  cycle_anchor: string | null;
  current_price_amount: string | null;
  current_price_currency: string | null;
  renewal_price_amount: string | null;
  renewal_price_currency: string | null;
  list_price_amount: string | null;
  list_price_currency: string | null;
  legacy_monthly_fee: string | null;
  legacy_actual_fee: string | null;
  legacy_currency: string | null;
  legacy_status: string | null;
  legacy_rollover_months: string | null;
  legacy_url: string | null;
  status_basis: string | null;
  rule_source: string | null;
  rule_checked_at: string | null;
  notes: string | null;
  archived_at: string | null;
  /** 优惠截止日：这一天之前按当前价格（优惠价），这一天起按续费价格 */
  promo_end_at: string | null;
}

/** 价格拆解：现价是怎么从原价来的（服务端 promo.go）。 */
export interface PriceBreakdown {
  amount: string | null;
  currency: string | null;
  /** 现价为 0 */
  free: boolean;
  regular_amount: string | null;
  regular_currency: string | null;
  /** 原价取自续费价格（有优惠截止日时）还是参考标价 */
  regular_basis: "renewal_price" | "list_price" | null;
  /** 整数百分比，例如 "100"、"25"；币种不同或比原价贵时为 null */
  discount_percent: string | null;
  promo_end_at: DateInfo | null;
  /** 今天还在优惠期内 */
  promo_active: boolean;
  /** 优惠结束后的价格（续费价格），不知道时为 null */
  after_amount: string | null;
  after_currency: string | null;
}

export interface SubscriptionView extends Subscription {
  service: {
    id: string;
    name: string;
    category_id: string | null;
    category_name: string | null;
    tags: string[];
    archived: boolean;
  } & ServiceVisual;
  account: { id: string; alias: string; workspace_name: string | null } | null;
  parent: { id: string; title: string; end_at: string | null; usage_status: string } | null;
  title: string;
  availability: Availability;
  availability_basis: string;
  attention: Attention[];
  next_event: { event_type: string; label: string; at: string } | null;
  monthly_equivalent: MonthlyEquivalent;
  dates: Record<string, DateInfo | null>;
  /** 扣费日一过服务端会自动记一笔付款并推进下次扣费日 */
  auto_charge: boolean;
  /** 下次扣费日这一次的金额（服务端按优惠期取价）；没有下次扣费日时为 null */
  next_charge: ChargeQuote | null;
  /** 按展示币种换算的价格（列表「≈ CN¥xx」）；没有展示币种或没有价格时为 null */
  converted_price: {
    currency: string;
    price: ConvertedAmount | null;
    monthly: ConvertedAmount | null;
  } | null;
  /** 现价、原价、优惠幅度与优惠截止；没有优惠信息时为 null */
  price_breakdown: PriceBreakdown | null;
}

export interface Entitlement extends Row {
  subscription_id: string;
  name: string;
  kind: string;
  unit: string | null;
  grant_amount: number | null;
  refresh_method: string;
  next_refresh_at: string | null;
  rollover: string;
  rollover_term_kind: string;
  rollover_months: number | null;
  rollover_deadline: string | null;
  rollover_cap: number | null;
  rollover_notes: string | null;
  validity_condition: string | null;
  deduction_order: string | null;
  sync_status: string;
  sync_error: string | null;
  notes: string | null;
}

export interface Observation extends Row {
  entitlement_id: string;
  value: number | null;
  value_kind: string;
  observed_at: string | null;
  source_note: string | null;
}

export interface CreditBatch extends Row {
  entitlement_id: string;
  label: string | null;
  granted_at: string | null;
  granted_amount: number | null;
  remaining_amount: number | null;
  expires_at: string | null;
  observed_at: string | null;
  source_note: string | null;
}

export interface BalanceView {
  entitlement: Entitlement;
  latest: (Observation & { statement: string }) | null;
  observation_count: number;
  history: Observation[];
  batches: CreditBatch[];
  known_expiring: { batch_id: string; amount: number | null; expires_at: string }[];
  batch_coverage: "none" | "complete" | "partial" | "inconsistent" | "unknown_total";
  stale: boolean;
  stale_reason: string | null;
}

export interface Payment extends Row {
  subscription_id: string;
  kind: string;
  amount: string;
  currency: string | null;
  paid_at: string | null;
  coverage_start: string | null;
  coverage_end: string | null;
  confirmation: string;
  refund_of_payment_id: string | null;
  notes: string | null;
}

export interface Link extends Row {
  service_id: string;
  subscription_id: string | null;
  kind: string;
  label: string;
  url: string | null;
  instructions: string | null;
  scope?: "service" | "subscription";
}

export interface UseCase extends Row {
  service_id: string;
  title: string;
  description: string | null;
  limitations: string | null;
}

export interface ReminderRule extends Row {
  subscription_id: string | null;
  event_type: string;
  lead_days: number;
  channel: string;
  enabled: boolean;
}

/**
 * 费用性质（internal/core/charge_quote.go）：paid 要付钱；covered 0 元，权益抵扣（赠送、试用、权益包，成本在父订阅上）；
 * free 0 元，自己的订阅这一期免费；unknown 价格未知。抵扣和免费的照常显示，只是不计入合计和笔数、不提醒。
 */
export type Cost = "paid" | "covered" | "free" | "unknown";

/** 一期扣费或一笔付款的费用性质，扣费金额和日历条目共用。 */
export interface CostDetail {
  cost: Cost;
  /** 抵扣来源（cost = covered 且填了来源名称时），例如「Lenny's Product Pass」 */
  covered_by: string | null;
  /** 原价：抵扣、免费的一期本来要付的价格（优惠期内为续费价格，否则为参考标价），不知道时为 null */
  regular_amount: string | null;
  regular_currency: string | null;
}

/**
 * 一次扣费的金额，由服务端按优惠期取价（internal/core/charge_quote.go）：优惠截止前按当前价格，截止当天起按续费价格，
 * 没有优惠期时续费价格优先。界面只显示，不自己挑价格。
 */
export interface ChargeQuote extends CostDetail {
  date: string;
  amount: string | null;
  currency: string | null;
  basis: "promo_price" | "renewal_price" | "current_price";
  /** 扣费日一过系统会按这个金额自动记一笔付款（抵扣、免费的一期记 0 元） */
  auto_record: boolean;
}

export interface ReminderJob {
  id: string;
  dedupe_key: string;
  rule_id: string | null;
  event_type: string;
  target_type: string;
  target_id: string;
  subscription_id: string | null;
  title: string;
  event_at: string;
  fire_at: string;
  channel: string;
  status: "pending" | "sent" | "failed" | "cancelled";
  attempts: number;
  next_attempt_at: string | null;
  last_error: string | null;
  sent_at: string | null;
  acknowledged_at: string | null;
  created_at: string;
  updated_at: string;
  /** 扣费类提醒那一次扣费的金额；只有提醒列表（/api/reminder-jobs）带，其他提醒为 null */
  charge?: ChargeQuote | null;
}

export interface ExchangeRate extends Row {
  base_currency: string;
  quote_currency: string;
  rate: string;
  as_of: string;
  source: string;
}

export interface AuditEntry {
  id: string;
  at: string;
  actor: string;
  channel: "ui" | "mcp" | "system";
  action: string;
  entity_type: string;
  entity_id: string;
  changes: unknown;
}

export interface SubscriptionDetail {
  subscription: SubscriptionView;
  entitlements: BalanceView[];
  payments: Payment[];
  children: ({
    id: string;
    title: string;
    parent_dependency: string;
    availability: Availability;
    end_at: string | null;
    monthly_equivalent: MonthlyEquivalent;
    /** 子订阅所属服务的名称与预设图标 */
    service_name: string;
  } & ServiceVisual)[];
  links: Link[];
  use_cases: UseCase[];
  reminder_rules: ReminderRule[];
  reminder_jobs: ReminderJob[];
  cycle_preview: { base: string; anchor: string; dates: string[]; note: string } | null;
  history: AuditEntry[];
}

export interface UpcomingEvent {
  event_type: string;
  target_type: string;
  target_id: string;
  subscription_id: string;
  event_at: string;
  title: string;
  label: string;
  days_left: number;
  date: DateInfo | null;
  /** 扣费事件（charge / manual_renewal）这一次的金额；其他事件为 null */
  charge: ChargeQuote | null;
}

export interface Upcoming {
  window_days: number;
  events: UpcomingEvent[];
  review_items: {
    subscription_id: string;
    title: string;
    availability: Availability;
    attention: Attention[];
  }[];
  stale_balances: {
    entitlement_id: string;
    subscription_id: string;
    name: string;
    reason: string | null;
    latest: (Observation & { statement: string }) | null;
  }[];
}

export interface CurrencyTotal {
  currency: string;
  amount: string;
}

export interface Converted {
  currency: string;
  amount: string | null;
  partial_amount: string | null;
  missing_rates: string[];
  rates_used: {
    from: string;
    to: string;
    rate: string;
    inverse: boolean;
    as_of: string;
    source: string;
  }[];
  note: string;
}

export interface PaymentBrief {
  payment_id: string;
  subscription_id: string;
  title: string;
  amount: string;
  currency: string | null;
  kind: string;
}

export interface ForecastSpending {
  description: string;
  horizon_days: number;
  totals: CurrencyTotal[];
  converted: Converted | null;
  items: ({
    subscription_id: string;
    service_id: string;
    title: string;
    /** 这一笔的扣费日 */
    next_charge_at: string;
    amount: string;
    currency: string | null;
    basis: string;
    /** 第几次扣费：1 为记录的下次扣费日，之后按周期推算（projected） */
    occurrence: number;
    projected: boolean;
  } & ServiceVisual)[];
  pending: { subscription_id: string; title: string; next_charge_at?: string; reason: string }[];
  /** 窗口内权益抵扣的期数（不列进 items、不计入合计） */
  covered_count: number;
  /** 窗口内免费的期数（不列进 items、不计入合计） */
  free_count: number;
}

export interface SpendingSummary {
  range: { from: string | null; to: string | null; time_zone: string };
  actual: {
    description: string;
    totals: CurrencyTotal[];
    by_month: { month: string; totals: CurrencyTotal[] }[];
    converted: Converted | null;
    undated_payments: PaymentBrief[];
    pending_payments: PaymentBrief[];
  };
  monthly_equivalent: {
    description: string;
    totals: CurrencyTotal[];
    converted: Converted | null;
    items: (MonthlyEquivalent & { subscription_id: string; title: string })[];
    unknown: (MonthlyEquivalent & { subscription_id: string; title: string })[];
  };
  /** 预计自动扣费（renewal_mode = auto）；续费方式未知、日期已知的在 pending */
  forecast: ForecastSpending;
  /** 手动续费的计划支出（renewal_mode = manual），与预计扣费分开 */
  planned: ForecastSpending;
  /** 统一换算总览（首页大卡、花费页共用），不受 from / to 影响 */
  overview: SpendingOverview | null;
}

/** 一组按币种分开的合计 + 换算到展示币种的结果。 */
export interface MoneySummary {
  totals: CurrencyTotal[];
  converted: Converted | null;
}

export interface SpendingOverview {
  display_currency: string | null;
  today: string;
  year: number;
  description: string;
  year_paid: MoneySummary;
  /** 今天到年底的预计自动扣费 */
  year_projected: MoneySummary;
  /** 今天到年底的手动续费计划支出 */
  year_planned: MoneySummary;
  year_total: MoneySummary;
  monthly_average: MoneySummary;
  weekly_average: MoneySummary;
  upcoming: ({
    key: "days_7" | "days_30" | "year";
    days: number;
    from: string;
    to: string;
    /** 合计笔数 = scheduled_count + planned_count；顶层金额是两者合计 */
    count: number;
    scheduled: MoneySummary;
    scheduled_count: number;
    planned: MoneySummary;
    planned_count: number;
  } & MoneySummary)[];
  items: ({
    subscription_id: string;
    service_id: string;
    title: string;
    totals: CurrencyTotal[];
    converted: ConvertedAmount | null;
    percent: number | null;
  } & ServiceVisual)[];
  rates_as_of: string | null;
}

/** 自动汇率的同步状态（GET /api/exchange-rates/status）。 */
export interface RatesSyncStatus {
  auto_sync: boolean;
  source: string;
  last_attempt_at: string | null;
  last_success_at: string | null;
  as_of: string | null;
  updated: number;
  last_error: string | null;
  currency_count: number;
  supported_count: number;
  display_currency: string | null;
}

/** 新建表单的期次预览（POST /api/cycle-preview）。 */
export interface CyclePreviewResult {
  supported: boolean;
  base: string;
  anchor: string;
  dates: string[];
  note: string;
}

export interface SearchResult {
  service: {
    id: string;
    name: string;
    description: string | null;
    tags: string[];
    category_name: string | null;
  } & ServiceVisual;
  matched_use_cases: UseCase[];
  subscriptions: {
    id: string;
    title: string;
    account: { id: string; alias: string } | null;
    availability: Availability;
    availability_basis: string;
    end_at: string | null;
    balances: {
      entitlement_id: string;
      name: string;
      unit: string | null;
      latest: (Observation & { statement: string }) | null;
      stale: boolean;
    }[];
  }[];
  feature_links: Link[];
}

export interface Settings {
  time_zone: string;
  display_currency: string | null;
  balance_stale_days: number;
  /** 只写了日期的提醒在这个时间发出（24 小时制 HH:MM），默认 09:00 */
  reminder_time: string;
  /** 服务端配置的对外地址（TESSERA_PUBLIC_URL，只读）；没设置时为 null */
  public_url: string | null;
}

/** 通知渠道（SV18）：config 只有非密钥字段，secrets 说明哪些密钥已设置（明文不回传）。 */
export type ChannelType = "telegram" | "wecom_robot" | "feishu_app" | "webhook";

export interface NotificationChannel {
  id: string;
  name: string;
  type: ChannelType;
  enabled: boolean;
  events: string[];
  config: Record<string, string>;
  secrets: Record<string, boolean>;
  active_since: string;
  last_sent_at: string | null;
  last_error_at: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

export interface ChannelTestResult {
  ok: boolean;
  error: string | null;
  channel: NotificationChannel;
}

export interface TokenInfo {
  id: string;
  name: string;
  scope: "read" | "write";
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

export interface Meta {
  entity_types: { type: EntityType; label: string; prefix: string; archivable: boolean }[];
  enums: Record<string, string[]>;
  conventions: Record<string, string>;
}

// 原生 App 设备（GET /api/app-devices）；令牌明文只在换取时返回一次，由 Go 保存，页面看不到
export interface AppDevice {
  id: string;
  name: string;
  platform: "android" | "windows" | "other";
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

// GET /api/meta/:type：新建 / 更新字段的 JSON Schema（表单的必填、长度、整数范围以它为准）
export interface JsonSchema {
  type?: string | string[];
  enum?: string[];
  anyOf?: JsonSchema[];
  maxLength?: number;
  minLength?: number;
  minimum?: number;
  maximum?: number;
  items?: JsonSchema;
}

export interface MetaSchema {
  type: EntityType;
  label: string;
  id_prefix: string;
  archivable: boolean;
  list_filters: string[];
  create_schema: { properties: Record<string, JsonSchema>; required?: string[] };
  update_schema: { properties: Record<string, JsonSchema>; required?: string[] };
}

// ---------- 24 个月统计（GET /api/spending/analytics） ----------

export interface AnalyticsCategory {
  category_id: string | null;
  name: string;
  count: number;
  totals: CurrencyTotal[];
  /** 换算金额；missing 为 true 时只含已换算部分 */
  converted: ConvertedAmount | null;
  percent: number | null;
}

export interface AnalyticsSubscription extends ServiceVisual {
  subscription_id: string;
  service_id: string;
  title: string;
  category_id: string | null;
  category_name: string | null;
  totals: CurrencyTotal[];
  converted: ConvertedAmount | null;
  percent: number | null;
  paid: boolean;
  projected: boolean;
  /** 有手动续费的计划支出部分 */
  planned: boolean;
}

export interface AnalyticsCurrency {
  currency: string;
  count: number;
  amount: string;
  converted: ConvertedAmount | null;
}

export interface AnalyticsBreakdown {
  from: string;
  to: string;
  paid: MoneySummary;
  projected: MoneySummary;
  planned: MoneySummary;
  total: MoneySummary;
  by_category: AnalyticsCategory[];
  by_subscription: AnalyticsSubscription[];
  by_currency: AnalyticsCurrency[];
}

export interface AnalyticsMonth extends AnalyticsBreakdown {
  /** YYYY-MM */
  month: string;
  is_current: boolean;
  is_future: boolean;
}

export interface SpendingAnalytics {
  description: string;
  display_currency: string | null;
  today: string;
  months: AnalyticsMonth[];
  next_year: AnalyticsBreakdown;
  overview: SpendingOverview;
}

// ---------- 账单日历（GET /api/calendar） ----------

export type CalendarEntryKind =
  | "payment"
  | "refund"
  | "scheduled"
  | "planned"
  | "overdue"
  | "unconfirmed"
  | "event";

export interface CalendarEntry extends ServiceVisual {
  date: string;
  kind: CalendarEntryKind;
  subscription_id: string;
  service_id: string;
  title: string;
  amount: string | null;
  currency: string | null;
  converted: ConvertedAmount | null;
  payment_id: string | null;
  /** 已记付款的确认方式：user_confirmed | auto | pending */
  confirmation: string | null;
  renewal_mode: RenewalMode;
  auto_charge: boolean;
  /** 按周期往后推算的（预计扣费或计划支出） */
  projected: boolean;
  event_type: string | null;
  event_label: string | null;
  /** 费用性质；非扣费事件（kind = event）没有这几个字段 */
  cost?: Cost;
  covered_by?: string | null;
  regular_amount?: string | null;
  regular_currency?: string | null;
}

export interface BillingCalendar {
  description: string;
  month: string;
  from: string;
  to: string;
  today: string;
  display_currency: string | null;
  /** 要付钱的账单笔数（不含抵扣、免费） */
  bill_count: number;
  /** 权益抵扣的条目数 */
  covered_count: number;
  /** 免费的条目数 */
  free_count: number;
  /** total = paid + remaining；planned 是 remaining 里手动续费的计划支出 */
  summary: {
    total: MoneySummary;
    paid: MoneySummary;
    remaining: MoneySummary;
    planned: MoneySummary;
  };
  /** 只有有条目的日子，按日期升序 */
  days: { date: string; entries: CalendarEntry[] }[];
}

// ---------- 服务预设（GET /api/presets） ----------

export interface PresetPlan {
  key: string;
  name: string;
  price: string | null;
  currency: string;
  billing_cycle: "monthly" | "yearly" | "custom" | "unknown";
  billing_cycle_months: number | null;
  cycle_note: string | null;
  credit_based: boolean;
  note?: string;
}

export interface Preset {
  key: string;
  name: string;
  category: string;
  category_label: string;
  brand_color: string;
  price: string | null;
  currency: string;
  billing_cycle: "monthly" | "yearly" | "custom" | "unknown";
  billing_cycle_months: number | null;
  cycle_note: string | null;
  /** 按默认付款方式推出的续费方式：auto 自动扣款；manual 每期自己付；unknown 说不准 */
  renewal_mode: "auto" | "manual" | "unknown";
  payment_method: string;
  website_url: string | null;
  manage_url: string | null;
  has_icon: boolean;
  fallback_icon: string;
  aliases: string[];
  credit_based: boolean;
  plans: PresetPlan[];
  origin: "subnook" | "tessera";
}

export interface PresetCatalog {
  version: number;
  upstream: { repo: string; commit: string; license: string };
  categories: { key: string; label: string }[];
  presets: Preset[];
}
