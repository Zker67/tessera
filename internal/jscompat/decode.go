package jscompat

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"reflect"
	"sort"
	"strconv"
)

// Decode 按 JSON.parse 的语义解析 JSON：对象解析为 *Object（保持键顺序，重复键取最后的值、
// 位置不变），数字解析为 float64（-0 归一为 0，超出范围为 ±Inf），数组为 []any。
func Decode(data []byte) (any, error) {
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.UseNumber()
	v, err := decodeValue(dec)
	if err != nil {
		return nil, err
	}
	if _, err := dec.Token(); !errors.Is(err, io.EOF) {
		if err == nil {
			return nil, errors.New("jscompat: JSON 之后还有多余内容")
		}
		return nil, err
	}
	return v, nil
}

func decodeValue(dec *json.Decoder) (any, error) {
	tok, err := dec.Token()
	if err != nil {
		return nil, err
	}
	switch t := tok.(type) {
	case json.Delim:
		switch t {
		case '{':
			obj := &Object{}
			for dec.More() {
				keyTok, err := dec.Token()
				if err != nil {
					return nil, err
				}
				key, ok := keyTok.(string)
				if !ok {
					return nil, fmt.Errorf("jscompat: 对象键应为字符串")
				}
				val, err := decodeValue(dec)
				if err != nil {
					return nil, err
				}
				obj.Set(key, val)
			}
			if _, err := dec.Token(); err != nil {
				return nil, err
			}
			return obj, nil
		case '[':
			arr := []any{}
			for dec.More() {
				val, err := decodeValue(dec)
				if err != nil {
					return nil, err
				}
				arr = append(arr, val)
			}
			if _, err := dec.Token(); err != nil {
				return nil, err
			}
			return arr, nil
		}
		return nil, fmt.Errorf("jscompat: 意外的分隔符 %v", t)
	case json.Number:
		return parseNumber(string(t)), nil
	case string, bool, nil:
		return t, nil
	}
	return nil, fmt.Errorf("jscompat: 无法识别的 JSON 记号 %v", tok)
}

// parseNumber 与 JSON.parse 一致：最近舍入，溢出为 ±Inf，-0 归一为 0。
func parseNumber(s string) float64 {
	f, err := strconv.ParseFloat(s, 64)
	if err != nil {
		var ne *strconv.NumError
		if !errors.As(err, &ne) || !errors.Is(ne.Err, strconv.ErrRange) {
			return math.NaN()
		}
	}
	if f == 0 {
		return 0
	}
	return f
}

// Normalize 把 Go 测试或入口层构造的值转换成 Decode 的输出形式：
// 整数和 json.Number 转为 float64，map[string]any 转为 *Object（键按字典序），
// []string 和其他切片转为 []any。已经是 Decode 形式的值原样返回。
func Normalize(v any) any {
	switch x := v.(type) {
	case nil, bool, string, undefinedType:
		return x
	case float64:
		if x == 0 {
			return float64(0)
		}
		return x
	case float32:
		return Normalize(float64(x))
	case int:
		return float64(x)
	case int8:
		return float64(x)
	case int16:
		return float64(x)
	case int32:
		return float64(x)
	case int64:
		return float64(x)
	case uint:
		return float64(x)
	case uint8:
		return float64(x)
	case uint16:
		return float64(x)
	case uint32:
		return float64(x)
	case uint64:
		return float64(x)
	case json.Number:
		return parseNumber(string(x))
	case *Object:
		if x == nil {
			return nil
		}
		out := &Object{}
		for _, k := range x.keys {
			out.Set(k, Normalize(x.vals[k]))
		}
		return out
	case map[string]any:
		keys := make([]string, 0, len(x))
		for k := range x {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		out := &Object{}
		for _, k := range keys {
			out.Set(k, Normalize(x[k]))
		}
		return out
	case []any:
		out := make([]any, len(x))
		for i, e := range x {
			out[i] = Normalize(e)
		}
		return out
	case []string:
		out := make([]any, len(x))
		for i, e := range x {
			out[i] = e
		}
		return out
	}
	rv := reflect.ValueOf(v)
	if rv.Kind() == reflect.Slice || rv.Kind() == reflect.Array {
		out := make([]any, rv.Len())
		for i := range out {
			out[i] = Normalize(rv.Index(i).Interface())
		}
		return out
	}
	if rv.Kind() == reflect.Pointer && rv.IsNil() {
		return nil
	}
	if rv.Kind() == reflect.Pointer {
		return Normalize(rv.Elem().Interface())
	}
	return v
}

// TypeOf 返回 Zod 报错里使用的类型名（util.parsedType）：
// undefined、null、boolean、number、nan、string、array、object。
func TypeOf(v any) string {
	switch x := v.(type) {
	case undefinedType:
		return "undefined"
	case nil:
		return "null"
	case bool:
		return "boolean"
	case float64:
		if math.IsNaN(x) {
			return "nan"
		}
		return "number"
	case float32, int, int64, int32, json.Number:
		return "number"
	case string:
		return "string"
	case []any, []string:
		return "array"
	case *Object, map[string]any:
		return "object"
	}
	return "object"
}

// Truthy 是 JavaScript 的真值判断（只覆盖 JSON 值）。
func Truthy(v any) bool {
	switch x := v.(type) {
	case nil, undefinedType:
		return false
	case bool:
		return x
	case float64:
		return x != 0 && !math.IsNaN(x)
	case int:
		return x != 0
	case int64:
		return x != 0
	case string:
		return x != ""
	}
	return true
}
