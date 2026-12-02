package core

import (
	"fmt"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
	_ "time/tzdata" // 嵌入时区数据：部署镜像和 Windows 上不依赖系统时区库
)

var (
	zoneCache sync.Map // 名称 → *time.Location
	// 时区名不区分大小写（与 Temporal 一致）：小写名 → 规范写法
	zoneNamesLower = func() map[string]string {
		m := make(map[string]string, len(ianaZoneNames))
		for _, n := range ianaZoneNames {
			m[strings.ToLower(n)] = n
		}
		return m
	}()
	// Temporal 接受的偏移时区：±HH、±HHMM、±HH:MM（U+2212 也可作负号）
	offsetZoneRE = regexp.MustCompile(`^([+\-\x{2212}])(\d{2})(?::?(\d{2}))?$`)
)

// LoadZone 按 Temporal 的规则解析时区：IANA 名称（不区分大小写）或 ±HH:MM 形式的固定偏移。
func LoadZone(name string) (*time.Location, error) {
	if v, ok := zoneCache.Load(name); ok {
		return v.(*time.Location), nil
	}
	loc, err := loadZone(name)
	if err != nil {
		return nil, err
	}
	zoneCache.Store(name, loc)
	return loc, nil
}

func loadZone(name string) (*time.Location, error) {
	if m := offsetZoneRE.FindStringSubmatch(name); m != nil {
		h, mm := atoi(m[2]), 0
		if m[3] != "" {
			mm = atoi(m[3])
		}
		if h > 23 || mm > 59 {
			return nil, fmt.Errorf("无效的时区 %q", name)
		}
		off := h*3600 + mm*60
		if m[1] != "+" {
			off = -off
		}
		return time.FixedZone(name, off), nil
	}
	canonical, ok := zoneNamesLower[strings.ToLower(name)]
	if !ok {
		return nil, fmt.Errorf("无效的时区 %q", name)
	}
	loc, err := time.LoadLocation(canonical)
	if err != nil {
		return nil, fmt.Errorf("无效的时区 %q: %w", name, err)
	}
	return loc, nil
}

// IsValidTimeZone 判断时区名是否可用，对应 settings.ts 的 isValidTimeZone。
func IsValidTimeZone(name string) bool {
	_, err := LoadZone(name)
	return err == nil
}

func offsetAt(loc *time.Location, t time.Time) int {
	_, off := t.In(loc).Zone()
	return off
}

// possibleInstants 返回墙上时间 w 在 loc 中对应的所有时间点（升序）：
// 正常为 1 个；夏令时重叠为 2 个；落在缺口里为 0 个。对应 Temporal 的 GetPossibleEpochNanoseconds。
func possibleInstants(loc *time.Location, w wallTime) []time.Time {
	wu := w.asUTC()
	// 偏移不会超过 ±24 小时：收集这个窗口内出现过的所有偏移，逐个验证
	offsets := map[int]bool{}
	t := wu.Add(-25 * time.Hour)
	limit := wu.Add(25 * time.Hour)
	for i := 0; i < 64 && t.Before(limit); i++ {
		offsets[offsetAt(loc, t)] = true
		_, end := t.In(loc).ZoneBounds()
		if end.IsZero() || !end.After(t) {
			break
		}
		t = end
	}
	var out []time.Time
	for off := range offsets {
		cand := wu.Add(-time.Duration(off) * time.Second)
		if offsetAt(loc, cand) == off {
			out = append(out, cand)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Before(out[j]) })
	return out
}

// zonedCompatible 对应 Temporal 的 "compatible" 消歧：重叠取较早的时间点；
// 落在缺口里时把墙上时间顺延缺口长度，再取较晚的时间点。
func zonedCompatible(loc *time.Location, w wallTime) (time.Time, error) {
	possible := possibleInstants(loc, w)
	if len(possible) > 0 {
		return possible[0], nil
	}
	wu := w.asUTC()
	before := offsetAt(loc, wu.Add(-24*time.Hour))
	after := offsetAt(loc, wu.Add(24*time.Hour))
	later := wallOf(wu.Add(time.Duration(after-before) * time.Second))
	possible = possibleInstants(loc, later)
	if len(possible) == 0 {
		return time.Time{}, fmt.Errorf("无法在时区 %s 中确定 %v", loc, w)
	}
	return possible[len(possible)-1], nil
}

// startOfDay 对应 Temporal 的 GetStartOfDay：当天 00:00 存在时取它（重叠取较早），
// 00:00 落在缺口里时取缺口结束的时间点。
func startOfDay(loc *time.Location, d PlainDate) (time.Time, error) {
	w := wallTime{year: d.Year, month: d.Month, day: d.Day}
	if possible := possibleInstants(loc, w); len(possible) > 0 {
		return possible[0], nil
	}
	t := w.asUTC().Add(-24 * time.Hour)
	_, end := t.In(loc).ZoneBounds()
	if end.IsZero() {
		return time.Time{}, fmt.Errorf("无法在时区 %s 中确定 %v 的开始", loc, d)
	}
	return end, nil
}

// zonedAt 把某天某个墙上时间按 compatible 规则换算成时间点（用于"提前 N 天上午 9 点"）。
func zonedAt(timeZone string, d PlainDate, hour, minute int) (time.Time, error) {
	loc, err := LoadZone(timeZone)
	if err != nil {
		return time.Time{}, err
	}
	return zonedCompatible(loc, wallTime{year: d.Year, month: d.Month, day: d.Day, hour: hour, minute: minute})
}
