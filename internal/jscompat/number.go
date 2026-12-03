package jscompat

import (
	"errors"
	"math"
	"math/big"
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

// StringToNumber 与 JavaScript 的 Number(string) 一致（ECMAScript StringToNumber）：
// 去掉首尾空白后，空串为 0；接受十进制（可带正负号、小数点、指数）、Infinity，
// 以及不带符号的 0x / 0o / 0b 前缀整数；其他写法为 NaN。
func StringToNumber(s string) float64 {
	s = Trim(s)
	if s == "" {
		return 0
	}
	if len(s) > 2 && s[0] == '0' {
		base := 0
		switch s[1] {
		case 'x', 'X':
			base = 16
		case 'o', 'O':
			base = 8
		case 'b', 'B':
			base = 2
		}
		if base != 0 {
			return parseRadix(s[2:], base)
		}
	}
	body := s
	sign := 1.0
	switch body[0] {
	case '+':
		body = body[1:]
	case '-':
		sign = -1
		body = body[1:]
	}
	if body == "Infinity" {
		return math.Inf(int(sign))
	}
	if !isDecimalLiteral(body) {
		return math.NaN()
	}
	f, err := strconv.ParseFloat(body, 64)
	if err != nil {
		var ne *strconv.NumError
		if !errors.As(err, &ne) || !errors.Is(ne.Err, strconv.ErrRange) {
			return math.NaN()
		}
	}
	return sign * f
}

// isDecimalLiteral 判断 StrUnsignedDecimalLiteral：digits[.digits][e±digits]、.digits[e±digits]、digits.。
func isDecimalLiteral(s string) bool {
	i, n := 0, len(s)
	intDigits := 0
	for i < n && s[i] >= '0' && s[i] <= '9' {
		i++
		intDigits++
	}
	fracDigits := 0
	if i < n && s[i] == '.' {
		i++
		for i < n && s[i] >= '0' && s[i] <= '9' {
			i++
			fracDigits++
		}
	}
	if intDigits == 0 && fracDigits == 0 {
		return false
	}
	if i < n && (s[i] == 'e' || s[i] == 'E') {
		i++
		if i < n && (s[i] == '+' || s[i] == '-') {
			i++
		}
		expDigits := 0
		for i < n && s[i] >= '0' && s[i] <= '9' {
			i++
			expDigits++
		}
		if expDigits == 0 {
			return false
		}
	}
	return i == n
}

// parseRadix 解析 0x / 0o / 0b 之后的数字（不允许分隔符和符号），超出精度时按最近值舍入。
func parseRadix(digits string, base int) float64 {
	if digits == "" {
		return math.NaN()
	}
	v := new(big.Int)
	if _, ok := v.SetString(digits, base); !ok || strings.ContainsAny(digits, "_+-") {
		return math.NaN()
	}
	f, _ := new(big.Float).SetInt(v).Float64()
	return f
}
