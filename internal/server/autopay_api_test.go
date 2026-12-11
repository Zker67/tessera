package server

import (
	"context"
	"testing"
	"time"

	"github.com/Zker67/tessera/internal/core"
	"github.com/Zker67/tessera/internal/jscompat"
)

// 自动记账走真实 HTTP：新建订阅即补历史、详情带 auto_charge、删除后不补回、按当前价格重算、调度器推进扣费日。
func TestAutoPaymentsAPI(t *testing.T) {
	s := startServer(t, nil)
	loc, err := core.LoadZone("Asia/Shanghai")
	if err != nil {
		t.Fatal(err)
	}
	today := core.PlainDateOf(time.Now().In(loc))
	start := core.AddCalendarMonths(today, -2, "same_day")

	svc := s.api("/api/records/services", callInit{method: "POST", json: jscompat.Obj("name", "自动记账服务")})
	sub := s.api("/api/records/subscriptions", callInit{method: "POST", json: jscompat.Obj(
		"service_id", get(svc.body, "id"), "usage_status", "active", "renewal_mode", "auto",
		"billing_cycle", "monthly", "cycle_anchor", "same_day", "start_at", start.String(),
		"next_charge_at", today.AddDays(1).String(), "current_price_amount", "20", "current_price_currency", "USD")})
	expectEqual(t, "create", sub.status, 201)
	subID := get(sub.body, "id").(string)

	detail := s.api("/api/subscriptions/"+subID, callInit{})
	expectEqual(t, "auto_charge", get(detail.body, "subscription.auto_charge"), true)
	payments := items(detail.body, "payments")
	expectEqual(t, "补了三期", len(payments), 3)
	for _, p := range payments {
		expectEqual(t, "confirmation", get(p, "confirmation"), "auto")
	}
	// 付款按日期倒序：最后一条是开始日期那一期
	expectEqual(t, "第一期", get(payments[2], "paid_at"), start.String())

	// 手动新建 auto 被拒绝
	bad := s.api("/api/records/payments", callInit{method: "POST", json: jscompat.Obj(
		"subscription_id", subID, "amount", "1", "currency", "USD", "confirmation", "auto")})
	expectEqual(t, "manual auto", bad.status, 400)

	// 删掉最早的一期：不再补回
	oldest := payments[2]
	del := s.api("/api/records/payments/"+get(oldest, "id").(string)+"?version=1&mode=delete", callInit{method: "DELETE"})
	expectEqual(t, "delete", del.status, 200)
	if _, err := s.srv.RunSchedulerTick(context.Background(), s.srv.SendToChannel); err != nil {
		t.Fatal(err)
	}
	detail = s.api("/api/subscriptions/"+subID, callInit{})
	expectEqual(t, "删除后", len(items(detail.body, "payments")), 2)

	// 改价格不动已有记录；重算后按新价格
	version := get(detail.body, "subscription.version")
	upd := s.api("/api/records/subscriptions/"+subID, callInit{method: "PATCH", json: jscompat.Obj(
		"version", version, "data", jscompat.Obj("current_price_amount", "25"))})
	expectEqual(t, "patch", upd.status, 200)
	detail = s.api("/api/subscriptions/"+subID, callInit{})
	expectEqual(t, "改价后", get(detail.body, "payments.0.amount"), "20.00")
	rp := s.api("/api/subscriptions/"+subID+"/auto-payments/reprice", callInit{method: "POST"})
	expectEqual(t, "reprice", []any{rp.status, get(rp.body, "updated")}, []any{200, 2})
	detail = s.api("/api/subscriptions/"+subID, callInit{})
	expectEqual(t, "重算后", get(detail.body, "payments.0.amount"), "25.00")

	// 花费摘要的实付包含自动记账
	sp := s.api("/api/spending", callInit{})
	expectEqual(t, "spending", get(sp.body, "actual.totals"), []any{jscompat.Obj("currency", "USD", "amount", "50.00")})
}
