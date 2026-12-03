// Package jscompat 在 Go 里复现 Node 版用到的 JavaScript 运行时语义：
// 有序 JSON 对象、JSON.parse / JSON.stringify 的数字与字符串规则、String 的 trim、
// 大小写转换、长度计算、默认排序和 localeCompare。
//
// 领域层（internal/core）依赖这些函数，保证 Go 版和 Node 版对同一份输入给出同样的结果。
package jscompat

import (
	"bytes"
	"encoding/json"
	"fmt"
	"sort"
	"strconv"
)

// Undefined 表示 JavaScript 的 undefined（对象里不存在的键）。
// JSON 本身没有 undefined，它只在校验、比较时作为"缺省"的标记出现。
type undefinedType struct{}

// Undefined 是唯一的 undefined 值。
var Undefined = undefinedType{}

// IsUndefined 判断 v 是否为 Undefined。
func IsUndefined(v any) bool {
	_, ok := v.(undefinedType)
	return ok
}

// Object 是保持键顺序的 JSON 对象，对应 JavaScript 的普通对象。
// 键的遍历顺序与 JavaScript 一致：数组下标形式的键按数值升序排在前面，其余按插入顺序。
// 零值可直接使用。Object 不是并发安全的。
type Object struct {
	keys []string
	vals map[string]any
}

// NewObject 创建空对象。
func NewObject() *Object { return &Object{} }

// Obj 按 键, 值, 键, 值… 的顺序构造对象，便于测试和入口层拼装参数。
func Obj(kv ...any) *Object {
	if len(kv)%2 != 0 {
		panic("jscompat.Obj: 参数个数必须为偶数")
	}
	o := &Object{}
	for i := 0; i < len(kv); i += 2 {
		k, ok := kv[i].(string)
		if !ok {
			panic(fmt.Sprintf("jscompat.Obj: 第 %d 个参数应为字符串键", i))
		}
		o.Set(k, kv[i+1])
	}
	return o
}

// Len 返回键的个数。
func (o *Object) Len() int {
	if o == nil {
		return 0
	}
	return len(o.keys)
}

// Has 判断键是否存在。
func (o *Object) Has(key string) bool {
	if o == nil || o.vals == nil {
		return false
	}
	_, ok := o.vals[key]
	return ok
}

// Get 返回键对应的值；不存在时返回 Undefined 和 false。
func (o *Object) Get(key string) (any, bool) {
	if o == nil || o.vals == nil {
		return Undefined, false
	}
	v, ok := o.vals[key]
	if !ok {
		return Undefined, false
	}
	return v, true
}

// Value 返回键对应的值；不存在时返回 Undefined。
func (o *Object) Value(key string) any {
	v, _ := o.Get(key)
	return v
}

// Set 设置键值。已存在的键保持原来的位置（与 JavaScript 赋值一致）。
// 值为 Undefined 时等同于删除。
func (o *Object) Set(key string, v any) *Object {
	if IsUndefined(v) {
		o.Delete(key)
		return o
	}
	if o.vals == nil {
		o.vals = map[string]any{}
	}
	if _, ok := o.vals[key]; !ok {
		o.keys = append(o.keys, key)
	}
	o.vals[key] = v
	return o
}

// Delete 删除键。
func (o *Object) Delete(key string) {
	if o == nil || o.vals == nil {
		return
	}
	if _, ok := o.vals[key]; !ok {
		return
	}
	delete(o.vals, key)
	for i, k := range o.keys {
		if k == key {
			o.keys = append(o.keys[:i], o.keys[i+1:]...)
			break
		}
	}
}

// Keys 按 JavaScript 的属性顺序返回键：数组下标形式的键按数值升序在前，其余按插入顺序。
func (o *Object) Keys() []string {
	if o == nil {
		return nil
	}
	var index, rest []string
	for _, k := range o.keys {
		if isArrayIndex(k) {
			index = append(index, k)
		} else {
			rest = append(rest, k)
		}
	}
	if len(index) == 0 {
		return append([]string(nil), o.keys...)
	}
	sort.SliceStable(index, func(i, j int) bool {
		a, _ := strconv.ParseUint(index[i], 10, 64)
		b, _ := strconv.ParseUint(index[j], 10, 64)
		return a < b
	})
	return append(index, rest...)
}

// Clone 返回浅拷贝。
func (o *Object) Clone() *Object {
	c := &Object{}
	if o == nil {
		return c
	}
	c.keys = append([]string(nil), o.keys...)
	c.vals = make(map[string]any, len(o.vals))
	for k, v := range o.vals {
		c.vals[k] = v
	}
	return c
}

// isArrayIndex 判断键是否为 JavaScript 的数组下标（0 到 2^32-2 的规范十进制整数）。
func isArrayIndex(k string) bool {
	if k == "" || len(k) > 10 {
		return false
	}
	if len(k) > 1 && k[0] == '0' {
		return false
	}
	for i := 0; i < len(k); i++ {
		if k[i] < '0' || k[i] > '9' {
			return false
		}
	}
	n, err := strconv.ParseUint(k, 10, 64)
	return err == nil && n <= 4294967294
}

