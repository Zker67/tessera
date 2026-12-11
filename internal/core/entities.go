package core

import (
	"strings"

	"github.com/Zker67/tessera/internal/jscompat"
)

// EntityTypes 是可以通过通用接口读写的 13 类业务对象，顺序与 Node 版 ENTITY_TYPES 相同。
var EntityTypes = []string{
	"categories", "tags", "services", "accounts", "subscriptions", "entitlements",
	"balance_observations", "credit_batches", "payments", "links", "use_cases",
	"reminder_rules", "exchange_rates",
}

// Dependency 是引用关系：哪类对象、多少条、前若干个 ID。
type Dependency struct {
	EntityType string   `json:"entity_type"`
	Count      int      `json:"count"`
	IDs        []string `json:"ids"`
}

// EntityDef 是一类业务对象的注册信息：表、新建 / 更新 schema、引用检查、归档能力、删除依赖规则。
type EntityDef struct {
	Type       string
	Label      string
	Prefix     string
	Archivable bool
	// Filters 是通用列表允许按等值筛选的字段
	Filters []string
	// AffectsReminders 为 true 时，写入后重算提醒任务
	AffectsReminders bool

	table  *tableInfo
	create *zObject
	update *zObject
	// normalize 在校验后、写入前补全数据（只用于订阅的原台账状态映射）
	normalize func(c *Ctx, data *jscompat.Object, existing *jscompat.Object)
	// checkRefs 检查引用和跨字段约束；row 是合并后的完整记录
	checkRefs func(c *Ctx, row *jscompat.Object, existing *jscompat.Object) error
	// blockingDependents 返回阻止硬删除的依赖
	blockingDependents func(c *Ctx, id string) ([]Dependency, error)
	// cascadeSummary 返回硬删除时会一并删除或解除的关联，写进结果说明
	cascadeSummary func(c *Ctx, id string) ([]Dependency, error)
	// virtual 是不存储在本表的虚拟字段（服务的 tags）
	virtual *virtualFields
}

type virtualFields struct {
	fields []string
	load   func(c *Ctx, rows []*jscompat.Object) error
	save   func(c *Ctx, id string, data *jscompat.Object) error
}

func (d *EntityDef) isVirtual(field string) bool {
	if d.virtual == nil {
		return false
	}
	for _, f := range d.virtual.fields {
		if f == field {
			return true
		}
	}
	return false
}

func (d *EntityDef) hasFilter(field string) bool {
	for _, f := range d.Filters {
		if f == field {
			return true
		}
	}
	return false
}

// ---------- 引用检查工具 ----------

// mustExist 检查引用的记录存在；id 为 nil 时不检查。返回找到的记录。
func mustExist(c *Ctx, t *tableInfo, label string, id any, field string) (*jscompat.Object, error) {
	if id == nil || jscompat.IsUndefined(id) {
		return nil, nil
	}
	sid, _ := id.(string)
	row, err := loadRowByID(c, t, sid)
	if err != nil {
		return nil, err
	}
	if row == nil {
		return nil, ValidationError([]FieldIssue{{Field: field, Message: label + " " + sid + " 不存在"}})
	}
	return row, nil
}

// loadRowByID 按 ID 读取一行，返回有序对象；不存在时返回 nil。
func loadRowByID(c *Ctx, t *tableInfo, id string) (*jscompat.Object, error) {
	rows, err := queryObjects(c, t, whereID(t), id)
	if err != nil || len(rows) == 0 {
		return nil, err
	}
	return rows[0], nil
}

