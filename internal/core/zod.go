package core

import (
	"math"
	"strings"

	"github.com/Zker67/tessera/internal/jscompat"
)

// 本文件是 Zod 4 的最小 Go 复刻，只覆盖 Node 版用到的组合：字符串、数字、布尔、枚举、数组、
// 联合、管道（transform/refine）、可空、可省略和严格对象。目标是对同一输入给出与 Zod 相同的
// 输出值、问题顺序、路径和英文默认提示，并生成与 z.toJSONSchema(io: "input") 相同的 JSON Schema。
//
// 关键语义（来自 zod/v4/core）：
//   - 类型不符的问题会"中止"后续检查；min/max/refine 的问题不中止，后面的检查继续执行。
//   - 长度检查带 when 条件：只要值有 length（字符串、数组），即使类型已经不符也会执行，
//     所以 name: [] 会同时报"expected string"和"不能为空"。字符串长度按码点计数。
//   - 管道左侧有问题时不再执行右侧，也不执行管道自身的 refine。
//   - 对象先逐个校验已声明的字段（按声明顺序），最后报告未知字段（按 JavaScript 键顺序）。

const maxSafeInteger = 9007199254740991

type zIssue struct {
	code    string // invalid_type | invalid_value | too_big | too_small | custom | invalid_union | unrecognized_keys
	path    []string
	message string
	cont    bool     // Zod 的 continue === true：不中止后续检查
	abort   bool     // continue === false：显式中止
	keys    []string // unrecognized_keys 的未知字段
}

type zPayload struct {
	value   any
	issues  []zIssue
	aborted bool
}

func (p *zPayload) push(is zIssue) { p.issues = append(p.issues, is) }

// abortedFrom 对应 util.aborted：从 start 起有任何"非 continue"的问题即为中止。
func (p *zPayload) abortedFrom(start int) bool {
	if p.aborted {
		return true
	}
	for _, is := range p.issues[start:] {
		if !is.cont {
			return true
		}
	}
	return false
}

func (p *zPayload) explicitlyAborted() bool {
	if p.aborted {
		return true
	}
	for _, is := range p.issues {
		if is.abort {
			return true
		}
	}
	return false
}

// zSchema 是一个可执行、可描述的 schema 节点。
type zSchema interface {
	run(p *zPayload)
	optIn() bool  // Zod 的 optin === "optional"
	optOut() bool // Zod 的 optout === "optional"
	jsonSchema() *jscompat.Object
}

// zCheck 是挂在 schema 上的检查；when 不为 nil 时按 Zod 的 when 规则决定是否执行。
type zCheck struct {
	when func(v any) bool
	fn   func(p *zPayload)
}

func runChecks(p *zPayload, checks []zCheck) {
	isAborted := p.abortedFrom(0)
	for _, ch := range checks {
		if ch.when != nil {
			if p.explicitlyAborted() || !ch.when(p.value) {
				continue
			}
		} else if isAborted {
			continue
		}
		n := len(p.issues)
		ch.fn(p)
		if len(p.issues) > n && !isAborted {
			isAborted = p.abortedFrom(n)
		}
	}
}

// ---------- 提示文本（zod/v4/locales/en.js） ----------

func receivedName(v any) string {
	if f, ok := v.(float64); ok && math.IsInf(f, 0) {
		return jscompat.NumberToString(f)
	}
	t := jscompat.TypeOf(v)
	if t == "nan" {
		return "NaN"
	}
	return t
}

func invalidType(expected string, v any) zIssue {
	return zIssue{code: "invalid_type", message: "Invalid input: expected " + expected + ", received " + receivedName(v)}
}

func sizing(origin string) (string, bool) {
	switch origin {
	case "string":
		return "characters", true
	case "array":
		return "items", true
	}
	return "", false
}

func tooBigMessage(origin string, max float64) string {
	if unit, ok := sizing(origin); ok {
		return "Too big: expected " + origin + " to have <=" + jscompat.NumberToString(max) + " " + unit
	}
	return "Too big: expected " + origin + " to be <=" + jscompat.NumberToString(max)
}

func tooSmallMessage(origin string, min float64) string {
	if unit, ok := sizing(origin); ok {
		return "Too small: expected " + origin + " to have >=" + jscompat.NumberToString(min) + " " + unit
	}
	return "Too small: expected " + origin + " to be >=" + jscompat.NumberToString(min)
}

