// Package presets 提供内置的服务预设目录（只读）。
//
// 目录数据 catalog.json 由 `go run ./tools/presets/gen` 生成，来源是 Subnook 的预设表
// （PolyForm Noncommercial 1.0.0，见仓库根 THIRD_PARTY_NOTICES.md）加上 Tessera 的增量表。
// 不要手改 catalog.json，改 tools/presets/ 下的源表后重新生成。
package presets

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"sync"
)

//go:embed catalog.json
var catalogJSON []byte

// Plan 是同一服务预设下的一个订阅层级（如 Plus / Pro / Max 5x）。
// 币种、周期、积分制在生成时已从所属 Preset 继承并规范化，调用方直接读取即可。
type Plan struct {
	Key  string `json:"key"`
	Name string `json:"name"`
	// Price 是该层级的参考价（十进制字符串），null 表示没有参考价
	Price              *string `json:"price"`
	Currency           string  `json:"currency"`
	BillingCycle       string  `json:"billing_cycle"`
	BillingCycleMonths *int    `json:"billing_cycle_months"`
	CycleNote          *string `json:"cycle_note"`
	CreditBased        bool    `json:"credit_based"`
	Note               *string `json:"note,omitempty"`
}

// Preset 是一个服务预设。指针字段为 null 表示没有该信息（不是 0 或空字符串）。
type Preset struct {
	Key           string `json:"key"`
	Name          string `json:"name"`
	Category      string `json:"category"`
	CategoryLabel string `json:"category_label"`
	BrandColor    string `json:"brand_color"`
	// Price 是默认参考价（十进制字符串），null 表示没有参考价；有 Plans 时与首档一致
	Price    *string `json:"price"`
	Currency string  `json:"currency"`
	// BillingCycle 取 monthly / yearly / custom / unknown
	BillingCycle string `json:"billing_cycle"`
	// BillingCycleMonths 只在 BillingCycle = custom 时有值
	BillingCycleMonths *int `json:"billing_cycle_months"`
	// CycleNote 是按天 / 周计费等无法映射成月数时的中文说明，如「每 7 天」
	CycleNote *string `json:"cycle_note"`
	// RenewalMode 是按默认付款方式推出的默认续费方式：auto（自动扣款）/ manual（每期自己付）/ unknown（说不准）
	RenewalMode   string  `json:"renewal_mode"`
	PaymentMethod string  `json:"payment_method"`
	WebsiteURL    *string `json:"website_url"`
	ManageURL     *string `json:"manage_url"`
	// HasIcon 为 true 时客户端有 /presets/<key>.webp
	HasIcon bool `json:"has_icon"`
	// FallbackIcon 是没有图标时使用的 Material 图标名
	FallbackIcon string   `json:"fallback_icon"`
	Aliases      []string `json:"aliases"`
	CreditBased  bool     `json:"credit_based"`
	// Plans 是该服务可选的订阅层级；空数组表示不区分层级
	Plans []Plan `json:"plans"`
	// Origin 取 subnook（来自上游）或 tessera（Tessera 增量）
	Origin string `json:"origin"`
}

// Category 是预设分类，Categories 的顺序就是显示顺序。
type Category struct {
	Key   string `json:"key"`
	Label string `json:"label"`
}

// Upstream 记录上游来源。
type Upstream struct {
	Repo    string `json:"repo"`
	Commit  string `json:"commit"`
	License string `json:"license"`
}

// Catalog 是完整的预设目录。
type Catalog struct {
	Version    int        `json:"version"`
	Upstream   Upstream   `json:"upstream"`
	Categories []Category `json:"categories"`
	Presets    []Preset   `json:"presets"`
}

var (
	loadOnce sync.Once
	loaded   *Catalog
	loadErr  error
	byKey    map[string]int
)

// Load 返回嵌入的预设目录，只解析一次。返回值供只读使用，调用方不要修改。
func Load() (*Catalog, error) {
	loadOnce.Do(func() {
		var c Catalog
		if err := json.Unmarshal(catalogJSON, &c); err != nil {
			loadErr = fmt.Errorf("解析预设目录失败: %w", err)
			return
		}
		idx := make(map[string]int, len(c.Presets))
		for i, p := range c.Presets {
			if _, dup := idx[p.Key]; dup {
				loadErr = fmt.Errorf("预设目录里 key 重复: %s", p.Key)
				return
			}
			idx[p.Key] = i
		}
		loaded, byKey = &c, idx
	})
	return loaded, loadErr
}

// Get 按 key 查预设；目录加载失败或 key 不存在时返回 false。
func Get(key string) (Preset, bool) {
	c, err := Load()
	if err != nil {
		return Preset{}, false
	}
	i, ok := byKey[key]
	if !ok {
		return Preset{}, false
	}
	return c.Presets[i], true
}
