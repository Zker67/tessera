package main

import (
	"context"
	"encoding/json/jsontext"
	"errors"
	"log"
	"os"
	"runtime"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/egoist/mygo"

	"github.com/Zker67/tessera/app/internal/remote"
)

// 页面能调用的 Go 服务只有两类：连接与登录（Connection）和带令牌转发请求（API）。
// 另有 Appearance 保存外观并设到窗口上，让窗口按钮和手机状态栏跟着变。
// 设备令牌只存在系统凭据库里，不出现在任何返回值中。

// tokenKey 是设备令牌在系统凭据库里的键。
const tokenKey = "device-token"

// tokenStore 存取设备令牌：正式运行时是系统凭据库（mygo.Secrets）。
type tokenStore interface {
	Get(key string) ([]byte, error)
	Set(key string, value []byte) error
	Delete(key string) error
}

// session 是客户端的连接状态：服务地址、本机设备和令牌。
type session struct {
	prefs    *prefsFile
	secrets  tokenStore
	remote   *remote.Client
	platform remote.Platform

	mu sync.Mutex // 保护下面的令牌缓存；不在网络请求期间持有
	// token 是从凭据库读出的令牌；loaded 为 false 时还没读过。
	token  string
	loaded bool
}

func newSession(prefs *prefsFile, secrets tokenStore, client *remote.Client) *session {
	return &session{prefs: prefs, secrets: secrets, remote: client, platform: currentPlatform()}
}

func currentPlatform() remote.Platform {
	switch runtime.GOOS {
	case "windows":
		return remote.PlatformWindows
	case "android":
		return remote.PlatformAndroid
	}
	return remote.PlatformOther
}

// currentToken 返回本机的设备令牌，没有时为空。
func (s *session) currentToken() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.loaded {
		v, err := s.secrets.Get(tokenKey)
		switch {
		case err == nil:
			s.token = string(v)
		case !errors.Is(err, mygo.ErrSecretNotFound):
			log.Println("读取设备令牌:", err)
		}
		s.loaded = true
	}
	return s.token
}

// storeToken 把令牌存进凭据库；空字符串表示删除。
func (s *session) storeToken(token string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	var err error
	if token == "" {
		err = s.secrets.Delete(tokenKey)
	} else {
		err = s.secrets.Set(tokenKey, []byte(token))
	}
	if err != nil {
		return err
	}
	s.token, s.loaded = token, true
	return nil
}

// dropToken 在服务端判定 token 无效后删除它；令牌已经换过时不动。
func (s *session) dropToken(token string) {
	if s.currentToken() != token {
		return
	}
	if err := s.storeToken(""); err != nil {
		log.Println("删除失效的设备令牌:", err)
	}
	if err := s.prefs.update(func(p *prefs) { p.Device = nil }); err != nil {
		log.Println("保存设置:", err)
	}
}

func (s *session) state() ConnectionState {
	p := s.prefs.get()
	st := ConnectionState{
		ServerURL:         p.ServerURL,
		DefaultDeviceName: defaultDeviceName(s.platform),
		Platform:          s.platform,
	}
	if p.ServerURL != "" && s.currentToken() != "" {
		st.SignedIn = true
		st.Device = p.Device
	}
	return st
}

// ConnectionState 是页面看到的连接状态，不含令牌。
type ConnectionState struct {
	// ServerURL 是已保存的服务地址，没有时为空。
	ServerURL string `json:"serverUrl"`
	// SignedIn 表示本机有设备令牌。令牌是否仍然有效，以下一次请求的结果为准。
	SignedIn bool `json:"signedIn"`
	// Device 是本机在服务端登记的设备；未登录时为 null。
	Device *remote.Device `json:"device"`
	// DefaultDeviceName 是登录时预填的设备名。
	DefaultDeviceName string `json:"defaultDeviceName"`
	// Platform 是本机平台。
	Platform remote.Platform `json:"platform"`
}

