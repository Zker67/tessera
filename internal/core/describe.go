package core

import "github.com/Zker67/tessera/internal/jscompat"

// 字段说明给界面表单和 MCP Agent 共用：同一份 schema 同时决定校验和描述。

// EntityDescription 是一类对象的说明，create_schema / update_schema 是 JSON Schema（draft 2020-12），
// 与 Node 版 z.toJSONSchema(schema, { io: "input" }) 的输出相同。
type EntityDescription struct {
	Type         string           `json:"type"`
	Label        string           `json:"label"`
	IDPrefix     string           `json:"id_prefix"`
	Archivable   bool             `json:"archivable"`
	ListFilters  []string         `json:"list_filters"`
	CreateSchema *jscompat.Object `json:"create_schema"`
	UpdateSchema *jscompat.Object `json:"update_schema"`
}

// DescribeEntity 返回对象类型的字段说明；未知类型返回 validation_failed。对应 describeEntity。
func DescribeEntity(typ string) (*EntityDescription, error) {
	def, err := Entity(typ)
	if err != nil {
		return nil, err
	}
	filters := append([]string{}, def.Filters...)
	return &EntityDescription{
		Type: def.Type, Label: def.Label, IDPrefix: def.Prefix + "_", Archivable: def.Archivable,
		ListFilters: filters, CreateSchema: def.create.documentSchema(), UpdateSchema: def.update.documentSchema(),
	}, nil
}

// EntityTypeInfo 是对象类型的摘要。
type EntityTypeInfo struct {
	Type       string `json:"type"`
	Label      string `json:"label"`
	Prefix     string `json:"prefix"`
	Archivable bool   `json:"archivable"`
}

// Description 是全部对象类型、枚举和录入约定。
type Description struct {
	EntityTypes []EntityTypeInfo `json:"entity_types"`
	Enums       *jscompat.Object `json:"enums"`
	Conventions *jscompat.Object `json:"conventions"`
}

func stringList(values []string) []any {
	out := make([]any, len(values))
	for i, v := range values {
		out[i] = v
	}
	return out
}

// DescribeAll 返回全部对象类型、枚举取值和录入约定。对应 describeAll。
func DescribeAll() *Description {
	types := make([]EntityTypeInfo, len(EntityTypes))
	for i, t := range EntityTypes {
		def := entities[t]
		types[i] = EntityTypeInfo{Type: t, Label: def.Label, Prefix: def.Prefix + "_", Archivable: def.Archivable}
	}
	return &Description{
		EntityTypes: types,
		Enums: jscompat.Obj(
			"usage_status", stringList(UsageStatusValues),
			"renewal_mode", stringList(RenewalModeValues),
			"validity_kind", stringList(ValidityKindValues),
			"source_type", stringList(SourceTypeValues),
			"parent_dependency", stringList(ParentDependencyValues),
			"billing_cycle", stringList(BillingCycleValues),
			"cycle_anchor", stringList(CycleAnchorValues),
			"credit_based", stringList(TriStateValues),
			"entitlement_kind", stringList(EntitlementKindValues),
			"refresh_method", stringList(RefreshMethodValues),
			"rollover", stringList(RolloverValues),
			"rollover_term_kind", stringList(RolloverTermKindValues),
			"value_kind", stringList(ValueKindValues),
			"sync_status", stringList(SyncStatusValues),
			"payment_kind", stringList(PaymentKindValues),
			"payment_confirmation", stringList(PaymentConfirmationValues),
			"link_kind", stringList(LinkKindValues),
			"reminder_event", stringList(ReminderEventValues),
			"reminder_channel", stringList(ReminderChannelValues),
			"token_scope", stringList(TokenScopeValues),
		),
		Conventions: jscompat.Obj(
			"dates", "日期可写成 YYYY-MM-DD（只有日期）、YYYY-MM-DDTHH:mm（有时间、时区未知）或带 Z / ±HH:mm 的 ISO 时间（明确时区）",
			"money", `金额用十进制字符串（如 "12.50"）加 ISO 4217 币种；币种不清楚时留空，不要猜`,
			"unknown", "不知道的信息留空或使用 unknown，不要填 0；0 只表示明确的零",
			"update", "更新时只提交要修改的字段，未提交的字段保持不变；显式 null 表示清空",
			"version", "更新和删除必须带上读取时拿到的 version，版本不一致会返回冲突",
			"request_id", "新增和追加类操作可带 request_id，重试时用同一个值，避免重复记录",
		),
	}
}

// 非实体输入的 schema 名称，用于 InputSchema。
const (
	SchemaSubscriptionQuery = "subscription_query"
	SchemaReminderJobQuery  = "reminder_job_query"
	SchemaSearchServices    = "search_services"
	SchemaRenewal           = "renewal"
	SchemaRecordBalance     = "record_balance"
	SchemaSettingsPatch     = "settings_patch"
	SchemaCreateToken       = "create_token"
	SchemaCreateAppDevice   = "create_app_device"
)

func plainSchemas() map[string]*zObject {
	return map[string]*zObject{
		SchemaSubscriptionQuery: subscriptionQuerySchema,
		SchemaReminderJobQuery:  reminderJobQuerySchema,
		SchemaSearchServices:    searchServicesSchema,
		SchemaRenewal:           renewalSchema,
		SchemaRecordBalance:     recordBalanceSchema,
		SchemaSettingsPatch:     settingsPatchSchema,
		SchemaCreateToken:       createTokenSchema,
		SchemaCreateAppDevice:   createAppDeviceSchema,
	}
}

// InputSchema 返回查询、续费、余额、设置、令牌等输入的 JSON Schema（与 Node 版 z.toJSONSchema 相同），
// 供入口层生成 MCP 工具参数或文档；名称见 Schema* 常量，未知名称返回 nil。
func InputSchema(name string) *jscompat.Object {
	s, ok := plainSchemas()[name]
	if !ok {
		return nil
	}
	return s.documentSchema()
}
