package core

import "github.com/Zker67/tessera/internal/jscompat"

// LegacyStatusMapping 是原台账"订阅状态"的建议映射。
type LegacyStatusMapping struct {
	UsageStatus string `json:"usage_status"`
	AutoRenew   string `json:"auto_renew"`
	Basis       string `json:"basis"`
}

// RULE-003：原台账"订阅状态"到使用状态 / 自动续费的建议映射。
// 映射不出可用性的（如"未取消续费"）保持 unknown，由日期或人工核对决定。
var legacyTable = map[string]LegacyStatusMapping{
	"未取消续费": {
		UsageStatus: "unknown",
		AutoRenew:   "on",
		Basis:       "原状态“未取消续费”→ 自动续费开启；可用性待日期或人工核对",
	},
	"已停止自动续费": {
		UsageStatus: "unknown",
		AutoRenew:   "off",
		Basis:       "原状态“已停止自动续费”→ 自动续费关闭；有效期内仍可使用",
	},
	"无需取消": {
		UsageStatus: "unknown",
		AutoRenew:   "not_applicable",
		Basis:       "原状态“无需取消”→ 无需续费；可用性独立判断",
	},
	"已到期": {
		UsageStatus: "expired",
		AutoRenew:   "unknown",
		Basis:       "原状态“已到期”→ 已到期；续费设置未知",
	},
	"已领取未激活": {
		UsageStatus: "pending_activation",
		AutoRenew:   "unknown",
		Basis:       "原状态“已领取未激活”→ 待激活；续费设置未知",
	},
}

// MapLegacyStatus 按 RULE-003 映射原状态（先去掉首尾空白）；映射不到时返回 nil。
func MapLegacyStatus(raw string) *LegacyStatusMapping {
	m, ok := legacyTable[jscompat.Trim(raw)]
	if !ok {
		return nil
	}
	return &m
}
