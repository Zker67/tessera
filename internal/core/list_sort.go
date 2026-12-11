package core

import (
	"encoding/base64"
	"strconv"
	"strings"
	"sync"

	"golang.org/x/text/collate"
	"golang.org/x/text/language"

	"github.com/Zker67/tessera/internal/jscompat"
)

// 订阅列表的排序（SV5）：排序依据 + 方向都在服务端完成，客户端不必取完整列表再排。
//
// 每种排序依据由若干段排序键组成，逐段比较，最后按 ID 升序兜底。分组段（有没有事件、
// 币种、已知 / 未知）始终升序，方向只作用在组内的那一段（时间、金额、名称），所以
// 「未知排在最后」「已归档排在最后」不随方向翻转。

// SubscriptionSortValues 是订阅列表 sort 参数的取值。
var SubscriptionSortValues = []string{"title", "next_event", "updated", "monthly"}

// SortOrderValues 是 order 参数的取值。
var SortOrderValues = []string{"asc", "desc"}

// defaultSortOrder 是每种排序依据省略 order 时的方向：名称 A→Z、下一个事件近→远、最近修改新→旧、月均高→低。
var defaultSortOrder = map[string]string{"title": "asc", "next_event": "asc", "updated": "desc", "monthly": "desc"}

type sortPart struct {
	cmp      func(a, b string) int
	numeric  bool // 键是十进制数（或空字符串），游标里的值要能解析
	directed bool // 跟随排序方向；false 时始终升序
}

type listSort struct {
	parts []sortPart
	key   func(v *SubscriptionView) ([]string, error)
}

// 名称按简体中文排序（拼音），与客户端 localeCompare(…, "zh-CN") 一致：拉丁字母在汉字前。
var zhCollators = sync.Pool{New: func() any { return collate.New(language.SimplifiedChinese) }}

func compareZh(a, b string) int {
	if a == b {
		return 0
	}
	c := zhCollators.Get().(*collate.Collator)
	defer zhCollators.Put(c)
	return c.CompareString(a, b)
}

// compareDecimal 按数值比较十进制字符串；空字符串（没有值）排在有值的前面，只在同一组内出现。
func compareDecimal(a, b string) int {
	if a == "" || b == "" {
		return strings.Compare(a, b)
	}
	x, errA := ToUnits(a)
	y, errB := ToUnits(b)
	if errA != nil || errB != nil {
		return strings.Compare(a, b)
	}
	return x.Cmp(y)
}

var (
	partGroup = sortPart{cmp: compareDecimal, numeric: true}
	partTitle = sortPart{cmp: compareZh}
)

// subscriptionSort 返回某个排序依据的排序键。lk 提供时区和展示币种。
func subscriptionSort(lk *lookup, sortBy string) *listSort {
	switch sortBy {
	case "next_event":
		// 有下一个事件 → 没有事件 → 已到期 / 已撤销 → 已归档；组内按事件时间
		return &listSort{
			parts: []sortPart{partGroup, {cmp: compareDecimal, numeric: true, directed: true}, {cmp: strings.Compare, directed: true}, partTitle},
			key: func(v *SubscriptionView) ([]string, error) {
				rank, instant, at := "1", "", ""
				switch {
				case truthy(v.ArchivedAt) || v.Service.Archived:
					rank = "3"
				case v.UsageStatus == "expired" || v.UsageStatus == "revoked":
					rank = "2"
				case v.NextEvent != nil:
					t, err := EventInstant(v.NextEvent.At, lk.tz)
					if err != nil {
						return nil, err
					}
					rank, instant, at = "0", strconv.FormatInt(t.UnixMilli(), 10), v.NextEvent.At
				}
				return []string{rank, instant, at, v.Title}, nil
			},
		}
	case "updated":
		return &listSort{
			parts: []sortPart{{cmp: strings.Compare, directed: true}},
			key:   func(v *SubscriptionView) ([]string, error) { return []string{v.UpdatedAt}, nil },
		}
	case "monthly":
		// 月均金额只在同一币种内比较，不跨币种换算：展示币种一组排最前，其余按币种代码；
		// 没有币种的已知金额（由权益包获得，额外支付 0）其后；未知始终最后。
		return &listSort{
			parts: []sortPart{partGroup, partGroup, {cmp: strings.Compare}, {cmp: compareDecimal, numeric: true, directed: true}, partTitle},
			key: func(v *SubscriptionView) ([]string, error) {
				m := v.MonthlyEquivalent
				currency := deref(m.Currency)
				switch {
				case m.Amount != nil && currency != "":
					own := "1"
					if currency == lk.display {
						own = "0"
					}
					return []string{"0", own, currency, *m.Amount, v.Title}, nil
				case m.Amount != nil:
					return []string{"1", "0", "", *m.Amount, v.Title}, nil
				}
				return []string{"2", "0", "", "", v.Title}, nil
			},
		}
	}
	return &listSort{
		parts: []sortPart{{cmp: compareZh, directed: true}},
		key:   func(v *SubscriptionView) ([]string, error) { return []string{v.Title}, nil },
	}
}

