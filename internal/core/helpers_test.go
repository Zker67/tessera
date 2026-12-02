package core

import (
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/Zker67/tessera/internal/jscompat"
	"github.com/Zker67/tessera/internal/store"
)

// testEnv 对应 Node 版 tests/helpers.ts：每个测试一个真实的 SQLite 文件，不 mock 数据库；时间可控。
type testEnv struct {
	t    *testing.T
	ctx  *Ctx
	db   *store.DB
	file string
	dir  string
	now  time.Time
}

const defaultTestNow = "2027-01-15T02:00:00Z"

func setup(t *testing.T, now string) *testEnv {
	t.Helper()
	return setupIn(t, now, t.TempDir())
}

func setupIn(t *testing.T, now, dir string) *testEnv {
	t.Helper()
	file := filepath.Join(dir, "tessera.db")
	db, err := store.Open(file)
	if err != nil {
		t.Fatalf("打开数据库失败: %v", err)
	}
	// 在 TempDir 的清理之前关闭数据库（Windows 上打开的文件不能删除）
	t.Cleanup(func() { _ = db.Close() })
	env := &testEnv{t: t, db: db, file: file, dir: dir}
	env.setNow(now)
	env.ctx = env.as(Owner)
	if _, err := UpdateSettings(env.ctx, jscompat.Obj("time_zone", "Asia/Shanghai")); err != nil {
		t.Fatalf("写入设置失败: %v", err)
	}
	if err := EnsureDefaultReminderRules(env.ctx); err != nil {
		t.Fatalf("写入默认提醒规则失败: %v", err)
	}
	return env
}

func (e *testEnv) setNow(s string) {
	e.t.Helper()
	tm, err := ParseInstant(s)
	if err != nil {
		e.t.Fatalf("无效的时间 %q: %v", s, err)
	}
	e.now = tm
}

// as 返回以另一个操作者身份、共享时钟的 Ctx。
func (e *testEnv) as(actor Actor) *Ctx {
	return NewCtx(e.db, actor, WithClock(func() time.Time { return e.now }))
}

// reopen 关闭数据库后重新打开同一个文件（模拟服务重启）。
func (e *testEnv) reopen() *testEnv {
	e.t.Helper()
	if err := e.db.Close(); err != nil {
		e.t.Fatalf("关闭数据库失败: %v", err)
	}
	return setupIn(e.t, FormatInstant(e.now), e.dir)
}

// must 用法：must(f(...))(t)。出错时让测试失败，否则返回结果。
// （Go 不允许把多返回值和其他参数一起传给同一个函数，所以先接住结果，再传入 t。）
func must[T any](v T, err error) func(t *testing.T) T {
	return func(t *testing.T) T {
		t.Helper()
		if err != nil {
			t.Fatalf("意外的错误: %v", err)
		}
		return v
	}
}

func mustOK(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatalf("意外的错误: %v", err)
	}
}

// expectError 断言返回了指定错误码的 DomainError。
func expectError(t *testing.T, err error, code ErrorCode) *DomainError {
	t.Helper()
	if err == nil {
		t.Fatalf("应当返回 %s", code)
	}
	de, ok := AsDomainError(err)
	if !ok {
		t.Fatalf("应当是 DomainError，实际为 %v", err)
	}
	if de.Code != code {
		t.Fatalf("错误码应为 %s，实际为 %s（%s）", code, de.Code, de.Message)
	}
	return de
}

// merged 对应 { ...base, ...extra }。
func merged(base *jscompat.Object, kv ...any) *jscompat.Object {
	out := base.Clone()
	extra := jscompat.Obj(kv...)
	for _, k := range extra.Keys() {
		out.Set(k, extra.Value(k))
	}
	return out
}

func createService(t *testing.T, c *Ctx, kv ...any) *WriteResult {
	t.Helper()
	return must(CreateRecord(c, "services", merged(jscompat.Obj("name", "示例服务 A"), kv...), CreateOptions{}))(t)
}

func createSubscription(t *testing.T, c *Ctx, serviceID string, kv ...any) *WriteResult {
	t.Helper()
	return must(CreateRecord(c, "subscriptions", merged(jscompat.Obj("service_id", serviceID), kv...), CreateOptions{}))(t)
}

func create(t *testing.T, c *Ctx, typ string, kv ...any) *WriteResult {
	t.Helper()
	return must(CreateRecord(c, typ, jscompat.Obj(kv...), CreateOptions{}))(t)
}

func update(t *testing.T, c *Ctx, typ, id string, version int, kv ...any) *WriteResult {
	t.Helper()
	return must(UpdateRecord(c, typ, id, jscompat.Obj(kv...), UpdateOptions{Version: version}))(t)
}

// canonJSON 把值编码成 JSON（保持键顺序，数字按 JavaScript 写法），用于与预期值比较。
func canonJSON(t *testing.T, v any) string {
	t.Helper()
	b, err := jscompat.Marshal(v)
	if err != nil {
		t.Fatalf("编码 JSON 失败: %v", err)
	}
	d, err := jscompat.Decode(b)
	if err != nil {
		t.Fatalf("解析 JSON 失败: %v", err)
	}
	return string(jscompat.MustMarshal(d))
}

// jsEqual 对应 expect(got).toEqual(want)：按 JSON 值比较（对象键顺序也要一致）。
func jsEqual(t *testing.T, got, want any) {
	t.Helper()
	g, w := canonJSON(t, got), canonJSON(t, want)
	if g != w {
		t.Fatalf("值不相等\n实际: %s\n预期: %s", g, w)
	}
}

func eq[T comparable](t *testing.T, got, want T) {
	t.Helper()
	if got != want {
		t.Fatalf("实际为 %v，预期为 %v", got, want)
	}
}

func contains(t *testing.T, s, sub string) {
	t.Helper()
	if !strings.Contains(s, sub) {
		t.Fatalf("%q 应包含 %q", s, sub)
	}
}

func isNil[T any](t *testing.T, p *T) {
	t.Helper()
	if p != nil {
		t.Fatalf("应为 null，实际为 %v", *p)
	}
}

func val[T any](t *testing.T, p *T) T {
	t.Helper()
	if p == nil {
		t.Fatalf("不应为 null")
	}
	return *p
}

func recField(r *WriteResult, name string) any { return r.Record.Value(name) }