// MarshalJSON 按键顺序输出，字符串和数字的写法与 JSON.stringify 一致。
func (o *Object) MarshalJSON() ([]byte, error) {
	if o == nil {
		return []byte("null"), nil
	}
	var buf bytes.Buffer
	if err := writeJSON(&buf, o); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// UnmarshalJSON 解析 JSON 对象并保持键顺序。
func (o *Object) UnmarshalJSON(data []byte) error {
	v, err := Decode(data)
	if err != nil {
		return err
	}
	obj, ok := v.(*Object)
	if !ok {
		return fmt.Errorf("jscompat: 需要 JSON 对象，实际为 %s", TypeOf(v))
	}
	*o = *obj
	return nil
}

// Marshal 把值编码成 JSON，规则与 JSON.stringify 一致（不做 HTML 转义，数字按 JavaScript 写法）。
// 支持 nil、bool、数字、string、[]any、[]string、*Object、map[string]any，以及实现了
// json.Marshaler 的类型；其他类型交给 encoding/json。
func Marshal(v any) ([]byte, error) {
	var buf bytes.Buffer
	if err := writeJSON(&buf, v); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// MustMarshal 与 Marshal 相同，出错时 panic，只用于确定可编码的值。
func MustMarshal(v any) []byte {
	b, err := Marshal(v)
	if err != nil {
		panic(err)
	}
	return b
}

func writeJSON(buf *bytes.Buffer, v any) error {
	switch x := v.(type) {
	case nil:
		buf.WriteString("null")
	case undefinedType:
		buf.WriteString("null")
	case bool:
		if x {
			buf.WriteString("true")
		} else {
			buf.WriteString("false")
		}
	case string:
		buf.WriteString(QuoteString(x))
	case float64:
		buf.WriteString(jsonNumber(x))
	case float32:
		buf.WriteString(jsonNumber(float64(x)))
	case int:
		buf.WriteString(strconv.Itoa(x))
	case int64:
		buf.WriteString(strconv.FormatInt(x, 10))
	case int32:
		buf.WriteString(strconv.FormatInt(int64(x), 10))
	case json.Number:
		f, err := strconv.ParseFloat(string(x), 64)
		if err != nil {
			return err
		}
		buf.WriteString(jsonNumber(f))
	case []any:
		buf.WriteByte('[')
		for i, e := range x {
			if i > 0 {
				buf.WriteByte(',')
			}
			if err := writeJSON(buf, e); err != nil {
				return err
			}
		}
		buf.WriteByte(']')
	case []string:
		buf.WriteByte('[')
		for i, e := range x {
			if i > 0 {
				buf.WriteByte(',')
			}
			buf.WriteString(QuoteString(e))
		}
		buf.WriteByte(']')
	case *Object:
		if x == nil {
			buf.WriteString("null")
			return nil
		}
		buf.WriteByte('{')
		first := true
		for _, k := range x.Keys() {
			val := x.vals[k]
			if IsUndefined(val) {
				continue
			}
			if !first {
				buf.WriteByte(',')
			}
			first = false
			buf.WriteString(QuoteString(k))
			buf.WriteByte(':')
			if err := writeJSON(buf, val); err != nil {
				return err
			}
		}
		buf.WriteByte('}')
	case map[string]any:
		keys := make([]string, 0, len(x))
		for k := range x {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		buf.WriteByte('{')
		for i, k := range keys {
			if i > 0 {
				buf.WriteByte(',')
			}
			buf.WriteString(QuoteString(k))
			buf.WriteByte(':')
			if err := writeJSON(buf, x[k]); err != nil {
				return err
			}
		}
		buf.WriteByte('}')
	default:
		b, err := marshalStd(v)
		if err != nil {
			return err
		}
		buf.Write(b)
	}
	return nil
}

// marshalStd 用 encoding/json 编码，关闭 HTML 转义并去掉末尾换行。
func marshalStd(v any) ([]byte, error) {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(v); err != nil {
		return nil, err
	}
	return unescapeLineSeparators(bytes.TrimRight(buf.Bytes(), "\n")), nil
}

// unescapeLineSeparators 把 encoding/json 总会转义的 \u2028、\u2029 还原成字符本身，
// 与 JSON.stringify 的输出一致（只处理字符串内真正的转义序列）。
func unescapeLineSeparators(b []byte) []byte {
	if !bytes.Contains(b, []byte(`\u202`)) {
		return b
	}
	out := make([]byte, 0, len(b))
	inString := false
	for i := 0; i < len(b); i++ {
		c := b[i]
		switch {
		case c == '"':
			inString = !inString
		case inString && c == '\\' && i+1 < len(b):
			if b[i+1] == 'u' && i+5 < len(b) && string(b[i+2:i+5]) == "202" && (b[i+5] == '8' || b[i+5] == '9') {
				if b[i+5] == '8' {
					out = append(out, "\u2028"...)
				} else {
					out = append(out, "\u2029"...)
				}
				i += 5
				continue
			}
			out = append(out, c, b[i+1])
			i++
			continue
		}
		out = append(out, c)
	}
	return out
}

// MarshalIndent 与 JSON.stringify(v, null, indent) 一致：空对象、空数组写成 {}、[]，键后为 ": "。
func MarshalIndent(v any, indent string) ([]byte, error) {
	compact, err := Marshal(v)
	if err != nil {
		return nil, err
	}
	var buf bytes.Buffer
	if err := json.Indent(&buf, compact, "", indent); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// jsonNumber 是 JSON.stringify 对数字的写法：非有限值写成 null。
func jsonNumber(f float64) string {
	if isNonFinite(f) {
		return "null"
	}
	return NumberToString(f)
}
