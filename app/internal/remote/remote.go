// Package remote 是 Tessera 服务端的 HTTP 客户端。
//
// 它只负责把请求发到用户填写的服务地址，再把状态码和原始 JSON 交回去，
// 不理解业务字段。设备令牌只在这一层和调用方之间传递，不会进入页面。
// 请求走系统代理设置（netproxy），本机地址直连。
package remote

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/json/jsontext"
	"encoding/json/v2"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"path"
	"strings"
	"time"

	"github.com/egoist/mygo/netproxy"
)

// Platform 是换取设备令牌时报给服务端的平台。
type Platform string

// 服务端接受的平台取值（docs/api.md 的 POST /api/auth/app-token）。
const (
	PlatformWindows Platform = "windows"
	PlatformAndroid Platform = "android"
	PlatformOther   Platform = "other"
)

// Device 是服务端为本机登记的设备。
type Device struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Platform  string `json:"platform"`
	CreatedAt string `json:"created_at"`
}

// Request 是发往服务端的一个请求。
type Request struct {
	// Method 为空时按 GET。
	Method string
	// Path 是 /api/ 开头的路径，可以带查询串。
	Path string
	// Body 是 JSON 请求体；为空或 null 表示没有请求体。
	Body jsontext.Value
	// IdempotencyKey 是新建类请求的请求标识（Idempotency-Key 头）。
	IdempotencyKey string
}

// Response 是服务端的回应。Body 是原始 JSON；回应不是 JSON 时为 null。
type Response struct {
	Status int
	Body   jsontext.Value
}

// NetError 表示请求没能到达服务端：地址不对、断网、证书无效或超时。
type NetError struct{ Err error }

func (e *NetError) Error() string { return "连不上服务器：" + describe(e.Err) }
func (e *NetError) Unwrap() error { return e.Err }

// StatusError 是服务端按 docs/api.md 返回的错误。
type StatusError struct {
	Status    int
	Code      string
	Message   string
	Retryable bool
}

func (e *StatusError) Error() string {
	if e.Message != "" {
		return e.Message
	}
	return fmt.Sprintf("请求失败（HTTP %d）", e.Status)
}

// maxBody 是一次回应最多读取的字节数，足够容纳完整导出。
const maxBody = 64 << 20

// 只允许页面使用的请求方法。
var methods = map[string]bool{
	http.MethodGet: true, http.MethodPost: true, http.MethodPatch: true,
	http.MethodPut: true, http.MethodDelete: true,
}

// 页面不能经由 Do 访问的路径：令牌只在 Go 里换取和吊销，Cookie 登录与客户端无关。
var reserved = map[string]bool{
	"/api/auth/app-token": true,
	"/api/auth/login":     true,
	"/api/auth/logout":    true,
}

// Client 向 Tessera 服务端发请求。零值不可用，用 New 创建。
type Client struct {
	http      *http.Client
	userAgent string
}

// New 返回走系统代理的客户端；userAgent 为空时用 "Tessera"。
func New(userAgent string) *Client {
	if userAgent == "" {
		userAgent = "Tessera"
	}
	return &Client{
		http:      &http.Client{Transport: netproxy.Transport(), Timeout: 60 * time.Second},
		userAgent: userAgent,
	}
}

// NormalizeBaseURL 整理用户填写的服务地址：没写协议时补 https://，
// 去掉结尾的斜杠、查询串和片段；结尾误带的 /api 也去掉。
func NormalizeBaseURL(raw string) (string, error) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return "", errors.New("请填写服务地址")
	}
	if !strings.Contains(s, "://") {
		s = "https://" + s
	}
	u, err := url.Parse(s)
	if err != nil || u.Host == "" || u.Hostname() == "" {
		return "", errors.New("服务地址格式不对")
	}
	u.Scheme = strings.ToLower(u.Scheme)
	if u.Scheme != "http" && u.Scheme != "https" {
		return "", errors.New("服务地址要以 http:// 或 https:// 开头")
	}
	if u.User != nil {
		return "", errors.New("服务地址里不要带用户名和密码")
	}
	u.Host = strings.ToLower(u.Host)
	u.RawQuery, u.ForceQuery, u.Fragment, u.RawFragment = "", false, "", ""
	p := strings.TrimRight(u.Path, "/")
	p = strings.TrimSuffix(p, "/api")
	u.Path, u.RawPath = p, ""
	return u.String(), nil
}

// Health 确认 base 上运行的是 Tessera 服务端（GET /api/health）。
func (c *Client) Health(ctx context.Context, base string) error {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	res, err := c.send(ctx, base, "", Request{Path: "/api/health"})
	if err != nil {
		return err
	}
	var h struct {
		Status  string `json:"status"`
		Service string `json:"service"`
	}
	if res.Status != http.StatusOK || json.Unmarshal(res.Body, &h) != nil || h.Service != "tessera" {
		return errors.New("这个地址上不是 Tessera 服务")
	}
	return nil
}

// AppToken 用访问密码换取本机的设备令牌（POST /api/auth/app-token）。
// 密码错误、限速和字段校验失败都以 *StatusError 返回。
func (c *Client) AppToken(ctx context.Context, base, password, deviceName string, platform Platform) (string, Device, error) {
	body, err := json.Marshal(map[string]string{
		"password":    password,
		"device_name": deviceName,
		"platform":    string(platform),
	})
	if err != nil {
		return "", Device{}, err
	}
	res, err := c.send(ctx, base, "", Request{Method: http.MethodPost, Path: "/api/auth/app-token", Body: body})
	if err != nil {
		return "", Device{}, err
	}
	if res.Status != http.StatusCreated && res.Status != http.StatusOK {
		return "", Device{}, statusError(res)
	}
	var out struct {
		Token  string `json:"token"`
		Device Device `json:"device"`
	}
	if err := json.Unmarshal(res.Body, &out); err != nil || !strings.HasPrefix(out.Token, "tsa_") {
		return "", Device{}, errors.New("服务器的回应不完整，没有拿到设备令牌")
	}
	return out.Token, out.Device, nil
}

