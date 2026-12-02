package parity

import (
	"path/filepath"
	"testing"
	"time"

	"github.com/Zker67/tessera/internal/core"
	"github.com/Zker67/tessera/internal/jscompat"
	"github.com/Zker67/tessera/internal/store"
)

// Go → Node 方向的种子数据：照搬 apps/server/scripts/seed-demo.ts 的演示数据（全部走 Go 版领域函数），
// 再补上演示数据没有覆盖的写操作：自定义周期、退款和调整、空值观测、幂等重放、改续费、改价、
// 归档与恢复、硬删除、设置、令牌、App 设备、提醒任务的发送/失败/确认。

type seedObs struct {
	Value float64
	Kind  string
	At    string
	Note  string
}

type seedBatch struct {
	Label                string
	Granted, Remaining   float64
	GrantedAt, ExpiresAt string
}

type seedEnt struct {
	Name, Unit, Kind   string
	Grant              float64 // 0 表示不填
	Refresh, RefreshAt string
	Rollover           string
	RolloverMonths     int
	Obs                []seedObs
	Batches            []seedBatch
}

type seedPayment struct{ Date, Amount, Currency, Confirmation string }

type seedLink struct{ Kind, Label, URL string }

type seedSub struct {
	Key, Service, Plan                                               string
	Account                                                          string // seedAccounts 的键，空表示没有账号
	Category                                                         string
	Tags                                                             []string
	Usage, AutoRenew, Source                                         string
	Amount, Currency                                                 string
	Cycle                                                            string
	StartAt, EndAt, NextChargeAt, CancelDeadline, ActivationDeadline string
	Credit                                                           string
	Parent                                                           string
	Legacy                                                           [3]string // 月费、币种、网址
	Ents                                                             []seedEnt
	Links                                                            []seedLink
	UseCases                                                         []string
	Payments                                                         []seedPayment
	HistoryAnchor                                                    string
	HistoryCount                                                     int
	Notes                                                            string
}

var seedAccounts = map[string][2]string{
	"work":   {"工作账号", "work@…"},
	"me":     {"个人账号", "me@…"},
	"family": {"家庭账号", "家庭共享"},
}

var seedCategories = []string{"AI 工具", "开发", "设计", "存储", "影音", "网络", "效率"}

