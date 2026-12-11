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
	// 免费期内的 0 元不列进预计续费，从优惠截止当天起按续费价格
	if len(mine) < 1 {
		t.Fatalf("预计续费只有 %d 条", len(mine))
	}
	expectEqual(t, "第 1 条", []any{get(mine[0], "next_charge_at"), get(mine[0], "amount"), get(mine[0], "basis")},
		[]any{promoEnd.String(), "37.00", "renewal_price"})

	// 下次扣费：免费（charge_quote.go 的 cost）；自己买的订阅优惠期内照常记一笔 0 元，所以 auto_record 为 true
	expectEqual(t, "next_charge", []any{get(detail.body, "subscription.next_charge.date"), get(detail.body, "subscription.next_charge.cost"),
		get(detail.body, "subscription.next_charge.auto_record"), get(detail.body, "subscription.next_charge.basis"),
		get(detail.body, "subscription.next_charge.regular_amount")},
		[]any{next.String(), "free", true, "promo_price", "37.00"})

	// 免费期内的扣费照常是近期事件（带 cost），但不生成扣费提醒
	upcoming := s.api("/api/upcoming?days=120", callInit{})
	found, freeCharge := false, false
	for _, e := range items(upcoming.body, "events") {
		if get(e, "subscription_id") != subID {
			continue
		}
		switch get(e, "event_type") {
		case "promo_end":
			found = true
			expectEqual(t, "label", get(e, "label"), "优惠结束")
			expectEqual(t, "非扣费事件的 charge", get(e, "charge"), nil)
		case "charge":
			freeCharge = true
			expectEqual(t, "免费期扣费", []any{get(e, "charge.cost"), get(e, "charge.amount")}, []any{"free", "0.00"})
		}
	}
	expectEqual(t, "优惠结束事件", found, true)
	expectEqual(t, "免费期的扣费事件", freeCharge, true)
	freeJobs := s.api("/api/reminder-jobs?subscription_id="+subID, callInit{})
	for _, j := range items(freeJobs.body, "items") {
		if get(j, "event_type") == "charge" && get(j, "status") == "pending" {
			t.Fatalf("免费期内不应有扣费提醒：%v", j)
		}
	}

	// 免费期过了：扣费事件带续费价格，提醒任务带同样的金额
	ver := get(detail.body, "subscription.version")
	patched := s.api("/api/records/subscriptions/"+subID, callInit{method: "PATCH", json: jscompat.Obj(
		"version", ver, "data", jscompat.Obj("promo_end_at", next.String()))})
	expectEqual(t, "patch", patched.status, 200)
	upcoming = s.api("/api/upcoming?days=120", callInit{})
	charged := false
	for _, e := range items(upcoming.body, "events") {
		if get(e, "subscription_id") == subID && get(e, "event_type") == "charge" {
			charged = true
			expectEqual(t, "扣费事件金额", []any{get(e, "charge.amount"), get(e, "charge.currency"), get(e, "charge.cost"), get(e, "charge.auto_record")},
				[]any{"37.00", "USD", "paid", true})
		}
	}
	expectEqual(t, "预计扣费事件", charged, true)
	jobs := s.api("/api/reminder-jobs?subscription_id="+subID, callInit{})
	expectEqual(t, "reminders", jobs.status, 200)
	chargeJobs := 0
	for _, j := range items(jobs.body, "items") {
		if get(j, "event_type") == "charge" {
			chargeJobs++
			expectEqual(t, "提醒金额", get(j, "charge.amount"), "37.00")
		}
	}
	if chargeJobs == 0 {
		t.Fatal("应有带金额的扣费提醒")
	}
}
