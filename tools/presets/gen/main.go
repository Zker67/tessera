// 命令 gen 合并预设源表，生成 internal/presets/catalog.json。
//
// 在仓库根目录运行：
//
//	go run ./tools/presets/gen
//
// 输入：tools/presets/upstream_subnook.psv（上游原样拷贝）、tools/presets/extra.psv（Tessera 增量，
// 同 key 覆盖上游）、tools/presets/overrides.json（按 key 合并的可选字段）。图标是否存在看
// app/public/presets/<key>.webp，所以先跑 tools/presets/icons.py 再跑本命令。
// 任何校验失败都打印「文件:行号: 原因」并以非零状态退出，不写出文件。
package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"

	"github.com/Zker67/tessera/internal/presets"
)

const (
	upstreamFile  = "tools/presets/upstream_subnook.psv"
	extraFile     = "tools/presets/extra.psv"
	overridesFile = "tools/presets/overrides.json"
	iconDir       = "app/public/presets"
	outFile       = "internal/presets/catalog.json"
)

var upstream = presets.Upstream{
	Repo:    "https://github.com/capllen/Subnook",
	Commit:  "7c8da20",
	License: "PolyForm-Noncommercial-1.0.0",
}

// categories 的顺序就是显示顺序。key 是 Subnook 分类枚举的小写，dev 是 Tessera 新增。
var categories = []presets.Category{
	{Key: "ai", Label: "AI 与模型"},
	{Key: "dev", Label: "开发与云"},
	{Key: "video", Label: "影视"},
	{Key: "music", Label: "音乐音频"},
	{Key: "tools", Label: "工具效率"},
	{Key: "cloud", Label: "云存储"},
	{Key: "edu", Label: "学习阅读"},
	{Key: "social", Label: "社交"},
	{Key: "game", Label: "游戏"},
	{Key: "shopping", Label: "购物外卖"},
	{Key: "life", Label: "生活"},
	{Key: "vpn", Label: "网络"},
	{Key: "telecom", Label: "通信运营商"},
	{Key: "news", Label: "新闻资讯"},
}

// payMethodAuto 对应 Subnook PayMethod.defaultAuto：选了这种付款方式时是否默认开启自动续费。
var payMethodAuto = map[string]bool{
	"GOOGLE_PLAY": true, "APP_STORE": true, "WECHAT": true, "ALIPAY": true,
	"CREDIT_CARD": true, "PAYPAL": true, "BANK_CARD": true, "BALANCE": true,
	"MANUAL": false, "OTHER": false,
}

var (
	// 上游有 g_phone 这类带下划线的通用预设，所以 key 允许用下划线连接；新增 key 只能用 [a-z0-9]。
	keyRe      = regexp.MustCompile(`^[a-z0-9]+(_[a-z0-9]+)*$`)
	newKeyRe   = regexp.MustCompile(`^[a-z0-9]+$`)
	colorRe    = regexp.MustCompile(`^#[0-9A-Fa-f]{6}$`)
	currencyRe = regexp.MustCompile(`^[A-Z]{3}$`)
	priceRe    = regexp.MustCompile(`^[0-9]+(\.[0-9]+)?$`)
	domainRe   = regexp.MustCompile(`^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$`)
	iconNameRe = regexp.MustCompile(`^[A-Z][A-Za-z0-9]*$`)
)

// row 是 PSV 里的一行。
type row struct {
	file   string
	line   int
	origin string
	cols   []string
}

func (r row) errf(format string, args ...any) error {
	return fmt.Errorf("%s:%d: %s", r.file, r.line, fmt.Sprintf(format, args...))
}

// planOverride 是 overrides.json 里单个订阅层级的声明。
type planOverride struct {
	Key                string  `json:"key"`
	Name               string  `json:"name"`
	Price              *string `json:"price"`
	Currency           *string `json:"currency"`
	BillingCycle       *string `json:"billing_cycle"`
	BillingCycleMonths *int    `json:"billing_cycle_months"`
	CycleNote          *string `json:"cycle_note"`
	CreditBased        *bool   `json:"credit_based"`
	Note               *string `json:"note"`
}

