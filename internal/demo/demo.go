// Package demo 把虚构的演示数据写进一个独立的演示库，用于在 App 里看效果，对应
// Node 版的 seed-demo.ts（提交 bf6b048）。所有写入都走 core 的领域函数（与 REST / MCP 同一套校验和审计）。
//
// 安全约束与 Node 版相同：数据目录固定为当前目录下的 data/demo/，不接受其他目录；
// 已有演示库时必须显式 --reset（会删除整个 data/demo 目录）。
package demo

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/Zker67/tessera/internal/core"
	"github.com/Zker67/tessera/internal/jscompat"
	"github.com/Zker67/tessera/internal/store"
)

const (
	// TimeZone 是演示库的时区，"今天"也按这个时区计算。
	TimeZone = "Asia/Shanghai"
	// PrototypeToday 是原型数据里的"今天"。
	PrototypeToday = "2026-11-02"
)

// Actor 是演示数据的操作者。
var Actor = core.Actor{Channel: core.ChannelSystem, ID: "seed-demo", Label: "演示数据"}

// Summary 是写入数量，键顺序与 Node 版输出相同。
type Summary struct {
	Subscriptions int `json:"subscriptions"`
	Categories    int `json:"categories"`
	Entitlements  int `json:"entitlements"`
	Observations  int `json:"observations"`
	Batches       int `json:"batches"`
	Payments      int `json:"payments"`
	Links         int `json:"links"`
	UseCases      int `json:"useCases"`
}

// Result 是写入结果：数量和按原型键索引的记录 ID（测试补充数据时使用）。
type Result struct {
	Summary    Summary
	OffsetDays int
	Categories map[string]string // 分类名 → ID
	Services   map[string]string // 订阅键 → 服务 ID
	Accounts   map[string]string // 订阅键 → 账号 ID
	Subs       map[string]string // 订阅键 → 订阅 ID
}

type seeder struct {
	ctx   *core.Ctx
	today core.PlainDate
	shift int
}

func undef(s string) any {
	if s == "" {
		return jscompat.Undefined
	}
	return s
}

func (s *seeder) day(proto string) (any, error) {
	if proto == "" {
		return jscompat.Undefined, nil
	}
	d, err := core.ParsePlainDate(proto)
	if err != nil {
		return nil, err
	}
	return d.AddDays(s.shift).String(), nil
}

func (s *seeder) create(typ string, data *jscompat.Object) (string, error) {
	res, err := core.CreateRecord(s.ctx, typ, data, core.CreateOptions{})
	if err != nil {
		return "", fmt.Errorf("新建 %s 失败: %w", typ, err)
	}
	return res.ID, nil
}

func daysBetween(from, to core.PlainDate) int {
	a := time.Date(from.Year, time.Month(from.Month), from.Day, 0, 0, 0, 0, time.UTC)
	b := time.Date(to.Year, time.Month(to.Month), to.Day, 0, 0, 0, 0, time.UTC)
	return int(b.Sub(a).Hours() / 24)
}

