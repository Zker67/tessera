package core

// CycleMonths 返回计费周期的月数：monthly 为 1，yearly 为 12，custom 取 customMonths（必须大于 0）；
// 其他周期没有月数，返回 0 和 false。
func CycleMonths(cycle string, customMonths *int64) (int, bool) {
	switch cycle {
	case "monthly":
		return 1, true
	case "yearly":
		return 12, true
	case "custom":
		if customMonths != nil && *customMonths > 0 {
			return int(*customMonths), true
		}
	}
	return 0, false
}

// AddCalendarMonths 按日历月推算，不用固定天数（RULE-019、AC-009）。
// same_day：保持基准日，短月取月末；month_end：始终对齐月末。
// 不使用 time.AddDate，它会把 1 月 31 日加一个月算成 3 月 3 日。
func AddCalendarMonths(base PlainDate, months int, anchor string) PlainDate {
	y, m := balanceYearMonth(base.Year, base.Month+months)
	last := DaysInMonth(y, m)
	day := min(base.Day, last)
	if anchor == "month_end" {
		day = last
	}
	return PlainDate{Year: y, Month: m, Day: day}
}

// NextCycleDates 从基准日推算后续 count 期的日期，每期都从基准日计算，不累积误差。
func NextCycleDates(base PlainDate, stepMonths int, anchor string, count int) []PlainDate {
	out := make([]PlainDate, 0, count)
	for i := 1; i <= count; i++ {
		out = append(out, AddCalendarMonths(base, stepMonths*i, anchor))
	}
	return out
}