func joinQuoted(values []string, sep string) string {
	parts := make([]string, len(values))
	for i, v := range values {
		parts[i] = `"` + v + `"`
	}
	return strings.Join(parts, sep)
}

func unrecognizedMessage(keys []string) string {
	s := ""
	if len(keys) > 1 {
		s = "s"
	}
	return "Unrecognized key" + s + ": " + joinQuoted(keys, ", ")
}

// ---------- 长度检查 ----------

// lengthOf 对应 input.length：字符串按码点（Zod 4 的计数方式），数组按元素数，
// 对象取其 length 字段（按 Number() 转换）。ok 为 false 表示没有 length（Zod 的 when 不成立）。
func lengthOf(v any) (float64, bool) {
	switch x := v.(type) {
	case string:
		return float64(jscompat.CodePointLen(x)), true
	case []any:
		return float64(len(x)), true
	case *jscompat.Object:
		l, ok := x.Get("length")
		if !ok {
			return 0, false
		}
		return jsToNumber(l), true
	}
	return 0, false
}

func lengthOrigin(v any) string {
	switch v.(type) {
	case string:
		return "string"
	case []any:
		return "array"
	}
	return "unknown"
}

func hasLength(v any) bool {
	_, ok := lengthOf(v)
	return ok
}

func maxLengthCheck(max int) zCheck {
	return zCheck{when: hasLength, fn: func(p *zPayload) {
		l, _ := lengthOf(p.value)
		if l <= float64(max) {
			return
		}
		p.push(zIssue{code: "too_big", message: tooBigMessage(lengthOrigin(p.value), float64(max)), cont: true})
	}}
}

func minLengthCheck(min int, msg string) zCheck {
	return zCheck{when: hasLength, fn: func(p *zPayload) {
		l, _ := lengthOf(p.value)
		if l >= float64(min) {
			return
		}
		m := msg
		if m == "" {
			m = tooSmallMessage(lengthOrigin(p.value), float64(min))
		}
		p.push(zIssue{code: "too_small", message: m, cont: true})
	}}
}

func refineCheck(fn func(v any) bool, msg string) zCheck {
	return zCheck{fn: func(p *zPayload) {
		if !fn(p.value) {
			p.push(zIssue{code: "custom", message: msg, cont: true})
		}
	}}
}

// jsToNumber 是 Number(v) 的简化版，只用于对象上 length 字段这种极端输入。
func jsToNumber(v any) float64 {
	switch x := v.(type) {
	case nil:
		return 0
	case bool:
		if x {
			return 1
		}
		return 0
	case float64:
		return x
	case string:
		t := jscompat.Trim(x)
		if t == "" {
			return 0
		}
		if f, err := parseJSNumber(t); err == nil {
			return f
		}
	}
	return math.NaN()
}

// ---------- 字符串 ----------

type zString struct {
	checks []zCheck
	minLen *int
	maxLen *int
}

func zstr() *zString { return &zString{} }

func (s *zString) trim() *zString {
	s.checks = append(s.checks, zCheck{fn: func(p *zPayload) {
		if str, ok := p.value.(string); ok {
			p.value = jscompat.Trim(str)
		}
	}})
	return s
}

func (s *zString) min(n int, msg string) *zString {
	s.minLen = &n
	s.checks = append(s.checks, minLengthCheck(n, msg))
	return s
}

func (s *zString) max(n int) *zString {
	s.maxLen = &n
	s.checks = append(s.checks, maxLengthCheck(n))
	return s
}

func (s *zString) refine(fn func(string) bool, msg string) *zString {
	s.checks = append(s.checks, refineCheck(func(v any) bool { return fn(v.(string)) }, msg))
	return s
}

func (s *zString) run(p *zPayload) {
	if _, ok := p.value.(string); !ok {
		p.push(invalidType("string", p.value))
	}
	runChecks(p, s.checks)
}

func (s *zString) optIn() bool  { return false }
func (s *zString) optOut() bool { return false }
func (s *zString) jsonSchema() *jscompat.Object {
	o := jscompat.Obj("type", "string")
	if s.minLen != nil {
		o.Set("minLength", *s.minLen)
	}
	if s.maxLen != nil {
		o.Set("maxLength", *s.maxLen)
	}
	return o
}

// ---------- 数字 ----------

type zNumber struct {
	checks []zCheck
	isInt  bool
	minV   *float64
	maxV   *float64
}

