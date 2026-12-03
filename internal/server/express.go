package server

import (
	"bytes"
	"compress/flate"
	"compress/gzip"
	"compress/zlib"
	"crypto/sha1"
	"encoding/base64"
	"errors"
	"fmt"
	"html"
	"io"
	"mime"
	"net/http"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/Zker67/tessera/internal/jscompat"
)

// 本文件复刻 Node 版用到的 Express 5 / Node http 行为：请求方法白名单、按 latin1 读取的 URL 和请求头、
// querystring 解析、express.json 请求体解析、res.json（含弱 ETag 和 304）、路由的自动 OPTIONS 响应，
// 以及 finalhandler 的 HTML 404 页面。

// nodeMethods 是 Node 的 HTTP 解析器接受的请求方法（http.METHODS）。其他方法 Node 直接回 400。
var nodeMethods = map[string]bool{
	"ACL": true, "BIND": true, "CHECKOUT": true, "CONNECT": true, "COPY": true, "DELETE": true, "GET": true,
	"HEAD": true, "LINK": true, "LOCK": true, "M-SEARCH": true, "MERGE": true, "MKACTIVITY": true,
	"MKCALENDAR": true, "MKCOL": true, "MOVE": true, "NOTIFY": true, "OPTIONS": true, "PATCH": true,
	"POST": true, "PROPFIND": true, "PROPPATCH": true, "PURGE": true, "PUT": true, "QUERY": true,
	"REBIND": true, "REPORT": true, "SEARCH": true, "SOURCE": true, "SUBSCRIBE": true, "TRACE": true,
	"UNBIND": true, "UNLINK": true, "UNLOCK": true, "UNSUBSCRIBE": true,
}

// latin1 把原始字节逐个当作 U+0000–U+00FF，与 Node 读取 URL 和请求头的方式相同。
func latin1(s string) string {
	ascii := true
	for i := 0; i < len(s); i++ {
		if s[i] >= 0x80 {
			ascii = false
			break
		}
	}
	if ascii {
		return s
	}
	var b strings.Builder
	for i := 0; i < len(s); i++ {
		b.WriteRune(rune(s[i]))
	}
	return b.String()
}

// header 对应 req.headers[name]：值按 latin1 读取；Node 丢弃重复值的头取第一个，
// cookie 用 "; " 连接，其余用 ", " 连接。ok 为 false 表示请求里没有这个头。
func header(r *http.Request, name string) (string, bool) {
	if strings.EqualFold(name, "Host") {
		if r.Host == "" {
			return "", false
		}
		return latin1(r.Host), true
	}
	values, ok := r.Header[http.CanonicalHeaderKey(name)]
	if !ok || len(values) == 0 {
		return "", false
	}
	switch strings.ToLower(name) {
	case "authorization", "content-type", "content-length", "if-modified-since", "user-agent", "referer":
		return latin1(values[0]), true
	case "cookie":
		return latin1(strings.Join(values, "; ")), true
	}
	return latin1(strings.Join(values, ", ")), true
}

// rawPath 是请求行里的原始路径（不解码），对应 Express 用来匹配路由的 req.url 路径部分。
func rawPath(r *http.Request) string {
	uri := r.RequestURI
	if uri == "" {
		uri = r.URL.RequestURI()
	}
	if strings.HasPrefix(uri, "http://") || strings.HasPrefix(uri, "https://") {
		uri = r.URL.RequestURI()
	}
	if i := strings.IndexByte(uri, '?'); i >= 0 {
		uri = uri[:i]
	}
	return latin1(uri)
}

func rawQuery(r *http.Request) string {
	uri := r.RequestURI
	if i := strings.IndexByte(uri, '?'); i >= 0 {
		return latin1(uri[i+1:])
	}
	return ""
}

// ---------- querystring.parse ----------

// qsUnescape 对应 querystring.unescape：先按 decodeURIComponent 解码，失败时把 %XX 解成字节、
// 其他字符按低 8 位当作字节，再按 UTF-8 解码（非法序列换成 U+FFFD）。
func qsUnescape(s string) string {
	if v, err := jscompat.DecodeURIComponent(s); err == nil {
		return v
	}
	var buf []byte
	for _, r := range s {
		buf = append(buf, byte(r))
	}
	out := make([]byte, 0, len(buf))
	for i := 0; i < len(buf); i++ {
		if buf[i] == '%' && i+2 < len(buf) {
			if h, ok := unhex2(buf[i+1], buf[i+2]); ok {
				out = append(out, h)
				i += 2
				continue
			}
		}
		out = append(out, buf[i])
	}
	return toValidUTF8(out)
}

