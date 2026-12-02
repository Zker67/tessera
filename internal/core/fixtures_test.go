package core

import (
	"archive/zip"
	"bytes"
	"fmt"
	"go/format"
	"math/big"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"testing"
	"time"

	"github.com/Zker67/tessera/internal/jscompat"
	"github.com/Zker67/tessera/internal/store"
)

// 本文件用 testdata 下由 Node 版生成的基准（internal/parity/node/gen-fixtures.ts）逐条比对：
// Zod 校验结果、describe 的 JSON Schema、Temporal 换算、金额运算、JavaScript 字符串语义和幂等摘要。

func loadFixture(t *testing.T, name string) any {
	t.Helper()
	b, err := os.ReadFile(filepath.Join("testdata", name))
	if err != nil {
		t.Fatalf("读取基准 %s 失败: %v", name, err)
	}
	v, err := jscompat.Decode(b)
	if err != nil {
		t.Fatalf("解析基准 %s 失败: %v", name, err)
	}
	return expandRep(v)
}

// expandRep 展开生成器压缩的长字符串 {"$rep": 单元, "n": 次数}。
func expandRep(v any) any {
	switch x := v.(type) {
	case *jscompat.Object:
		if x.Len() == 2 && x.Has("$rep") && x.Has("n") {
			unit, _ := x.Value("$rep").(string)
			n, _ := x.Value("n").(float64)
			return strings.Repeat(unit, int(n))
		}
		out := jscompat.NewObject()
		for _, k := range x.Keys() {
			out.Set(k, expandRep(x.Value(k)))
		}
		return out
	case []any:
		out := make([]any, len(x))
		for i, e := range x {
			out[i] = expandRep(e)
		}
		return out
	}
	return v
}

func objects(t *testing.T, v any) []*jscompat.Object {
	t.Helper()
	arr, ok := v.([]any)
	if !ok {
		t.Fatalf("基准格式错误：应为数组")
	}
	out := make([]*jscompat.Object, len(arr))
	for i, e := range arr {
		out[i] = e.(*jscompat.Object)
	}
	return out
}

// mismatches 收集不一致项，最多报告 limit 条，避免刷屏。
type mismatches struct {
	t     *testing.T
	count int
	limit int
}

func (m *mismatches) add(format string, args ...any) {
	m.t.Helper()
	m.count++
	if m.count <= m.limit {
		m.t.Errorf(format, args...)
	}
}

func (m *mismatches) done(total int) {
	m.t.Helper()
	if m.count > m.limit {
		m.t.Errorf("…共 %d 处不一致（只列出前 %d 处）", m.count, m.limit)
	}
	m.t.Logf("比对 %d 条，不一致 %d 条", total, m.count)
}

func TestZodCasesMatchNode(t *testing.T) {
	cases := objects(t, loadFixture(t, "zod_cases.json"))
	plain := plainSchemas()
	m := &mismatches{t: t, limit: 30}
	for i, c := range cases {
		name := c.Value("schema").(string)
		input := c.Value("input")
		var data *jscompat.Object
		var err error
		switch {
		case strings.HasPrefix(name, "create:"):
			def := entities[strings.TrimPrefix(name, "create:")]
			data, err = parseEntity(def, def.create, input)
		case strings.HasPrefix(name, "update:"):
			def := entities[strings.TrimPrefix(name, "update:")]
			data, err = parseEntity(def, def.update, input)
		default:
			schema, ok := plain[name]
			if !ok {
				t.Fatalf("未知的 schema %s", name)
			}
			data, err = parsePlain(schema, input)
		}
		wantOK := c.Value("ok").(bool)
		in := string(jscompat.MustMarshal(input))
		if (err == nil) != wantOK {
			m.add("#%d %s 输入 %s：ok 应为 %v，实际错误 %v", i, name, in, wantOK, err)
			continue
		}
		if wantOK {
			if g, w := canonJSON(t, data), canonJSON(t, c.Value("data")); g != w {
				m.add("#%d %s 输入 %s：\n输出 %s\n预期 %s", i, name, in, g, w)
			}
			continue
		}
		de, ok := AsDomainError(err)
		if !ok {
			m.add("#%d %s 输入 %s：应为校验错误，实际 %v", i, name, in, err)
			continue
		}
		if g, w := canonJSON(t, de.Issues()), canonJSON(t, c.Value("issues")); g != w {
			m.add("#%d %s 输入 %s：\n问题 %s\n预期 %s", i, name, in, g, w)
		}
	}
	m.done(len(cases))
}

