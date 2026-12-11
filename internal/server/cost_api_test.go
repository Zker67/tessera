package server

import (
	"testing"
	"time"

	"github.com/Zker67/tessera/internal/core"
	"github.com/Zker67/tessera/internal/jscompat"
)

// 费用性质（charge_quote.go 的 cost）走真实 HTTP：权益包抵扣的每一期都记 0 元，日历里过去的抵扣和以后的抵扣都列出，
// 带抵扣来源和原价，但不计入合计和账单笔数；要付钱的订阅照常计入。数据均为虚构。
func TestCostKindAPI(t *testing.T) {
	s := startServer(t, nil)
	loc, err := core.LoadZone("Asia/Shanghai")
	if err != nil {
		t.Fatal(err)
	}
	today := core.PlainDateOf(time.Now().In(loc))
	next := today.AddDays(5)
	start := core.AddCalendarMonths(next, -2, "same_day")
	promoEnd := core.AddCalendarMonths(next, 6, "same_day")

	create := func(name string, kv ...any) string {
		t.Helper()
		svc := s.api("/api/records/services", callInit{method: "POST", json: jscompat.Obj("name", name)})
		res := s.api("/api/records/subscriptions", callInit{method: "POST", json: jscompat.Obj(
			append([]any{"service_id", get(svc.body, "id")}, kv...)...)})
		expectEqual(t, "create "+name, res.status, 201)
		return get(res.body, "id").(string)
	}
	parent := create("示例权益包", "usage_status", "active", "billing_cycle", "yearly",
		"current_price_amount", "400", "current_price_currency", "USD")
	perk := create("示例子服务", "usage_status", "active", "renewal_mode", "auto", "source_type", "bundle_pass",
		"source_name", "示例权益包", "parent_subscription_id", parent, "billing_cycle", "monthly", "cycle_anchor", "same_day",
		"current_price_amount", "0", "current_price_currency", "USD",
		"renewal_price_amount", "37", "renewal_price_currency", "USD",
		"start_at", start.String(), "promo_end_at", promoEnd.String(), "next_charge_at", next.String())
	paid := create("示例付费服务", "usage_status", "active", "renewal_mode", "auto", "billing_cycle", "monthly",
		"current_price_amount", "10", "current_price_currency", "USD", "next_charge_at", next.String())

	// 过去的抵扣期自动记了 0 元
	detail := s.api("/api/subscriptions/"+perk, callInit{})
	pays := items(detail.body, "payments")
	expectEqual(t, "抵扣记录", len(pays), 2)
	for _, p := range pays {
		expectEqual(t, "0 元", []any{get(p, "amount"), get(p, "confirmation")}, []any{"0.00", "auto"})
	}
	expectEqual(t, "下一个事件不是抵扣的扣费", get(detail.body, "subscription.next_event.event_type"), "promo_end")

	find := func(month string, subID, kind string) map[string]any {
		t.Helper()
		cal := s.api("/api/calendar?month="+month, callInit{})
		expectEqual(t, "calendar", cal.status, 200)
		for _, day := range items(cal.body, "days") {
			for _, e := range items(day, "entries") {
				if get(e, "subscription_id") == subID && get(e, "kind") == kind {
					return map[string]any{"entry": e, "cal": cal.body}
				}
			}
		}
		t.Fatalf("%s 里没有 %s 的 %s 条目", month, subID, kind)
		return nil
	}

	// 以后的抵扣：预计扣费，带来源和原价；不计入合计和笔数
	got := find(next.YearMonthString(), perk, "scheduled")
	e, cal := got["entry"], got["cal"]
	expectEqual(t, "抵扣条目", []any{get(e, "cost"), get(e, "covered_by"), get(e, "amount"), get(e, "regular_amount"), get(e, "regular_currency")},
		[]any{"covered", "示例权益包", "0.00", "37.00", "USD"})
	if n, _ := get(cal, "covered_count").(float64); n < 1 {
		t.Fatalf("covered_count 应至少为 1，实际 %v", get(cal, "covered_count"))
	}
	paidEntry := find(next.YearMonthString(), paid, "scheduled")["entry"]
	expectEqual(t, "付费条目", []any{get(paidEntry, "cost"), get(paidEntry, "covered_by")}, []any{"paid", nil})
	for _, tot := range items(cal, "summary.total.totals") {
		if get(tot, "currency") == "USD" && get(tot, "amount") == "0.00" {
			t.Fatal("0 元不应出现在合计里")
		}
	}

	// 过去的抵扣：已记的 0 元付款，费用性质是抵扣，不算账单
	past := find(start.YearMonthString(), perk, "payment")
	expectEqual(t, "过去的抵扣", []any{get(past["entry"], "cost"), get(past["entry"], "regular_amount")}, []any{"covered", "37.00"})
	if n, _ := get(past["cal"], "bill_count").(float64); n != 0 && start.YearMonthString() != next.YearMonthString() {
		// 开始那个月只有抵扣（付费订阅的扣费在 next 那个月）
		t.Fatalf("只有抵扣的月份 bill_count 应为 0，实际 %v", n)
	}

	// 预计续费：抵扣的一期不列出，只计数
	spending := s.api("/api/spending?forecast_days=60", callInit{})
	for _, it := range items(spending.body, "forecast.items") {
		if get(it, "subscription_id") == perk {
			t.Fatalf("抵扣的一期不应列进预计续费：%v", it)
		}
	}
	if n, _ := get(spending.body, "forecast.covered_count").(float64); n < 1 {
		t.Fatalf("forecast.covered_count 应至少为 1，实际 %v", get(spending.body, "forecast.covered_count"))
	}
}