// override 是 overrides.json 里一个 key 的可选字段。
type override struct {
	Name        *string        `json:"name"`
	Aliases     []string       `json:"aliases"`
	CreditBased *bool          `json:"credit_based"`
	ManageURL   *string        `json:"manage_url"`
	WebsiteURL  *string        `json:"website_url"`
	Plans       []planOverride `json:"plans"`
}

func main() {
	root := flag.String("root", ".", "仓库根目录")
	check := flag.Bool("check", false, "只校验并比较，不写文件；生成结果与现有文件不同时非零退出")
	flag.Parse()

	if err := run(*root, *check); err != nil {
		fmt.Fprintln(os.Stderr, "错误:", err)
		os.Exit(1)
	}
}

func run(root string, check bool) error {
	if _, err := os.Stat(filepath.Join(root, upstreamFile)); err != nil {
		return fmt.Errorf("找不到 %s，请在仓库根目录运行或用 -root 指定: %w", upstreamFile, err)
	}
	// 读表时的错误先记下，继续合并校验，一次报出所有问题
	up, upErr := readPSV(root, upstreamFile, "subnook")
	ex, exErr := readPSV(root, extraFile, "tessera")
	ov, err := readOverrides(root)
	if err != nil {
		return errors.Join(upErr, exErr, err)
	}
	cat, err := build(root, up, ex, ov)
	if err := errors.Join(upErr, exErr, err); err != nil {
		return err
	}

	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	if err := enc.Encode(cat); err != nil {
		return err
	}
	out := filepath.Join(root, outFile)
	if check {
		old, err := os.ReadFile(out)
		if err != nil || !bytes.Equal(old, buf.Bytes()) {
			return fmt.Errorf("%s 不是最新的，请运行 go run ./tools/presets/gen", outFile)
		}
		fmt.Printf("%s 已是最新\n", outFile)
		return nil
	}
	if err := os.WriteFile(out, buf.Bytes(), 0o644); err != nil {
		return err
	}
	printSummary(cat, len(up), len(ex))
	return nil
}

// readPSV 读一个 13 列的竖线分隔表，跳过空行和 # 注释行，校验 key 在本文件内唯一。
func readPSV(root, name, origin string) ([]row, error) {
	data, err := os.ReadFile(filepath.Join(root, name))
	if err != nil {
		return nil, err
	}
	var rows []row
	seen := map[string]int{}
	var errs []error
	for i, raw := range strings.Split(string(data), "\n") {
		text := strings.TrimRight(raw, "\r")
		if strings.TrimSpace(text) == "" || strings.HasPrefix(strings.TrimSpace(text), "#") {
			continue
		}
		r := row{file: name, line: i + 1, origin: origin, cols: strings.Split(text, "|")}
		if len(r.cols) != 13 {
			errs = append(errs, r.errf("应为 13 列，实际 %d 列", len(r.cols)))
			continue
		}
		for j := range r.cols {
			r.cols[j] = strings.TrimSpace(r.cols[j])
		}
		if prev, dup := seen[r.cols[0]]; dup {
			errs = append(errs, r.errf("key %q 与第 %d 行重复", r.cols[0], prev))
			continue
		}
		seen[r.cols[0]] = r.line
		rows = append(rows, r)
	}
	return rows, errors.Join(errs...)
}

func readOverrides(root string) (map[string]override, error) {
	data, err := os.ReadFile(filepath.Join(root, overridesFile))
	if err != nil {
		return nil, err
	}
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	var ov map[string]override
	if err := dec.Decode(&ov); err != nil {
		return nil, fmt.Errorf("%s: %w", overridesFile, err)
	}
	return ov, nil
}