func (s *seeder) paymentsOf(sub seedSub) ([]seedPayment, error) {
	list := append([]seedPayment(nil), sub.Payments...)
	if sub.HistoryCount > 0 && sub.Amount != "" && sub.Currency != "" {
		anchor, err := core.ParsePlainDate(sub.HistoryAnchor)
		if err != nil {
			return nil, err
		}
		for i := 0; i < sub.HistoryCount; i++ {
			date := core.AddCalendarMonths(anchor, -i, "same_day").String()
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
	return list, nil
}

// Today 返回演示库时区的今天。
func Today(now time.Time) (core.PlainDate, error) {
	loc, err := core.LoadZone(TimeZone)
	if err != nil {
		return core.PlainDate{}, err
	}
	return core.PlainDateOf(now.In(loc)), nil
}

// Seed 写入演示数据，顺序与 seed-demo.ts 的 seed() 相同。today 是演示库时区的今天。
func Seed(c *core.Ctx, today core.PlainDate) (*Result, error) {
	proto, err := core.ParsePlainDate(PrototypeToday)
	if err != nil {
		return nil, err
	}
	s := &seeder{ctx: c, today: today, shift: daysBetween(proto, today)}
	res := &Result{OffsetDays: s.shift, Categories: map[string]string{}, Services: map[string]string{},
		Accounts: map[string]string{}, Subs: map[string]string{}}
	if _, err := core.UpdateSettings(c, jscompat.Obj("time_zone", TimeZone, "display_currency", "CNY")); err != nil {
		return nil, err
	}
	if err := core.EnsureDefaultReminderRules(c); err != nil {
		return nil, err
	}
	for _, name := range seedCategories {
		id, err := s.create("categories", jscompat.Obj("name", name))
		if err != nil {
			return nil, err
		}
		res.Categories[name] = id
	}
	todayText := today.String()
	sum := &res.Summary
	for _, sub := range seedSubscriptions {
		if err := s.seedSubscription(sub, res, todayText); err != nil {
			return nil, err
		}
	}
	// 一条额外的全局提醒（默认规则之外）：扣费前一周
	if _, err := s.create("reminder_rules", jscompat.Obj("event_type", "charge", "lead_days", 7, "channel", "in_app")); err != nil {
		return nil, err
	}
	if _, err := s.create("exchange_rates", jscompat.Obj("base_currency", "USD", "quote_currency", "CNY", "rate", "7.11",
		"as_of", today.AddDays(-1).String(), "source", "演示数据（虚构）")); err != nil {
		return nil, err
	}
	sum.Subscriptions = len(res.Subs)
	sum.Categories = len(res.Categories)
	return res, nil
}

func (s *seeder) seedSubscription(sub seedSub, res *Result, today string) error {
	c := s.ctx
	sum := &res.Summary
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
	serviceID, err := s.create("services", jscompat.Obj("name", sub.Service, "category_id", res.Categories[sub.Category],
		"website_url", website, "tags", tags))
	if err != nil {
		return err
	}
	res.Services[sub.Key] = serviceID
	var accountID any = jscompat.Undefined
	if sub.Account != "" {
		a := seedAccounts[sub.Account]
		id, err := s.create("accounts", jscompat.Obj("service_id", serviceID, "alias", a[0], "identifier_hint", a[1]))
		if err != nil {
			return err
		}
		res.Accounts[sub.Key] = id
		accountID = id
	}
	var validity any = jscompat.Undefined
	if sub.EndAt != "" {
		validity = "finite"
	} else if sub.Cycle == "one_time" {
		validity = "unknown"
	}
	var parent, dependency any = jscompat.Undefined, jscompat.Undefined
	if sub.Parent != "" {
		parent, dependency = res.Subs[sub.Parent], "depends_on_parent"
	}
	dates := map[string]any{}
	for k, v := range map[string]string{"start_at": sub.StartAt, "end_at": sub.EndAt, "next_charge_at": sub.NextChargeAt,
		"cancel_deadline": sub.CancelDeadline, "activation_deadline": sub.ActivationDeadline} {
		d, err := s.day(v)
		if err != nil {
			return err
		}
		dates[k] = d
	}
	subID, err := s.create("subscriptions", jscompat.Obj(
		"service_id", serviceID,
		"account_id", accountID,
		"plan_name", sub.Plan,
		"usage_status", sub.Usage,
		"renewal_mode", sub.RenewalMode,
		"source_type", sub.Source,
		"credit_based", sub.Credit,
		"parent_subscription_id", parent,
		"parent_dependency", dependency,
		"start_at", dates["start_at"],
		"end_at", dates["end_at"],
		"validity_kind", validity,
		"next_charge_at", dates["next_charge_at"],
		"cancel_deadline", dates["cancel_deadline"],
		"activation_deadline", dates["activation_deadline"],
		"billing_cycle", sub.Cycle,
		"current_price_amount", undef(sub.Amount),
		"current_price_currency", undef(sub.Currency),
		"legacy_monthly_fee", undef(sub.Legacy[0]),
		"legacy_currency", undef(sub.Legacy[1]),
		"legacy_url", undef(sub.Legacy[2]),
		"notes", undef(sub.Notes),
	))
	if err != nil {
		return err
	}
	res.Subs[sub.Key] = subID

	for _, e := range sub.Ents {
		var grant, termKind, months any = jscompat.Undefined, jscompat.Undefined, jscompat.Undefined
		if e.Grant != 0 {
			grant = e.Grant
		}
		if e.RolloverMonths != 0 {
			termKind, months = "fixed_duration", e.RolloverMonths
		}
		refreshAt, err := s.day(e.RefreshAt)
		if err != nil {
			return err
		}
		entID, err := s.create("entitlements", jscompat.Obj(
			"subscription_id", subID, "name", e.Name, "unit", undef(e.Unit), "kind", e.Kind,
			"grant_amount", grant, "refresh_method", e.Refresh, "next_refresh_at", refreshAt,
			"rollover", e.Rollover, "rollover_term_kind", termKind, "rollover_months", months,
		))
		if err != nil {
			return err
		}
		sum.Entitlements++
		for _, o := range e.Obs {
			at, err := s.day(o.At)
			if err != nil {
				return err
			}
			if _, err := core.RecordBalance(c, jscompat.Obj("entitlement_id", entID, "value", o.Value,
				"value_kind", o.Kind, "observed_at", at, "source_note", undef(o.Note))); err != nil {
				return err
			}
			sum.Observations++
		}
		for _, b := range e.Batches {
			grantedAt, err := s.day(b.GrantedAt)
			if err != nil {
				return err
			}
			expiresAt, err := s.day(b.ExpiresAt)
			if err != nil {
				return err
			}
			if _, err := s.create("credit_batches", jscompat.Obj("entitlement_id", entID, "label", b.Label,
				"granted_amount", b.Granted, "remaining_amount", b.Remaining,
				"granted_at", grantedAt, "expires_at", expiresAt, "observed_at", today)); err != nil {
				return err
			}
			sum.Batches++
		}
	}

	payments, err := s.paymentsOf(sub)
	if err != nil {
		return err
	}
	for _, p := range payments {
		d, err := s.day(p.Date)
		if err != nil {
			return err
		}
		paidAt := d.(string)
		if paidAt > today {
			continue
		}
		months := 1
		if sub.Cycle == "yearly" {
			months = 12
		}
		start, err := core.ParsePlainDate(paidAt)
		if err != nil {
			return err
		}
		end := core.AddCalendarMonths(start, months, "same_day").AddDays(-1).String()
		if _, err := s.create("payments", jscompat.Obj("subscription_id", subID, "kind", "payment", "amount", p.Amount,
			"currency", p.Currency, "paid_at", paidAt, "coverage_start", paidAt, "coverage_end", end,
			"confirmation", p.Confirmation)); err != nil {
			return err
		}
		sum.Payments++
	}
	for _, l := range sub.Links {
		if _, err := s.create("links", jscompat.Obj("service_id", serviceID, "kind", l.Kind, "label", l.Label, "url", l.URL)); err != nil {
			return err
		}
		sum.Links++
	}
	for _, title := range sub.UseCases {
		if _, err := s.create("use_cases", jscompat.Obj("service_id", serviceID, "title", title)); err != nil {
			return err
		}
		sum.UseCases++
	}
	return nil
}

// ---------- 命令 ----------

// Options 是 seed-demo 子命令的参数。
type Options struct {
	Cwd     string // 演示目录为 Cwd/data/demo
	DataDir string // TESSERA_DATA_DIR 的值；为空表示未设置
	Reset   bool
	Now     time.Time
	Out     io.Writer
}

// ErrAborted 是安全检查不通过时的错误前缀，提示文字与 Node 版相同（"seed:demo 已中止：…"）。
var ErrAborted = errors.New("seed-demo 已中止")

func abort(format string, args ...any) error {
	return fmt.Errorf("%w：%s", ErrAborted, fmt.Sprintf(format, args...))
}

// Run 执行安全检查后写入演示库，并打印写入位置、日期平移和数量。
func Run(opts Options) error {
	demoDir := filepath.Join(opts.Cwd, "data", "demo")
	dbFile := filepath.Join(demoDir, "tessera.db")
	if opts.DataDir != "" {
		target := opts.DataDir
		if !filepath.IsAbs(target) {
			target = filepath.Join(opts.Cwd, target)
		}
		if filepath.Clean(target) != filepath.Clean(demoDir) {
			return abort("TESSERA_DATA_DIR=%s 不是演示目录。演示数据只写入 %s%c，请去掉该环境变量或设为 data/demo",
				opts.DataDir, filepath.Join("data", "demo"), filepath.Separator)
		}
	}
	if !strings.HasSuffix(demoDir, filepath.Join("data", "demo")) {
		return abort("意外的演示目录 %s", demoDir)
	}
	if _, err := os.Stat(dbFile); err == nil {
		if !opts.Reset {
			return abort("%s 已存在。要重建演示库请加 --reset（会删除整个 data/demo 目录）", dbFile)
		}
		if err := os.RemoveAll(demoDir); err != nil {
			return abort("无法删除旧的演示库（是否有服务正在使用它？）：%v", err)
		}
	}
	today, err := Today(opts.Now)
	if err != nil {
		return err
	}
	db, err := store.Open(dbFile)
	if err != nil {
		return err
	}
	defer db.Close()
	res, err := Seed(core.NewCtx(db, Actor), today)
	if err != nil {
		return err
	}
	summary, err := json.Marshal(res.Summary)
	if err != nil {
		return err
	}
	fmt.Fprintf(opts.Out, "演示库已写入 %s\n", dbFile)
	fmt.Fprintf(opts.Out, "今天按 %s 计（原型日期平移 %d 天）\n", today.String(), res.OffsetDays)
	fmt.Fprintf(opts.Out, "%s\n", summary)
	fmt.Fprintln(opts.Out, "启动：TESSERA_DATA_DIR=data/demo tessera-server（另需 TESSERA_PASSWORD）")
	return nil
}
