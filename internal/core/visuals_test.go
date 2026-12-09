package core

import (
	"testing"

	"github.com/Zker67/tessera/internal/jscompat"
)

// 服务图标在各个列表里都能拿到：搜索结果的服务、详情页的子订阅。数据均为虚构。
func TestServiceVisualsInLists(t *testing.T) {
	env := setup(t, "2027-01-10T02:00:00Z")
	pass := createService(t, env.ctx, "name", "示例通行证", "icon_key", "lennyspass", "brand_color", "#FF6B00")
	perk := createService(t, env.ctx, "name", "示例笔记", "preset_key", "notion", "icon_key", "notion", "brand_color", "#000000")
	parent := createSubscription(t, env.ctx, pass.ID, "usage_status", "active")
	createSubscription(t, env.ctx, perk.ID, "usage_status", "active", "source_type", "bundle_pass",
		"parent_subscription_id", parent.ID)

	children := must(GetSubscriptionDetail(env.ctx, parent.ID))(t).Children
	eq(t, len(children), 1)
	eq(t, children[0].ServiceName, "示例笔记")
	eq(t, deref(children[0].IconKey), "notion")
	eq(t, deref(children[0].BrandColor), "#000000")

	found := must(SearchServices(env.ctx, jscompat.Obj("q", "示例笔记")))(t).Items
	eq(t, len(found), 1)
	eq(t, deref(found[0].Service.IconKey), "notion")
	eq(t, deref(found[0].Service.PresetKey), "notion")
}