func build(root string, up, ex []row, ov map[string]override) (*presets.Catalog, error) {
	// 合并：上游按原顺序；增量同 key 的行替换上游那一行（位置不变），新 key 追加在后面。
	pos := map[string]int{}
	merged := make([]row, 0, len(up)+len(ex))
	for _, r := range up {
		pos[r.cols[0]] = len(merged)
		merged = append(merged, r)
	}
	var errs []error
	for _, r := range ex {
		if i, ok := pos[r.cols[0]]; ok {
			// 覆盖上游的行仍算上游数据（图标也来自上游），origin 保持 subnook
			r.origin = merged[i].origin
			merged[i] = r
			continue
		}
		if !newKeyRe.MatchString(r.cols[0]) {
			errs = append(errs, r.errf("新增 key %q 只能包含小写字母和数字", r.cols[0]))
		}
		pos[r.cols[0]] = len(merged)
		merged = append(merged, r)
	}

	catOrder := map[string]int{}
	catLabel := map[string]string{}
	for i, c := range categories {
		catOrder[c.Key] = i
		catLabel[c.Key] = c.Label
	}

	list := make([]presets.Preset, 0, len(merged))
	order := make([]int, 0, len(merged))
	for i, r := range merged {
		p, err := toPreset(root, r, catLabel)
		if err != nil {
			errs = append(errs, err)
			continue
		}
		list = append(list, p)
		order = append(order, i)
	}

	// overrides 只能指向已存在的 key
	ovKeys := make([]string, 0, len(ov))
	for k := range ov {
		ovKeys = append(ovKeys, k)
	}
	sort.Strings(ovKeys)
	idx := map[string]int{}
	for i, p := range list {
		idx[p.Key] = i
	}
	for _, k := range ovKeys {
		i, ok := idx[k]
		if !ok {
			errs = append(errs, fmt.Errorf("%s: key %q 不在预设表里", overridesFile, k))
			continue
		}
		if err := applyOverride(&list[i], ov[k]); err != nil {
			errs = append(errs, fmt.Errorf("%s: key %q: %w", overridesFile, k, err))
		}
	}
	if err := errors.Join(errs...); err != nil {
		return nil, err
	}

	// 稳定排序：先按分类的显示顺序，同分类内保持合并后的表内顺序
	perm := make([]int, len(list))
	for i := range perm {
		perm[i] = i
	}
	sort.SliceStable(perm, func(a, b int) bool {
		ca, cb := catOrder[list[perm[a]].Category], catOrder[list[perm[b]].Category]
		if ca != cb {
			return ca < cb
		}
		return order[perm[a]] < order[perm[b]]
	})
	sorted := make([]presets.Preset, len(list))
	for i, j := range perm {
		sorted[i] = list[j]
	}

	return &presets.Catalog{
		Version:    1,
		Upstream:   upstream,
		Categories: categories,
		Presets:    sorted,
	}, nil
}

// toPreset 校验一行并转成目录条目。列顺序见 upstream_subnook.psv 第一行。
func toPreset(root string, r row, catLabel map[string]string) (presets.Preset, error) {
	c := r.cols
	key, name, category, color := c[0], c[1], strings.ToLower(c[2]), c[3]
	price, currency, countText, unit := c[4], c[5], c[6], c[7]
	pay, domain, fallback := c[8], c[11], c[12]

	var errs []error
	if !keyRe.MatchString(key) {
		errs = append(errs, r.errf("key %q 只能包含小写字母、数字（上游的下划线连接除外）", key))
	}
	if name == "" {
		errs = append(errs, r.errf("名称为空"))
	}
	label, ok := catLabel[category]
	if !ok {
		errs = append(errs, r.errf("未知分类 %q", c[2]))
	}
	if !colorRe.MatchString(color) {
		errs = append(errs, r.errf("品牌色 %q 应为 #RRGGBB", color))
	}
	if price != "" && (!priceRe.MatchString(price) || strings.Trim(strings.ReplaceAll(price, ".", ""), "0") == "") {
		errs = append(errs, r.errf("参考价 %q 应为正的十进制数或留空", price))
	}
	if !currencyRe.MatchString(currency) {
		errs = append(errs, r.errf("币种 %q 应为三位大写字母", currency))
	}
	count, err := strconv.Atoi(countText)
	if err != nil || count < 1 || count > 120 || strconv.Itoa(count) != countText {
		errs = append(errs, r.errf("周期数 %q 应为 1–120 的整数", countText))
	}
	auto, ok := payMethodAuto[pay]
	if !ok {
		errs = append(errs, r.errf("未知付款方式 %q", pay))
	}
	if domain != "" && !domainRe.MatchString(domain) {
		errs = append(errs, r.errf("网站域名 %q 不合法", domain))
	}
	if !iconNameRe.MatchString(fallback) {
		errs = append(errs, r.errf("设计图标名 %q 不合法", fallback))
	}

	p := presets.Preset{
		Key:           key,
		Name:          name,
		Category:      category,
		CategoryLabel: label,
		BrandColor:    strings.ToUpper(color),
		Currency:      currency,
		// 手动付款的预设记为 unknown：Tessera 的 off 表示「已关闭续费」，会取消扣费提醒（05-adoption C12）
		AutoRenew:     "unknown",
		PaymentMethod: strings.ToLower(pay),
		FallbackIcon:  fallback,
		Aliases:       []string{},
		Plans:         []presets.Plan{},
		Origin:        r.origin,
	}
	if auto {
		p.AutoRenew = "on"
	}
	if price != "" {
		p.Price = &price
	}
	if domain != "" {
		u := "https://" + domain
		p.WebsiteURL = &u
	}

	// 周期映射：1 月 → monthly，1 年 → yearly，N 月 / N 年 → custom，按天 / 周无法用月表示 → unknown
	switch unit {
	case "MONTH", "YEAR":
		months := count
		if unit == "YEAR" {
			months = 12 * count
		}
		switch {
		case months == 1:
			p.BillingCycle = "monthly"
		case unit == "YEAR" && count == 1:
			p.BillingCycle = "yearly"
		default:
			p.BillingCycle = "custom"
			p.BillingCycleMonths = &months
		}
	case "DAY", "WEEK":
		p.BillingCycle = "unknown"
		note := fmt.Sprintf("每 %d 天", count)
		if unit == "WEEK" {
			note = fmt.Sprintf("每 %d 周", count)
		}
		p.CycleNote = &note
	default:
		errs = append(errs, r.errf("周期单位 %q 应为 DAY / WEEK / MONTH / YEAR", unit))
	}

	if _, err := os.Stat(filepath.Join(root, iconDir, key+".webp")); err == nil {
		p.HasIcon = true
	}
	return p, errors.Join(errs...)
}

