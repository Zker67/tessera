package server

import (
	"testing"
	"time"

	"github.com/Zker67/tessera/internal/core"
	"github.com/Zker67/tessera/internal/jscompat"
)

// 优惠期走真实 HTTP：写入 promo_end_at，详情带价格拆解，预计续费在截止前后分别按优惠价和续费价格，
// 有「优惠结束」事件。数据均为虚构。
func TestPromoPeriodAPI(t *testing.T) {
	s := startServer(t, nil)
	loc, err := core.LoadZone("Asia/Shanghai")
	if err != nil {
		t.Fatal(err)
	}
	today := core.PlainDateOf(time.Now().In(loc))
	next := today.AddDays(5)
	promoEnd := core.AddCalendarMonths(next, 2, "same_day")

	svc := s.api("/api/records/services", callInit{method: "POST", json: jscompat.Obj("name", "优惠期服务")})
	sub := s.api("/api/records/subscriptions", callInit{method: "POST", json: jscompat.Obj(
		"service_id", get(svc.body, "id"), "usage_status", "active", "renewal_mode", "auto",
		"billing_cycle", "monthly", "cycle_anchor", "same_day", "next_charge_at", next.String(),
		"current_price_amount", "0", "current_price_currency", "USD",
		"renewal_price_amount", "37", "renewal_price_currency", "USD",
		"promo_end_at", promoEnd.String())})
	expectEqual(t, "create", sub.status, 201)
	subID := get(sub.body, "id").(string)

	detail := s.api("/api/subscriptions/"+subID, callInit{})
	expectEqual(t, "promo_end_at", get(detail.body, "subscription.promo_end_at"), promoEnd.String())
	expectEqual(t, "free", get(detail.body, "subscription.price_breakdown.free"), true)
	expectEqual(t, "discount", get(detail.body, "subscription.price_breakdown.discount_percent"), "100")
	expectEqual(t, "regular", get(detail.body, "subscription.price_breakdown.regular_amount"), "37.00")
	expectEqual(t, "active", get(detail.body, "subscription.price_breakdown.promo_active"), true)

	spending := s.api("/api/spending?forecast_days=120", callInit{})
	var mine []any
	for _, it := range items(spending.body, "forecast.items") {
		if get(it, "subscription_id") == subID {
			mine = append(mine, it)
		}
	}
	if len(mine) < 3 {
		t.Fatalf("预计续费只有 %d 条", len(mine))
	}
	expectEqual(t, "第 1 期", []any{get(mine[0], "amount"), get(mine[0], "basis")}, []any{"0.00", "promo_price"})
	expectEqual(t, "第 3 期", []any{get(mine[2], "next_charge_at"), get(mine[2], "amount"), get(mine[2], "basis")},
		[]any{promoEnd.String(), "37.00", "renewal_price"})

	upcoming := s.api("/api/upcoming?days=120", callInit{})
	found := false
	for _, e := range items(upcoming.body, "events") {
		if get(e, "subscription_id") == subID && get(e, "event_type") == "promo_end" {
			found = true
			expectEqual(t, "label", get(e, "label"), "优惠结束")
		}
	}
	expectEqual(t, "优惠结束事件", found, true)
}