func znum() *zNumber { return &zNumber{} }

// int 对应 .int()（Zod 4 的 safeint 格式）：非整数报 "expected int" 并显式中止，超出安全整数范围报大小。
func (n *zNumber) int() *zNumber {
	n.isInt = true
	n.checks = append(n.checks, zCheck{fn: func(p *zPayload) {
		v := p.value.(float64)
		if !jscompat.IsInteger(v) {
			is := invalidType("int", v)
			is.abort = true
			p.push(is)
			return
		}
		if !jscompat.IsSafeInteger(v) {
			if v > 0 {
				p.push(zIssue{code: "too_big", message: tooBigMessage("int", maxSafeInteger), cont: true})
			} else {
				p.push(zIssue{code: "too_small", message: tooSmallMessage("int", -maxSafeInteger), cont: true})
			}
		}
	}})
	return n
}

func (n *zNumber) min(v float64) *zNumber {
	n.minV = &v
	n.checks = append(n.checks, zCheck{fn: func(p *zPayload) {
		if p.value.(float64) >= v {
			return
		}
		p.push(zIssue{code: "too_small", message: tooSmallMessage("number", v), cont: true})
	}})
	return n
}

func (n *zNumber) max(v float64) *zNumber {
	n.maxV = &v
	n.checks = append(n.checks, zCheck{fn: func(p *zPayload) {
		if p.value.(float64) <= v {
			return
		}
		p.push(zIssue{code: "too_big", message: tooBigMessage("number", v), cont: true})
	}})
	return n
}

func (n *zNumber) run(p *zPayload) {
	f, ok := p.value.(float64)
	if !ok || math.IsNaN(f) || math.IsInf(f, 0) {
		p.push(invalidType("number", p.value))
	}
	runChecks(p, n.checks)
}

func (n *zNumber) optIn() bool  { return false }
func (n *zNumber) optOut() bool { return false }
func (n *zNumber) jsonSchema() *jscompat.Object {
	if !n.isInt {
		o := jscompat.Obj("type", "number")
		if n.minV != nil {
			o.Set("minimum", *n.minV)
		}
		if n.maxV != nil {
			o.Set("maximum", *n.maxV)
		}
		return o
	}
	lo, hi := float64(-maxSafeInteger), float64(maxSafeInteger)
	if n.minV != nil && *n.minV > lo {
		lo = *n.minV
	}
	if n.maxV != nil && *n.maxV < hi {
		hi = *n.maxV
	}
	return jscompat.Obj("type", "integer", "minimum", lo, "maximum", hi)
}

// ---------- 布尔 ----------

type zBool struct{}

func zbool() zBool { return zBool{} }

func (zBool) run(p *zPayload) {
	if _, ok := p.value.(bool); !ok {
		p.push(invalidType("boolean", p.value))
	}
}
func (zBool) optIn() bool                  { return false }
func (zBool) optOut() bool                 { return false }
func (zBool) jsonSchema() *jscompat.Object { return jscompat.Obj("type", "boolean") }

// ---------- 枚举 ----------

type zEnum struct{ values []string }

func zenum(values []string) zEnum { return zEnum{values: values} }

func (e zEnum) has(v any) bool {
	s, ok := v.(string)
	if !ok {
		return false
	}
	for _, x := range e.values {
		if x == s {
			return true
		}
	}
	return false
}

func (e zEnum) run(p *zPayload) {
	if e.has(p.value) {
		return
	}
	msg := "Invalid option: expected one of " + joinQuoted(e.values, "|")
	if len(e.values) == 1 {
		msg = `Invalid input: expected "` + e.values[0] + `"`
	}
	p.push(zIssue{code: "invalid_value", message: msg})
}
func (e zEnum) optIn() bool  { return false }
func (e zEnum) optOut() bool { return false }
func (e zEnum) jsonSchema() *jscompat.Object {
	vals := make([]any, len(e.values))
	for i, v := range e.values {
		vals[i] = v
	}
	return jscompat.Obj("type", "string", "enum", vals)
}

// ---------- 数组 ----------

type zArray struct {
	elem   zSchema
	checks []zCheck
	minLen *int
	maxLen *int
}

func zarray(elem zSchema) *zArray { return &zArray{elem: elem} }

func (a *zArray) min(n int) *zArray {
	a.minLen = &n
	a.checks = append(a.checks, minLengthCheck(n, ""))
	return a
}

