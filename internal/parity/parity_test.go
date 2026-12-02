package parity

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"sort"
	"strings"
	"testing"
	"time"

	"github.com/Zker67/tessera/internal/core"
	"github.com/Zker67/tessera/internal/jscompat"
	"github.com/Zker67/tessera/internal/store"
)

type parityCase struct {
	Name  string          `json:"name"`
	Fn    string          `json:"fn"`
	Args  json.RawMessage `json:"args"`
	Each  string          `json:"each"`
	Pages bool            `json:"pages"`
}

type paritySpec struct {
	Nows  []string     `json:"nows"`
	Mask  []string     `json:"mask"`
	Cases []parityCase `json:"cases"`
}

func loadSpec(t *testing.T) paritySpec {
	t.Helper()
	b, err := os.ReadFile("cases.json")
	if err != nil {
		t.Fatal(err)
	}
	var s paritySpec
	if err := json.Unmarshal(b, &s); err != nil {
		t.Fatalf("解析 cases.json 失败: %v", err)
	}
	return s
}

// TestParity 在同一份数据上分别运行 Node 版和 Go 版核心，逐个用例比较 JSON 结果。
//   - 演示快照：Node 建的库由 Go 打开（Node → Go）
//   - Go 新建的库：Go 建库并写入数据，再由 Node 打开（Go → Node）
func TestParity(t *testing.T) {
	if os.Getenv("TESSERA_PARITY") != "1" {
		t.Skip("设置 TESSERA_PARITY=1 运行 Node/Go 对照")
	}
	if _, err := exec.LookPath("node"); err != nil {
		t.Skip("找不到 node")
	}
	spec := loadSpec(t)
	snapshot := os.Getenv("TESSERA_PARITY_DB")
	if snapshot == "" {
		snapshot = filepath.Join(os.TempDir(), "tessera-parity", "demo-snapshot.db")
	}
	t.Run("演示快照", func(t *testing.T) {
		if _, err := os.Stat(snapshot); err != nil {
			t.Skipf("找不到快照 %s", snapshot)
		}
		runParity(t, spec, snapshot)
	})
	t.Run("Go新建的库", func(t *testing.T) {
		runParity(t, spec, seedGoDatabase(t))
	})
}

func runParity(t *testing.T, spec paritySpec, source string) {
	for _, now := range spec.Nows {
		t.Run(strings.NewReplacer(":", "", "-", "").Replace(now), func(t *testing.T) {
			dir := t.TempDir()
			nodeDB := copyDatabase(t, source, filepath.Join(dir, "node.db"))
			goDB := copyDatabase(t, source, filepath.Join(dir, "go.db"))
			nodeResults := runNode(t, nodeDB, now, filepath.Join(dir, "node.json"))
			goResults := runGo(t, spec, goDB, now)
			// TESSERA_PARITY_OUT 指定目录时保存两端的完整结果，便于排查差异
			if out := os.Getenv("TESSERA_PARITY_OUT"); out != "" {
				name := strings.NewReplacer("/", "-", ":", "").Replace(t.Name())
				for side, v := range map[string]*jscompat.Object{"node": nodeResults, "go": goResults} {
					if err := os.WriteFile(filepath.Join(out, name+"."+side+".json"), jscompat.MustMarshal(v), 0o644); err != nil {
						t.Fatal(err)
					}
				}
			}
			compareResults(t, spec, nodeResults, goResults)
		})
	}
}

// copyDatabase 复制数据库文件（连同可能存在的 -wal、-shm），源文件只读。
func copyDatabase(t *testing.T, src, dst string) string {
	t.Helper()
	for _, suffix := range []string{"", "-wal", "-shm"} {
		in, err := os.Open(src + suffix)
		if err != nil {
			if suffix != "" && os.IsNotExist(err) {
				continue
			}
			t.Fatal(err)
		}
		out, err := os.Create(dst + suffix)
		if err != nil {
			in.Close()
			t.Fatal(err)
		}
		_, err = io.Copy(out, in)
		in.Close()
		if cerr := out.Close(); err == nil {
			err = cerr
		}
		if err != nil {
			t.Fatal(err)
		}
	}
	return dst
}

