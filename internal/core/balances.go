package core

import (
	"errors"
	"math"
	"sort"
	"time"

	"github.com/Zker67/tessera/internal/jscompat"
)

// ObservationView 是带一句话说明的余额观测（latest、current 字段）。
type ObservationView struct {
	BalanceObservation
	Statement string `json:"statement"`
}

// ExpiringBatch 是已知会到期的额度批次。
type ExpiringBatch struct {
	BatchID   string   `json:"batch_id"`
	Amount    *float64 `json:"amount"`
	ExpiresAt string   `json:"expires_at"`
}

// BalanceView 是一项权益的余额视图。
type BalanceView struct {
	Entitlement      Entitlement          `json:"entitlement"`
	Latest           *ObservationView     `json:"latest"`
	ObservationCount int                  `json:"observation_count"`
	History          []BalanceObservation `json:"history"`
	Batches          []CreditBatch        `json:"batches"`
	KnownExpiring    []ExpiringBatch      `json:"known_expiring"`
	// BatchCoverage：none | complete | partial | inconsistent | unknown_total
	BatchCoverage string  `json:"batch_coverage"`
	Stale         bool    `json:"stale"`
	StaleReason   *string `json:"stale_reason"`
}

// observationSorter 按 RULE-013 排序观测：有观测时间的按时间，越新越靠前；时间未知的排在所有已知时间之后；
// 再按录入时间倒序。观测时间在比较时才换算（与 Node 版相同，换算失败时整体报错）。
type observationSorter struct {
	tz       string
	instants map[string]time.Time
	err      error
}

func (s *observationSorter) instant(o *BalanceObservation) time.Time {
	if t, ok := s.instants[o.ID]; ok {
		return t
	}
	t, err := FlexToInstant(*o.ObservedAt, s.tz, EdgeStart)
	if err != nil && s.err == nil {
		s.err = err
	}
	s.instants[o.ID] = t
	return t
}

func (s *observationSorter) compare(a, b *BalanceObservation) int {
	switch {
	case truthy(a.ObservedAt) && truthy(b.ObservedAt):
		if c := s.instant(b).Compare(s.instant(a)); c != 0 {
			return c
		}
	case truthy(a.ObservedAt):
		return -1
	case truthy(b.ObservedAt):
		return 1
	}
	return jscompat.LocaleCompare(b.CreatedAt, a.CreatedAt)
}

func sortObservations(list []BalanceObservation, tz string) error {
	s := &observationSorter{tz: tz, instants: map[string]time.Time{}}
	sort.SliceStable(list, func(i, j int) bool { return s.compare(&list[i], &list[j]) < 0 })
	return s.err
}

// LatestObservation 返回排序后的第一条观测（当前余额），没有时返回 nil。
func LatestObservation(observations []BalanceObservation, tz string) (*BalanceObservation, error) {
	list := append([]BalanceObservation(nil), observations...)
	if err := sortObservations(list, tz); err != nil {
		return nil, err
	}
	if len(list) == 0 {
		return nil, nil
	}
	return &list[0], nil
}

var valueKindLabels = map[string]string{
	"measured":      "实测",
	"user_recorded": "人工记录",
	"estimated":     "估算",
	"unknown":       "性质未知",
}

// statement 是"截至 …，实测余额为 …"这样的一句话说明。
func statement(ent *Entitlement, obs *BalanceObservation) string {
	unit := deref(ent.Unit)
	value := "未知"
	if obs.Value != nil {
		value = jscompat.NumberToString(*obs.Value)
		if unit != "" {
			value += " " + unit
		}
	}
	when := "观测时间未知"
	if truthy(obs.ObservedAt) {
		when = "截至 " + *obs.ObservedAt
	}
	kind, ok := valueKindLabels[obs.ValueKind]
	if !ok {
		kind = "undefined"
	}
	return when + "，" + kind + "余额为 " + value
}

func idsOf[T any](items []T, id func(*T) string) []any {
	out := make([]any, len(items))
	for i := range items {
		out[i] = id(&items[i])
	}
	return out
}

