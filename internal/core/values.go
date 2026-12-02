package core

import (
	"crypto/rand"
	"errors"
	"fmt"
	"math/big"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/Zker67/tessera/internal/jscompat"
)

// ---------- 记录标识 ----------

const crockford = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"

var idState struct {
	sync.Mutex
	ms     int64
	random [16]byte // 每位取值 0–31
}

// NewID 生成 "<前缀>_<ULID>"，例如 sub_01K8...：10 位毫秒时间 + 16 位随机，Crockford Base32。
// 与 Node 版格式相同；另外保证同一进程内严格递增（同一毫秒内随机部分加一），
// 所以按 ID 排序就是创建顺序。
func NewID(prefix string) string {
	idState.Lock()
	defer idState.Unlock()
	now := time.Now().UnixMilli()
	switch {
	case now > idState.ms:
		idState.ms = now
		fillRandom(&idState.random)
	case !incrementRandom(&idState.random):
		// 同一毫秒内随机部分用尽（几乎不可能），借用下一毫秒
		idState.ms++
		fillRandom(&idState.random)
	}
	var b strings.Builder
	b.Grow(len(prefix) + 27)
	b.WriteString(prefix)
	b.WriteByte('_')
	var timePart [10]byte
	t := idState.ms
	for i := 9; i >= 0; i-- {
		timePart[i] = crockford[t%32]
		t /= 32
	}
	b.Write(timePart[:])
	for _, r := range idState.random {
		b.WriteByte(crockford[r])
	}
	return b.String()
}

func fillRandom(r *[16]byte) {
	if _, err := rand.Read(r[:]); err != nil {
		panic(fmt.Sprintf("读取随机数失败: %v", err))
	}
	for i := range r {
		r[i] %= 32
	}
}

func incrementRandom(r *[16]byte) bool {
	for i := 15; i >= 0; i-- {
		if r[i] < 31 {
			r[i]++
			return true
		}
		r[i] = 0
	}
	return false
}

// ---------- 灵活精度日期 ----------
// 字符串格式本身表达精度：
//   2027-12-31                  只有日期
//   2027-12-31T10:00[:00]       有时间，时区未知
//   2027-12-31T10:00[:00]+08:00 / Z  有明确时区

// DatePrecision 是日期精度。
type DatePrecision string

// 三种精度。
const (
	PrecisionDate   DatePrecision = "date"
	PrecisionLocal  DatePrecision = "datetime_local"
	PrecisionOffset DatePrecision = "datetime_offset"
)