func (a *zArray) max(n int) *zArray {
	a.maxLen = &n
	a.checks = append(a.checks, maxLengthCheck(n))
	return a
}

func (a *zArray) run(p *zPayload) {
	arr, ok := p.value.([]any)
	if !ok {
		p.push(invalidType("array", p.value))
	} else {
		out := make([]any, len(arr))
		for i, e := range arr {
			r := &zPayload{value: e}
			a.elem.run(r)
			for _, is := range r.issues {
				is.path = append([]string{itoa(i)}, is.path...)
				p.push(is)
			}
			out[i] = r.value
		}
		p.value = out
	}
	runChecks(p, a.checks)
}

func (a *zArray) optIn() bool  { return false }
func (a *zArray) optOut() bool { return false }
func (a *zArray) jsonSchema() *jscompat.Object {
	o := jscompat.NewObject()
	if a.minLen != nil {
		o.Set("minItems", *a.minLen)
	}
	if a.maxLen != nil {
		o.Set("maxItems", *a.maxLen)
	}
	o.Set("type", "array")
	o.Set("items", a.elem.jsonSchema())
	return o
}

// ---------- 联合 ----------

type zUnion struct{ options []zSchema }

func zunion(options ...zSchema) zUnion { return zUnion{options: options} }

func (u zUnion) run(p *zPayload) {
	results := make([]*zPayload, len(u.options))
	for i, opt := range u.options {
		r := &zPayload{value: p.value}
		opt.run(r)
		if len(r.issues) == 0 {
			p.value = r.value
			return
		}
		results[i] = r
	}
	var nonaborted []*zPayload
	for _, r := range results {
		if !r.abortedFrom(0) {
			nonaborted = append(nonaborted, r)
		}
	}
	if len(nonaborted) == 1 {
		p.value = nonaborted[0].value
		p.issues = append(p.issues, nonaborted[0].issues...)
		return
	}
	p.push(zIssue{code: "invalid_union", message: "Invalid input"})
}

func (u zUnion) optIn() bool  { return false }
func (u zUnion) optOut() bool { return false }
func (u zUnion) jsonSchema() *jscompat.Object {
	var types []any
	for _, opt := range u.options {
		s := opt.jsonSchema()
		if t, ok := simpleType(s); ok {
			types = append(types, t...)
			continue
		}
		anyOf := make([]any, len(u.options))
		for i, o := range u.options {
			anyOf[i] = o.jsonSchema()
		}
		return jscompat.Obj("anyOf", anyOf)
	}
	return jscompat.Obj("type", types)
}

// simpleType 判断 schema 是否只有 type 一个键，是则返回类型列表。
func simpleType(s *jscompat.Object) ([]any, bool) {
	if s.Len() != 1 {
		return nil, false
	}
	t, ok := s.Get("type")
	if !ok {
		return nil, false
	}
	switch x := t.(type) {
	case string:
		return []any{x}, true
	case []any:
		return x, true
	}
	return nil, false
}

// ---------- 管道、转换 ----------

type zPipe struct {
	in, out zSchema
	checks  []zCheck
}

// zpipe 对应 in.transform(...) / in.pipe(out)。
func zpipe(in, out zSchema) *zPipe { return &zPipe{in: in, out: out} }

func (pp *zPipe) refine(fn func(v any) bool, msg string) *zPipe {
	pp.checks = append(pp.checks, refineCheck(fn, msg))
	return pp
}

func (pp *zPipe) run(p *zPayload) {
	pp.in.run(p)
	for _, is := range p.issues {
		if is.code != "unrecognized_keys" {
			p.aborted = true
			return
		}
	}
	pp.out.run(p)
	runChecks(p, pp.checks)
}

func (pp *zPipe) optIn() bool                  { return pp.in.optIn() }
func (pp *zPipe) optOut() bool                 { return pp.out.optOut() }
func (pp *zPipe) jsonSchema() *jscompat.Object { return pp.in.jsonSchema() }

type zTransform struct{ fn func(v any) any }

func ztransform(fn func(v any) any) zTransform { return zTransform{fn: fn} }

func (t zTransform) run(p *zPayload)              { p.value = t.fn(p.value) }
func (t zTransform) optIn() bool                  { return true }
func (t zTransform) optOut() bool                 { return false }
func (t zTransform) jsonSchema() *jscompat.Object { return jscompat.NewObject() }

