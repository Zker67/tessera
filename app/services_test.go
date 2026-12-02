package main

import (
	"encoding/json/v2"
	"errors"
	"net"
	"net/http"
	"strconv"
	"sync"
	"testing"

	"github.com/egoist/mygo"

	"github.com/Zker67/tessera/app/internal/remote"
	"github.com/Zker67/tessera/app/internal/testserver"
)

// testService 是测试用的凭据库服务名，与正式应用（标识符 io.github.zker67.tessera）分开。
const testService = "io.github.zker67.tessera.test"

// testSecrets 返回系统凭据库（Windows 凭据管理器）里测试专用的一格；
// 没有凭据库的系统上改用内存。测试结束时删除。
func testSecrets(t *testing.T) tokenStore {
	store := mygo.Secrets.Service(testService)
	if err := store.Delete(tokenKey); err != nil {
		if errors.Is(err, errors.ErrUnsupported) {
			t.Log("系统没有凭据库，令牌改存内存")
			return &memStore{}
		}
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.Delete(tokenKey) })
	return store
}

type memStore struct {
	mu sync.Mutex
	m  map[string][]byte
}

func (s *memStore) Get(key string) ([]byte, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if v, ok := s.m[key]; ok {
		return v, nil
	}
	return nil, mygo.ErrSecretNotFound
}

func (s *memStore) Set(key string, value []byte) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.m == nil {
		s.m = map[string][]byte{}
	}
	s.m[key] = value
	return nil
}

func (s *memStore) Delete(key string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.m, key)
	return nil
}

func errorCode(t *testing.T, res APIResponse) string {
	t.Helper()
	var env struct {
		Error struct {
			Code string `json:"code"`
		} `json:"error"`
	}
	if err := json.Unmarshal(res.Body, &env); err != nil {
		t.Fatalf("错误体 %s: %v", res.Body, err)
	}
	return env.Error.Code
}

func closedPort(t *testing.T) string {
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := l.Addr().(*net.TCPAddr).Port
	l.Close()
	return strconv.Itoa(port)
}

// TestSignInRequestSignOut 通过绑定给页面的服务（Connection、API）跑完整流程：
// 设置地址 → 登录 → 请求 → 重启后仍登录 → 退出，令牌存在系统凭据库里。
func TestSignInRequestSignOut(t *testing.T) {
	srv := testserver.Start(t)
	dir := t.TempDir()
	store := testSecrets(t)
	client := remote.New("Tessera-Test")
	s := newSession(openPrefs(dir), store, client)
	conn, api := &Connection{s: s}, &API{s: s}
	ctx := t.Context()

	if st := conn.State(); st.SignedIn || st.ServerURL != "" || st.DefaultDeviceName == "" {
		t.Fatalf("初始状态 = %+v", st)
	}
	res, err := api.Request(ctx, APIRequest{Path: "/api/subscriptions"})
	if err != nil || res.Status != 401 || errorCode(t, res) != "unauthorized" {
		t.Fatalf("未登录时请求: %d %s %v", res.Status, res.Body, err)
	}

	// 地址上没有服务：不保存。
	if _, err := conn.SetServer(ctx, "http://127.0.0.1:"+closedPort(t)); err == nil {
		t.Fatal("连不上的地址应该报错")
	}
	if st := conn.State(); st.ServerURL != "" {
		t.Fatalf("连不上的地址被保存了: %+v", st)
	}
	if _, err := conn.SignIn(ctx, srv.Password, ""); err == nil {
		t.Fatal("没有服务地址时登录应该报错")
	}

	st, err := conn.SetServer(ctx, srv.URL+"/")
	if err != nil || st.ServerURL != srv.URL || st.SignedIn {
		t.Fatalf("SetServer = %+v, %v", st, err)
	}

	// 密码错误：服务端的说明原样给页面，地址保留，仍未登录。
	_, err = conn.SignIn(ctx, "not-the-password", "")
	var se *remote.StatusError
	if !errors.As(err, &se) || se.Status != http.StatusUnauthorized || err.Error() == "" {
		t.Fatalf("错误密码: %v", err)
	}
	if st := conn.State(); st.SignedIn || st.ServerURL != srv.URL {
		t.Fatalf("错误密码后的状态 = %+v", st)
	}

	st, err = conn.SignIn(ctx, srv.Password, "  集成测试设备  ")
	if err != nil || !st.SignedIn || st.Device == nil || st.Device.Name != "集成测试设备" ||
		st.Device.Platform != string(currentPlatform()) {
		t.Fatalf("SignIn = %+v, %v", st, err)
	}
	token, err := store.Get(tokenKey)
	if err != nil || len(token) == 0 {
		t.Fatalf("凭据库里没有令牌: %v", err)
	}

	res, err = api.Request(ctx, APIRequest{Path: "/api/auth/session"})
	if err != nil || res.Status != http.StatusOK {
		t.Fatalf("session: %d %v", res.Status, err)
	}
	var session struct {
		Via      string `json:"via"`
		DeviceID string `json:"device_id"`
	}
	if err := json.Unmarshal(res.Body, &session); err != nil || session.Via != "app" || session.DeviceID != st.Device.ID {
		t.Fatalf("session = %s", res.Body)
	}

	res, err = api.Request(ctx, APIRequest{Path: "/api/subscriptions?limit=100&include_archived=true"})
	if err != nil || res.Status != http.StatusOK {
		t.Fatalf("subscriptions: %d %s %v", res.Status, res.Body, err)
	}

	// 新建带请求标识：同一标识重放得到同一条记录。
	create := APIRequest{
		Method:         http.MethodPost,
		Path:           "/api/records/categories",
		Body:           []byte(`{"name":"集成测试分类"}`),
		IdempotencyKey: "it-category-1",
	}
	var first, again struct {
		ID       string `json:"id"`
		Result   string `json:"result"`
		Replayed bool   `json:"replayed"`
	}
	res, err = api.Request(ctx, create)
	if err != nil || res.Status != http.StatusCreated || json.Unmarshal(res.Body, &first) != nil || first.Result != "created" {
		t.Fatalf("新建分类: %d %s %v", res.Status, res.Body, err)
	}
	res, err = api.Request(ctx, create)
	if err != nil || json.Unmarshal(res.Body, &again) != nil || again.ID != first.ID || !again.Replayed {
		t.Fatalf("重放: %d %s %v", res.Status, res.Body, err)
	}

	// 校验错误：服务端的错误体原样交回。
	res, err = api.Request(ctx, APIRequest{Method: http.MethodPost, Path: "/api/records/categories", Body: []byte(`{}`)})
	if err != nil || res.Status != http.StatusBadRequest || errorCode(t, res) != "validation_failed" {
		t.Fatalf("校验错误: %d %s %v", res.Status, res.Body, err)
	}
	if _, err := api.Request(ctx, APIRequest{Method: http.MethodPost, Path: "/api/auth/app-token"}); err == nil {
		t.Fatal("页面不应能换取令牌")
	}

	// 重新打开应用：同一个 settings.json 和凭据库，仍是登录状态。
	again2 := &Connection{s: newSession(openPrefs(dir), store, client)}
	if st2 := again2.State(); !st2.SignedIn || st2.Device == nil || st2.Device.ID != st.Device.ID {
		t.Fatalf("重新打开后 = %+v", st2)
	}

	out, err := conn.SignOut(ctx)
	if err != nil || !out.Revoked || out.State.SignedIn || out.State.ServerURL != srv.URL {
		t.Fatalf("SignOut = %+v, %v", out, err)
	}
	if _, err := store.Get(tokenKey); !errors.Is(err, mygo.ErrSecretNotFound) {
		t.Fatalf("退出后凭据库里仍有令牌: %v", err)
	}
	old, err := client.Do(ctx, srv.URL, string(token), remote.Request{Path: "/api/subscriptions"})
	if err != nil || old.Status != http.StatusUnauthorized {
		t.Fatalf("退出后旧令牌: %d %v", old.Status, err)
	}
	res, err = api.Request(ctx, APIRequest{Path: "/api/subscriptions"})
	if err != nil || res.Status != 401 {
		t.Fatalf("退出后请求: %d %v", res.Status, err)
	}
}