func applyOverride(p *presets.Preset, o override) error {
	if o.Name != nil {
		name := strings.TrimSpace(*o.Name)
		if name == "" {
			return errors.New("name 不能为空")
		}
		p.Name = name
	}
	if o.Aliases != nil {
		seen := map[string]bool{}
		aliases := []string{}
		for _, a := range o.Aliases {
			a = strings.TrimSpace(a)
			if a == "" {
				return errors.New("aliases 里有空字符串")
			}
			if seen[strings.ToLower(a)] {
				return fmt.Errorf("aliases 里 %q 重复", a)
			}
			seen[strings.ToLower(a)] = true
			aliases = append(aliases, a)
		}
		p.Aliases = aliases
	}
	if o.CreditBased != nil {
		p.CreditBased = *o.CreditBased
	}
	if o.ManageURL != nil && !strings.HasPrefix(*o.ManageURL, "https://") {
		return fmt.Errorf("manage_url %q 应以 https:// 开头", *o.ManageURL)
	}
	if o.WebsiteURL != nil && !strings.HasPrefix(*o.WebsiteURL, "https://") {
		return fmt.Errorf("website_url %q 应以 https:// 开头", *o.WebsiteURL)
	}
	if o.ManageURL != nil {
		v := *o.ManageURL
		p.ManageURL = &v
	}
	if o.WebsiteURL != nil {
		v := *o.WebsiteURL
		p.WebsiteURL = &v
	}
	if o.Plans != nil {
		seenKey := map[string]bool{}
		seenName := map[string]bool{}
		plans := make([]presets.Plan, 0, len(o.Plans))
		for _, po := range o.Plans {
			pl, err := buildPlan(p, po)
			if err != nil {
				return fmt.Errorf("plan %q: %w", po.Key, err)
			}
			if seenKey[pl.Key] {
				return fmt.Errorf("plan key %q 重复", pl.Key)
			}
			if seenName[strings.ToLower(pl.Name)] {
				return fmt.Errorf("plan 名称 %q 重复", pl.Name)
			}
			seenKey[pl.Key] = true
			seenName[strings.ToLower(pl.Name)] = true
			plans = append(plans, pl)
		}
		p.Plans = plans
		if len(plans) > 0 {
			// 顶层默认价格与周期同首档保持一致，保证旧读取路径无歧义
			first := plans[0]
			p.Price = first.Price
			p.Currency = first.Currency
			p.BillingCycle = first.BillingCycle
			p.BillingCycleMonths = first.BillingCycleMonths
			p.CycleNote = first.CycleNote
		}
	}
	return nil
}