// ---------- 可空、可省略 ----------

type zNullable struct{ inner zSchema }

func znull(inner zSchema) zNullable { return zNullable{inner: inner} }

func (n zNullable) run(p *zPayload) {
	if p.value == nil {
		return
	}
	n.inner.run(p)
}
func (n zNullable) optIn() bool  { return n.inner.optIn() }
func (n zNullable) optOut() bool { return n.inner.optOut() }
func (n zNullable) jsonSchema() *jscompat.Object {
	inner := n.inner.jsonSchema()
	if t, ok := simpleType(inner); ok {
		return jscompat.Obj("type", append(append([]any{}, t...), "null"))
	}
	return jscompat.Obj("anyOf", []any{inner, jscompat.Obj("type", "null")})
}

type zOptional struct{ inner zSchema }

func zopt(inner zSchema) zOptional { return zOptional{inner: inner} }

func (o zOptional) run(p *zPayload) {
	if jscompat.IsUndefined(p.value) {
		return
	}
	o.inner.run(p)
}
func (o zOptional) optIn() bool                  { return true }
func (o zOptional) optOut() bool                 { return true }
func (o zOptional) jsonSchema() *jscompat.Object { return o.inner.jsonSchema() }

// ---------- 描述、记录、任意值 ----------

// zDescribed 对应 .describe(text)。z.toJSONSchema 里描述写在节点自身：包装节点（optional）
// 展开内层时描述排在最前，基础节点（string、enum 等）的描述排在最后。
type zDescribed struct {
	inner zSchema
	text  string
}

func zdescribe(inner zSchema, text string) zDescribed { return zDescribed{inner: inner, text: text} }

func (d zDescribed) run(p *zPayload) { d.inner.run(p) }
func (d zDescribed) optIn() bool     { return d.inner.optIn() }
func (d zDescribed) optOut() bool    { return d.inner.optOut() }
func (d zDescribed) jsonSchema() *jscompat.Object {
	inner := d.inner.jsonSchema()
	if _, wrapper := d.inner.(zOptional); !wrapper {
		return inner.Clone().Set("description", d.text)
	}
	out := jscompat.Obj("description", d.text)
	for _, k := range inner.Keys() {
		out.Set(k, inner.Value(k))
	}
	return out
}

// zRecord 对应 z.record(z.string(), value)：输入必须是普通对象，逐个校验值。
type zRecord struct{ value zSchema }

func zrecord(value zSchema) zRecord { return zRecord{value: value} }

func (r zRecord) run(p *zPayload) {
	input, ok := p.value.(*jscompat.Object)
	if !ok {
		p.push(invalidType("record", p.value))
		return
	}
	out := jscompat.NewObject()
	for _, k := range input.Keys() {
		if k == "__proto__" {
			continue
		}
		v := &zPayload{value: input.Value(k)}
		r.value.run(v)
		for _, is := range v.issues {
			is.path = append([]string{k}, is.path...)
			p.push(is)
		}
		out.Set(k, v.value)
	}
	p.value = out
}
func (r zRecord) optIn() bool  { return false }
func (r zRecord) optOut() bool { return false }
func (r zRecord) jsonSchema() *jscompat.Object {
	return jscompat.Obj("type", "object", "propertyNames", jscompat.Obj("type", "string"),
		"additionalProperties", r.value.jsonSchema())
}

// zUnknown 对应 z.unknown()：接受任何值。
type zUnknown struct{}

func (zUnknown) run(*zPayload)                {}
func (zUnknown) optIn() bool                  { return true }
func (zUnknown) optOut() bool                 { return true }
func (zUnknown) jsonSchema() *jscompat.Object { return jscompat.NewObject() }

// ---------- 对象 ----------

type zField struct {
	name   string
	schema zSchema
}

// zObject 默认是严格对象（.strict()）：未声明的字段报 unrecognized_keys。
// strip 为 true 时对应普通 z.object()：未声明的字段直接丢弃，JSON Schema 不写 additionalProperties。
type zObject struct {
	fields []zField
	strip  bool
}

func zobject(fields ...zField) *zObject { return &zObject{fields: fields} }

// zstripObject 对应普通的 z.object({...})（strip 模式）。
func zstripObject(fields ...zField) *zObject { return &zObject{fields: fields, strip: true} }

func field(name string, schema zSchema) zField { return zField{name: name, schema: schema} }

