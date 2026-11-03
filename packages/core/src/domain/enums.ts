// 所有状态类字段都显式包含 unknown（或等价取值），未知不等于关闭、到期或 0

export const USAGE_STATUS = [
  "pending_claim",
  "pending_activation",
  "trial",
  "active",
  "paused",
  "expired",
  "revoked",
  "unknown",
] as const;

export const AUTO_RENEW = ["on", "off", "not_applicable", "unknown"] as const;

export const VALIDITY_KIND = ["finite", "perpetual", "unknown"] as const;

export const SOURCE_TYPE = [
  "self_purchase",
  "bundle_pass",
  "gift",
  "trial",
  "other",
  "unknown",
] as const;

export const PARENT_DEPENDENCY = ["independent", "depends_on_parent", "unknown"] as const;

export const BILLING_CYCLE = [
  "monthly",
  "yearly",
  "one_time",
  "custom",
  "not_applicable",
  "unknown",
] as const;

// same_day：每期同一天，遇到短月取当月最后一天；month_end：始终对齐月末
export const CYCLE_ANCHOR = ["same_day", "month_end"] as const;

export const TRI_STATE = ["yes", "no", "unknown"] as const;

export const ENTITLEMENT_KIND = [
  "consumable",
  "periodic",
  "capacity",
  "feature",
  "unlimited",
  "unknown",
] as const;

export const REFRESH_METHOD = [
  "calendar_month",
  "subscription_cycle",
  "fixed_period",
  "rolling_window",
  "manual",
  "not_applicable",
  "unknown",
] as const;

export const ROLLOVER = ["none", "supported", "unknown"] as const;

export const ROLLOVER_TERM_KIND = [
  "fixed_duration",
  "fixed_deadline",
  "no_expiry",
  "unknown",
] as const;

export const VALUE_KIND = ["measured", "user_recorded", "estimated", "unknown"] as const;

export const SYNC_STATUS = ["not_configured", "unsupported", "success", "failed"] as const;

export const PAYMENT_KIND = ["payment", "refund", "adjustment"] as const;

export const PAYMENT_CONFIRMATION = [
  "user_confirmed",
  "trusted_record",
  "api_confirmed",
  "pending",
] as const;

export const LINK_KIND = [
  "feature",
  "manage",
  "cancel",
  "pricing",
  "website",
  "legacy",
  "other",
] as const;

export const REMINDER_EVENT = [
  "charge",
  "expiry",
  "claim_deadline",
  "activation_deadline",
  "cancel_deadline",
  "credit_expiry",
] as const;

export const REMINDER_CHANNEL = ["in_app", "ntfy"] as const;

export const REMINDER_JOB_STATUS = ["pending", "sent", "failed", "cancelled"] as const;

export const TOKEN_SCOPE = ["read", "write"] as const;

export const APP_PLATFORM = ["android", "windows", "other"] as const;

export type UsageStatus = (typeof USAGE_STATUS)[number];
export type AutoRenew = (typeof AUTO_RENEW)[number];
export type ValidityKind = (typeof VALIDITY_KIND)[number];
export type SourceType = (typeof SOURCE_TYPE)[number];
export type ParentDependency = (typeof PARENT_DEPENDENCY)[number];
export type BillingCycle = (typeof BILLING_CYCLE)[number];
export type CycleAnchor = (typeof CYCLE_ANCHOR)[number];
export type TriState = (typeof TRI_STATE)[number];
export type EntitlementKind = (typeof ENTITLEMENT_KIND)[number];
export type RefreshMethod = (typeof REFRESH_METHOD)[number];
export type Rollover = (typeof ROLLOVER)[number];
export type RolloverTermKind = (typeof ROLLOVER_TERM_KIND)[number];
export type ValueKind = (typeof VALUE_KIND)[number];
export type SyncStatus = (typeof SYNC_STATUS)[number];
export type PaymentKind = (typeof PAYMENT_KIND)[number];
export type PaymentConfirmation = (typeof PAYMENT_CONFIRMATION)[number];
export type LinkKind = (typeof LINK_KIND)[number];
export type ReminderEvent = (typeof REMINDER_EVENT)[number];
export type ReminderChannel = (typeof REMINDER_CHANNEL)[number];
export type ReminderJobStatus = (typeof REMINDER_JOB_STATUS)[number];
export type TokenScope = (typeof TOKEN_SCOPE)[number];
export type AppPlatform = (typeof APP_PLATFORM)[number];