// BuildBalanceViews 为一组权益构建余额视图，顺序与输入相同。对应 buildBalanceViews。
func BuildBalanceViews(c *Ctx, entitlements []Entitlement) ([]BalanceView, error) {
	out := []BalanceView{}
	if len(entitlements) == 0 {
		return out, nil
	}
	settings, err := getSettings(c)
	if err != nil {
		return nil, err
	}
	tz, staleDays := settings.TimeZone, settings.BalanceStaleDays
	ids := idsOf(entitlements, func(e *Entitlement) string { return e.ID })
	observations, err := queryRows[BalanceObservation](c, tblBalanceObservations,
		`WHERE "balance_observations"."entitlement_id" IN (`+placeholders(len(ids))+`)`, ids...)
	if err != nil {
		return nil, err
	}
	batches, err := queryRows[CreditBatch](c, tblCreditBatches,
		`WHERE "credit_batches"."entitlement_id" IN (`+placeholders(len(ids))+`)`, ids...)
	if err != nil {
		return nil, err
	}
	now := c.Now()
	for i := range entitlements {
		ent := entitlements[i]
		own := []BalanceObservation{}
		for _, o := range observations {
			if o.EntitlementID == ent.ID {
				own = append(own, o)
			}
		}
		if err := sortObservations(own, tz); err != nil {
			return nil, err
		}
		var latest *BalanceObservation
		if len(own) > 0 {
			latest = &own[0]
		}
		ownBatches := []CreditBatch{}
		for _, b := range batches {
			if b.EntitlementID == ent.ID {
				ownBatches = append(ownBatches, b)
			}
		}
		expiring := []ExpiringBatch{}
		for _, b := range ownBatches {
			if truthy(b.ExpiresAt) && (b.RemainingAmount == nil || *b.RemainingAmount > 0) {
				expiring = append(expiring, ExpiringBatch{BatchID: b.ID, Amount: b.RemainingAmount, ExpiresAt: *b.ExpiresAt})
			}
		}
		sort.SliceStable(expiring, func(a, b int) bool {
			return jscompat.LocaleCompare(expiring[a].ExpiresAt, expiring[b].ExpiresAt) < 0
		})

		// 批次与总余额的关系：只知道部分批次时明确标为部分明细（RULE-012）
		coverage := "none"
		if len(ownBatches) > 0 {
			anyUnknown := false
			sum := 0.0
			for _, b := range ownBatches {
				if b.RemainingAmount == nil {
					anyUnknown = true
				} else {
					sum += *b.RemainingAmount
				}
			}
			switch {
			case latest == nil || latest.Value == nil:
				coverage = "unknown_total"
			case anyUnknown:
				coverage = "partial"
			case math.Abs(sum-*latest.Value) < 1e-9:
				coverage = "complete"
			case sum < *latest.Value:
				coverage = "partial"
			default:
				coverage = "inconsistent"
			}
		}

		stale := false
		var staleReason *string
		if ent.Kind != "feature" && ent.Kind != "unlimited" {
			switch {
			case latest == nil:
				stale, staleReason = true, strPtr("还没有余额观测")
			case !truthy(latest.ObservedAt):
				stale, staleReason = true, strPtr("最近一次观测的时间未知")
			default:
				observed, err := FlexToInstant(*latest.ObservedAt, tz, EdgeStart)
				if err != nil {
					return nil, err
				}
				if observed.Add(time.Duration(24*staleDays) * time.Hour).Before(now) {
					stale, staleReason = true, strPtr("超过 "+itoa(int(staleDays))+" 天没有新的观测")
				} else if truthy(ent.NextRefreshAt) {
					refresh, err := FlexToInstant(*ent.NextRefreshAt, tz, EdgeStart)
					if err != nil {
						return nil, err
					}
					if refresh.Before(now) && observed.Before(refresh) {
						stale, staleReason = true, strPtr("已经过了刷新日，但还没有刷新后的观测；当前余额可能已变化")
					}
				}
			}
		}
		view := BalanceView{
			Entitlement:      ent,
			ObservationCount: len(own),
			History:          own[:min(len(own), 20)],
			Batches:          ownBatches,
			KnownExpiring:    expiring,
			BatchCoverage:    coverage,
			Stale:            stale,
			StaleReason:      staleReason,
		}
		if latest != nil {
			view.Latest = &ObservationView{BalanceObservation: *latest, Statement: statement(&ent, latest)}
		}
		out = append(out, view)
	}
	return out, nil
}