func (o *zObject) has(name string) bool {
	for _, f := range o.fields {
		if f.name == name {
			return true
		}
	}
	return false
}

// partial 对应 .partial()：所有字段可省略。
func (o *zObject) partial() *zObject {
	out := &zObject{}
	for _, f := range o.fields {
		out.fields = append(out.fields, field(f.name, zopt(f.schema)))
	}
	return out
}

// omit 对应 .omit({...})。
func (o *zObject) omit(names ...string) *zObject {
	out := &zObject{}
	for _, f := range o.fields {
		skip := false
		for _, n := range names {
			if f.name == n {
				skip = true
			}
		}
		if !skip {
			out.fields = append(out.fields, f)
		}
	}
	return out
}

func (o *zObject) run(p *zPayload) {
	input, ok := p.value.(*jscompat.Object)
	if !ok {
		p.push(invalidType("object", p.value))
		return
	}
	out := jscompat.NewObject()
	for _, f := range o.fields {
		if f.name == "__proto__" {
			continue
		}
		value, present := input.Get(f.name)
		r := &zPayload{value: value}
		f.schema.run(r)
		in, outOpt := f.schema.optIn(), f.schema.optOut()
		if !present && outOpt && in {
			continue
		}
		if len(r.issues) > 0 {
			if in && outOpt && !present {
				continue
			}
			for _, is := range r.issues {
				is.path = append([]string{f.name}, is.path...)
				p.push(is)
			}
		}
		if !present && !in {
			if len(r.issues) == 0 {
				p.push(zIssue{code: "invalid_type", path: []string{f.name}, message: "Invalid input: expected nonoptional, received undefined"})
			}
			continue
		}
		if !jscompat.IsUndefined(r.value) {
			out.Set(f.name, r.value)
		}
	}
	var unknown []string
	for _, k := range input.Keys() {
		if !o.strip && !o.has(k) {
			unknown = append(unknown, k)
		}
	}
	if len(unknown) > 0 {
		p.push(zIssue{code: "unrecognized_keys", message: unrecognizedMessage(unknown), keys: unknown, cont: true})
	}
	p.value = out
}

func (o *zObject) optIn() bool  { return false }
func (o *zObject) optOut() bool { return false }

func (o *zObject) jsonSchema() *jscompat.Object {
	props := jscompat.NewObject()
	var required []any
	for _, f := range o.fields {
		props.Set(f.name, f.schema.jsonSchema())
		if !f.schema.optIn() {
			required = append(required, f.name)
		}
	}
	s := jscompat.Obj("type", "object", "properties", props)
	if len(required) > 0 {
		s.Set("required", required)
	}
	if !o.strip {
		s.Set("additionalProperties", false)
	}
	return s
}

// documentSchema 是顶层 JSON Schema（带 $schema），对应 z.toJSONSchema(schema, { io: "input" })。
func (o *zObject) documentSchema() *jscompat.Object {
	doc := jscompat.Obj("$schema", "https://json-schema.org/draft/2020-12/schema")
	inner := o.jsonSchema()
	for _, k := range inner.Keys() {
		doc.Set(k, inner.Value(k))
	}
	return doc
}

// parse 校验输入，返回输出值和全部问题（顺序与 Zod 相同）。
func (o *zObject) parse(input any) (*jscompat.Object, []zIssue) {
	p := &zPayload{value: jscompat.Normalize(input)}
	o.run(p)
	if len(p.issues) > 0 {
		return nil, p.issues
	}
	return p.value.(*jscompat.Object), nil
}

// fieldOf 把问题路径转换成字段名：a.b.0，路径为空时为 "(root)"。
func fieldOf(is zIssue) string {
	if len(is.path) == 0 {
		return "(root)"
	}
	return strings.Join(is.path, ".")
}

// issuesToFields 用 Zod 的默认提示转换问题。
func issuesToFields(issues []zIssue) []FieldIssue {
	out := make([]FieldIssue, len(issues))
	for i, is := range issues {
		out[i] = FieldIssue{Field: fieldOf(is), Message: is.message}
	}
	return out
}

// parsePlain 校验查询、续费、余额、设置等输入；失败时返回 validation_failed。
func parsePlain(schema *zObject, input any) (*jscompat.Object, error) {
	out, issues := schema.parse(input)
	if len(issues) > 0 {
		return nil, ValidationError(issuesToFields(issues))
	}
	return out, nil
}
