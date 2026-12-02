package jscompat

import (
	"math"
	"strconv"
	"strings"
)

func isNonFinite(f float64) bool { return math.IsNaN(f) || math.IsInf(f, 0) }

// NumberToString 与 JavaScript 的 String(number) 完全一致（ECMAScript Number::toString）：
// 最短可往返的十进制数字；指数在 [-6, 21) 之外时使用 1e+21、1.5e-7 这样的写法；-0 写成 "0"。
func NumberToString(f float64) string {
	switch {
	case math.IsNaN(f):
		return "NaN"
	case math.IsInf(f, 1):
		return "Infinity"
	case math.IsInf(f, -1):
		return "-Infinity"
	case f == 0:
		return "0"
	}
	sign := ""
	if f < 0 {
		sign = "-"
		f = -f
	}
	// 'e' 格式给出最短往返数字：d.ddddde±XX
	s := strconv.FormatFloat(f, 'e', -1, 64)
	epos := strings.IndexByte(s, 'e')
	mant, expPart := s[:epos], s[epos+1:]
	digits := strings.Replace(mant, ".", "", 1)
	exp, _ := strconv.Atoi(expPart)
	k := len(digits)
	n := exp + 1 // 数值 = 0.digits × 10^n
	switch {
	case k <= n && n <= 21:
		return sign + digits + strings.Repeat("0", n-k)
	case 0 < n && n <= 21:
		return sign + digits[:n] + "." + digits[n:]
	case -6 < n && n <= 0:
		return sign + "0." + strings.Repeat("0", -n) + digits
	}
	e := n - 1
	es := "+"
	if e < 0 {
		es = "-"
		e = -e
	}
	if k == 1 {
		return sign + digits + "e" + es + strconv.Itoa(e)
	}
	return sign + digits[:1] + "." + digits[1:] + "e" + es + strconv.Itoa(e)
}

// IsSafeInteger 对应 Number.isSafeInteger。
func IsSafeInteger(f float64) bool {
	return IsInteger(f) && math.Abs(f) <= 9007199254740991
}

// IsInteger 对应 Number.isInteger。
func IsInteger(f float64) bool {
	return !isNonFinite(f) && math.Trunc(f) == f
}

// MathRound 对应 Math.round：取最接近的整数，恰好一半时向 +∞ 取整。
func MathRound(x float64) float64 {
	if isNonFinite(x) || x == 0 {
		return x
	}
	r := math.Floor(x)
	if x-r >= 0.5 {
		r++
	}
	return r
}