// Logout 吊销 token 对应的设备（POST /api/auth/logout）。令牌已经失效时也算成功。
func (c *Client) Logout(ctx context.Context, base, token string) error {
	res, err := c.send(ctx, base, token, Request{Method: http.MethodPost, Path: "/api/auth/logout"})
	if err != nil {
		return err
	}
	if res.Status >= 400 && res.Status != http.StatusUnauthorized {
		return statusError(res)
	}
	return nil
}

// Do 带着 token 发出页面的请求，返回状态码和原始 JSON。
// 只接受 /api/ 下的路径，换取和吊销令牌的路径除外。
// 服务端的 4xx、5xx 照常返回，只有请求没发出去或没收到回应时返回错误。
func (c *Client) Do(ctx context.Context, base, token string, r Request) (Response, error) {
	if err := CheckPath(r.Path); err != nil {
		return Response{}, err
	}
	return c.send(ctx, base, token, r)
}

// CheckPath 检查页面请求的路径：必须是 /api/ 下的规范路径，不能是换取和吊销令牌的路径。
func CheckPath(p string) error {
	u, err := url.Parse(p)
	if err != nil || u.Scheme != "" || u.Host != "" || u.User != nil || u.Fragment != "" ||
		!strings.HasPrefix(u.Path, "/api/") || path.Clean(u.Path) != u.Path {
		return fmt.Errorf("不支持的请求路径：%s", p)
	}
	if reserved[u.Path] {
		return fmt.Errorf("这个路径只能由客户端内部使用：%s", u.Path)
	}
	return nil
}

func (c *Client) send(ctx context.Context, base, token string, r Request) (Response, error) {
	method := strings.ToUpper(r.Method)
	if method == "" {
		method = http.MethodGet
	}
	if !methods[method] {
		return Response{}, fmt.Errorf("不支持的请求方法：%s", r.Method)
	}
	if len(r.IdempotencyKey) > 200 {
		return Response{}, errors.New("请求标识太长")
	}
	target, err := join(base, r.Path)
	if err != nil {
		return Response{}, err
	}
	var body io.Reader
	if hasBody(r.Body) {
		if !r.Body.IsValid() {
			return Response{}, errors.New("请求体不是有效的 JSON")
		}
		body = bytes.NewReader(r.Body)
	}
	req, err := http.NewRequestWithContext(ctx, method, target, body)
	if err != nil {
		return Response{}, err
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", c.userAgent)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	if r.IdempotencyKey != "" {
		req.Header.Set("Idempotency-Key", r.IdempotencyKey)
	}
	res, err := c.http.Do(req)
	if err != nil {
		return Response{}, netError(ctx, err)
	}
	defer res.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(res.Body, maxBody+1))
	if err != nil {
		return Response{}, netError(ctx, err)
	}
	if len(raw) > maxBody {
		return Response{}, errors.New("服务器返回的内容太大")
	}
	return Response{Status: res.StatusCode, Body: asJSON(raw)}, nil
}

// join 把 base 和以 / 开头的路径（可带查询串）拼成完整地址。
func join(base, p string) (string, error) {
	b, err := url.Parse(base)
	if err != nil || (b.Scheme != "http" && b.Scheme != "https") || b.Host == "" {
		return "", errors.New("还没有设置服务地址")
	}
	u, err := url.Parse(p)
	if err != nil || !strings.HasPrefix(u.Path, "/") {
		return "", fmt.Errorf("不支持的请求路径：%s", p)
	}
	target := strings.TrimRight(b.String(), "/") + u.EscapedPath()
	if u.RawQuery != "" {
		target += "?" + u.RawQuery
	}
	return target, nil
}

func hasBody(v jsontext.Value) bool {
	s := bytes.TrimSpace(v)
	return len(s) > 0 && !bytes.Equal(s, []byte("null"))
}

func asJSON(raw []byte) jsontext.Value {
	v := jsontext.Value(bytes.TrimSpace(raw))
	if len(v) == 0 || !v.IsValid() {
		return jsontext.Value("null")
	}
	return v
}

func statusError(res Response) *StatusError {
	var env struct {
		Error struct {
			Code      string `json:"code"`
			Message   string `json:"message"`
			Retryable bool   `json:"retryable"`
		} `json:"error"`
	}
	_ = json.Unmarshal(res.Body, &env)
	return &StatusError{
		Status:    res.Status,
		Code:      env.Error.Code,
		Message:   env.Error.Message,
		Retryable: env.Error.Retryable,
	}
}

// netError 包装请求没有完成的原因；页面主动取消时原样返回取消。
func netError(ctx context.Context, err error) error {
	if ctx.Err() != nil && errors.Is(err, context.Canceled) {
		return ctx.Err()
	}
	return &NetError{Err: err}
}

// describe 把常见的网络错误说成用户看得懂的话。
func describe(err error) string {
	var dns *net.DNSError
	var cert *tls.CertificateVerificationError
	var opErr *net.OpError
	var timeout interface{ Timeout() bool }
	switch {
	case errors.Is(err, context.DeadlineExceeded),
		errors.As(err, &timeout) && timeout.Timeout():
		return "连接超时"
	case errors.As(err, &dns):
		return "找不到这个地址"
	case errors.As(err, &cert):
		return "HTTPS 证书无效"
	case errors.As(err, &opErr) && opErr.Op == "dial":
		return "服务没有响应"
	}
	return "网络错误"
}
