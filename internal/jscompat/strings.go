package jscompat

import (
	"strings"
	"sync"
	"unicode"
	"unicode/utf16"
	"unicode/utf8"

	"golang.org/x/text/collate"
	"golang.org/x/text/language"
)

// IsSpace 对应 JavaScript 正则 \s 与 String.prototype.trim 使用的空白字符集合
// （WhiteSpace + LineTerminator）。与 Go 的 unicode.IsSpace 不同：包含 U+FEFF，不包含 U+0085。
func IsSpace(r rune) bool {
	switch r {
	case '\t', '\n', '\v', '\f', '\r', ' ', 0x00A0, 0x1680, 0x2028, 0x2029, 0x202F, 0x205F, 0x3000, 0xFEFF:
		return true
	}
	return r >= 0x2000 && r <= 0x200A
}

// Trim 对应 String.prototype.trim。
func Trim(s string) string { return strings.TrimFunc(s, IsSpace) }

// SplitWhitespace 对应 s.split(/\s+/)：连续空白作为一个分隔符，首尾空白会产生空串。
func SplitWhitespace(s string) []string {
	var parts []string
	start := 0
	inSpace := false
	spaceStart := 0
	for i, r := range s {
		if IsSpace(r) {
			if !inSpace {
				inSpace = true
				spaceStart = i
			}
			continue
		}
		if inSpace {
			parts = append(parts, s[start:spaceStart])
			start = i
			inSpace = false
		}
	}
	if inSpace {
		parts = append(parts, s[start:spaceStart])
		parts = append(parts, "")
	} else {
		parts = append(parts, s[start:])
	}
	return parts
}

// CodePointLen 返回码点个数（Zod 4 的字符串长度检查按码点计数）。
func CodePointLen(s string) int { return utf8.RuneCountInString(s) }

// UTF16Len 返回 UTF-16 代码单元个数，对应 JavaScript 的 s.length。
func UTF16Len(s string) int {
	n := 0
	for _, r := range s {
		if r >= 0x10000 {
			n += 2
		} else {
			n++
		}
	}
	return n
}

// SliceUTF16 对应 s.slice(0, n)：按 UTF-16 代码单元截断。截断点落在代理对中间时，
// JavaScript 会留下孤立的高位代理，写入 UTF-8 时变成 U+FFFD，这里直接输出 U+FFFD。
func SliceUTF16(s string, n int) string {
	if n <= 0 {
		return ""
	}
	units := 0
	for i, r := range s {
		w := 1
		if r >= 0x10000 {
			w = 2
		}
		if units+w > n {
			if units < n {
				return s[:i] + "�"
			}
			return s[:i]
		}
		units += w
	}
	return s
}

// CompareUTF16 按 UTF-16 代码单元比较，对应 Array.prototype.sort 的默认比较。
func CompareUTF16(a, b string) int {
	if a == b {
		return 0
	}
	ua := utf16.Encode([]rune(a))
	ub := utf16.Encode([]rune(b))
	for i := 0; i < len(ua) && i < len(ub); i++ {
		if ua[i] != ub[i] {
			if ua[i] < ub[i] {
				return -1
			}
			return 1
		}
	}
	switch {
	case len(ua) < len(ub):
		return -1
	case len(ua) > len(ub):
		return 1
	}
	return 0
}

// 只有这些字符的大写形式会展开成纯 ASCII 字母（SpecialCasing.txt 的无条件映射）。
// 币种校验先 toUpperCase 再匹配 ^[A-Z]{3}$，所以只需要它们与 JavaScript 一致。
var upperExpansions = map[rune]string{
	0x00DF: "SS",  // ß
	0xFB00: "FF",  // ﬀ
	0xFB01: "FI",  // ﬁ
	0xFB02: "FL",  // ﬂ
	0xFB03: "FFI", // ﬃ
	0xFB04: "FFL", // ﬄ
	0xFB05: "ST",  // ﬅ
	0xFB06: "ST",  // ﬆ
}