func repoRoot(t *testing.T) string {
	t.Helper()
	root, err := filepath.Abs(filepath.Join("..", ".."))
	if err != nil {
		t.Fatal(err)
	}
	return root
}

func runNode(t *testing.T, dbFile, now, out string) *jscompat.Object {
	t.Helper()
	cmd := exec.Command("node", filepath.Join("internal", "parity", "node", "dump-views.ts"), dbFile, now, out)
	cmd.Dir = repoRoot(t)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	cmd.Stdout = &stderr
	if err := cmd.Run(); err != nil {
		t.Fatalf("Node 端运行失败: %v\n%s", err, stderr.String())
	}
	b, err := os.ReadFile(out)
	if err != nil {
		t.Fatal(err)
	}
	v, err := jscompat.Decode(b)
	if err != nil {
		t.Fatalf("解析 Node 结果失败: %v", err)
	}
	return v.(*jscompat.Object).Value("results").(*jscompat.Object)
}

// ---------- Go 端 ----------

type goRunner struct {
	t   *testing.T
	db  *store.DB
	ctx *core.Ctx
}

func runGo(t *testing.T, spec paritySpec, dbFile, now string) *jscompat.Object {
	t.Helper()
	db, err := store.Open(dbFile)
	if err != nil {
		t.Fatalf("Go 端打开数据库失败: %v", err)
	}
	defer db.Close()
	fixed, err := core.ParseInstant(now)
	if err != nil {
		t.Fatal(err)
	}
	r := &goRunner{t: t, db: db, ctx: core.NewCtx(db, core.Owner, core.WithClock(func() time.Time { return fixed }))}
	results := jscompat.NewObject()
	for _, c := range spec.Cases {
		args := jscompat.NewObject()
		if len(c.Args) > 0 {
			v, err := jscompat.Decode(c.Args)
			if err != nil {
				t.Fatalf("用例 %s 的参数无效: %v", c.Name, err)
			}
			args = v.(*jscompat.Object)
		}
		run := func(a *jscompat.Object) any {
			if c.Pages {
				return r.paged(c.Fn, a)
			}
			return r.guarded(c.Fn, a)
		}
		if c.Each != "" {
			each := jscompat.NewObject()
			for _, id := range r.ids(c.Each) {
				each.Set(id, run(eachArgs(c, args, id)))
			}
			results.Set(c.Name, each)
		} else {
			results.Set(c.Name, run(args))
		}
	}
	return results
}

func eachArgs(c parityCase, base *jscompat.Object, id string) *jscompat.Object {
	a := base.Clone()
	switch {
	case c.Fn == "subscription_detail":
		a.Set("id", id)
	case c.Fn == "list_records":
		a.Set("type", id)
	case c.Each == "services":
		a.Set("service_id", id)
	default:
		a.Set("subscription_id", id)
	}
	return a
}

func (r *goRunner) ids(kind string) []string {
	if kind == "entity_types" {
		return append([]string(nil), core.EntityTypes...)
	}
	table := "subscriptions"
	if kind == "services" {
		table = "services"
	}
	rows, err := r.db.SQL().Query(`select id from ` + table + ` order by id`)
	if err != nil {
		r.t.Fatal(err)
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			r.t.Fatal(err)
		}
		out = append(out, id)
	}
	return out
}

func str(a *jscompat.Object, key string) string {
	s, _ := a.Value(key).(string)
	return s
}

func strPtr(a *jscompat.Object, key string) *string {
	if s, ok := a.Value(key).(string); ok {
		return &s
	}
	return nil
}

// optional 把 undefined 转成 nil（Go 端用 nil 表示未提供）。
func optional(v any) any {
	if jscompat.IsUndefined(v) {
		return nil
	}
	return v
}

