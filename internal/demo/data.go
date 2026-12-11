package demo

// 演示数据：节选自 .ui/prototypes/data.js，与 Node 版 seed-demo.ts 的 SUBSCRIPTIONS 逐项相同（提交 bf6b048），
// 字段换成数据库枚举。日期是原型里的日期（原型的"今天"是 2026-11-02），写入时按今天平移。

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
	Usage, RenewalMode, Source                                       string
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
		Tags: []string{"写作", "代码", "翻译"}, Usage: "active", RenewalMode: "auto", Source: "self_purchase",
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
		Tags: []string{"权益包"}, Usage: "active", RenewalMode: "none", Source: "bundle_pass",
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
		Tags: []string{"代码"}, Usage: "active", RenewalMode: "not_applicable", Source: "bundle_pass",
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
		Tags: []string{"UI", "原型"}, Usage: "active", RenewalMode: "auto", Source: "self_purchase",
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
		Tags: []string{"图像", "视频"}, Usage: "active", RenewalMode: "auto", Source: "self_purchase",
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
		Tags: []string{"备份", "相册"}, Usage: "active", RenewalMode: "auto", Source: "self_purchase",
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
		Tags: []string{"音乐"}, Usage: "active", RenewalMode: "auto", Source: "self_purchase",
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
		Tags: []string{"笔记"}, Usage: "active", RenewalMode: "manual", Source: "self_purchase",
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
		Tags: []string{"写作"}, Usage: "trial", RenewalMode: "auto", Source: "trial",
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
		Tags: []string{"网络"}, Usage: "pending_activation", RenewalMode: "not_applicable", Source: "gift",
		Cycle: "one_time", ActivationDeadline: "2026-11-20", Credit: "no",
		Links:    []seedLink{{"feature", "兑换页", "https://orbit.example/redeem"}},
		UseCases: []string{"出差网络"}, Notes: "朋友赠送的兑换码，激活后两年有效",
	},
	{
		Key: "tally", Service: "Tally Sheets", Plan: "Team", Account: "work", Category: "效率",
		Tags: []string{"表格"}, Usage: "active", RenewalMode: "unknown", Source: "unknown",
		Cycle: "unknown", StartAt: "2024-04-01", EndAt: "2026-10-01", Credit: "no",
		Legacy:   [3]string{"8.00", "USD", "https://tally.example/team"},
		UseCases: []string{"团队排期表"},
	},
	{
		Key: "echo", Service: "Echo Transcribe", Plan: "Basic", Account: "me", Category: "AI 工具",
		Tags: []string{"语音"}, Usage: "active", RenewalMode: "auto", Source: "self_purchase",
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
		Tags: []string{"视频"}, Usage: "expired", RenewalMode: "none", Source: "self_purchase",
		Amount: "25.00", Currency: "CNY", Cycle: "monthly", StartAt: "2025-06-01", EndAt: "2026-09-30", Credit: "no",
		Links:    []seedLink{{"feature", "打开", "https://reelbox.example"}},
		UseCases: []string{"周末看剧"}, HistoryAnchor: "2026-08-30", HistoryCount: 3,
	},
}
