package parity

import (
	"path/filepath"
	"testing"
	"time"

	"github.com/Zker67/tessera/internal/core"
	"github.com/Zker67/tessera/internal/demo"
	"github.com/Zker67/tessera/internal/jscompat"
	"github.com/Zker67/tessera/internal/store"
)

// Go → Node 方向的种子数据：先写入 internal/demo 的演示数据（与 seed-demo.ts 相同，全部走 Go 版领域函数），
// 再补上演示数据没有覆盖的写操作：自定义周期、退款和调整、空值观测、幂等重放、改续费、改价、
// 归档与恢复、硬删除、设置、令牌、App 设备、提醒任务的发送/失败/确认。

type seeder struct {
	t   *testing.T
	ctx *core.Ctx
}

func (s *seeder) plain(v string) core.PlainDate {
	s.t.Helper()
	d, err := core.ParsePlainDate(v)
	if err != nil {
		s.t.Fatal(err)
	}
	return d
}

func (s *seeder) create(typ string, data *jscompat.Object) string {
	s.t.Helper()
	res, err := core.CreateRecord(s.ctx, typ, data, core.CreateOptions{})
	if err != nil {
		s.t.Fatalf("新建 %s 失败: %v", typ, err)
	}
	return res.ID
}

func (s *seeder) version(typ, id string) any {
	s.t.Helper()
	rec, err := core.GetRecord(s.ctx, typ, id)
	if err != nil {
		s.t.Fatal(err)
	}
	return jscompat.Normalize(rec.Value("version"))
}

func (s *seeder) check(err error) {
	s.t.Helper()
	if err != nil {
		s.t.Fatal(err)
	}
}

func seedGoDatabase(t *testing.T) string {
	t.Helper()
	file := filepath.Join(t.TempDir(), "go-seed.db")
	db, err := store.Open(file)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	// 时钟每读一次前进一秒：记录的 created_at / updated_at 各不相同，与 Node 快照里大量同毫秒的时间互补
	clock := time.Date(2026, 12, 2, 1, 0, 0, 0, time.UTC)
	tick := func() time.Time {
		clock = clock.Add(time.Second)
		return clock
	}
	actor := core.Actor{Channel: core.ChannelSystem, ID: "seed-go", Label: "对照数据"}
	s := &seeder{t: t, ctx: core.NewCtx(db, actor, core.WithClock(tick))}
	res, err := demo.Seed(s.ctx, s.plain("2026-12-02"))
	s.check(err)
	seedExtras(s, res.Categories, res.Subs, res.Services, res.Accounts)
	return file
}