func (r *goRunner) call(fn string, a *jscompat.Object) (any, error) {
	c := r.ctx
	switch fn {
	case "list_subscriptions":
		return core.ListSubscriptions(c, a)
	case "subscription_detail":
		return core.GetSubscriptionDetail(c, str(a, "id"))
	case "spending_summary":
		q := core.SpendingQuery{From: strPtr(a, "from"), To: strPtr(a, "to"), ForecastDays: optional(a.Value("forecast_days"))}
		if v, ok := a.Get("display_currency"); ok {
			s, _ := v.(string) // null 表示不换算
			q.DisplayCurrency = &s
		}
		return core.GetSpendingSummary(c, q)
	case "upcoming_events":
		return core.GetUpcomingEvents(c, core.UpcomingQuery{Days: optional(a.Value("days"))})
	case "search_services":
		return core.SearchServices(c, a)
	case "balances":
		return core.GetBalances(c, core.BalancesQuery{SubscriptionID: str(a, "subscription_id"), EntitlementID: str(a, "entitlement_id")})
	case "service_links":
		return core.GetServiceLinks(c, core.ServiceLinksQuery{ServiceID: str(a, "service_id"), SubscriptionID: str(a, "subscription_id")})
	case "reminder_job_page":
		return core.ListReminderJobPage(c, a)
	case "list_records":
		filters, _ := a.Value("filters").(*jscompat.Object)
		return core.ListRecords(c, str(a, "type"), core.ListOptions{
			Filters: filters, IncludeArchived: optional(a.Value("include_archived")),
			Cursor: optional(a.Value("cursor")), Limit: optional(a.Value("limit")),
		})
	case "describe_all":
		return core.DescribeAll(), nil
	case "settings":
		return core.GetSettings(c)
	case "audit_log":
		return core.ListAuditLog(c, a)
	case "due_reminder_jobs":
		return core.DueReminderJobs(c)
	case "collect_events":
		return core.CollectEvents(c)
	case "export":
		return core.ExportData(c)
	case "migrations":
		return r.migrations()
	}
	return nil, fmt.Errorf("未知的调用 %s", fn)
}