var seedSubscriptions = []seedSub{
	{
		Key: "lumen", Service: "Lumen AI", Plan: "Pro", Account: "work", Category: "AI 工具",
		Tags: []string{"写作", "代码", "翻译"}, Usage: "active", AutoRenew: "on", Source: "self_purchase",
		Amount: "20.00", Currency: "USD", Cycle: "monthly", StartAt: "2025-03-05", NextChargeAt: "2026-11-05", Credit: "yes",
		Ents: []seedEnt{
			{Name: "高级模型消息", Unit: "条", Kind: "periodic", Grant: 2000, Refresh: "subscription_cycle", RefreshAt: "2026-11-05", Rollover: "none",
				Obs: []seedObs{{1820, "measured", "2026-10-20", ""}, {1460, "measured", "2026-11-01", "控制台用量页"}}},
			{Name: "图像生成", Unit: "张", Kind: "periodic", Grant: 100, Refresh: "subscription_cycle", RefreshAt: "2026-11-05", Rollover: "none",
				Obs: []seedObs{{38, "user_recorded", "2026-10-28", ""}}},
		},
		Links: []seedLink{
			{"feature", "打开 Lumen", "https://lumen.example/app"},
			{"manage", "账单", "https://lumen.example/billing"},
			{"cancel", "取消续费", "https://lumen.example/billing/cancel"},
		},
		UseCases: []string{"长文写作与改写", "代码审查", "中英翻译"}, HistoryAnchor: "2026-10-05", HistoryCount: 6,
	},
	{
		Key: "northwind", Service: "Northwind Dev Pass", Plan: "年度 Pass", Account: "me", Category: "开发",
		Tags: []string{"权益包"}, Usage: "active", AutoRenew: "off", Source: "bundle_pass",
		Amount: "199.00", Currency: "USD", Cycle: "yearly", StartAt: "2025-11-15", EndAt: "2026-11-15", Credit: "no",
		Links: []seedLink{
			{"feature", "Pass 权益页", "https://northwind.example/pass"},
			{"manage", "管理", "https://northwind.example/account"},
		},
		UseCases: []string{"一次领取多个开发工具"},
		Payments: []seedPayment{{"2025-11-15", "199.00", "USD", "user_confirmed"}},
	},
	{
		Key: "codewell", Service: "Codewell Copilot", Plan: "Pass 附带", Account: "me", Category: "开发",
		Tags: []string{"代码"}, Usage: "active", AutoRenew: "not_applicable", Source: "bundle_pass",
		Amount: "0", Currency: "USD", Cycle: "not_applicable", StartAt: "2025-11-15", EndAt: "2026-11-15", Credit: "unknown",
		Parent: "northwind",
		Links: []seedLink{
			{"feature", "打开", "https://codewell.example"},
			{"manage", "订阅设置", "https://codewell.example/settings/billing"},
		},
		UseCases: []string{"IDE 代码补全"},
	},
	{
		Key: "framely", Service: "Framely Design", Plan: "Pro", Account: "work", Category: "设计",
		Tags: []string{"UI", "原型"}, Usage: "active", AutoRenew: "on", Source: "self_purchase",
		Amount: "12.99", Currency: "USD", Cycle: "monthly", StartAt: "2025-01-28", NextChargeAt: "2026-11-28", Credit: "no",
		Ents: []seedEnt{
			{Name: "编辑席位", Unit: "席", Kind: "capacity", Grant: 1, Refresh: "not_applicable", Rollover: "none",
				Obs: []seedObs{{1, "user_recorded", "2026-09-01", ""}}},
		},
		Links: []seedLink{
			{"feature", "打开 Framely", "https://framely.example"},
			{"cancel", "取消", "https://framely.example/plan"},
		},
		UseCases: []string{"界面原型", "设计稿交付"}, HistoryAnchor: "2026-10-28", HistoryCount: 4,
	},
	{
		Key: "pixa", Service: "Pixa Studio", Plan: "Creator", Account: "me", Category: "AI 工具",
		Tags: []string{"图像", "视频"}, Usage: "active", AutoRenew: "on", Source: "self_purchase",
		Amount: "30.00", Currency: "USD", Cycle: "monthly", StartAt: "2026-05-09", NextChargeAt: "2026-12-09", Credit: "yes",
		Ents: []seedEnt{
			{Name: "生成积分", Unit: "积分", Kind: "periodic", Grant: 3000, Refresh: "subscription_cycle", RefreshAt: "2026-12-09",
				Rollover: "supported", RolloverMonths: 2,
				Obs: []seedObs{{4200, "measured", "2026-11-02", ""}},
				Batches: []seedBatch{
					{"上期滚存", 3000, 1200, "2026-09-09", "2026-11-09"},
					{"本期发放", 3000, 3000, "2026-11-09", "2027-01-09"},
				}},
		},
		Links: []seedLink{
			{"feature", "打开 Pixa", "https://pixa.example"},
			{"manage", "账单", "https://pixa.example/billing"},
			{"cancel", "取消", "https://pixa.example/billing"},
		},
		UseCases: []string{"封面图", "短视频素材"}, HistoryAnchor: "2026-10-09", HistoryCount: 6,
	},
	{
		Key: "cloudnest", Service: "Cloudnest", Plan: "2TB", Account: "family", Category: "存储",
		Tags: []string{"备份", "相册"}, Usage: "active", AutoRenew: "on", Source: "self_purchase",
		Amount: "68.00", Currency: "CNY", Cycle: "monthly", StartAt: "2023-02-12", NextChargeAt: "2026-11-12", Credit: "no",
		Ents: []seedEnt{
			{Name: "存储空间", Unit: "GB", Kind: "capacity", Grant: 2048, Refresh: "not_applicable", Rollover: "none",
				Obs: []seedObs{{1260, "measured", "2026-10-30", "已用 788 GB"}}},
		},
		Links: []seedLink{
			{"feature", "打开网盘", "https://cloudnest.example"},
			{"manage", "套餐", "https://cloudnest.example/plan"},
		},
		UseCases: []string{"手机相册备份", "家庭共享"}, HistoryAnchor: "2026-10-12", HistoryCount: 6,
	},
	{
		Key: "vexa", Service: "Vexa Music", Plan: "家庭版", Account: "family", Category: "影音",
		Tags: []string{"音乐"}, Usage: "active", AutoRenew: "on", Source: "self_purchase",
		Amount: "15.00", Currency: "CNY", Cycle: "monthly", StartAt: "2022-08-18", NextChargeAt: "2026-11-18", Credit: "no",
		Ents: []seedEnt{
			{Name: "家庭成员", Unit: "人", Kind: "capacity", Grant: 6, Refresh: "not_applicable", Rollover: "none",
				Obs: []seedObs{{2, "user_recorded", "2026-06-01", "已用 4 人"}}},
		},
		Links:    []seedLink{{"feature", "打开", "https://vexa.example"}},
		UseCases: []string{"通勤听歌"}, HistoryAnchor: "2026-10-18", HistoryCount: 3,
	},
	{
		Key: "inkpad", Service: "Inkpad Notes", Plan: "年度会员", Account: "me", Category: "效率",
		Tags: []string{"笔记"}, Usage: "active", AutoRenew: "on", Source: "self_purchase",
		Amount: "123.00", Currency: "CNY", Cycle: "yearly", StartAt: "2024-12-01", NextChargeAt: "2026-12-01", Credit: "no",
		Ents: []seedEnt{{Name: "AI 摘要", Unit: "次", Kind: "unknown", Refresh: "unknown", Rollover: "unknown"}},
		Links: []seedLink{
			{"feature", "打开", "https://inkpad.example"},
			{"manage", "会员", "https://inkpad.example/vip"},
		},
		UseCases: []string{"读书笔记", "会议记录"},
		Payments: []seedPayment{{"2025-12-01", "123.00", "CNY", "user_confirmed"}},
	},
	{
		Key: "quill", Service: "Quill Writer", Plan: "Pro 试用", Account: "me", Category: "AI 工具",
		Tags: []string{"写作"}, Usage: "trial", AutoRenew: "on", Source: "trial",
		Amount: "12.00", Currency: "USD", Cycle: "monthly", StartAt: "2026-10-24", EndAt: "2026-11-07",
		NextChargeAt: "2026-11-07", CancelDeadline: "2026-11-07", Credit: "no",
		Ents: []seedEnt{{Name: "AI 改写", Kind: "unlimited", Refresh: "not_applicable", Rollover: "none"}},
		Links: []seedLink{
			{"feature", "打开", "https://quill.example"},
			{"cancel", "取消试用", "https://quill.example/account"},
		},
		UseCases: []string{"润色公众号文章"},
	},
	{
		Key: "orbit", Service: "Orbit VPN", Plan: "两年码", Category: "网络",
		Tags: []string{"网络"}, Usage: "pending_activation", AutoRenew: "not_applicable", Source: "gift",
		Cycle: "one_time", ActivationDeadline: "2026-11-20", Credit: "no",
		Links:    []seedLink{{"feature", "兑换页", "https://orbit.example/redeem"}},
		UseCases: []string{"出差网络"}, Notes: "朋友赠送的兑换码，激活后两年有效",
	},
	{
		Key: "tally", Service: "Tally Sheets", Plan: "Team", Account: "work", Category: "效率",
		Tags: []string{"表格"}, Usage: "active", AutoRenew: "unknown", Source: "unknown",
		Cycle: "unknown", StartAt: "2024-04-01", EndAt: "2026-10-01", Credit: "no",
		Legacy:   [3]string{"8.00", "USD", "https://tally.example/team"},
		UseCases: []string{"团队排期表"},
	},
	{
		Key: "echo", Service: "Echo Transcribe", Plan: "Basic", Account: "me", Category: "AI 工具",
		Tags: []string{"语音"}, Usage: "active", AutoRenew: "on", Source: "self_purchase",
		Currency: "USD", Cycle: "monthly", StartAt: "2026-02-14", Credit: "yes",
		Ents: []seedEnt{
			{Name: "转写时长", Unit: "分钟", Kind: "periodic", Grant: 300, Refresh: "calendar_month", RefreshAt: "2026-12-01", Rollover: "none",
				Obs: []seedObs{{95, "estimated", "2026-09-10", ""}}},
		},
		Links:    []seedLink{{"feature", "打开", "https://echo.example"}},
		UseCases: []string{"会议录音转文字"},
	},
	{
		Key: "reel", Service: "Reelbox", Plan: "标准版", Account: "family", Category: "影音",
		Tags: []string{"视频"}, Usage: "expired", AutoRenew: "off", Source: "self_purchase",
		Amount: "25.00", Currency: "CNY", Cycle: "monthly", StartAt: "2025-06-01", EndAt: "2026-09-30", Credit: "no",
		Links:    []seedLink{{"feature", "打开", "https://reelbox.example"}},
		UseCases: []string{"周末看剧"}, HistoryAnchor: "2026-08-30", HistoryCount: 3,
	},
}

