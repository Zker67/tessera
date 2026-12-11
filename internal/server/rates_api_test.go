package server

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strconv"
	"sync/atomic"
	"testing"
	"time"

	"github.com/Zker67/tessera/internal/core"
	"github.com/Zker67/tessera/internal/jscompat"
)

// 自动汇率走真实 HTTP：本地起一个 open.er-api.com 格式的汇率服务（虚构数据），
// 覆盖成功、上游失败、脏数据、HTTP 错误四种情况，失败不覆盖已有汇率；列表换算价随之变化。
func TestRatesAPI(t *testing.T) {
	var mode atomic.Value
	mode.Store("ok")
	updated := time.Date(2027, 2, 9, 0, 2, 31, 0, time.UTC).Unix()
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch mode.Load().(string) {
		case "ok":
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"result":"success","base_code":"USD","time_last_update_unix":` + strconv.FormatInt(updated, 10) +
				`,"rates":{"USD":1,"CNY":7.2513,"JPY":155.01,"EUR":0.9212,"XAU":0.0004}}`))
		case "error":
			_, _ = w.Write([]byte(`{"result":"error","error-type":"unsupported-code"}`))
		case "garbage":
			_, _ = w.Write([]byte(`<html>not json</html>`))
		case "500":
			w.WriteHeader(500)
		}
	}))
	defer upstream.Close()

	s := startServer(t, map[string]string{"TESSERA_RATES_URL": upstream.URL, "TESSERA_RATES_AUTO_SYNC": "false"})

	status := s.api("/api/exchange-rates/status", callInit{})
	expectEqual(t, "status", status.status, 200)
	expectEqual(t, "auto_sync", get(status.body, "auto_sync"), false)
	expectEqual(t, "display_currency 默认 CNY", get(status.body, "display_currency"), "CNY")
	expectEqual(t, "还没拉过", get(status.body, "as_of"), nil)

	// 一个 USD 订阅：还没有汇率时换算价缺失
	svc := s.api("/api/records/services", callInit{method: "POST", json: jscompat.Obj("name", "示例服务")})
	sub := s.api("/api/records/subscriptions", callInit{method: "POST", json: jscompat.Obj(
		"service_id", get(svc.body, "id"), "billing_cycle", "monthly",
		"current_price_amount", "20", "current_price_currency", "USD")})
	subID := get(sub.body, "id").(string)
	list := s.api("/api/subscriptions", callInit{})
	first := items(list.body, "items")[0]
	expectEqual(t, "缺汇率", get(first, "converted_price.price.missing"), true)

	// 1. 成功：写入支持的币种，汇率日期取上游的更新时间
	ok := s.api("/api/exchange-rates/refresh", callInit{method: "POST"})
	expectEqual(t, "refresh", ok.status, 200)
	expectEqual(t, "updated", get(ok.body, "result.updated"), float64(3))
	expectEqual(t, "as_of", get(ok.body, "result.as_of"), "2027-02-09")
	expectEqual(t, "status.as_of", get(ok.body, "status.as_of"), "2027-02-09")
	expectEqual(t, "currency_count", get(ok.body, "status.currency_count"), float64(3))
	list = s.api("/api/subscriptions", callInit{})
	first = items(list.body, "items")[0]
	expectEqual(t, "换算价", get(first, "converted_price.price.amount"), "145.03")
	expectEqual(t, "汇率日期", get(first, "converted_price.price.as_of"), "2027-02-09")
	detail := s.api("/api/subscriptions/"+subID, callInit{})
	expectEqual(t, "详情也有换算价", get(detail.body, "subscription.converted_price.currency"), "CNY")

	// 切换展示币种到 JPY：经 USD 交叉后取整
	s.api("/api/settings", callInit{method: "PATCH", json: jscompat.Obj("display_currency", "JPY")})
	list = s.api("/api/subscriptions", callInit{})
	expectEqual(t, "JPY", get(items(list.body, "items")[0], "converted_price.price.amount"), "3100")

	// 2–4. 失败：返回 502 并记录原因，已有汇率不变
	for _, m := range []string{"error", "garbage", "500"} {
		mode.Store(m)
		bad := s.api("/api/exchange-rates/refresh", callInit{method: "POST"})
		expectEqual(t, m+" status", bad.status, 502)
		expectEqual(t, m+" code", get(bad.body, "error.code"), "rates_fetch_failed")
		st := s.api("/api/exchange-rates/status", callInit{})
		if get(st.body, "last_error") == nil {
			t.Fatalf("%s：应记录失败原因", m)
		}
		expectEqual(t, m+" 汇率保留", get(st.body, "currency_count"), float64(3))
	}
	list = s.api("/api/subscriptions", callInit{})
	expectEqual(t, "失败后仍可换算", get(items(list.body, "items")[0], "converted_price.price.amount"), "3100")

	// 花费摘要带统一总览
	spending := s.api("/api/spending", callInit{})
	expectEqual(t, "overview", get(spending.body, "overview.display_currency"), "JPY")

	// 自动拉取：开启时调度器启动后按间隔拉取
	mode.Store("ok")
	s2 := startServer(t, map[string]string{"TESSERA_RATES_URL": upstream.URL})
	sc := s2.srv.StartScheduler(func(context.Context, *core.DeliveryChannel, core.ReminderMessage) error { return nil })
	deadline := time.Now().Add(10 * time.Second)
	for {
		st := s2.api("/api/exchange-rates/status", callInit{})
		if get(st.body, "as_of") == "2027-02-09" {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("调度器启动后没有自动拉取汇率")
		}
		time.Sleep(50 * time.Millisecond)
	}
	sc.Stop()
}

// 期次预览：只读，不需要已保存的订阅。
func TestCyclePreviewAPI(t *testing.T) {
	s := startServer(t, nil)
	res := s.api("/api/cycle-preview", callInit{method: "POST", json: jscompat.Obj(
		"billing_cycle", "monthly", "cycle_anchor", "same_day", "base_date", "2027-02-28", "start_at", "2027-01-31")})
	expectEqual(t, "status", res.status, 200)
	expectEqual(t, "dates", get(res.body, "dates"), []any{"2027-03-31", "2027-04-30", "2027-05-31"})
	res = s.api("/api/cycle-preview", callInit{method: "POST", json: jscompat.Obj(
		"billing_cycle", "custom", "billing_cycle_months", 3, "base_date", "2027-01-15", "count", 2)})
	expectEqual(t, "custom", get(res.body, "dates"), []any{"2027-04-15", "2027-07-15"})
	res = s.api("/api/cycle-preview", callInit{method: "POST", json: jscompat.Obj(
		"billing_cycle", "one_time", "base_date", "2027-01-15")})
	expectEqual(t, "one_time", get(res.body, "supported"), false)
	res = s.api("/api/cycle-preview", callInit{method: "POST", json: jscompat.Obj("billing_cycle", "weekly", "base_date", "x")})
	expectEqual(t, "invalid", res.status, 400)
}

// 预设目录与服务视觉字段：预设可读；服务能保存预设标识、图标和品牌色，并出现在订阅视图里。
func TestPresetsAPI(t *testing.T) {
	s := startServer(t, nil)
	res := s.api("/api/presets", callInit{})
	expectEqual(t, "status", res.status, 200)
	presets := items(res.body, "presets")
	if len(presets) < 264 {
		t.Fatalf("预设只有 %d 条", len(presets))
	}
	if len(items(res.body, "categories")) == 0 {
		t.Fatal("缺少分类")
	}

	svc := s.api("/api/records/services", callInit{method: "POST", json: jscompat.Obj(
		"name", "示例视频", "preset_key", "g_rent", "icon_key", "netflix", "brand_color", "#E50914")})
	expectEqual(t, "create", svc.status, 201)
	expectEqual(t, "brand_color", get(svc.body, "record.brand_color"), "#E50914")
	bad := s.api("/api/records/services", callInit{method: "POST", json: jscompat.Obj("name", "x", "brand_color", "red")})
	expectEqual(t, "bad color", bad.status, 400)
	bad = s.api("/api/records/services", callInit{method: "POST", json: jscompat.Obj("name", "x", "icon_key", "../etc")})
	expectEqual(t, "bad icon", bad.status, 400)

	s.api("/api/records/subscriptions", callInit{method: "POST", json: jscompat.Obj("service_id", get(svc.body, "id"))})
	list := s.api("/api/subscriptions", callInit{})
	first := items(list.body, "items")[0]
	expectEqual(t, "icon_key", get(first, "service.icon_key"), "netflix")
	expectEqual(t, "preset_key", get(first, "service.preset_key"), "g_rent")
}

// 24 个月统计与账单日历走真实 HTTP。
func TestAnalyticsCalendarAPI(t *testing.T) {
	s := startServer(t, nil)
	res := s.api("/api/spending/analytics", callInit{})
	expectEqual(t, "status", res.status, 200)
	expectEqual(t, "24 个月", len(items(res.body, "months")), 24)
	expectEqual(t, "默认 CNY", get(res.body, "display_currency"), "CNY")
	res = s.api("/api/spending/analytics?months_back=3&months_forward=3&display_currency=none", callInit{})
	expectEqual(t, "6 个月", len(items(res.body, "months")), 6)
	expectEqual(t, "不换算", get(res.body, "display_currency"), nil)
	res = s.api("/api/spending/analytics?months_back=30", callInit{})
	expectEqual(t, "超范围", res.status, 400)

	res = s.api("/api/calendar?month=2027-02&events=all", callInit{})
	expectEqual(t, "calendar", res.status, 200)
	expectEqual(t, "from", get(res.body, "from"), "2027-02-01")
	expectEqual(t, "to", get(res.body, "to"), "2027-02-28")
	res = s.api("/api/calendar?month=abc", callInit{})
	expectEqual(t, "bad month", res.status, 400)
}