func (ls *listSort) compare(a []string, aID string, b []string, bID string, desc bool) int {
	for i, p := range ls.parts {
		c := p.cmp(a[i], b[i])
		if p.directed && desc {
			c = -c
		}
		if c != 0 {
			return c
		}
	}
	return strings.Compare(aID, bID)
}

// 游标 = base64url 编码的 [[排序键…], ID]。
func (ls *listSort) encodeCursor(key []string, id string) string {
	parts := make([]any, len(key))
	for i, k := range key {
		parts[i] = k
	}
	return base64.RawURLEncoding.EncodeToString(jscompat.MustMarshal([]any{parts, id}))
}

func (ls *listSort) decodeCursor(cursor string) ([]string, string, error) {
	v, err := jscompat.Decode(decodeBase64Loose(cursor))
	if err != nil {
		return nil, "", cursorError()
	}
	arr, ok := v.([]any)
	if !ok || len(arr) != 2 {
		return nil, "", cursorError()
	}
	raw, ok := arr[0].([]any)
	id, idOK := arr[1].(string)
	if !ok || !idOK || len(raw) != len(ls.parts) {
		return nil, "", cursorError()
	}
	key := make([]string, len(raw))
	for i, r := range raw {
		s, ok := r.(string)
		if !ok {
			return nil, "", cursorError()
		}
		if ls.parts[i].numeric && s != "" {
			if _, err := ToUnits(s); err != nil {
				return nil, "", cursorError()
			}
		}
		key[i] = s
	}
	return key, id, nil
}

// paginateSubscriptions 按排序键排序后分页：游标 = 上一页最后一项的排序键 + ID，数据不变时不漏项、不重复。
func paginateSubscriptions(items []SubscriptionView, ls *listSort, desc bool, cursor string, limit int) (*Page[SubscriptionView], error) {
	type entry struct {
		item SubscriptionView
		key  []string
	}
	sorted := make([]entry, len(items))
	for i := range items {
		k, err := ls.key(&items[i])
		if err != nil {
			return nil, err
		}
		sorted[i] = entry{items[i], k}
	}
	sortStable(sorted, func(a, b *entry) bool { return ls.compare(a.key, a.item.ID, b.key, b.item.ID, desc) < 0 })
	start := 0
	if cursor != "" {
		k, id, err := ls.decodeCursor(cursor)
		if err != nil {
			return nil, err
		}
		start = len(sorted)
		for idx, e := range sorted {
			if ls.compare(e.key, e.item.ID, k, id, desc) > 0 {
				start = idx
				break
			}
		}
	}
	end := min(start+limit, len(sorted))
	page := &Page[SubscriptionView]{Items: make([]SubscriptionView, 0, end-start), Total: len(sorted), HasMore: end < len(sorted)}
	for _, e := range sorted[start:end] {
		page.Items = append(page.Items, e.item)
	}
	if page.HasMore && end > start {
		last := sorted[end-1]
		page.NextCursor = strPtr(ls.encodeCursor(last.key, last.item.ID))
	}
	return page, nil
}