func TestDescribeMatchesNode(t *testing.T) {
	fx := loadFixture(t, "describe.json").(*jscompat.Object)
	jsEqual(t, DescribeAll(), fx.Value("all"))
	entitiesFx := fx.Value("entities").(*jscompat.Object)
	for _, typ := range EntityTypes {
		t.Run(typ, func(t *testing.T) {
			jsEqual(t, must(DescribeEntity(typ))(t), entitiesFx.Value(typ))
		})
	}
	plainFx := fx.Value("plain_schemas").(*jscompat.Object)
	for _, name := range plainFx.Keys() {
		t.Run(name, func(t *testing.T) {
			schema := InputSchema(name)
			if schema == nil {
				t.Fatalf("缺少 schema %s", name)
			}
			jsEqual(t, schema, plainFx.Value(name))
		})
	}
	_, err := DescribeEntity("nope")
	de := expectError(t, err, CodeValidationFailed)
	eq(t, de.Message, "未知的对象类型 nope")
	jsEqual(t, de.Issues(), []FieldIssue{{Field: "type", Message: "可选值：" + strings.Join(EntityTypes, ", ")}})
}

func outOrErr(v string, err error) string {
	if err != nil {
		return "<错误>"
	}
	return v
}

func expectedOut(c *jscompat.Object) string {
	if c.Has("err") {
		return "<错误>"
	}
	return c.Value("out").(string)
}

func TestTemporalMatchesNode(t *testing.T) {
	fx := loadFixture(t, "temporal.json").(*jscompat.Object)
	m := &mismatches{t: t, limit: 30}
	total := 0
	for _, c := range objects(t, fx.Value("precision")) {
		total++
		s := c.Value("s").(string)
		p, ok := DatePrecisionOf(s)
		var got any = string(p)
		if !ok {
			got = nil
		}
		if got != c.Value("precision") || IsValidFlexDate(s) != c.Value("valid").(bool) {
			m.add("精度 %q：实际 %v/%v，预期 %v/%v", s, got, IsValidFlexDate(s), c.Value("precision"), c.Value("valid"))
		}
	}
	for _, c := range objects(t, fx.Value("instants")) {
		total++
		s, tz := c.Value("s").(string), c.Value("tz").(string)
		edge := EdgeStart
		if c.Value("edge") == "end" {
			edge = EdgeEnd
		}
		inst, err := FlexToInstant(s, tz, edge)
		if got := outOrErr(FormatInstant(inst), err); got != expectedOut(c) {
			m.add("flexToInstant(%q, %q, %v)：实际 %s，预期 %s", s, tz, c.Value("edge"), got, expectedOut(c))
		}
	}
	for _, c := range objects(t, fx.Value("plain_dates")) {
		total++
		s, tz := c.Value("s").(string), c.Value("tz").(string)
		d, err := FlexToPlainDate(s, tz)
		if got := outOrErr(d.String(), err); got != expectedOut(c) {
			m.add("flexToPlainDate(%q, %q)：实际 %s，预期 %s", s, tz, got, expectedOut(c))
		}
	}
	for _, c := range objects(t, fx.Value("fire")) {
		total++
		s, tz := c.Value("s").(string), c.Value("tz").(string)
		lead := int64(c.Value("lead").(float64))
		inst, err := FireInstant(s, lead, tz)
		if got := outOrErr(FormatInstant(inst), err); got != expectedOut(c) {
			m.add("fireInstant(%q, %d, %q)：实际 %s，预期 %s", s, lead, tz, got, expectedOut(c))
		}
	}
	for _, c := range objects(t, fx.Value("add_months")) {
		total++
		base := must(ParsePlainDate(c.Value("base").(string)))(t)
		n := int(c.Value("n").(float64))
		anchor := c.Value("anchor").(string)
		if got := AddCalendarMonths(base, n, anchor).String(); got != c.Value("out") {
			m.add("addCalendarMonths(%v, %d, %s)：实际 %s，预期 %v", base, n, anchor, got, c.Value("out"))
		}
	}
	for _, c := range objects(t, fx.Value("until")) {
		total++
		a := must(ParsePlainDate(c.Value("a").(string)))(t)
		b := must(ParsePlainDate(c.Value("b").(string)))(t)
		months, days := untilMonths(a, b)
		wantMonths := int(c.Value("months").(float64)) + 12*int(c.Value("years").(float64))
		if months != wantMonths || days != int(c.Value("days").(float64)) {
			m.add("%v.until(%v)：实际 %d 月 %d 天，预期 %d 月 %v 天", a, b, months, days, wantMonths, c.Value("days"))
		}
	}
	for _, c := range objects(t, fx.Value("instant_strings")) {
		total++
		ns, _ := new(big.Int).SetString(c.Value("ns").(string), 10)
		sec, nsec := new(big.Int).DivMod(ns, big.NewInt(1e9), new(big.Int))
		if got := FormatInstant(time.Unix(sec.Int64(), nsec.Int64())); got != c.Value("out") {
			m.add("Instant(%v).toString()：实际 %s，预期 %v", ns, got, c.Value("out"))
		}
	}
	for _, c := range objects(t, fx.Value("zones")) {
		total++
		tz := c.Value("tz").(string)
		if IsValidTimeZone(tz) != c.Value("valid").(bool) {
			m.add("时区 %q：实际 %v，预期 %v", tz, IsValidTimeZone(tz), c.Value("valid"))
		}
	}
	m.done(total)
}

