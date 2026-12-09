package core

import (
	"math"
	"regexp"
	"strconv"
	"strings"

	"github.com/Zker67/tessera/internal/jscompat"
)

// 字段构造函数，与 Node 版 fields.ts、values.ts 中的 Zod schema 一一对应。

func itoa(i int) string { return strconv.Itoa(i) }

// optText(max)：可空文本，先检查原始长度，再去掉首尾空白，空字符串视为清空（null）。
func optText(max int) zSchema {
	return zopt(znull(zpipe(zstr().max(max), ztransform(func(v any) any {
		t := jscompat.Trim(v.(string))
		if t == "" {
			return nil
		}
		return t
	}))))
}

// reqText(max)：必填文本，去掉首尾空白后不能为空。
func reqText(max int) *zString { return zstr().trim().min(1, "不能为空").max(max) }

var urlRE = regexp.MustCompile(`^(?i:https?)://`)

// isHTTPURL 对应 /^https?:\/\/\S+$/i：协议不区分大小写，其后至少一个非空白字符且全部非空白
// （空白按 JavaScript 的 \s 定义，包含全角空格）。
func isHTTPURL(s string) bool {
	loc := urlRE.FindStringIndex(s)
	if loc == nil {
		return false
	}
	rest := s[loc[1]:]
	if rest == "" {
		return false
	}
	return !strings.ContainsFunc(rest, jscompat.IsSpace)
}

// optURL()：去掉首尾空白，空字符串视为清空；其余必须是 http(s) 链接。
func optURL() zSchema {
	pipe := zpipe(zstr().trim(), ztransform(func(v any) any {
		if v.(string) == "" {
			return nil
		}
		return v
	})).refine(func(v any) bool {
		s, ok := v.(string)
		return !ok || isHTTPURL(s)
	}, "应为 http(s) 链接")
	return zopt(znull(pipe))
}

var (
	presetKeyRE  = regexp.MustCompile(`^[a-z0-9_]+$`)
	brandColorRE = regexp.MustCompile(`^#[0-9A-Fa-f]{6}$`)
)

// optPattern：去掉首尾空白，空字符串视为清空；其余必须匹配 re 且不超过 max 个字符。
func optPattern(re *regexp.Regexp, max int, message string) zSchema {
	pipe := zpipe(zstr().max(max).trim(), ztransform(func(v any) any {
		if v.(string) == "" {
			return nil
		}
		return v
	})).refine(func(v any) bool {
		s, ok := v.(string)
		return !ok || re.MatchString(s)
	}, message)
	return zopt(znull(pipe))
}

// flexDate()：灵活精度日期（不去空白）。
func flexDate() *zString {
	return zstr().refine(IsValidFlexDate, FlexDateMessage)
}

func optDate() zSchema { return zopt(znull(flexDate())) }

// decimal()：金额。数字先按 String() 转成字符串，字符串去掉首尾空白；
// 必须是十进制写法且最多 6 位小数，最后规范化为至少两位小数。
func decimal() *zPipe {
	inner := zpipe(zunion(zstr(), znum()), ztransform(func(v any) any {
		if f, ok := v.(float64); ok {
			return jscompat.NumberToString(f)
		}
		return jscompat.Trim(v.(string))
	})).refine(func(v any) bool {
		return decimalRE.MatchString(v.(string))
	}, DecimalMessage).refine(func(v any) bool {
		parts := strings.Split(v.(string), ".")
		return len(parts) < 2 || jscompat.UTF16Len(parts[1]) <= DecimalScale
	}, DecimalScaleMessage)
	return zpipe(inner, ztransform(func(v any) any {
		n, err := NormalizeDecimal(v.(string))
		if err != nil {
			return v
		}
		return n
	}))
}

func optDecimal() zSchema { return zopt(znull(decimal())) }

// CurrencyMessage 是币种格式错误的提示。
const CurrencyMessage = "币种应为 ISO 4217 三位代码，例如 USD、CNY"

var currencyRE = regexp.MustCompile(`^[A-Z]{3}$`)

// currency()：去掉首尾空白并转大写，必须是三位字母代码。
func currency() *zPipe {
	return zpipe(zstr(), ztransform(func(v any) any {
		return jscompat.ToUpper(jscompat.Trim(v.(string)))
	})).refine(func(v any) bool {
		return currencyRE.MatchString(v.(string))
	}, CurrencyMessage)
}

func optCurrency() zSchema { return zopt(znull(currency())) }

// IsValidCurrency 判断币种代码是否有效（先去空白、转大写），对应 currencySchema.safeParse。
func IsValidCurrency(v string) bool {
	return currencyRE.MatchString(jscompat.ToUpper(jscompat.Trim(v)))
}

func optNumber() zSchema { return zopt(znull(znum())) }

func optInt(min float64) zSchema { return zopt(znull(znum().int().min(min))) }

func optEnum(values []string) zSchema { return zopt(zenum(values)) }

// refID(prefix)：去掉首尾空白，必须以 "<prefix>_" 开头。
func refID(prefix string) *zString {
	return zstr().trim().refine(func(s string) bool {
		return strings.HasPrefix(s, prefix+"_")
	}, "应为 "+prefix+"_ 开头的记录 ID")
}

func optRefID(prefix string) zSchema { return zopt(znull(refID(prefix))) }

// parseJSNumber 近似 Number(string) 的十进制部分（只用于极端输入）。
func parseJSNumber(s string) (float64, error) {
	if s == "Infinity" || s == "+Infinity" {
		return math.Inf(1), nil
	}
	if s == "-Infinity" {
		return math.Inf(-1), nil
	}
	if strings.ContainsAny(s, "_xXpPiInN") {
		return 0, strconv.ErrSyntax
	}
	return strconv.ParseFloat(s, 64)
}
