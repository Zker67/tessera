package core

// 所有状态类字段都显式包含 unknown（或等价取值），未知不等于关闭、到期或 0。
// 取值顺序与 Node 版 enums.ts 相同：校验报错和 describe 输出按这个顺序列出。

var (
	UsageStatusValues      = []string{"pending_claim", "pending_activation", "trial", "active", "paused", "expired", "revoked", "unknown"}
	RenewalModeValues      = []string{"auto", "manual", "none", "not_applicable", "unknown"}
	ValidityKindValues     = []string{"finite", "perpetual", "unknown"}
	SourceTypeValues       = []string{"self_purchase", "bundle_pass", "gift", "trial", "other", "unknown"}
	ParentDependencyValues = []string{"independent", "depends_on_parent", "unknown"}
	BillingCycleValues     = []string{"monthly", "yearly", "one_time", "custom", "not_applicable", "unknown"}
	// same_day：每期同一天，遇到短月取当月最后一天；month_end：始终对齐月末
	CycleAnchorValues         = []string{"same_day", "month_end"}
	TriStateValues            = []string{"yes", "no", "unknown"}
	EntitlementKindValues     = []string{"consumable", "periodic", "capacity", "feature", "unlimited", "unknown"}
	RefreshMethodValues       = []string{"calendar_month", "subscription_cycle", "fixed_period", "rolling_window", "manual", "not_applicable", "unknown"}
	RolloverValues            = []string{"none", "supported", "unknown"}
	RolloverTermKindValues    = []string{"fixed_duration", "fixed_deadline", "no_expiry", "unknown"}
	ValueKindValues           = []string{"measured", "user_recorded", "estimated", "unknown"}
	SyncStatusValues          = []string{"not_configured", "unsupported", "success", "failed"}
	PaymentKindValues         = []string{"payment", "refund", "adjustment"}
	PaymentConfirmationValues = []string{"user_confirmed", "trusted_record", "api_confirmed", "pending", "auto"}
	LinkKindValues            = []string{"feature", "manage", "cancel", "pricing", "website", "legacy", "other"}
	ReminderEventValues       = []string{"charge", "manual_renewal", "expiry", "claim_deadline", "activation_deadline", "cancel_deadline", "credit_expiry", "promo_end"}
	ReminderChannelValues     = []string{"in_app"} // 规则只生成站内任务；外部渠道见 notify.go（2026-12-11 删除 ntfy）
	ReminderJobStatusValues   = []string{"pending", "sent", "failed", "cancelled"}
	TokenScopeValues          = []string{"read", "write"}
	AppPlatformValues         = []string{"android", "windows", "other"}
	// AvailabilityValues 是订阅可用性（派生值，不存储）
	AvailabilityValues = []string{"available", "unavailable", "pending", "needs_review", "unknown"}
)