// ToUpper 近似 String.prototype.toUpperCase：逐码点映射，并覆盖会展开成 ASCII 的特殊映射。
func ToUpper(s string) string {
	var b strings.Builder
	b.Grow(len(s))
	for _, r := range s {
		if exp, ok := upperExpansions[r]; ok {
			b.WriteString(exp)
			continue
		}
		b.WriteRune(unicode.ToUpper(r))
	}
	return b.String()
}

// ToLower 近似 String.prototype.toLowerCase：逐码点映射，另外处理 İ（U+0130 → i̇）
// 和希腊字母词尾 Σ → ς（Final_Sigma）。
func ToLower(s string) string {
	if isASCIILower(s) {
		return s
	}
	runes := []rune(s)
	var b strings.Builder
	b.Grow(len(s))
	for i, r := range runes {
		switch {
		case r == 0x0130:
			b.WriteString("i̇")
		case r == 0x03A3 && finalSigma(runes, i):
			b.WriteRune(0x03C2)
		default:
			b.WriteRune(unicode.ToLower(r))
		}
	}
	return b.String()
}

func isASCIILower(s string) bool {
	for i := 0; i < len(s); i++ {
		c := s[i]
		if c >= 0x80 || (c >= 'A' && c <= 'Z') {
			return false
		}
	}
	return true
}

func isCased(r rune) bool {
	return unicode.IsUpper(r) || unicode.IsLower(r) || unicode.IsTitle(r) ||
		unicode.Is(unicode.Other_Lowercase, r) || unicode.Is(unicode.Other_Uppercase, r)
}

func isCaseIgnorable(r rune) bool {
	switch r {
	case '\'', '.', ':', 0x00B7, 0x0387, 0x055F, 0x05F4, 0x2018, 0x2019, 0x2024, 0x2027, 0xFE13, 0xFE52, 0xFE55, 0xFF07, 0xFF0E, 0xFF1A:
		return true
	}
	return unicode.In(r, unicode.Mn, unicode.Me, unicode.Cf, unicode.Lm, unicode.Sk)
}

// finalSigma 判断 Σ 是否处在词尾（Unicode Final_Sigma 条件）。
func finalSigma(runes []rune, i int) bool {
	before := false
	for j := i - 1; j >= 0; j-- {
		if isCaseIgnorable(runes[j]) {
			continue
		}
		before = isCased(runes[j])
		break
	}
	if !before {
		return false
	}
	for j := i + 1; j < len(runes); j++ {
		if isCaseIgnorable(runes[j]) {
			continue
		}
		return !isCased(runes[j])
	}
	return true
}

// QuoteString 按 JSON.stringify 的规则给字符串加引号：只转义 "、\ 和控制字符，
// 不转义 <、>、&、U+2028、U+2029 和非 ASCII 字符。
func QuoteString(s string) string {
	var b strings.Builder
	b.Grow(len(s) + 2)
	b.WriteByte('"')
	for _, r := range s {
		switch r {
		case '"':
			b.WriteString(`\"`)
		case '\\':
			b.WriteString(`\\`)
		case '\b':
			b.WriteString(`\b`)
		case '\f':
			b.WriteString(`\f`)
		case '\n':
			b.WriteString(`\n`)
		case '\r':
			b.WriteString(`\r`)
		case '\t':
			b.WriteString(`\t`)
		default:
			if r < 0x20 {
				const hex = "0123456789abcdef"
				b.WriteString(`\u00`)
				b.WriteByte(hex[r>>4])
				b.WriteByte(hex[r&0xF])
			} else {
				b.WriteRune(r)
			}
		}
	}
	b.WriteByte('"')
	return b.String()
}

// localeCompare 使用 CLDR 根排序规则，与 Node（ICU，默认 en-US）的
// String.prototype.localeCompare 一致：标点和空白在数字前，数字在字母前，
// 字母先比字母本身、再比重音和大小写，汉字排在拉丁字母之后。
var collators = sync.Pool{New: func() any { return collate.New(language.Und) }}

// LocaleCompare 对应 a.localeCompare(b)（不传 locale）：返回 -1、0 或 1。
func LocaleCompare(a, b string) int {
	if a == b {
		return 0
	}
	c := collators.Get().(*collate.Collator)
	defer collators.Put(c)
	return c.CompareString(a, b)
}
