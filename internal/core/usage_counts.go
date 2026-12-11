package core

import (
	"strings"

	"github.com/Zker67/tessera/internal/jscompat"
)

// 资料页的使用次数（SV16）：通用列表带 with_counts 时，每条记录附带 usage_counts，
// 客户端不必取回全部服务、账号和订阅再按外键计数。
//
// 计数按外键数引用，包含已归档的记录（与删除时的依赖检查同一口径），不推导任何业务状态。

// UsageCountTypes 是支持 with_counts 的记录类型。
var UsageCountTypes = []string{"categories", "tags", "services", "accounts"}

// usageCounter 是一项计数：键名和按 ID 分组计数的 SQL（IN 列表由调用方拼接）。
type usageCounter struct {
	name  string
	query string // SELECT 外键, count(*) FROM … WHERE 外键 IN (%s) GROUP BY 外键
}

var usageCounters = map[string][]usageCounter{
	"categories": {{"services", `SELECT "category_id", count(*) FROM "services" WHERE "category_id" IN (%s) GROUP BY "category_id"`}},
	"tags":       {{"services", `SELECT "tag_id", count(*) FROM "service_tags" WHERE "tag_id" IN (%s) GROUP BY "tag_id"`}},
	"services": {
		{"accounts", `SELECT "service_id", count(*) FROM "accounts" WHERE "service_id" IN (%s) GROUP BY "service_id"`},
		{"subscriptions", `SELECT "service_id", count(*) FROM "subscriptions" WHERE "service_id" IN (%s) GROUP BY "service_id"`},
	},
	"accounts": {{"subscriptions", `SELECT "account_id", count(*) FROM "subscriptions" WHERE "account_id" IN (%s) GROUP BY "account_id"`}},
}

// attachUsageCounts 给每条记录写入 usage_counts，例如服务：{ "accounts": 1, "subscriptions": 2 }。没有引用的计 0。
func attachUsageCounts(c *Ctx, typ string, items []*jscompat.Object) error {
	counters := usageCounters[typ]
	if len(items) == 0 || len(counters) == 0 {
		return nil
	}
	ids := make([]any, len(items))
	for i, it := range items {
		ids[i] = it.Value("id")
	}
	results := make([]map[string]int, len(counters))
	for i, uc := range counters {
		counts, err := groupCount(c, uc.query, ids)
		if err != nil {
			return err
		}
		results[i] = counts
	}
	for _, it := range items {
		id := stringOf(it.Value("id"))
		out := jscompat.NewObject()
		for i, uc := range counters {
			out.Set(uc.name, float64(results[i][id]))
		}
		it.Set("usage_counts", out)
	}
	return nil
}

func groupCount(c *Ctx, query string, ids []any) (map[string]int, error) {
	rows, err := c.q().QueryContext(c.goctx, strings.Replace(query, "%s", placeholders(len(ids)), 1), ids...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]int{}
	for rows.Next() {
		var id string
		var n int
		if err := rows.Scan(&id, &n); err != nil {
			return nil, err
		}
		out[id] = n
	}
	return out, rows.Err()
}