func (r *goRunner) migrations() (any, error) {
	rows, err := r.db.SQL().Query(`select id, hash, created_at, typeof(created_at) from "__drizzle_migrations" order by created_at`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []any{}
	for rows.Next() {
		var id any
		var hash, typ string
		var created int64
		if err := rows.Scan(&id, &hash, &created, &typ); err != nil {
			return nil, err
		}
		out = append(out, jscompat.Obj("id", id, "hash", hash, "created_at", created, "created_at_type", typ))
	}
	return out, rows.Err()
}

// guarded 把结果转成 JSON 值；错误转成与 Node 端相同的 { error: {...} }。
func (r *goRunner) guarded(fn string, a *jscompat.Object) any {
	v, err := r.call(fn, a)
	if err != nil {
		if _, ok := core.AsDomainError(err); ok {
			_, body := core.ErrorBodyOf(err)
			return toJSON(r.t, body)
		}
		r.t.Logf("Go 端 %s 返回非领域错误: %v", fn, err)
		return jscompat.Obj("error", jscompat.Obj("code", "internal"))
	}
	return toJSON(r.t, v)
}

func (r *goRunner) paged(fn string, a *jscompat.Object) any {
	pages := []any{}
	var cursor any
	for i := 0; i < 50; i++ {
		args := a
		if cursor != nil {
			args = a.Clone().Set("cursor", cursor)
		}
		page := r.guarded(fn, args)
		pages = append(pages, page)
		obj, _ := page.(*jscompat.Object)
		next, ok := obj.Value("next_cursor").(string)
		if !ok || next == "" {
			break
		}
		cursor = next
	}
	return pages
}

func toJSON(t *testing.T, v any) any {
	t.Helper()
	b, err := jscompat.Marshal(v)
	if err != nil {
		t.Fatalf("编码结果失败: %v", err)
	}
	d, err := jscompat.Decode(b)
	if err != nil {
		t.Fatalf("解析结果失败: %v", err)
	}
	return d
}

// ---------- 比较 ----------

func mask(v any, keys map[string]bool) any {
	switch x := v.(type) {
	case *jscompat.Object:
		out := jscompat.NewObject()
		for _, k := range x.Keys() {
			if keys[k] {
				out.Set(k, "<masked>")
			} else {
				out.Set(k, mask(x.Value(k), keys))
			}
		}
		return out
	case []any:
		out := make([]any, len(x))
		for i, e := range x {
			out[i] = mask(e, keys)
		}
		return out
	}
	return v
}

// unordered 把对象转成 map，用于判断差异是否只是键的顺序。
func unordered(v any) any {
	switch x := v.(type) {
	case *jscompat.Object:
		m := map[string]any{}
		for _, k := range x.Keys() {
			m[k] = unordered(x.Value(k))
		}
		return m
	case []any:
		out := make([]any, len(x))
		for i, e := range x {
			out[i] = unordered(e)
		}
		return out
	}
	return v
}

func short(v any) string {
	s := string(jscompat.MustMarshal(v))
	if len(s) > 300 {
		s = s[:300] + "…"
	}
	return s
}

// firstDiff 返回第一处不同的路径和两边的值。
func firstDiff(path string, a, b any) string {
	switch x := a.(type) {
	case *jscompat.Object:
		y, ok := b.(*jscompat.Object)
		if !ok {
			break
		}
		ak, bk := x.Keys(), y.Keys()
		if strings.Join(ak, ",") != strings.Join(bk, ",") {
			sa, sb := append([]string(nil), ak...), append([]string(nil), bk...)
			sort.Strings(sa)
			sort.Strings(sb)
			if strings.Join(sa, ",") != strings.Join(sb, ",") {
				return fmt.Sprintf("%s 的键不同\n  Node: %v\n  Go:   %v", path, ak, bk)
			}
		}
		for _, k := range ak {
			if d := firstDiff(path+"."+k, x.Value(k), y.Value(k)); d != "" {
				return d
			}
		}
		if strings.Join(ak, ",") != strings.Join(bk, ",") {
			return fmt.Sprintf("%s 的键顺序不同\n  Node: %v\n  Go:   %v", path, ak, bk)
		}
		return ""
	case []any:
		y, ok := b.([]any)
		if !ok {
			break
		}
		if len(x) != len(y) {
			return fmt.Sprintf("%s 的长度不同：Node %d，Go %d\n  Node: %s\n  Go:   %s", path, len(x), len(y), short(x), short(y))
		}
		for i := range x {
			if d := firstDiff(fmt.Sprintf("%s[%d]", path, i), x[i], y[i]); d != "" {
				return d
			}
		}
		return ""
	}
	if string(jscompat.MustMarshal(a)) == string(jscompat.MustMarshal(b)) {
		return ""
	}
	return fmt.Sprintf("%s 不同\n  Node: %s\n  Go:   %s", path, short(a), short(b))
}

func compareResults(t *testing.T, spec paritySpec, nodeResults, goResults *jscompat.Object) {
	t.Helper()
	keys := map[string]bool{}
	for _, k := range spec.Mask {
		keys[k] = true
	}
	same, orderOnly := 0, 0
	for _, c := range spec.Cases {
		n := mask(nodeResults.Value(c.Name), keys)
		g := mask(goResults.Value(c.Name), keys)
		if string(jscompat.MustMarshal(n)) == string(jscompat.MustMarshal(g)) {
			same++
			continue
		}
		if reflect.DeepEqual(unordered(n), unordered(g)) {
			orderOnly++
			t.Logf("用例 %s 只有键顺序不同：%s", c.Name, firstDiff(c.Name, n, g))
			continue
		}
		t.Errorf("用例 %s 结果不同：%s", c.Name, firstDiff(c.Name, n, g))
	}
	t.Logf("共 %d 个用例：完全一致 %d，仅键顺序不同 %d，不一致 %d",
		len(spec.Cases), same, orderOnly, len(spec.Cases)-same-orderOnly)
}