// TestRevokedTokenSignsOut：令牌在服务端被吊销后，下一次请求得到 401，本机令牌随即删除。
func TestRevokedTokenSignsOut(t *testing.T) {
	srv := testserver.Start(t)
	store := testSecrets(t)
	s := newSession(openPrefs(t.TempDir()), store, remote.New("Tessera-Test"))
	conn, api := &Connection{s: s}, &API{s: s}
	ctx := t.Context()

	if _, err := conn.SetServer(ctx, srv.URL); err != nil {
		t.Fatal(err)
	}
	st, err := conn.SignIn(ctx, srv.Password, "")
	if err != nil || st.Device == nil || st.Device.Name != defaultDeviceName(currentPlatform()) {
		t.Fatalf("SignIn = %+v, %v", st, err)
	}
	res, err := api.Request(ctx, APIRequest{Method: http.MethodPost, Path: "/api/app-devices/" + st.Device.ID + "/revoke"})
	if err != nil || res.Status != http.StatusOK {
		t.Fatalf("吊销: %d %s %v", res.Status, res.Body, err)
	}
	res, err = api.Request(ctx, APIRequest{Path: "/api/subscriptions"})
	if err != nil || res.Status != http.StatusUnauthorized || errorCode(t, res) != "unauthorized" {
		t.Fatalf("吊销后请求: %d %s %v", res.Status, res.Body, err)
	}
	if st := conn.State(); st.SignedIn || st.ServerURL != srv.URL {
		t.Fatalf("吊销后的状态 = %+v", st)
	}
	if _, err := store.Get(tokenKey); !errors.Is(err, mygo.ErrSecretNotFound) {
		t.Fatalf("失效的令牌没有删除: %v", err)
	}
}

func TestAppearanceRejectsUnknownTheme(t *testing.T) {
	a := &Appearance{s: newSession(openPrefs(t.TempDir()), &memStore{}, remote.New(""))}
	if _, err := a.SetTheme("sepia"); err == nil {
		t.Fatal("未知外观应该报错")
	}
	if got := a.Theme(); got != ThemeSystem {
		t.Fatalf("默认外观 = %q", got)
	}
}