// seedExtras 补上演示数据没有覆盖的写操作。
func seedExtras(s *seeder, categories, subs, services, accounts map[string]string) {
	c := s.ctx

	// 自定义周期（季付、月末对齐）、欧元价格和汇率；付款、退款、负数调整
	atlasSvc := s.create("services", jscompat.Obj("name", "Atlas Maps", "category_id", categories["效率"],
		"tags", []any{"地图", "效率"}))
	atlas := s.create("subscriptions", jscompat.Obj("service_id", atlasSvc, "plan_name", "季付",
		"usage_status", "active", "auto_renew", "on", "source_type", "self_purchase", "credit_based", "no",
		"billing_cycle", "custom", "billing_cycle_months", 3, "cycle_anchor", "month_end",
		"start_at", "2026-08-31", "next_charge_at", "2027-02-28",
		"current_price_amount", "45", "current_price_currency", "EUR"))
	pay := s.create("payments", jscompat.Obj("subscription_id", atlas, "kind", "payment", "amount", "45.00",
		"currency", "EUR", "paid_at", "2026-11-30T23:30:00+08:00", "coverage_start", "2026-11-30",
		"coverage_end", "2027-02-27", "confirmation", "user_confirmed"))
	s.create("payments", jscompat.Obj("subscription_id", atlas, "kind", "refund", "amount", "5.5",
		"currency", "EUR", "paid_at", "2026-12-01", "refund_of_payment_id", pay, "confirmation", "trusted_record"))
	s.create("payments", jscompat.Obj("subscription_id", atlas, "kind", "adjustment", "amount", "-1.25",
		"currency", "EUR", "paid_at", "2026-12-01", "confirmation", "pending"))
	s.create("exchange_rates", jscompat.Obj("base_currency", "EUR", "quote_currency", "CNY", "rate", "7.7",
		"as_of", "2026-11-28", "source", "对照数据（虚构）"))
	s.create("links", jscompat.Obj("service_id", atlasSvc, "subscription_id", atlas, "kind", "manage",
		"label", "季付账单", "url", "https://atlas.example/billing"))

	// 待领取的礼包（claim_deadline）、消耗型权益和即将过期的额度批次
	gammaSvc := s.create("services", jscompat.Obj("name", "Gamma Bundle", "category_id", categories["开发"],
		"tags", []any{"权益包", "代码"}))
	gamma := s.create("subscriptions", jscompat.Obj("service_id", gammaSvc, "plan_name", "季度礼包",
		"usage_status", "pending_claim", "auto_renew", "not_applicable", "source_type", "gift",
		"source_name", "社区活动", "credit_based", "yes", "billing_cycle", "one_time",
		"claim_deadline", "2026-12-20", "validity_kind", "perpetual"))
	ent := s.create("entitlements", jscompat.Obj("subscription_id", gamma, "name", "加时包", "unit", "分钟",
		"kind", "consumable", "refresh_method", "manual", "rollover", "unknown"))
	s.create("credit_batches", jscompat.Obj("entitlement_id", ent, "label", "活动赠送", "granted_amount", 600,
		"remaining_amount", 600, "granted_at", "2026-11-25", "expires_at", "2026-12-12T23:59:59+08:00",
		"observed_at", "2026-12-02"))

	// 余额：带时刻的观测、幂等重放、未知值和未知时间
	balance := jscompat.Obj("entitlement_id", ent, "value", 420, "value_kind", "measured",
		"observed_at", "2026-11-30T08:15:00Z", "source_note", "控制台", "request_id", "seed-balance-1")
	_, err := core.RecordBalance(c, balance)
	s.check(err)
	replay, err := core.RecordBalance(c, balance)
	s.check(err)
	if replay.Replayed == nil || !*replay.Replayed {
		s.t.Fatalf("同一个 request_id 第二次提交应当是重放")
	}
	_, err = core.RecordBalance(c, jscompat.Obj("entitlement_id", ent, "value", nil, "observed_at", nil,
		"source_note", nil))
	s.check(err)

	// 改续费状态（只改本系统记录）、改价、归档与恢复、硬删除
	_, err = core.SetRenewalStatus(c, subs["quill"], jscompat.Obj("auto_renew", "off", "note", "试用到期前关闭",
		"version", s.version("subscriptions", subs["quill"])))
	s.check(err)
	_, err = core.UpdateRecord(c, "subscriptions", subs["lumen"], jscompat.Obj("current_price_amount", "25",
		"notes", "下个周期起涨价"), core.UpdateOptions{Version: s.version("subscriptions", subs["lumen"])})
	s.check(err)
	_, err = core.DeleteRecord(c, "subscriptions", subs["reel"],
		core.DeleteOptions{Version: s.version("subscriptions", subs["reel"])})
	s.check(err)
	_, err = core.DeleteRecord(c, "services", services["tally"],
		core.DeleteOptions{Version: s.version("services", services["tally"])})
	s.check(err)
	_, err = core.DeleteRecord(c, "accounts", accounts["vexa"],
		core.DeleteOptions{Version: s.version("accounts", accounts["vexa"])})
	s.check(err)
	_, err = core.DeleteRecord(c, "accounts", accounts["vexa"],
		core.DeleteOptions{Version: s.version("accounts", accounts["vexa"]), Mode: "restore"})
	s.check(err)
	tmpSvc := s.create("services", jscompat.Obj("name", "Temp Trial"))
	tmpSub := s.create("subscriptions", jscompat.Obj("service_id", tmpSvc, "plan_name", "录错的订阅"))
	s.create("entitlements", jscompat.Obj("subscription_id", tmpSub, "name", "录错的权益"))
	_, err = core.DeleteRecord(c, "subscriptions", tmpSub,
		core.DeleteOptions{Version: s.version("subscriptions", tmpSub), Mode: "delete"})
	s.check(err)

	// 设置、令牌和 App 设备（审计日志里会出现）
	_, err = core.UpdateSettings(c, jscompat.Obj("balance_stale_days", 45))
	s.check(err)
	token, err := core.CreateAccessToken(c, jscompat.Obj("name", "对照令牌", "scope", "read"))
	s.check(err)
	_, err = core.RevokeAccessToken(c, token.ID)
	s.check(err)
	_, err = core.CreateAppDevice(c, jscompat.Obj("device_name", "测试手机", "platform", "android"))
	s.check(err)

	// 提醒任务：一条发送成功并确认，一条发送失败
	due, err := core.DueReminderJobs(c)
	s.check(err)
	if len(due) < 2 {
		s.t.Fatalf("种子数据里应至少有两条到期的提醒任务，实际 %d", len(due))
	}
	s.check(core.MarkJobSent(c, due[0].ID))
	_, err = core.AcknowledgeReminderJob(c, due[0].ID)
	s.check(err)
	s.check(core.MarkJobFailed(c, due[1].ID, "ntfy 不可达"))
}