func buildPlan(p *presets.Preset, po planOverride) (presets.Plan, error) {
	if !newKeyRe.MatchString(po.Key) {
		return presets.Plan{}, errors.New("key 只能包含小写字母和数字")
	}
	name := strings.TrimSpace(po.Name)
	if name == "" {
		return presets.Plan{}, errors.New("名称为空")
	}
	pl := presets.Plan{
		Key:         po.Key,
		Name:        name,
		Currency:    p.Currency,
		CreditBased: p.CreditBased,
	}
	if po.Price != nil {
		v := strings.TrimSpace(*po.Price)
		if v != "" {
			if !priceRe.MatchString(v) || strings.Trim(strings.ReplaceAll(v, ".", ""), "0") == "" {
				return presets.Plan{}, fmt.Errorf("参考价 %q 应为正的十进制数", v)
			}
			pl.Price = &v
		}
	}
	if po.Currency != nil {
		if !currencyRe.MatchString(*po.Currency) {
			return presets.Plan{}, fmt.Errorf("币种 %q 应为三位大写字母", *po.Currency)
		}
		pl.Currency = *po.Currency
	}
	if po.BillingCycle == nil {
		pl.BillingCycle = p.BillingCycle
		pl.BillingCycleMonths = p.BillingCycleMonths
		pl.CycleNote = p.CycleNote
	} else {
		pl.BillingCycle = *po.BillingCycle
		switch pl.BillingCycle {
		case "monthly", "yearly":
			if po.BillingCycleMonths != nil {
				return presets.Plan{}, fmt.Errorf("%s 不应设置 billing_cycle_months", pl.BillingCycle)
			}
		case "custom":
			if po.BillingCycleMonths == nil || *po.BillingCycleMonths < 2 || *po.BillingCycleMonths > 120 {
				return presets.Plan{}, errors.New("custom 周期需要 2–120 的 billing_cycle_months")
			}
			m := *po.BillingCycleMonths
			pl.BillingCycleMonths = &m
		case "unknown":
			if po.CycleNote == nil || strings.TrimSpace(*po.CycleNote) == "" {
				return presets.Plan{}, errors.New("unknown 周期需要非空 cycle_note")
			}
			n := strings.TrimSpace(*po.CycleNote)
			pl.CycleNote = &n
		default:
			return presets.Plan{}, fmt.Errorf("未知周期 %q", pl.BillingCycle)
		}
	}
	if po.CreditBased != nil {
		pl.CreditBased = *po.CreditBased
	}
	if po.Note != nil {
		n := strings.TrimSpace(*po.Note)
		if n != "" {
			pl.Note = &n
		}
	}
	return pl, nil
}

func printSummary(c *presets.Catalog, upstreamRows, extraRows int) {
	byOrigin := map[string]int{}
	byCat := map[string]int{}
	icons, noPrice, withPlans, totalPlans := 0, 0, 0, 0
	for _, p := range c.Presets {
		byOrigin[p.Origin]++
		byCat[p.Category]++
		if p.HasIcon {
			icons++
		}
		if p.Price == nil {
			noPrice++
		}
		if len(p.Plans) > 0 {
			withPlans++
			totalPlans += len(p.Plans)
		}
	}
	fmt.Printf("已写出 %s：共 %d 条（上游表 %d 行，增量表 %d 行；来源 subnook %d / tessera %d），含层级 %d 个服务（共 %d 档），有图标 %d，无参考价 %d\n",
		outFile, len(c.Presets), upstreamRows, extraRows, byOrigin["subnook"], byOrigin["tessera"], withPlans, totalPlans, icons, noPrice)
	parts := make([]string, 0, len(c.Categories))
	for _, cat := range c.Categories {
		parts = append(parts, fmt.Sprintf("%s %d", cat.Label, byCat[cat.Key]))
	}
	fmt.Println("分类：" + strings.Join(parts, "、"))
}