func unhex2(a, b byte) (byte, bool) {
	hi, ok1 := hexVal(a)
	lo, ok2 := hexVal(b)
	return hi<<4 | lo, ok1 && ok2
}

func hexVal(c byte) (byte, bool) {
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

// toValidUTF8 按 UTF-8 解码，每个非法字节换成 U+FFFD。
func toValidUTF8(b []byte) string {
	if utf8.Valid(b) {
		return string(b)
	}
	var sb strings.Builder
	for len(b) > 0 {
		r, size := utf8.DecodeRune(b)
		sb.WriteRune(r)
		b = b[size:]
	}
	return sb.String()
}

// parseQueryString 对应 Express 5 默认的 querystring.parse：按 & 分段（最多 1000 段），第一个 = 前是键，
// + 换成空格后解码；重复的键收集成数组。值为 string 或 []any。
func parseQueryString(qs string) *jscompat.Object {
	out := jscompat.NewObject()
	if qs == "" {
		return out
	}
	segments := strings.SplitN(qs, "&", 1001)
	if len(segments) > 1000 {
		segments = segments[:1000]
	}
	for _, seg := range segments {
		if seg == "" {
			continue
		}
		k, v, _ := strings.Cut(seg, "=")
		key := qsUnescape(strings.ReplaceAll(k, "+", " "))
		value := qsUnescape(strings.ReplaceAll(v, "+", " "))
		if prev, ok := out.Get(key); ok {
			if arr, isArr := prev.([]any); isArr {
				out.Set(key, append(arr, value))
			} else {
				out.Set(key, []any{prev, value})
			}
			continue
		}
		out.Set(key, value)
	}
	return out
}

// queryType 是 parseQuery 的字段类型。
type queryType int

const (
	qString queryType = iota
	qBoolean
	qNumber
)

// parseQuery 对应 http.ts 的 parseQuery：跳过空值和重复参数，布尔、数字字段按声明转换，其余保持字符串。
func parseQuery(query *jscompat.Object, types map[string]queryType) *jscompat.Object {
	out := jscompat.NewObject()
	for _, key := range query.Keys() {
		raw, ok := query.Value(key).(string)
		if !ok || raw == "" || key == "__proto__" {
			continue
		}
		switch types[key] {
		case qBoolean:
			switch raw {
			case "true":
				out.Set(key, true)
			case "false":
				out.Set(key, false)
			default:
				out.Set(key, raw)
			}
		case qNumber:
			n := jscompat.StringToNumber(raw)
			if n != n { // NaN
				out.Set(key, raw)
			} else {
				out.Set(key, n)
			}
		default:
			out.Set(key, raw)
		}
	}
	return out
}

// ---------- express.json({ limit: "2mb" }) ----------

const bodyLimit = 2 * 1024 * 1024

// errBodyParse 对应 body-parser 的 entity.parse.failed：返回 400 validation_failed。
var errBodyParse = errors.New("entity.parse.failed")

// bodyError 是 body-parser 的其他错误（编码、字符集、大小）。Node 版的错误处理不认识它们，一律 500。
type bodyError struct{ msg string }

func (e *bodyError) Error() string { return e.msg }

// parseJSONBody 对应 express.json：只处理 Content-Type 为 application/json 且带请求体的请求。
// parsed 为 false 表示没有解析（req.body 为 undefined）；raw 是解码后的请求体文本，供 /mcp 复用。
func parseJSONBody(r *http.Request) (body any, raw []byte, parsed bool, err error) {
	_, hasLength := r.Header["Content-Length"]
	if len(r.TransferEncoding) == 0 && !hasLength {
		return nil, nil, false, nil
	}
	ct, _ := header(r, "Content-Type")
	if ct == "" {
		return nil, nil, false, nil
	}
	mediaType, params, perr := mime.ParseMediaType(ct)
	if perr != nil || mediaType != "application/json" {
		return nil, nil, false, nil
	}
	charset := strings.ToLower(params["charset"])
	if charset == "" {
		charset = "utf-8"
	}
	if !strings.HasPrefix(charset, "utf-") {
		return nil, nil, true, &bodyError{fmt.Sprintf("unsupported charset %q", strings.ToUpper(charset))}
	}
	if charset != "utf-8" {
		// Node 用 iconv-lite 解码 utf-16 等字符集；Go 版只支持 UTF-8
		return nil, nil, true, &bodyError{fmt.Sprintf("unsupported charset %q", strings.ToUpper(charset))}
	}
	if r.ContentLength > bodyLimit {
		return nil, nil, true, &bodyError{"request entity too large"}
	}
	var reader io.Reader = r.Body
	encoding, _ := header(r, "Content-Encoding")
	switch strings.ToLower(encoding) {
	case "", "identity":
	case "gzip":
		gz, gerr := gzip.NewReader(r.Body)
		if gerr != nil {
			return nil, nil, true, &bodyError{gerr.Error()}
		}
		reader = gz
	case "deflate":
		// Node 用 zlib.createInflate，期望带 zlib 头；不带头的原始 deflate 由 flate 兜底
		buf, rerr := io.ReadAll(io.LimitReader(r.Body, 64<<20))
		if rerr != nil {
			return nil, nil, true, &bodyError{rerr.Error()}
		}
		if zr, zerr := zlib.NewReader(bytes.NewReader(buf)); zerr == nil {
			reader = zr
		} else {
			reader = flate.NewReader(bytes.NewReader(buf))
		}
	default:
		return nil, nil, true, &bodyError{fmt.Sprintf("unsupported content encoding %q", encoding)}
	}
	data, rerr := io.ReadAll(io.LimitReader(reader, bodyLimit+1))
	if rerr != nil {
		return nil, nil, true, &bodyError{rerr.Error()}
	}
	if len(data) > bodyLimit {
		return nil, nil, true, &bodyError{"request entity too large"}
	}
	data = bytes.TrimPrefix(data, []byte("\xEF\xBB\xBF"))
	text := toValidUTF8(data)
	if len(text) == 0 {
		return jscompat.NewObject(), []byte("{}"), true, nil
	}
	first := strings.TrimLeft(text, " \t\n\r")
	if first == "" || (first[0] != '{' && first[0] != '[') {
		return nil, nil, true, errBodyParse
	}
	v, derr := jscompat.Decode([]byte(text))
	if derr != nil {
		return nil, nil, true, errBodyParse
	}
	return v, []byte(text), true, nil
}

// ---------- 响应 ----------

// reply 是一个待发送的响应（处理函数在核心锁内生成，锁外写出）。
type reply struct {
	status int
	header http.Header
	body   []byte
}

func newReply() *reply { return &reply{status: 200, header: http.Header{}} }

// json 对应 res.status(status).json(v)：按 JSON.stringify 编码。
func (rp *reply) json(status int, v any) error {
	b, err := jscompat.Marshal(v)
	if err != nil {
		return err
	}
	rp.status = status
	rp.body = b
	if rp.header.Get("Content-Type") == "" {
		rp.header.Set("Content-Type", "application/json; charset=utf-8")
	}
	return nil
}

// weakETag 对应 etag 包对字符串实体的弱 ETag：W/"<长度十六进制>-<SHA-1 的 base64 前 27 位>"。
func weakETag(body []byte) string {
	if len(body) == 0 {
		return `W/"0-2jmj7l5rSw0yVb/vlWAYkK/YBwk"`
	}
	sum := sha1.Sum(body)
	return fmt.Sprintf(`W/"%x-%s"`, len(body), base64.StdEncoding.EncodeToString(sum[:])[:27])
}

// send 对应 res.send：设置 Content-Length 和弱 ETag；GET/HEAD 的条件请求命中时回 304；
// 204、304 去掉实体头；HEAD 不写响应体。
func send(w http.ResponseWriter, r *http.Request, rp *reply) {
	h := w.Header()
	for k, v := range rp.header {
		h[k] = v
	}
	body := rp.body
	status := rp.status
	if etagOf(h) == "" {
		h["ETag"] = []string{weakETag(body)} // 保持 Express 的大小写
	}
	if (r.Method == http.MethodGet || r.Method == http.MethodHead) &&
		((status >= 200 && status < 300) || status == 304) && fresh(r, h) {
		status = 304
	}
	if status == 204 || status == 304 {
		h.Del("Content-Type")
		h.Del("Content-Length")
		h.Del("Transfer-Encoding")
		body = nil
	} else {
		h.Set("Content-Length", strconv.Itoa(len(body)))
	}
	w.WriteHeader(status)
	if r.Method != http.MethodHead && len(body) > 0 {
		_, _ = w.Write(body)
	}
}

func etagOf(h http.Header) string {
	if v := h["ETag"]; len(v) > 0 {
		return v[0]
	}
	return h.Get("ETag")
}

// fresh 对应 fresh@2：If-None-Match 与响应 ETag 匹配（或为 *），且 If-Modified-Since 不晚于 Last-Modified。
func fresh(r *http.Request, res http.Header) bool {
	modifiedSince, _ := header(r, "If-Modified-Since")
	noneMatch, _ := header(r, "If-None-Match")
	if modifiedSince == "" && noneMatch == "" {
		return false
	}
	if cc, _ := header(r, "Cache-Control"); cc != "" && hasNoCache(cc) {
		return false
	}
	if noneMatch != "" && noneMatch != "*" {
		etag := etagOf(res)
		if etag == "" {
			return false
		}
		stale := true
		for _, m := range parseTokenList(noneMatch) {
			if m == etag || m == "W/"+etag || "W/"+m == etag {
				stale = false
				break
			}
		}
		if stale {
			return false
		}
	}
	if modifiedSince != "" {
		lastModified := res.Get("Last-Modified")
		if lastModified == "" {
			return false
		}
		lm, err1 := http.ParseTime(lastModified)
		ms, err2 := http.ParseTime(modifiedSince)
		if err1 != nil || err2 != nil || lm.After(ms) {
			return false
		}
	}
	return true
}

// hasNoCache 对应 /(?:^|,)\s*?no-cache\s*?(?:,|$)/。
func hasNoCache(cc string) bool {
	for _, part := range strings.Split(cc, ",") {
		if strings.TrimSpace(part) == "no-cache" {
			return true
		}
	}
	return false
}

// parseTokenList 对应 fresh 的 parseTokenList：按逗号分隔，忽略空格。
func parseTokenList(s string) []string {
	var list []string
	start, end := 0, 0
	for i := 0; i < len(s); i++ {
		switch s[i] {
		case ' ':
			if start == end {
				start = i + 1
				end = i + 1
			}
		case ',':
			list = append(list, s[start:end])
			start = i + 1
			end = i + 1
		default:
			end = i + 1
		}
	}
	return append(list, s[start:end])
}

// sendOptions 对应 router 的自动 OPTIONS 响应：Allow 为排序后的方法列表，正文相同。
func sendOptions(w http.ResponseWriter, r *http.Request, methods []string) {
	allow := strings.Join(methods, ", ")
	h := w.Header()
	h.Set("Allow", allow)
	h.Set("Content-Length", strconv.Itoa(len(allow)))
	h.Set("Content-Type", "text/plain")
	h.Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(200)
	if r.Method != http.MethodHead {
		_, _ = io.WriteString(w, allow)
	}
}

// sendNotFoundHTML 对应 finalhandler 的 404 页面："Cannot <方法> <原始路径>"。
func sendNotFoundHTML(w http.ResponseWriter, r *http.Request, path string) {
	msg := html.EscapeString("Cannot " + r.Method + " " + encodeURL(path))
	msg = strings.ReplaceAll(msg, "&#34;", "&quot;")
	msg = strings.ReplaceAll(msg, "\n", "<br>")
	msg = strings.ReplaceAll(msg, "  ", " &nbsp;")
	doc := "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<title>Error</title>\n</head>\n<body>\n<pre>" +
		msg + "</pre>\n</body>\n</html>\n"
	h := w.Header()
	h.Set("Content-Security-Policy", "default-src 'none'")
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Content-Type", "text/html; charset=utf-8")
	h.Set("Content-Length", strconv.Itoa(len(doc)))
	w.WriteHeader(404)
	if r.Method != http.MethodHead {
		_, _ = io.WriteString(w, doc)
	}
}

// encodeURL 对应 encodeurl：保留合法的 %XX 和允许的字符，其余按 UTF-8 百分号编码。
func encodeURL(s string) string {
	var b strings.Builder
	for i, r := range s {
		if r == '%' && i+2 < len(s) {
			if _, ok := unhex2(s[i+1], s[i+2]); ok {
				b.WriteByte('%')
				continue
			}
		}
		if r < 0x80 && urlAllowed(byte(r)) && r != '%' {
			b.WriteRune(r)
			continue
		}
		var buf [4]byte
		n := utf8.EncodeRune(buf[:], r)
		for _, c := range buf[:n] {
			fmt.Fprintf(&b, "%%%02X", c)
		}
	}
	return b.String()
}

func urlAllowed(c byte) bool {
	switch {
	case c == 0x21, c >= 0x23 && c <= 0x3B, c == 0x3D, c >= 0x3F && c <= 0x5F, c >= 0x61 && c <= 0x7A, c == 0x7C, c == 0x7E:
		return true
	}
	return false
}
