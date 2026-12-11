package presets

import (
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

// 客户端图标目录（相对本包目录）
const iconDir = "../../app/public/presets"

func mustLoad(t *testing.T) *Catalog {
	t.Helper()
	c, err := Load()
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	return c
}

func TestCatalogShape(t *testing.T) {
	c := mustLoad(t)
	if c.Version != 1 {
		t.Errorf("version = %d，应为 1", c.Version)
	}
	if c.Upstream.Commit == "" || c.Upstream.License != "PolyForm-Noncommercial-1.0.0" {
		t.Errorf("upstream 信息不完整: %+v", c.Upstream)
	}
	if n := len(c.Presets); n < 264 {
		t.Fatalf("预设只有 %d 条，应不少于 264", n)
	}

	cats := map[string]string{}
	for _, cat := range c.Categories {
		if _, dup := cats[cat.Key]; dup {
			t.Errorf("分类 %q 重复", cat.Key)
		}
		cats[cat.Key] = cat.Label
	}

	keyRe := regexp.MustCompile(`^[a-z0-9]+(_[a-z0-9]+)*$`)
	colorRe := regexp.MustCompile(`^#[0-9A-F]{6}$`)
	currencyRe := regexp.MustCompile(`^[A-Z]{3}$`)
	priceRe := regexp.MustCompile(`^[0-9]+(\.[0-9]+)?$`)
	seen := map[string]bool{}
	origins := map[string]int{}
	for _, p := range c.Presets {
		if seen[p.Key] {
			t.Errorf("key %q 重复", p.Key)
		}
		seen[p.Key] = true
		origins[p.Origin]++
		if !keyRe.MatchString(p.Key) {
			t.Errorf("%s: key 格式不对", p.Key)
		}
		if p.Name == "" {
			t.Errorf("%s: 名称为空", p.Key)
		}
		if label, ok := cats[p.Category]; !ok || label != p.CategoryLabel {
			t.Errorf("%s: 分类 %q / %q 与 categories 不一致", p.Key, p.Category, p.CategoryLabel)
		}
		if !colorRe.MatchString(p.BrandColor) {
			t.Errorf("%s: 品牌色 %q 不是 #RRGGBB", p.Key, p.BrandColor)
		}
		if !currencyRe.MatchString(p.Currency) {
			t.Errorf("%s: 币种 %q 不是三位大写字母", p.Key, p.Currency)
		}
		if p.Price != nil && !priceRe.MatchString(*p.Price) {
			t.Errorf("%s: 参考价 %q 不是十进制数", p.Key, *p.Price)
		}
		switch p.BillingCycle {
		case "monthly", "yearly":
			if p.BillingCycleMonths != nil {
				t.Errorf("%s: %s 不应带 billing_cycle_months", p.Key, p.BillingCycle)
			}
		case "custom":
			if p.BillingCycleMonths == nil || *p.BillingCycleMonths < 2 {
				t.Errorf("%s: custom 周期缺少有效的 billing_cycle_months", p.Key)
			}
		case "unknown":
			if p.CycleNote == nil {
				t.Errorf("%s: unknown 周期缺少 cycle_note", p.Key)
			}
		default:
			t.Errorf("%s: 未知周期 %q", p.Key, p.BillingCycle)
		}
		if p.RenewalMode != "auto" && p.RenewalMode != "manual" && p.RenewalMode != "unknown" {
			t.Errorf("%s: renewal_mode = %q", p.Key, p.RenewalMode)
		}
		for _, u := range []*string{p.WebsiteURL, p.ManageURL} {
			if u != nil && !strings.HasPrefix(*u, "https://") {
				t.Errorf("%s: 链接 %q 不是 https", p.Key, *u)
			}
		}
		if p.Aliases == nil {
			t.Errorf("%s: aliases 应为数组而不是 null", p.Key)
		}
		if p.Plans == nil {
			t.Errorf("%s: plans 应为数组而不是 null", p.Key)
		}
		planKeys := map[string]bool{}
		for _, pl := range p.Plans {
			if planKeys[pl.Key] {
				t.Errorf("%s: plan key %q 重复", p.Key, pl.Key)
			}
			planKeys[pl.Key] = true
			if pl.Key == "" || pl.Name == "" {
				t.Errorf("%s: plan 缺少 key 或 name: %+v", p.Key, pl)
			}
			if !currencyRe.MatchString(pl.Currency) {
				t.Errorf("%s/%s: 币种 %q 无效", p.Key, pl.Key, pl.Currency)
			}
			if pl.Price != nil && !priceRe.MatchString(*pl.Price) {
				t.Errorf("%s/%s: 参考价 %q 无效", p.Key, pl.Key, *pl.Price)
			}
			switch pl.BillingCycle {
			case "monthly", "yearly":
				if pl.BillingCycleMonths != nil {
					t.Errorf("%s/%s: %s 不应带 billing_cycle_months", p.Key, pl.Key, pl.BillingCycle)
				}
			case "custom":
				if pl.BillingCycleMonths == nil || *pl.BillingCycleMonths < 2 {
					t.Errorf("%s/%s: custom 周期缺少有效月数", p.Key, pl.Key)
				}
			case "unknown":
				if pl.CycleNote == nil {
					t.Errorf("%s/%s: unknown 周期缺少 cycle_note", p.Key, pl.Key)
				}
			default:
				t.Errorf("%s/%s: 未知周期 %q", p.Key, pl.Key, pl.BillingCycle)
			}
		}
		if p.Origin != "subnook" && p.Origin != "tessera" {
			t.Errorf("%s: origin = %q", p.Key, p.Origin)
		}
	}
	if origins["subnook"] != 264 {
		t.Errorf("来自上游的预设 %d 条，应为 264", origins["subnook"])
	}
}

func TestIconsMatchCatalog(t *testing.T) {
	c := mustLoad(t)
	withIcon := map[string]bool{}
	for _, p := range c.Presets {
		path := filepath.Join(iconDir, p.Key+".webp")
		_, err := os.Stat(path)
		if p.HasIcon {
			withIcon[p.Key] = true
			if err != nil {
				t.Errorf("%s: has_icon 为 true，但找不到 %s", p.Key, path)
			}
		} else if err == nil {
			t.Errorf("%s: 有图标文件但 has_icon 为 false，请重新运行 go run ./tools/presets/gen", p.Key)
		}
	}
	// 反过来：目录里不应有不属于任何预设的图标
	files, err := filepath.Glob(filepath.Join(iconDir, "*.webp"))
	if err != nil {
		t.Fatal(err)
	}
	for _, f := range files {
		if key := strings.TrimSuffix(filepath.Base(f), ".webp"); !withIcon[key] {
			t.Errorf("多余的图标文件 %s", f)
		}
	}
	if _, err := os.Stat(filepath.Join(iconDir, "NOTICE.txt")); err != nil {
		t.Errorf("图标目录缺少 NOTICE.txt: %v", err)
	}
}

func TestGet(t *testing.T) {
	p, ok := Get("netflix")
	if !ok || p.Name != "Netflix" || p.Origin != "subnook" || p.BillingCycle != "monthly" {
		t.Errorf("Get(netflix) = %+v, %v", p, ok)
	}
	if _, ok := Get("no-such-preset"); ok {
		t.Error("不存在的 key 应返回 false")
	}
	if p, ok := Get("openaiapi"); !ok || p.Price != nil || !p.CreditBased || p.Origin != "tessera" {
		t.Errorf("Get(openaiapi) = %+v, %v", p, ok)
	}
	if p, ok := Get("claude"); !ok || p.Name != "Claude" || len(p.Plans) < 3 {
		t.Errorf("Get(claude) 应为纯服务名并包含多层级: %+v, %v", p, ok)
	}
	if _, ok := Get("claudemax"); ok {
		t.Error("claudemax 已合并为 claude 的层级，不应再作为独立预设存在")
	}
	if p, ok := Get("warpdev"); !ok || p.Name != "Warp" || !p.HasIcon || len(p.Plans) < 2 {
		t.Errorf("Get(warpdev) = %+v, %v", p, ok)
	}
}