func TestMoneyMatchesNode(t *testing.T) {
	fx := loadFixture(t, "money.json").(*jscompat.Object)
	m := &mismatches{t: t, limit: 30}
	total := 0
	units := func(s string) *big.Int {
		u, ok := new(big.Int).SetString(s, 10)
		if !ok {
			t.Fatalf("无效的单位 %q", s)
		}
		return u
	}
	for _, c := range objects(t, fx.Value("normalize")) {
		total++
		in := c.Value("in").(string)
		if got := must(NormalizeDecimal(in))(t); got != c.Value("out") {
			m.add("normalizeDecimal(%q)：实际 %s，预期 %v", in, got, c.Value("out"))
		}
	}
	for _, c := range objects(t, fx.Value("units")) {
		total++
		in := c.Value("in").(string)
		u := must(ToUnits(in))(t)
		got := []string{u.String(), FromUnits(u, 0), FromUnits(u, 2), FromUnits(u, 6)}
		want := []any{c.Value("units"), c.Value("from0"), c.Value("from2"), c.Value("from6")}
		if canonJSON(t, got) != canonJSON(t, want) {
			m.add("toUnits/fromUnits(%q)：实际 %v，预期 %v", in, got, want)
		}
	}
	for _, c := range objects(t, fx.Value("round")) {
		total++
		u := units(c.Value("units").(string))
		digits := int(c.Value("digits").(float64))
		if got := RoundUnits(u, digits).String(); got != c.Value("out") {
			m.add("roundUnits(%v, %d)：实际 %s，预期 %v", u, digits, got, c.Value("out"))
		}
	}
	for _, c := range objects(t, fx.Value("divide")) {
		total++
		u := units(c.Value("units").(string))
		divisor := c.Value("divisor").(float64)
		r, err := DivideUnits(u, divisor)
		got := "<错误>"
		if err == nil {
			got = r.String()
		}
		if got != expectedOut(c) {
			m.add("divideUnits(%v, %v)：实际 %s，预期 %s", u, divisor, got, expectedOut(c))
		}
	}
	m.done(total)
}

func TestJSStringsMatchNode(t *testing.T) {
	fx := loadFixture(t, "jsstrings.json").(*jscompat.Object)
	m := &mismatches{t: t, limit: 30}
	total := 0
	for _, c := range objects(t, fx.Value("numbers")) {
		total++
		n := c.Value("n").(float64)
		if got := jscompat.NumberToString(n); got != c.Value("s") {
			m.add("String(%v)：实际 %s，预期 %v", n, got, c.Value("s"))
		}
	}
	strs := fx.Value("strings").([]any)
	compare := fx.Value("compare").([]any)
	lower := fx.Value("lower").([]any)
	for i, a := range strs {
		row := compare[i].(string)
		for j, b := range strs {
			total++
			c := jscompat.LocaleCompare(a.(string), b.(string))
			got := byte('0')
			if c < 0 {
				got = '-'
			} else if c > 0 {
				got = '+'
			}
			if got != row[j] {
				m.add("%q.localeCompare(%q)：实际 %c，预期 %c", a, b, got, row[j])
			}
		}
		total++
		if got := jscompat.ToLower(a.(string)); got != lower[i] {
			m.add("%q.toLowerCase()：实际 %q，预期 %q", a, got, lower[i])
		}
	}
	for _, c := range objects(t, fx.Value("upper_currency")) {
		total++
		s := c.Value("s").(string)
		if got := jscompat.ToUpper(jscompat.Trim(s)); got != c.Value("upper") || IsValidCurrency(s) != c.Value("valid").(bool) {
			m.add("币种 %q：实际 %q/%v，预期 %v/%v", s, got, IsValidCurrency(s), c.Value("upper"), c.Value("valid"))
		}
	}
	for _, c := range objects(t, fx.Value("trim")) {
		total++
		s := c.Value("s").(string)
		if got := jscompat.Trim(s); got != c.Value("out") {
			m.add("%q.trim()：实际 %q，预期 %q", s, got, c.Value("out"))
		}
	}
	for _, c := range objects(t, fx.Value("split")) {
		total++
		s := c.Value("s").(string)
		if got := jscompat.SplitWhitespace(s); canonJSON(t, got) != canonJSON(t, c.Value("out")) {
			m.add("%q.split(/\\s+/)：实际 %q，预期 %v", s, got, c.Value("out"))
		}
	}
	for _, c := range objects(t, fx.Value("sort_default")) {
		total++
		var arr []string
		for _, e := range c.Value("in").([]any) {
			arr = append(arr, e.(string))
		}
		sort.SliceStable(arr, func(i, j int) bool { return jscompat.CompareUTF16(arr[i], arr[j]) < 0 })
		if canonJSON(t, arr) != canonJSON(t, c.Value("out")) {
			m.add("默认排序：实际 %q，预期 %v", arr, c.Value("out"))
		}
	}
	m.done(total)
}