// BalancesQuery 是余额查询条件：entitlement_id 优先，二者至少提供一个。
type BalancesQuery struct {
	SubscriptionID string `json:"subscription_id,omitempty"`
	EntitlementID  string `json:"entitlement_id,omitempty"`
}

// GetBalances 查询权益与余额。对应 getBalances。
func GetBalances(c *Ctx, q BalancesQuery) ([]BalanceView, error) {
	if q.SubscriptionID == "" && q.EntitlementID == "" {
		return nil, validation("subscription_id", "subscription_id 和 entitlement_id 至少提供一个")
	}
	var ents []Entitlement
	var err error
	if q.EntitlementID != "" {
		ents, err = queryRows[Entitlement](c, tblEntitlements, whereID(tblEntitlements), q.EntitlementID)
	} else {
		ents, err = queryRows[Entitlement](c, tblEntitlements, `WHERE "entitlements"."subscription_id" = ?`, q.SubscriptionID)
	}
	if err != nil {
		return nil, err
	}
	return BuildBalanceViews(c, ents)
}

var recordBalanceSchema = zobject(
	field("entitlement_id", zstr()),
	field("value", znull(znum())),
	field("value_kind", zopt(zenum(ValueKindValues))),
	field("observed_at", znull(flexDate())),
	field("source_note", zopt(znull(zstr().max(1000)))),
	field("request_id", zopt(zstr().max(200))),
)

var errEntitlementVanished = errors.New("刚记录的余额观测找不到对应的权益")

// RecordBalance 追加一次余额观测。observed_at 是实际看到数值的时间，不是录入时间；
// 比现有最新观测更旧的记录会进入历史，但不会成为"当前余额"。对应 recordBalance。
// 与 Node 版相同：带 request_id 时整个操作在一个事务里，否则观测先单独写入。
func RecordBalance(c *Ctx, input any) (*WriteResult, error) {
	parsed, err := parsePlain(recordBalanceSchema, input)
	if err != nil {
		return nil, err
	}
	requestID, _ := parsed.Value("request_id").(string)
	data := parsed.Clone()
	data.Delete("request_id")
	return withIdempotency(c, requestID, "record_balance", data, func() (*WriteResult, error) {
		createInput := jscompat.Obj("value_kind", "user_recorded")
		for _, k := range data.Keys() {
			createInput.Set(k, data.Value(k))
		}
		result, err := CreateRecord(c, "balance_observations", createInput, CreateOptions{})
		if err != nil {
			return nil, err
		}
		ent, err := queryFirst[Entitlement](c, tblEntitlements, whereID(tblEntitlements), data.Value("entitlement_id"))
		if err != nil {
			return nil, err
		}
		if ent == nil {
			// Node 版在这里会因为找不到权益而抛出 TypeError（500）；只在 entitlement_id 带首尾空白时发生
			return nil, errEntitlementVanished
		}
		views, err := BuildBalanceViews(c, []Entitlement{*ent})
		if err != nil {
			return nil, err
		}
		view := views[0]
		isLatest := view.Latest != nil && view.Latest.ID == result.ID
		note := "已记录到历史；它比现有观测更旧，当前余额仍以较新的观测为准"
		if isLatest {
			note = "已记录，这是该权益目前最新的余额观测"
		}
		result.IsLatest = boolPtr(isLatest)
		result.Current = view.Latest
		result.Note = &note
		return result, nil
	})
}