// queryObjects 查询并转换成有序对象。
func queryObjects(c *Ctx, t *tableInfo, rest string, args ...any) ([]*jscompat.Object, error) {
	rows, err := c.q().QueryContext(c.goctx, t.selectSQL(rest), args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []*jscompat.Object
	for rows.Next() {
		v := newOf(t)
		if err := rows.Scan(t.scanDest(v.Elem())...); err != nil {
			return nil, err
		}
		out = append(out, t.structToRow(v))
	}
	return out, rows.Err()
}

func dependency(c *Ctx, entityType string, t *tableInfo, column, id string) (Dependency, error) {
	rows, err := c.q().QueryContext(c.goctx,
		"SELECT "+quoteIdent("id")+" FROM "+quoteIdent(t.name)+" WHERE "+quoteIdent(t.name)+"."+quoteIdent(column)+" = ?", id)
	if err != nil {
		return Dependency{}, err
	}
	defer rows.Close()
	var ids []string
	for rows.Next() {
		var s string
		if err := rows.Scan(&s); err != nil {
			return Dependency{}, err
		}
		ids = append(ids, s)
	}
	if err := rows.Err(); err != nil {
		return Dependency{}, err
	}
	first := ids
	if len(first) > 20 {
		first = first[:20]
	}
	if first == nil {
		first = []string{}
	}
	return Dependency{EntityType: entityType, Count: len(ids), IDs: first}, nil
}

type depSpec struct {
	entityType string
	table      *tableInfo
	column     string
}

// dependencies 依次统计引用，只保留数量大于 0 的（对应 nonEmpty）。
func dependencies(c *Ctx, id string, specs ...depSpec) ([]Dependency, error) {
	out := []Dependency{}
	for _, s := range specs {
		d, err := dependency(c, s.entityType, s.table, s.column, id)
		if err != nil {
			return nil, err
		}
		if d.Count > 0 {
			out = append(out, d)
		}
	}
	return out, nil
}

func validation(field, message string) error {
	return ValidationError([]FieldIssue{{Field: field, Message: message}})
}

// nameClash 检查同名记录（分类、标签）。
func nameClash(c *Ctx, t *tableInfo, row, existing *jscompat.Object, message string) error {
	query := "SELECT " + quoteIdent("id") + " FROM " + quoteIdent(t.name) + " WHERE (" +
		quoteIdent(t.name) + "." + quoteIdent("name") + " = ?"
	args := []any{row.Value("name")}
	if existing != nil {
		query += " AND " + quoteIdent(t.name) + "." + quoteIdent("id") + " <> ?"
		args = append(args, existing.Value("id"))
	}
	query += ")"
	var id string
	err := c.q().QueryRowContext(c.goctx, query, args...).Scan(&id)
	if err == nil {
		return validation("name", message)
	}
	if isNoRows(err) {
		return nil
	}
	return err
}

// ---------- 各实体的 schema ----------

func strict(fields ...zField) *zObject { return zobject(fields...) }

// updateOf 对应 create.omit(immutable).partial().strict()：所有字段可省略，去掉不可修改的字段。
func updateOf(create *zObject, immutable ...string) *zObject {
	return create.omit(immutable...).partial()
}

var (
	categoryCreate = strict(field("name", reqText(60)), field("description", optText(500)))
	tagCreate      = strict(field("name", reqText(40)))
	serviceCreate  = strict(
		field("name", reqText(120)),
		field("category_id", optRefID("cat")),
		field("description", optText(4000)),
		field("website_url", optURL()),
		field("pricing_url", optURL()),
		field("notes", optText(4000)),
		field("tags", zopt(zarray(reqText(40)).max(50))),
		field("preset_key", optPattern(presetKeyRE, 60, "应为小写字母、数字和下划线组成的预设标识")),
		field("icon_key", optPattern(presetKeyRE, 60, "应为小写字母、数字和下划线组成的图标标识")),
		field("brand_color", optPattern(brandColorRE, 7, "品牌色应为 #RRGGBB")),
	)
	accountCreate = strict(
		field("service_id", refID("svc")),
		field("alias", reqText(80)),
		field("identifier_hint", optText(200)),
		field("workspace_name", optText(200)),
		field("notes", optText(2000)),
	)
	subscriptionCreate = strict(
		field("service_id", refID("svc")),
		field("account_id", optRefID("acc")),
		field("display_name", optText(200)),
		field("plan_name", optText(200)),
		field("source_type", optEnum(SourceTypeValues)),
		field("source_name", optText(200)),
		field("parent_subscription_id", optRefID("sub")),
		field("parent_dependency", optEnum(ParentDependencyValues)),
		field("usage_status", optEnum(UsageStatusValues)),
		field("renewal_mode", optEnum(RenewalModeValues)),
		field("renewal_checked_at", optDate()),
		field("credit_based", optEnum(TriStateValues)),
		field("claim_deadline", optDate()),
		field("activation_deadline", optDate()),
		field("activated_at", optDate()),
		field("start_at", optDate()),
		field("end_at", optDate()),
		field("validity_kind", optEnum(ValidityKindValues)),
		field("next_charge_at", optDate()),
		field("cancel_deadline", optDate()),
		field("billing_cycle", optEnum(BillingCycleValues)),
		field("billing_cycle_months", optInt(1)),
		field("cycle_anchor", zopt(znull(zenum(CycleAnchorValues)))),
		field("current_price_amount", optDecimal()),
		field("current_price_currency", optCurrency()),
		field("renewal_price_amount", optDecimal()),
		field("renewal_price_currency", optCurrency()),
		field("list_price_amount", optDecimal()),
		field("list_price_currency", optCurrency()),
		field("promo_end_at", optDate()),
		field("legacy_monthly_fee", optText(100)),
		field("legacy_actual_fee", optText(100)),
		field("legacy_currency", optText(20)),
		field("legacy_status", optText(100)),
		field("legacy_rollover_months", optText(100)),
		field("legacy_url", optURL()),
		field("status_basis", optText(500)),
		field("rule_source", optText(2000)),
		field("rule_checked_at", optDate()),
		field("notes", optText(4000)),
	)
	entitlementCreate = strict(
		field("subscription_id", refID("sub")),
		field("name", reqText(120)),
		field("kind", optEnum(EntitlementKindValues)),
		field("unit", optText(40)),
		field("grant_amount", optNumber()),
		field("refresh_method", optEnum(RefreshMethodValues)),
		field("next_refresh_at", optDate()),
		field("rollover", optEnum(RolloverValues)),
		field("rollover_term_kind", optEnum(RolloverTermKindValues)),
		field("rollover_months", optInt(0)),
		field("rollover_deadline", optDate()),
		field("rollover_cap", optNumber()),
		field("rollover_notes", optText(2000)),
		field("validity_condition", optText(1000)),
		field("deduction_order", optText(1000)),
		field("sync_status", optEnum(SyncStatusValues)),
		field("sync_error", optText(1000)),
		field("notes", optText(2000)),
	)
	balanceCreate = strict(
		field("entitlement_id", refID("ent")),
		field("value", optNumber()),
		field("value_kind", optEnum(ValueKindValues)),
		field("observed_at", optDate()),
		field("source_note", optText(1000)),
	)
	batchCreate = strict(
		field("entitlement_id", refID("ent")),
		field("label", optText(120)),
		field("granted_at", optDate()),
		field("granted_amount", optNumber()),
		field("remaining_amount", optNumber()),
		field("expires_at", optDate()),
		field("observed_at", optDate()),
		field("source_note", optText(1000)),
	)
	paymentCreate = strict(
		field("subscription_id", refID("sub")),
		field("kind", optEnum(PaymentKindValues)),
		field("amount", decimal()),
		field("currency", optCurrency()),
		field("paid_at", optDate()),
		field("coverage_start", optDate()),
		field("coverage_end", optDate()),
		field("confirmation", optEnum(PaymentConfirmationValues)),
		field("refund_of_payment_id", optRefID("pay")),
		field("notes", optText(2000)),
	)
	linkCreate = strict(
		field("service_id", refID("svc")),
		field("subscription_id", optRefID("sub")),
		field("kind", zenum(LinkKindValues)),
		field("label", reqText(120)),
		field("url", optURL()),
		field("instructions", optText(2000)),
	)
	useCaseCreate = strict(
		field("service_id", refID("svc")),
		field("title", reqText(200)),
		field("description", optText(2000)),
		field("limitations", optText(2000)),
	)
	reminderRuleCreate = strict(
		field("subscription_id", optRefID("sub")),
		field("event_type", zenum(ReminderEventValues)),
		field("lead_days", znum().int().min(0).max(365)),
		field("channel", optEnum(ReminderChannelValues)),
		field("enabled", zopt(zbool())),
	)
	exchangeRateCreate = strict(
		field("base_currency", currency()),
		field("quote_currency", currency()),
		field("rate", decimal().refine(func(v any) bool {
			u, err := ToUnits(v.(string))
			return err == nil && u.Sign() > 0
		}, "汇率必须大于 0")),
		field("as_of", flexDate()),
		field("source", reqText(200)),
	)
)

// ---------- 注册表 ----------

var entities map[string]*EntityDef

func init() {
	entities = map[string]*EntityDef{
		"categories": {
			Type: "categories", Label: "分类", Prefix: "cat", table: tblCategories,
			create: categoryCreate, update: updateOf(categoryCreate), Filters: []string{},
			checkRefs: func(c *Ctx, row, existing *jscompat.Object) error {
				return nameClash(c, tblCategories, row, existing, "已存在同名分类")
			},
			cascadeSummary: func(c *Ctx, id string) ([]Dependency, error) {
				// 删除分类不会删除服务，只把这些服务改为未分类
				d, err := dependency(c, "services", tblServices, "category_id", id)
				return []Dependency{d}, err
			},
		},
		"tags": {
			Type: "tags", Label: "标签", Prefix: "tag", table: tblTags,
			create: tagCreate, update: updateOf(tagCreate), Filters: []string{},
			checkRefs: func(c *Ctx, row, existing *jscompat.Object) error {
				return nameClash(c, tblTags, row, existing, "已存在同名标签")
			},
			cascadeSummary: func(c *Ctx, id string) ([]Dependency, error) {
				links, err := queryRows[ServiceTag](c, tblServiceTags,
					"WHERE "+quoteIdent("service_tags")+"."+quoteIdent("tag_id")+" = ?", id)
				if err != nil {
					return nil, err
				}
				ids := make([]string, len(links))
				for i, l := range links {
					ids[i] = l.ServiceID
				}
				return []Dependency{{EntityType: "services", Count: len(links), IDs: ids}}, nil
			},
		},
		"services": {
			Type: "services", Label: "服务", Prefix: "svc", table: tblServices,
			create: serviceCreate, update: updateOf(serviceCreate), Archivable: true,
			Filters: []string{"category_id"}, AffectsReminders: true,
			checkRefs: func(c *Ctx, row, _ *jscompat.Object) error {
				_, err := mustExist(c, tblCategories, "分类", row.Value("category_id"), "category_id")
				return err
			},
			blockingDependents: func(c *Ctx, id string) ([]Dependency, error) {
				return dependencies(c, id,
					depSpec{"subscriptions", tblSubscriptions, "service_id"},
					depSpec{"accounts", tblAccounts, "service_id"})
			},
			cascadeSummary: func(c *Ctx, id string) ([]Dependency, error) {
				return dependencies(c, id,
					depSpec{"links", tblLinks, "service_id"},
					depSpec{"use_cases", tblUseCases, "service_id"})
			},
			virtual: &virtualFields{fields: []string{"tags"}, load: loadServiceTags, save: saveServiceTags},
		},
		"accounts": {
			Type: "accounts", Label: "账号", Prefix: "acc", table: tblAccounts,
			create: accountCreate, update: updateOf(accountCreate, "service_id"), Archivable: true,
			Filters: []string{"service_id"},
			checkRefs: func(c *Ctx, row, _ *jscompat.Object) error {
				_, err := mustExist(c, tblServices, "服务", row.Value("service_id"), "service_id")
				return err
			},
			blockingDependents: func(c *Ctx, id string) ([]Dependency, error) {
				return dependencies(c, id, depSpec{"subscriptions", tblSubscriptions, "account_id"})
			},
		},
		"subscriptions": {
			Type: "subscriptions", Label: "订阅", Prefix: "sub", table: tblSubscriptions,
			create: subscriptionCreate, update: updateOf(subscriptionCreate, "service_id"), Archivable: true,
			Filters: []string{"service_id", "account_id", "parent_subscription_id"}, AffectsReminders: true,
			normalize: normalizeSubscription,
			checkRefs: checkSubscriptionRefs,
			blockingDependents: func(c *Ctx, id string) ([]Dependency, error) {
				return dependencies(c, id, depSpec{"subscriptions", tblSubscriptions, "parent_subscription_id"})
			},
			cascadeSummary: func(c *Ctx, id string) ([]Dependency, error) {
				return dependencies(c, id,
					depSpec{"entitlements", tblEntitlements, "subscription_id"},
					depSpec{"payments", tblPayments, "subscription_id"},
					depSpec{"links", tblLinks, "subscription_id"},
					depSpec{"reminder_rules", tblReminderRules, "subscription_id"})
			},
		},
		"entitlements": {
			Type: "entitlements", Label: "权益", Prefix: "ent", table: tblEntitlements,
			create: entitlementCreate, update: updateOf(entitlementCreate, "subscription_id"),
			Filters: []string{"subscription_id", "kind"}, AffectsReminders: true,
			checkRefs: func(c *Ctx, row, _ *jscompat.Object) error {
				_, err := mustExist(c, tblSubscriptions, "订阅", row.Value("subscription_id"), "subscription_id")
				return err
			},
			cascadeSummary: func(c *Ctx, id string) ([]Dependency, error) {
				return dependencies(c, id,
					depSpec{"balance_observations", tblBalanceObservations, "entitlement_id"},
					depSpec{"credit_batches", tblCreditBatches, "entitlement_id"})
			},
		},
		"balance_observations": {
			Type: "balance_observations", Label: "余额观测", Prefix: "bal", table: tblBalanceObservations,
			create: balanceCreate, update: updateOf(balanceCreate, "entitlement_id"),
			Filters: []string{"entitlement_id"},
			checkRefs: func(c *Ctx, row, _ *jscompat.Object) error {
				_, err := mustExist(c, tblEntitlements, "权益", row.Value("entitlement_id"), "entitlement_id")
				return err
			},
		},
		"credit_batches": {
			Type: "credit_batches", Label: "额度批次", Prefix: "bat", table: tblCreditBatches,
			create: batchCreate, update: updateOf(batchCreate, "entitlement_id"),
			Filters: []string{"entitlement_id"}, AffectsReminders: true,
			checkRefs: func(c *Ctx, row, _ *jscompat.Object) error {
				_, err := mustExist(c, tblEntitlements, "权益", row.Value("entitlement_id"), "entitlement_id")
				return err
			},
		},
		"payments": {
			Type: "payments", Label: "付款记录", Prefix: "pay", table: tblPayments,
			create: paymentCreate, update: updateOf(paymentCreate, "subscription_id"),
			Filters:   []string{"subscription_id", "kind", "confirmation"},
			normalize: normalizePayment,
			checkRefs: checkPaymentRefs,
			blockingDependents: func(c *Ctx, id string) ([]Dependency, error) {
				return dependencies(c, id, depSpec{"payments", tblPayments, "refund_of_payment_id"})
			},
		},
		"links": {
			Type: "links", Label: "入口", Prefix: "lnk", table: tblLinks,
			create: linkCreate, update: updateOf(linkCreate, "service_id"),
			Filters:   []string{"service_id", "subscription_id", "kind"},
			checkRefs: checkLinkRefs,
		},
		"use_cases": {
			Type: "use_cases", Label: "用途场景", Prefix: "use", table: tblUseCases,
			create: useCaseCreate, update: updateOf(useCaseCreate, "service_id"),
			Filters: []string{"service_id"},
			checkRefs: func(c *Ctx, row, _ *jscompat.Object) error {
				_, err := mustExist(c, tblServices, "服务", row.Value("service_id"), "service_id")
				return err
			},
		},
		"reminder_rules": {
			Type: "reminder_rules", Label: "提醒规则", Prefix: "rmr", table: tblReminderRules,
			create: reminderRuleCreate, update: updateOf(reminderRuleCreate, "subscription_id"),
			Filters: []string{"subscription_id", "event_type", "channel"}, AffectsReminders: true,
			checkRefs: func(c *Ctx, row, _ *jscompat.Object) error {
				_, err := mustExist(c, tblSubscriptions, "订阅", row.Value("subscription_id"), "subscription_id")
				return err
			},
		},
		"exchange_rates": {
			Type: "exchange_rates", Label: "汇率", Prefix: "fx", table: tblExchangeRates,
			create: exchangeRateCreate, update: updateOf(exchangeRateCreate),
			Filters: []string{"base_currency", "quote_currency"},
			checkRefs: func(_ *Ctx, row, _ *jscompat.Object) error {
				if row.Value("base_currency") == row.Value("quote_currency") {
					return validation("quote_currency", "两种币种不能相同")
				}
				return nil
			},
		},
	}
}

// Entity 返回对象类型的注册信息；未知类型返回 validation_failed。
func Entity(typ string) (*EntityDef, error) {
	if d, ok := entities[typ]; ok {
		return d, nil
	}
	return nil, NewDomainError(CodeValidationFailed, "未知的对象类型 "+typ, jscompat.Obj("issues", []FieldIssue{
		{Field: "type", Message: "可选值：" + strings.Join(EntityTypes, ", ")},
	}), false)
}

// EntityByPrefix 按 ID 前缀找对象类型，找不到返回 nil。
func EntityByPrefix(id string) *EntityDef {
	prefix := strings.SplitN(id, "_", 2)[0]
	for _, t := range EntityTypes {
		if entities[t].Prefix == prefix {
			return entities[t]
		}
	}
	return nil
}

// loadRow 读取记录，不存在时返回 not_found。
func loadRow(c *Ctx, def *EntityDef, id string) (*jscompat.Object, error) {
	row, err := loadRowByID(c, def.table, id)
	if err != nil {
		return nil, err
	}
	if row == nil {
		return nil, NotFound(def.Label, id)
	}
	return row, nil
}

// ---------- 订阅、付款、入口的规则 ----------

// normalizeSubscription：只给了原台账状态、没给拆分后的状态时，按 RULE-003 映射，并记录映射依据。
func normalizeSubscription(_ *Ctx, data, existing *jscompat.Object) {
	if existing != nil {
		return
	}
	raw, ok := data.Value("legacy_status").(string)
	if !ok {
		return
	}
	mapped := MapLegacyStatus(raw)
	if mapped == nil {
		return
	}
	if !data.Has("usage_status") {
		data.Set("usage_status", mapped.UsageStatus)
	}
	if !data.Has("renewal_mode") {
		data.Set("renewal_mode", mapped.RenewalMode)
	}
	if !data.Has("status_basis") {
		data.Set("status_basis", mapped.Basis)
	}
}

func checkSubscriptionRefs(c *Ctx, row, existing *jscompat.Object) error {
	if _, err := mustExist(c, tblServices, "服务", row.Value("service_id"), "service_id"); err != nil {
		return err
	}
	account, err := mustExist(c, tblAccounts, "账号", row.Value("account_id"), "account_id")
	if err != nil {
		return err
	}
	if account != nil && account.Value("service_id") != row.Value("service_id") {
		return validation("account_id", "账号不属于该服务")
	}
	if parentID, ok := row.Value("parent_subscription_id").(string); ok && parentID != "" {
		if existing != nil && parentID == existing.Value("id") {
			return validation("parent_subscription_id", "不能把自己设为父订阅")
		}
		if _, err := mustExist(c, tblSubscriptions, "父订阅", parentID, "parent_subscription_id"); err != nil {
			return err
		}
		// 防止形成循环
		cursor := parentID
		seen := map[string]bool{}
		for cursor != "" {
			if existing != nil && cursor == existing.Value("id") {
				return validation("parent_subscription_id", "父子关系形成了循环")
			}
			if seen[cursor] {
				break
			}
			seen[cursor] = true
			var parent *string
			err := c.q().QueryRowContext(c.goctx,
				`SELECT "parent_subscription_id" FROM "subscriptions" WHERE "subscriptions"."id" = ?`, cursor).Scan(&parent)
			if err != nil && !isNoRows(err) {
				return err
			}
			cursor = deref(parent)
		}
	}
	if row.Value("billing_cycle") == "custom" && !jscompat.Truthy(row.Value("billing_cycle_months")) {
		// 自定义周期必须说明月数，否则无法折算（RULE-007）
		if jscompat.Truthy(row.Value("current_price_amount")) {
			return validation("billing_cycle_months", "自定义计费周期需要填写周期月数，才能折算月均成本")
		}
	}
	return nil
}

// normalizePayment：修改过的自动记账变成本人确认的记录，之后系统不再改动它。
func normalizePayment(_ *Ctx, data, existing *jscompat.Object) {
	if existing == nil || existing.Value("confirmation") != ConfirmationAuto || data.Has("confirmation") {
		return
	}
	for _, k := range data.Keys() {
		if v := data.Value(k); !jscompat.IsUndefined(v) && !sameValue(v, existing.Value(k)) {
			data.Set("confirmation", "user_confirmed")
			return
		}
	}
}

func checkPaymentRefs(c *Ctx, row, existing *jscompat.Object) error {
	if _, err := mustExist(c, tblSubscriptions, "订阅", row.Value("subscription_id"), "subscription_id"); err != nil {
		return err
	}
	if row.Value("confirmation") == ConfirmationAuto && (existing == nil || existing.Value("confirmation") != ConfirmationAuto) {
		return validation("confirmation", "auto 只由系统按周期自动记账时使用；手动记录请用 user_confirmed 等其他取值")
	}
	amount, err := ToUnits(stringOf(row.Value("amount")))
	if err != nil {
		return err
	}
	if row.Value("kind") != "adjustment" && amount.Sign() < 0 {
		return validation("amount", "付款和退款金额填正数；退款用 kind=refund 表示，负数只用于 adjustment")
	}
	original, err := mustExist(c, tblPayments, "原付款", row.Value("refund_of_payment_id"), "refund_of_payment_id")
	if err != nil {
		return err
	}
	if original != nil && original.Value("subscription_id") != row.Value("subscription_id") {
		return validation("refund_of_payment_id", "原付款不属于同一订阅")
	}
	return nil
}

func checkLinkRefs(c *Ctx, row, _ *jscompat.Object) error {
	if _, err := mustExist(c, tblServices, "服务", row.Value("service_id"), "service_id"); err != nil {
		return err
	}
	sub, err := mustExist(c, tblSubscriptions, "订阅", row.Value("subscription_id"), "subscription_id")
	if err != nil {
		return err
	}
	if sub != nil && sub.Value("service_id") != row.Value("service_id") {
		return validation("subscription_id", "订阅不属于该服务")
	}
	if !jscompat.Truthy(row.Value("url")) && !jscompat.Truthy(row.Value("instructions")) {
		return validation("url", "链接和操作说明至少填写一项")
	}
	return nil
}

func stringOf(v any) string {
	s, _ := v.(string)
	return s
}
