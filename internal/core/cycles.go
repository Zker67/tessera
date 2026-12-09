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
	return addAnchoredMonths(base, months, anchor, base.Day)
}

// addAnchoredMonths 同 AddCalendarMonths，但 same_day 时回到 anchorDay（短月取月末），
// 这样 1/31 → 2/28 之后下一期仍是 3/31，不会越推越早（SV3）。
func addAnchoredMonths(base PlainDate, months int, anchor string, anchorDay int) PlainDate {
	y, m := balanceYearMonth(base.Year, base.Month+months)
	last := DaysInMonth(y, m)
	day := min(max(anchorDay, base.Day), last)
	if anchor == "month_end" {
		day = last
	}
	return PlainDate{Year: y, Month: m, Day: day}
}

// NextCycleDates 从基准日推算后续 count 期的日期，每期都从基准日计算，不累积误差。
func NextCycleDates(base PlainDate, stepMonths int, anchor string, count int) []PlainDate {
	return nextAnchoredDates(base, stepMonths, anchor, base.Day, count)
}

func nextAnchoredDates(base PlainDate, stepMonths int, anchor string, anchorDay, count int) []PlainDate {
	out := make([]PlainDate, 0, count)
	for i := 1; i <= count; i++ {
		out = append(out, addAnchoredMonths(base, stepMonths*i, anchor, anchorDay))
	}
	return out
}

// cycleAnchorDay 返回 same_day 订阅的锚点日：取开始日期（没有时取激活日期）的日。
// 只有当前扣费日 base 与这个锚点相符（base 的日等于锚点日，或 base 在短月月末而锚点日更大）时才采用；
// 用户把扣费日改到别的日子后，以 base 自己的日为准。
func cycleAnchorDay(sub *Subscription, base PlainDate, tz string) int {
	from := sub.StartAt
	if !truthy(from) {
		from = sub.ActivatedAt
	}
	if !truthy(from) {
		return base.Day
	}
	start, err := FlexToPlainDate(*from, tz)
	if err != nil {
		return base.Day
	}
	if start.Day == base.Day || (start.Day > base.Day && base.Day == DaysInMonth(base.Year, base.Month)) {
		return start.Day
	}
	return base.Day
}

// PreviewCycleDates 是新建 / 编辑表单用的期次预览（SV11）：从 base 起按周期推算后续 count 期，
// same_day 的锚点日取 start（没有时取 base 的日）。
func PreviewCycleDates(cycle string, customMonths *int64, anchor string, base PlainDate, start *PlainDate, count int) ([]PlainDate, bool) {
	months, ok := CycleMonths(cycle, customMonths)
	if !ok {
		return nil, false
	}
	if anchor == "" {
		anchor = "same_day"
	}
	anchorDay := base.Day
	if start != nil && (start.Day == base.Day || (start.Day > base.Day && base.Day == DaysInMonth(base.Year, base.Month))) {
		anchorDay = start.Day
	}
	return nextAnchoredDates(base, months, anchor, anchorDay, count), true
}

var cyclePreviewSchema = strict(
	field("billing_cycle", zenum(BillingCycleValues)),
	field("billing_cycle_months", optInt(1)),
	field("cycle_anchor", zopt(znull(zenum(CycleAnchorValues)))),
	field("base_date", flexDate()),
	field("start_at", optDate()),
	field("count", zopt(znum().int().min(1).max(24))),
)

// CyclePreviewResult 是新建 / 编辑表单的期次预览：从 base_date（下次扣费日）起推算之后几次扣费日。
// 周期没有月数（一次性、未知等）时 supported 为 false、dates 为空。
type CyclePreviewResult struct {
	Supported bool     `json:"supported"`
	Base      string   `json:"base"`
	Anchor    string   `json:"anchor"`
	Dates     []string `json:"dates"`
	Note      string   `json:"note"`
}

// PreviewCycle 是只读的期次预览（SV11），不读写数据库。
func PreviewCycle(c *Ctx, input any) (*CyclePreviewResult, error) {
	data, err := parsePlain(cyclePreviewSchema, input)
	if err != nil {
		return nil, err
	}
	settings, err := getSettings(c)
	if err != nil {
		return nil, err
	}
	base, err := FlexToPlainDate(data.Value("base_date").(string), settings.TimeZone)
	if err != nil {
		return nil, err
	}
	var start *PlainDate
	if s, ok := data.Value("start_at").(string); ok && s != "" {
		d, err := FlexToPlainDate(s, settings.TimeZone)
		if err != nil {
			return nil, err
		}
		start = &d
	}
	var months *int64
	if f, ok := data.Value("billing_cycle_months").(float64); ok {
		m := int64(f)
		months = &m
	}
	anchor, _ := data.Value("cycle_anchor").(string)
	if anchor == "" {
		anchor = "same_day"
	}
	count := 3
	if f, ok := data.Value("count").(float64); ok {
		count = int(f)
	}
	out := &CyclePreviewResult{Base: base.String(), Anchor: anchor, Dates: []string{},
		Note: "按计费周期和对齐规则推算的后续扣费日，仅供参考，不代表供应商已确认"}
	dates, ok := PreviewCycleDates(data.Value("billing_cycle").(string), months, anchor, base, start, count)
	if !ok {
		out.Note = "这个计费周期没有固定月数，无法推算后续扣费日"
		return out, nil
	}
	out.Supported = true
	for _, d := range dates {
		out.Dates = append(out.Dates, d.String())
	}
	return out, nil
}