// SignOutResult 是退出登录的结果。
type SignOutResult struct {
	State ConnectionState `json:"state"`
	// Revoked 表示服务端已吊销本机令牌。服务器连不上时为 false：
	// 本机令牌照样删除，但它在服务端仍然有效，需要在设置的设备列表里吊销。
	Revoked bool `json:"revoked"`
}

// Connection 管理服务地址和本机登录。
type Connection struct{ s *session }

// State 返回当前的连接状态。
func (c *Connection) State() ConnectionState { return c.s.state() }

// SetServer 检查 url 上是不是 Tessera 服务（GET /api/health），通过后保存。
// 换了地址时，本机在旧地址上的令牌一并作废。
func (c *Connection) SetServer(ctx context.Context, url string) (ConnectionState, error) {
	base, err := remote.NormalizeBaseURL(url)
	if err != nil {
		return c.s.state(), err
	}
	if err := c.s.remote.Health(ctx, base); err != nil {
		return c.s.state(), err
	}
	old := c.s.prefs.get().ServerURL
	if old != base {
		if token := c.s.currentToken(); token != "" {
			revoke(c.s.remote, old, token)
			if err := c.s.storeToken(""); err != nil {
				return c.s.state(), errors.New("无法删除旧服务器的登录状态：" + err.Error())
			}
		}
	}
	if err := c.s.prefs.update(func(p *prefs) {
		if p.ServerURL != base {
			p.Device = nil
		}
		p.ServerURL = base
	}); err != nil {
		return c.s.state(), errors.New("无法保存服务地址：" + err.Error())
	}
	return c.s.state(), nil
}

// SignIn 用访问密码为本机换取设备令牌，存进系统凭据库。
// deviceName 为空时用默认设备名；密码错误等服务端错误以服务端的说明返回。
func (c *Connection) SignIn(ctx context.Context, password string, deviceName string) (ConnectionState, error) {
	base := c.s.prefs.get().ServerURL
	if base == "" {
		return c.s.state(), errors.New("请先填写服务地址")
	}
	if password == "" {
		return c.s.state(), errors.New("请填写访问密码")
	}
	name := strings.TrimSpace(deviceName)
	if name == "" {
		name = defaultDeviceName(c.s.platform)
	}
	if utf8.RuneCountInString(name) > 80 {
		return c.s.state(), errors.New("设备名最多 80 个字")
	}
	token, device, err := c.s.remote.AppToken(ctx, base, password, name, c.s.platform)
	if err != nil {
		return c.s.state(), err
	}
	if err := c.s.storeToken(token); err != nil {
		revoke(c.s.remote, base, token) // 存不下的令牌不留在服务端
		return c.s.state(), errors.New("无法把登录状态存进系统凭据库：" + err.Error())
	}
	if err := c.s.prefs.update(func(p *prefs) { p.Device = &device }); err != nil {
		log.Println("保存设置:", err)
	}
	return c.s.state(), nil
}

// SignOut 吊销本机的设备令牌并从系统凭据库删除。
func (c *Connection) SignOut(ctx context.Context) (SignOutResult, error) {
	token := c.s.currentToken()
	revoked := false
	if token != "" {
		ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
		err := c.s.remote.Logout(ctx, c.s.prefs.get().ServerURL, token)
		cancel()
		if err != nil {
			log.Println("吊销设备令牌:", err)
		}
		revoked = err == nil
	}
	if err := c.s.storeToken(""); err != nil {
		return SignOutResult{State: c.s.state()}, errors.New("无法删除本机的登录状态：" + err.Error())
	}
	if err := c.s.prefs.update(func(p *prefs) { p.Device = nil }); err != nil {
		log.Println("保存设置:", err)
	}
	return SignOutResult{State: c.s.state(), Revoked: revoked}, nil
}