var (
	dateRE   = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}$`)
	localRE  = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$`)
	offsetRE = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$`)
)

// DatePrecisionOf 只按格式判断精度（不校验日期是否存在），对应 datePrecision。
func DatePrecisionOf(value string) (DatePrecision, bool) {
	switch {
	case dateRE.MatchString(value):
		return PrecisionDate, true
	case localRE.MatchString(value):
		return PrecisionLocal, true
	case offsetRE.MatchString(value):
		return PrecisionOffset, true
	}
	return "", false
}

// flexValue 是解析后的灵活日期。
type flexValue struct {
	precision DatePrecision
	wall      wallTime // 日期与（可能的）时间，按字面值
	offsetSec int      // 只对 datetime_offset 有意义
}

// wallTime 是不带时区的日期时间（对应 Temporal.PlainDateTime）。
type wallTime struct {
	year, month, day           int
	hour, minute, second, nsec int
}

func (w wallTime) date() PlainDate { return PlainDate{Year: w.year, Month: w.month, Day: w.day} }

// asUTC 把墙上时间按 UTC 解释，用于时间运算。
func (w wallTime) asUTC() time.Time {
	return time.Date(w.year, time.Month(w.month), w.day, w.hour, w.minute, w.second, w.nsec, time.UTC)
}

func wallOf(t time.Time) wallTime {
	return wallTime{t.Year(), int(t.Month()), t.Day(), t.Hour(), t.Minute(), t.Second(), t.Nanosecond()}
}

var errInvalidFlexDate = errors.New("无效的日期")

func atoi(s string) int {
	n, _ := strconv.Atoi(s)
	return n
}

// parseFlex 按 Temporal 的规则解析并校验：月日必须存在，时 0–23、分 0–59，秒 60 视为 59，
// 小数秒最多 9 位，时区偏移的时 0–23、分 0–59。
func parseFlex(value string) (flexValue, error) {
	precision, ok := DatePrecisionOf(value)
	if !ok {
		return flexValue{}, errInvalidFlexDate
	}
	w := wallTime{year: atoi(value[0:4]), month: atoi(value[5:7]), day: atoi(value[8:10])}
	if w.month < 1 || w.month > 12 || w.day < 1 || w.day > DaysInMonth(w.year, w.month) {
		return flexValue{}, errInvalidFlexDate
	}
	fv := flexValue{precision: precision, wall: w}
	if precision == PrecisionDate {
		return fv, nil
	}
	rest := value[11:]
	fv.wall.hour = atoi(rest[0:2])
	fv.wall.minute = atoi(rest[3:5])
	rest = rest[5:]
	if strings.HasPrefix(rest, ":") {
		fv.wall.second = atoi(rest[1:3])
		rest = rest[3:]
		if strings.HasPrefix(rest, ".") {
			end := 1
			for end < len(rest) && rest[end] >= '0' && rest[end] <= '9' {
				end++
			}
			frac := rest[1:end]
			if len(frac) > 9 {
				return flexValue{}, errInvalidFlexDate
			}
			fv.wall.nsec = atoi(frac + strings.Repeat("0", 9-len(frac)))
			rest = rest[end:]
		}
	}
	if fv.wall.hour > 23 || fv.wall.minute > 59 || fv.wall.second > 60 {
		return flexValue{}, errInvalidFlexDate
	}
	if fv.wall.second == 60 {
		fv.wall.second = 59
	}
	if precision == PrecisionOffset && rest != "Z" {
		oh, om := atoi(rest[1:3]), atoi(rest[4:6])
		if oh > 23 || om > 59 {
			return flexValue{}, errInvalidFlexDate
		}
		fv.offsetSec = oh*3600 + om*60
		if rest[0] == '-' {
			fv.offsetSec = -fv.offsetSec
		}
	}
	return fv, nil
}

// IsValidFlexDate 校验灵活日期：格式和日期本身都要有效。
func IsValidFlexDate(value string) bool {
	_, err := parseFlex(value)
	return err == nil
}

// FlexDateMessage 是日期格式错误的提示。
const FlexDateMessage = "日期格式应为 YYYY-MM-DD、YYYY-MM-DDTHH:mm 或带时区偏移的 ISO 时间"

// Edge 决定只有日期的值取当天开始还是结束。
type Edge int

// 只有日期时取当天开始（EdgeStart）或结束前 1 纳秒（EdgeEnd，例如有效期截止）。
const (
	EdgeStart Edge = iota
	EdgeEnd
)

// FlexToInstant 把灵活日期换算成时间点（UTC），对应 flexToInstant：
// 带偏移的按偏移；没有时区的按 timeZone 换算（夏令时缺口和重叠按 Temporal 的 compatible 规则）；
// 只有日期时取当天开始或当天结束前 1 纳秒。
func FlexToInstant(value, timeZone string, edge Edge) (time.Time, error) {
	fv, err := parseFlex(value)
	if err != nil {
		return time.Time{}, fmt.Errorf("无法换算日期 %q: %w", value, err)
	}
	if fv.precision == PrecisionOffset {
		return fv.wall.asUTC().Add(-time.Duration(fv.offsetSec) * time.Second), nil
	}
	loc, err := LoadZone(timeZone)
	if err != nil {
		return time.Time{}, err
	}
	if fv.precision == PrecisionLocal {
		return zonedCompatible(loc, fv.wall)
	}
	start, err := startOfDay(loc, fv.wall.date())
	if err != nil {
		return time.Time{}, err
	}
	if edge == EdgeStart {
		return start, nil
	}
	// start.add({ days: 1 }).subtract({ nanoseconds: 1 })：按墙上时间加一天，再减 1 纳秒
	w := wallOf(start.In(loc))
	next := w.date().AddDays(1)
	w.year, w.month, w.day = next.Year, next.Month, next.Day
	end, err := zonedCompatible(loc, w)
	if err != nil {
		return time.Time{}, err
	}
	return end.Add(-time.Nanosecond), nil
}

// FlexToPlainDate 取灵活日期在 timeZone 下的日历日期，对应 flexToPlainDate。
func FlexToPlainDate(value, timeZone string) (PlainDate, error) {
	fv, err := parseFlex(value)
	if err != nil {
		return PlainDate{}, fmt.Errorf("无法换算日期 %q: %w", value, err)
	}
	if fv.precision != PrecisionOffset {
		return fv.wall.date(), nil
	}
	loc, err := LoadZone(timeZone)
	if err != nil {
		return PlainDate{}, err
	}
	inst := fv.wall.asUTC().Add(-time.Duration(fv.offsetSec) * time.Second)
	return PlainDateOf(inst.In(loc)), nil
}

// DateDesc 是视图里日期字段的描述：原值、精度、换算时推定的时区。
type DateDesc struct {
	Value     string  `json:"value"`
	Precision *string `json:"precision"`
	// 没有时区的值，在换算时采用默认时区；这是推定，不是供应商确认的信息
	TimeZoneAssumed *string `json:"time_zone_assumed"`
}

// DescribeDate 对应 describeDate：value 为 nil 时返回 nil。
func DescribeDate(value *string, defaultTimeZone string) *DateDesc {
	if value == nil {
		return nil
	}
	d := &DateDesc{Value: *value}
	precision, ok := DatePrecisionOf(*value)
	if ok {
		p := string(precision)
		d.Precision = &p
	}
	if precision != PrecisionOffset {
		tz := defaultTimeZone
		d.TimeZoneAssumed = &tz
	}
	return d
}

// FormatInstant 与 Temporal.Instant#toString 一致：UTC，秒必写，小数秒去掉末尾的 0；
// 年份超出 0000–9999 时写成 ±YYYYYY。
func FormatInstant(t time.Time) string {
	t = t.UTC()
	var b strings.Builder
	b.WriteString(formatYear(t.Year()))
	fmt.Fprintf(&b, "-%02d-%02dT%02d:%02d:%02d", int(t.Month()), t.Day(), t.Hour(), t.Minute(), t.Second())
	if ns := t.Nanosecond(); ns != 0 {
		frac := strings.TrimRight(fmt.Sprintf("%09d", ns), "0")
		b.WriteByte('.')
		b.WriteString(frac)
	}
	b.WriteByte('Z')
	return b.String()
}

func formatYear(y int) string {
	if y >= 0 && y <= 9999 {
		return fmt.Sprintf("%04d", y)
	}
	if y < 0 {
		return fmt.Sprintf("-%06d", -y)
	}
	return fmt.Sprintf("+%06d", y)
}

// ParseInstant 解析 Temporal.Instant 格式（带 Z 或偏移的 ISO 时间）。
func ParseInstant(value string) (time.Time, error) {
	fv, err := parseFlex(value)
	if err != nil || fv.precision != PrecisionOffset {
		return time.Time{}, fmt.Errorf("无效的时间点 %q", value)
	}
	return fv.wall.asUTC().Add(-time.Duration(fv.offsetSec) * time.Second), nil
}

// ---------- 日历日期 ----------

// PlainDate 是日历日期（对应 Temporal.PlainDate）。
type PlainDate struct {
	Year, Month, Day int
}

// PlainDateOf 取时间在其所在时区的日期。
func PlainDateOf(t time.Time) PlainDate {
	return PlainDate{Year: t.Year(), Month: int(t.Month()), Day: t.Day()}
}

// ParsePlainDate 解析 YYYY-MM-DD。
func ParsePlainDate(s string) (PlainDate, error) {
	fv, err := parseFlex(s)
	if err != nil || fv.precision != PrecisionDate {
		return PlainDate{}, fmt.Errorf("无效的日期 %q", s)
	}
	return fv.wall.date(), nil
}

func (d PlainDate) String() string {
	return fmt.Sprintf("%s-%02d-%02d", formatYear(d.Year), d.Month, d.Day)
}

// YearMonthString 对应 toPlainYearMonth().toString()：YYYY-MM。
func (d PlainDate) YearMonthString() string {
	return fmt.Sprintf("%s-%02d", formatYear(d.Year), d.Month)
}

func (d PlainDate) asUTC() time.Time {
	return time.Date(d.Year, time.Month(d.Month), d.Day, 0, 0, 0, 0, time.UTC)
}

// AddDays 加减天数。
func (d PlainDate) AddDays(n int) PlainDate {
	return PlainDateOf(d.asUTC().AddDate(0, 0, n))
}

// Compare 比较两个日期：-1、0、1。
func (d PlainDate) Compare(o PlainDate) int {
	switch {
	case d.Year != o.Year:
		return sign(d.Year - o.Year)
	case d.Month != o.Month:
		return sign(d.Month - o.Month)
	}
	return sign(d.Day - o.Day)
}

func (d PlainDate) epochDays() int {
	return int(d.asUTC().Unix() / 86400)
}

func sign(n int) int {
	switch {
	case n < 0:
		return -1
	case n > 0:
		return 1
	}
	return 0
}

// DaysInMonth 返回某年某月的天数。
func DaysInMonth(year, month int) int {
	return time.Date(year, time.Month(month)+1, 0, 0, 0, 0, 0, time.UTC).Day()
}

// balanceYearMonth 对应 Temporal 的 BalanceISOYearMonth。
func balanceYearMonth(year, month int) (int, int) {
	m := month - 1
	year += floorDiv(m, 12)
	month = m - floorDiv(m, 12)*12 + 1
	return year, month
}

func floorDiv(a, b int) int {
	q := a / b
	if (a%b != 0) && ((a < 0) != (b < 0)) {
		q--
	}
	return q
}

// untilMonths 对应 a.until(b, { largestUnit: "months" })，返回 (months, days)。
// 按 Temporal 的 DifferenceISODate 计算：先找不越过 b 的最大整月数（比较时日不截断），
// 再从截断到月末的中间日期数剩余天数。
func untilMonths(one, two PlainDate) (int, int) {
	s := two.Compare(one)
	if s == 0 {
		return 0, 0
	}
	years, months := 0, 0
	candidateYears := two.Year - one.Year
	if candidateYears != 0 {
		candidateYears -= s
	}
	for !isoDateSurpasses(s, one.Year+candidateYears, one.Month, one.Day, two) {
		years = candidateYears
		candidateYears += s
	}
	candidateMonths := s
	iy, im := balanceYearMonth(one.Year+years, one.Month+candidateMonths)
	for !isoDateSurpasses(s, iy, im, one.Day, two) {
		months = candidateMonths
		candidateMonths += s
		iy, im = balanceYearMonth(iy, im+s)
	}
	months += years * 12
	iy, im = balanceYearMonth(one.Year, one.Month+months)
	constrained := PlainDate{Year: iy, Month: im, Day: min(one.Day, DaysInMonth(iy, im))}
	return months, two.epochDays() - constrained.epochDays()
}

func isoDateSurpasses(s, y1, m1, d1 int, two PlainDate) bool {
	switch {
	case y1 != two.Year:
		return s*(y1-two.Year) > 0
	case m1 != two.Month:
		return s*(m1-two.Month) > 0
	case d1 != two.Day:
		return s*(d1-two.Day) > 0
	}
	return false
}

// ---------- 金额（十进制字符串 + big.Int 定点运算） ----------

// DecimalScale 是金额的小数位数上限。
const DecimalScale = 6

var (
	scaleFactor = big.NewInt(1_000_000)
	decimalRE   = regexp.MustCompile(`^-?\d+(\.\d+)?$`)
)

// DecimalMessage 和 DecimalScaleMessage 是金额格式错误的提示。
const (
	DecimalMessage      = "金额应为十进制数字，例如 12.5"
	DecimalScaleMessage = "小数最多 6 位"
)

// ToUnits 把十进制字符串转换成百万分之一单位的整数，对应 toUnits（含其对非常规输入的处理）。
func ToUnits(value string) (*big.Int, error) {
	negative := strings.HasPrefix(value, "-")
	if negative {
		value = value[1:]
	}
	parts := strings.Split(value, ".")
	intPart := parts[0]
	frac := ""
	if len(parts) > 1 {
		frac = parts[1]
	}
	ip, err := jsBigInt(intPart)
	if err != nil {
		return nil, err
	}
	if len(frac) < DecimalScale {
		frac += strings.Repeat("0", DecimalScale-len(frac))
	}
	fp, err := jsBigInt(frac)
	if err != nil {
		return nil, err
	}
	units := new(big.Int).Mul(ip, scaleFactor)
	units.Add(units, fp)
	if negative {
		units.Neg(units)
	}
	return units, nil
}

// mustUnits 用于已经通过校验的金额。
func mustUnits(value string) *big.Int {
	u, err := ToUnits(value)
	if err != nil {
		panic(err)
	}
	return u
}

// jsBigInt 复现 BigInt(string)：去掉首尾空白，空串为 0，支持 0x/0o/0b 和十进制正负号。
func jsBigInt(s string) (*big.Int, error) {
	s = jscompat.Trim(s)
	if s == "" {
		return new(big.Int), nil
	}
	base := 10
	if len(s) > 2 && s[0] == '0' {
		switch s[1] {
		case 'x', 'X':
			base = 16
		case 'o', 'O':
			base = 8
		case 'b', 'B':
			base = 2
		}
		if base != 10 {
			s = s[2:]
		}
	}
	if base == 10 {
		digits := strings.TrimPrefix(strings.TrimPrefix(s, "+"), "-")
		if digits == "" || strings.Trim(digits, "0123456789") != "" {
			return nil, fmt.Errorf("无法把 %q 转换成整数", s)
		}
	}
	n, ok := new(big.Int).SetString(s, base)
	if !ok {
		return nil, fmt.Errorf("无法把 %q 转换成整数", s)
	}
	return n, nil
}

// FromUnits 把单位整数写回十进制字符串，至少保留 minFraction 位小数，对应 fromUnits。
func FromUnits(units *big.Int, minFraction int) string {
	negative := units.Sign() < 0
	abs := new(big.Int).Abs(units)
	intPart, rem := new(big.Int).QuoRem(abs, scaleFactor, new(big.Int))
	frac := rem.String()
	if len(frac) < DecimalScale {
		frac = strings.Repeat("0", DecimalScale-len(frac)) + frac
	}
	frac = strings.TrimRight(frac, "0")
	if len(frac) < minFraction {
		frac += strings.Repeat("0", minFraction-len(frac))
	}
	var b strings.Builder
	if negative {
		b.WriteByte('-')
	}
	b.WriteString(intPart.String())
	if frac != "" {
		b.WriteByte('.')
		b.WriteString(frac)
	}
	return b.String()
}

// NormalizeDecimal 规范化金额写法：至少两位小数，去掉多余的 0。
func NormalizeDecimal(value string) (string, error) {
	u, err := ToUnits(value)
	if err != nil {
		return "", err
	}
	return FromUnits(u, 2), nil
}

// RoundUnits 四舍五入（远离 0）到 digits 位小数，用于月均折算等派生值。
func RoundUnits(units *big.Int, digits int) *big.Int {
	step := new(big.Int).Exp(big.NewInt(10), big.NewInt(int64(DecimalScale-digits)), nil)
	half := new(big.Int).Quo(step, big.NewInt(2))
	adjusted := new(big.Int)
	if units.Sign() >= 0 {
		adjusted.Add(units, half)
	} else {
		adjusted.Sub(units, half)
	}
	adjusted.Quo(adjusted, step)
	return adjusted.Mul(adjusted, step)
}

// DivideUnits 除以一个数（例如月数），结果四舍五入到单位，对应 divideUnits：
// 除数先乘 1e6 并按 Math.round 取整，再做整数除法。
func DivideUnits(units *big.Int, divisor float64) (*big.Int, error) {
	df := jscompat.MathRound(divisor * 1_000_000)
	if !jscompat.IsInteger(df) {
		return nil, fmt.Errorf("无法用 %v 做除数", divisor)
	}
	d, _ := big.NewFloat(df).Int(nil)
	if d.Sign() == 0 {
		return nil, errors.New("除数为 0")
	}
	scaled := new(big.Int).Mul(units, scaleFactor)
	half := new(big.Int).Quo(d, big.NewInt(2))
	if scaled.Sign() >= 0 {
		scaled.Add(scaled, half)
	} else {
		scaled.Sub(scaled, half)
	}
	return scaled.Quo(scaled, d), nil
}