type seeder struct {
	t     *testing.T
	ctx   *core.Ctx
	today core.PlainDate
	shift int
}

// opt 把空字符串当作未提供（对应 Node 版传 undefined）。
func opt(s string) any {
	if s == "" {
		return jscompat.Undefined
	}
	return s
}

func (s *seeder) day(proto string) any {
	if proto == "" {
		return jscompat.Undefined
	}
	return s.plain(proto).AddDays(s.shift).String()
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

func (s *seeder) paymentsOf(sub seedSub) []seedPayment {
	list := append([]seedPayment(nil), sub.Payments...)
	if sub.HistoryCount > 0 && sub.Amount != "" && sub.Currency != "" {
		for i := 0; i < sub.HistoryCount; i++ {
			date := core.AddCalendarMonths(s.plain(sub.HistoryAnchor), -i, "same_day").String()
			if sub.StartAt != "" && date < sub.StartAt {
				break
			}
			confirmation := "trusted_record"
			if i < 2 {
				confirmation = "user_confirmed"
			}
			list = append(list, seedPayment{date, sub.Amount, sub.Currency, confirmation})
		}
	}
	return list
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
	s.today = s.plain("2026-12-02")
	s.shift = daysBetween(s.plain("2026-11-02"), s.today)
	c := s.ctx

	_, err = core.UpdateSettings(c, jscompat.Obj("time_zone", "Asia/Shanghai", "display_currency", "CNY"))
	s.check(err)
	s.check(core.EnsureDefaultReminderRules(c))

	categories := map[string]string{}
	for _, name := range seedCategories {
		categories[name] = s.create("categories", jscompat.Obj("name", name))
	}
	subs := map[string]string{}
	services := map[string]string{}
	accounts := map[string]string{}
	today := s.today.String()

	for _, sub := range seedSubscriptions {
		var website any = jscompat.Undefined
		for _, l := range sub.Links {
			if l.Kind == "feature" {
				website = l.URL
				break
			}
		}
		tags := make([]any, len(sub.Tags))
		for i, tag := range sub.Tags {
			tags[i] = tag
		}
		serviceID := s.create("services", jscompat.Obj("name", sub.Service, "category_id", categories[sub.Category],
			"website_url", website, "tags", tags))
		services[sub.Key] = serviceID
		accountID := any(jscompat.Undefined)
		if sub.Account != "" {
			a := seedAccounts[sub.Account]
			id := s.create("accounts", jscompat.Obj("service_id", serviceID, "alias", a[0], "identifier_hint", a[1]))
			accounts[sub.Key] = id
			accountID = id
		}
		validity := any(jscompat.Undefined)
		if sub.EndAt != "" {
			validity = "finite"
		} else if sub.Cycle == "one_time" {
			validity = "unknown"
		}
		parent, dependency := any(jscompat.Undefined), any(jscompat.Undefined)
		if sub.Parent != "" {
			parent, dependency = subs[sub.Parent], "depends_on_parent"
		}
		subID := s.create("subscriptions", jscompat.Obj(
			"service_id", serviceID,
			"account_id", accountID,
			"plan_name", sub.Plan,
			"usage_status", sub.Usage,
			"auto_renew", sub.AutoRenew,
			"source_type", sub.Source,
			"credit_based", sub.Credit,
			"parent_subscription_id", parent,
			"parent_dependency", dependency,
			"start_at", s.day(sub.StartAt),
			"end_at", s.day(sub.EndAt),
			"validity_kind", validity,
			"next_charge_at", s.day(sub.NextChargeAt),
			"cancel_deadline", s.day(sub.CancelDeadline),
			"activation_deadline", s.day(sub.ActivationDeadline),
			"billing_cycle", sub.Cycle,
			"current_price_amount", opt(sub.Amount),
			"current_price_currency", opt(sub.Currency),
			"legacy_monthly_fee", opt(sub.Legacy[0]),
			"legacy_currency", opt(sub.Legacy[1]),
			"legacy_url", opt(sub.Legacy[2]),
			"notes", opt(sub.Notes),
		))
		subs[sub.Key] = subID

		for _, e := range sub.Ents {
			grant, termKind, months := any(jscompat.Undefined), any(jscompat.Undefined), any(jscompat.Undefined)
			if e.Grant != 0 {
				grant = e.Grant
			}
			if e.RolloverMonths != 0 {
				termKind, months = "fixed_duration", e.RolloverMonths
			}
			entID := s.create("entitlements", jscompat.Obj(
				"subscription_id", subID, "name", e.Name, "unit", opt(e.Unit), "kind", e.Kind,
				"grant_amount", grant, "refresh_method", e.Refresh, "next_refresh_at", s.day(e.RefreshAt),
				"rollover", e.Rollover, "rollover_term_kind", termKind, "rollover_months", months,
			))
			for _, o := range e.Obs {
				_, err := core.RecordBalance(c, jscompat.Obj("entitlement_id", entID, "value", o.Value,
					"value_kind", o.Kind, "observed_at", s.day(o.At), "source_note", opt(o.Note)))
				s.check(err)
			}
			for _, b := range e.Batches {
				s.create("credit_batches", jscompat.Obj("entitlement_id", entID, "label", b.Label,
					"granted_amount", b.Granted, "remaining_amount", b.Remaining,
					"granted_at", s.day(b.GrantedAt), "expires_at", s.day(b.ExpiresAt), "observed_at", today))
			}
		}

		for _, p := range s.paymentsOf(sub) {
			paidAt := s.day(p.Date).(string)
			if paidAt > today {
				continue
			}
			months := 1
			if sub.Cycle == "yearly" {
				months = 12
			}
			end := core.AddCalendarMonths(s.plain(paidAt), months, "same_day").AddDays(-1).String()
			s.create("payments", jscompat.Obj("subscription_id", subID, "kind", "payment", "amount", p.Amount,
				"currency", p.Currency, "paid_at", paidAt, "coverage_start", paidAt, "coverage_end", end,
				"confirmation", p.Confirmation))
		}
		for _, l := range sub.Links {
			s.create("links", jscompat.Obj("service_id", serviceID, "kind", l.Kind, "label", l.Label, "url", l.URL))
		}
		for _, title := range sub.UseCases {
			s.create("use_cases", jscompat.Obj("service_id", serviceID, "title", title))
		}
	}

	s.create("reminder_rules", jscompat.Obj("event_type", "charge", "lead_days", 7, "channel", "in_app"))
	s.create("exchange_rates", jscompat.Obj("base_currency", "USD", "quote_currency", "CNY", "rate", "7.11",
		"as_of", s.today.AddDays(-1).String(), "source", "演示数据（虚构）"))

	seedExtras(s, categories, subs, services, accounts)
	return file
}

func daysBetween(from, to core.PlainDate) int {
	n := 0
	for d := from; d.Compare(to) < 0; d = d.AddDays(1) {
		n++
	}
	return n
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