// revoke 尽量吊销 token，失败只记日志：用于换服务器和令牌存不下的情况。
func revoke(client *remote.Client, base, token string) {
	if base == "" {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := client.Logout(ctx, base, token); err != nil {
		log.Println("吊销设备令牌:", err)
	}
}

// defaultDeviceName 是登录页预填的设备名：Windows 用计算机名。
func defaultDeviceName(p remote.Platform) string {
	if p == remote.PlatformWindows {
		if host, err := os.Hostname(); err == nil && host != "" && host != "localhost" {
			if utf8.RuneCountInString(host) > 80 {
				host = string([]rune(host)[:80])
			}
			return host
		}
		return "Windows 电脑"
	}
	if p == remote.PlatformAndroid {
		return "Android 手机"
	}
	return "Tessera 客户端"
}

// APIRequest 是页面要发往服务端的请求。
type APIRequest struct {
	// Method 是 GET、POST、PATCH、PUT 或 DELETE，空为 GET。
	Method string `json:"method"`
	// Path 是 /api/ 开头的路径，可以带查询串。
	Path string `json:"path"`
	// Body 是 JSON 请求体，没有时省略。
	Body jsontext.Value `json:"body,omitzero"`
	// IdempotencyKey 是新建类请求的请求标识，网络重试时服务端不会重复创建。
	IdempotencyKey string `json:"idempotencyKey,omitzero"`
}

// APIResponse 是服务端的回应：状态码和原始 JSON（错误体见 docs/api.md）。
type APIResponse struct {
	Status int            `json:"status"`
	Body   jsontext.Value `json:"body"`
}

// signInFirst 是没有令牌时的回应，与服务端的 401 同形，页面按同一条路径处理。
var signInFirst = APIResponse{
	Status: 401,
	Body:   jsontext.Value(`{"error":{"code":"unauthorized","message":"请先登录","retryable":false,"details":{}}}`),
}

// API 带着设备令牌把页面的请求转发给服务端。
type API struct{ s *session }

// Request 发出请求，返回状态码和原始 JSON；只有请求没发出去时才返回错误。
// 服务端返回 401 表示本机令牌已失效，令牌随即删除，页面回到登录。
func (a *API) Request(ctx context.Context, req APIRequest) (APIResponse, error) {
	base := a.s.prefs.get().ServerURL
	token := a.s.currentToken()
	if err := remote.CheckPath(req.Path); err != nil {
		return APIResponse{}, err
	}
	if base == "" || token == "" {
		return signInFirst, nil
	}
	res, err := a.s.remote.Do(ctx, base, token, remote.Request{
		Method:         req.Method,
		Path:           req.Path,
		Body:           req.Body,
		IdempotencyKey: req.IdempotencyKey,
	})
	if err != nil {
		return APIResponse{}, err
	}
	if res.Status == 401 {
		a.s.dropToken(token)
	}
	return APIResponse{Status: res.Status, Body: res.Body}, nil
}

// Theme 是窗口外观。
type Theme string

// 外观的取值。
const (
	ThemeSystem Theme = "system"
	ThemeLight  Theme = "light"
	ThemeDark   Theme = "dark"
)

// Appearance 保存外观偏好并设到窗口上；页面通过 prefers-color-scheme 跟着变。
type Appearance struct{ s *session }

// Theme 返回保存的外观。
func (a *Appearance) Theme() Theme { return a.s.prefs.get().theme() }

// SetTheme 保存并应用外观。
func (a *Appearance) SetTheme(theme Theme) (Theme, error) {
	switch theme {
	case ThemeSystem, ThemeLight, ThemeDark:
	default:
		return a.Theme(), errors.New("不支持的外观：" + string(theme))
	}
	applyTheme(theme)
	if err := a.s.prefs.update(func(p *prefs) { p.Theme = theme }); err != nil {
		return theme, errors.New("无法保存外观：" + err.Error())
	}
	return theme, nil
}

func applyTheme(t Theme) {
	switch t {
	case ThemeLight:
		mygo.Theme.SetSource(mygo.ThemeLight)
	case ThemeDark:
		mygo.Theme.SetSource(mygo.ThemeDark)
	default:
		mygo.Theme.SetSource(mygo.ThemeSystem)
	}
}
