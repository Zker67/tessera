package jscompat

import (
	"errors"
	"strings"
	"unicode/utf8"
)

// ErrURIMalformed 对应 decodeURIComponent 抛出的 URIError: URI malformed。
var ErrURIMalformed = errors.New("URI malformed")

func unhex(c byte) (byte, bool) {
	switch {
	case c >= '0' && c <= '9':
		return c - '0', true
	case c >= 'a' && c <= 'f':
		return c - 'a' + 10, true
	case c >= 'A' && c <= 'F':
		return c - 'A' + 10, true
	}
	return 0, false
}

// hexByteAt 读取 s[i:i+3] 处形如 %XX 的一个字节。
func hexByteAt(s string, i int) (byte, bool) {
	if i+3 > len(s) || s[i] != '%' {
		return 0, false
	}
	hi, ok1 := unhex(s[i+1])
	lo, ok2 := unhex(s[i+2])
	if !ok1 || !ok2 {
		return 0, false
	}
	return hi<<4 | lo, true
}

// DecodeURIComponent 与 JavaScript 的 decodeURIComponent 一致：%XX 必须组成合法的 UTF-8，
// 否则返回 ErrURIMalformed；不把 + 解码成空格。
func DecodeURIComponent(s string) (string, error) {
	if !strings.Contains(s, "%") {
		return s, nil
	}
	var b strings.Builder
	b.Grow(len(s))
	for i := 0; i < len(s); {
		if s[i] != '%' {
			b.WriteByte(s[i])
			i++
			continue
		}
		first, ok := hexByteAt(s, i)
		if !ok {
			return "", ErrURIMalformed
		}
		i += 3
		if first < 0x80 {
			b.WriteByte(first)
			continue
		}
		n := 0
		for mask := byte(0x80); first&mask != 0; mask >>= 1 {
			n++
		}
		if n == 1 || n > 4 {
			return "", ErrURIMalformed
		}
		octets := []byte{first}
		for k := 1; k < n; k++ {
			c, ok := hexByteAt(s, i)
			if !ok || c&0xC0 != 0x80 {
				return "", ErrURIMalformed
			}
			octets = append(octets, c)
			i += 3
		}
		// 非法序列（过长编码、代理区、超出 U+10FFFF）解码长度为 1
		if _, size := utf8.DecodeRune(octets); size != len(octets) {
			return "", ErrURIMalformed
		}
		b.Write(octets)
	}
	return b.String(), nil
}

// EncodeURIComponent 与 JavaScript 的 encodeURIComponent 一致：
// 只保留 A-Z a-z 0-9 - _ . ! ~ * ' ( )，其余字符按 UTF-8 编码为 %XX（大写）。
func EncodeURIComponent(s string) string {
	const hex = "0123456789ABCDEF"
	var b strings.Builder
	for i := 0; i < len(s); i++ {
		c := s[i]
		if c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || strings.IndexByte("-_.!~*'()", c) >= 0 {
			b.WriteByte(c)
			continue
		}
		b.WriteByte('%')
		b.WriteByte(hex[c>>4])
		b.WriteByte(hex[c&0xF])
	}
	return b.String()
}