func TestStableHashMatchesNode(t *testing.T) {
	for _, c := range objects(t, loadFixture(t, "stable_hash.json")) {
		op := c.Value("op").(string)
		payload := c.Value("payload")
		eq(t, stableStringify(jscompat.Obj("op", op, "payload", payload)), c.Value("text").(string))
		eq(t, requestHash(op, payload), c.Value("hash").(string))
	}
}

// TestTableColumnsMatchDatabase 检查结构体的列（名称、顺序、类型、非空）与迁移建出的表一致。
func TestTableColumnsMatchDatabase(t *testing.T) {
	db := must(store.Open(filepath.Join(t.TempDir(), "schema.db")))(t)
	defer db.Close()
	for _, tbl := range allTables {
		rows, err := db.SQL().Query(`SELECT name, type, "notnull" FROM pragma_table_info(?) ORDER BY cid`, tbl.name)
		if err != nil {
			t.Fatal(err)
		}
		var got []string
		for rows.Next() {
			var name, typ string
			var notNull int
			if err := rows.Scan(&name, &typ, &notNull); err != nil {
				t.Fatal(err)
			}
			got = append(got, fmt.Sprintf("%s %s %d", name, strings.ToLower(typ), notNull))
		}
		rows.Close()
		var want []string
		for _, c := range tbl.cols {
			typ := "text"
			switch c.kind {
			case colInt, colBool:
				typ = "integer"
			case colReal:
				typ = "real"
			}
			notNull := 1
			if c.nullable {
				notNull = 0
			}
			if c.kind == colJSON {
				// JSON 列在结构体里统一可空，非空约束以库为准
				for _, g := range got {
					if strings.HasPrefix(g, c.name+" ") {
						notNull = int(g[len(g)-1] - '0')
					}
				}
			}
			want = append(want, fmt.Sprintf("%s %s %d", c.name, typ, notNull))
		}
		jsEqual(t, got, want)
	}
}

// TestZoneNamesUpToDate 检查 tznames.go 与当前 Go 自带的时区库一致；
// 设置 TESSERA_GEN_TZNAMES=1 时重新生成 tznames.go。
func TestZoneNamesUpToDate(t *testing.T) {
	zipPath := filepath.Join(runtime.GOROOT(), "lib", "time", "zoneinfo.zip")
	r, err := zip.OpenReader(zipPath)
	if err != nil {
		t.Skipf("找不到 %s：%v", zipPath, err)
	}
	defer r.Close()
	var names []string
	for _, f := range r.File {
		if !strings.HasSuffix(f.Name, "/") {
			names = append(names, f.Name)
		}
	}
	sort.Strings(names)
	if os.Getenv("TESSERA_GEN_TZNAMES") == "1" {
		var b bytes.Buffer
		b.WriteString("// 由 TestZoneNamesUpToDate 生成（TESSERA_GEN_TZNAMES=1 go test ./internal/core -run TestZoneNamesUpToDate），不要手改。\n")
		fmt.Fprintf(&b, "// 来源：Go %s 的 lib/time/zoneinfo.zip，与嵌入的 time/tzdata 相同。\n\npackage core\n\n", runtime.Version())
		b.WriteString("// ianaZoneNames 是全部 IANA 时区名，用于不区分大小写地解析时区（Temporal 的行为）。\nvar ianaZoneNames = []string{\n")
		for _, n := range names {
			fmt.Fprintf(&b, "\t%q,\n", n)
		}
		b.WriteString("}\n")
		src, err := format.Source(b.Bytes())
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile("tznames.go", src, 0o644); err != nil {
			t.Fatal(err)
		}
		t.Logf("已重新生成 tznames.go（%d 个时区）", len(names))
		return
	}
	jsEqual(t, ianaZoneNames, names)
}
