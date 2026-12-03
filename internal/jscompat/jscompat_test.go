package jscompat

import "testing"

// 期望值由 Node 26 直接计算得到（Number()、decodeURIComponent、encodeURIComponent、JSON.stringify）。

func TestStringToNumber(t *testing.T) {
	cases := [][2]string{
		{"", "0"}, {" 12 ", "12"}, {"0x1F", "31"}, {"0b101", "5"}, {"0o17", "15"}, {"-0x10", "NaN"},
		{"1e3", "1000"}, {".5", "0.5"}, {"5.", "5"}, {"Infinity", "Infinity"}, {"-Infinity", "-Infinity"},
		{"+1", "1"}, {"1_000", "NaN"}, {"abc", "NaN"}, {"12px", "NaN"}, {" 1 ", "1"}, {"1e400", "Infinity"},
		{"00012", "12"}, {"-0", "0"},
	}
	for _, c := range cases {
		if got := NumberToString(StringToNumber(c[0])); got != c[1] {
			t.Errorf("Number(%q) = %s，期望 %s", c[0], got, c[1])
		}
	}
}

func TestURIComponent(t *testing.T) {
	ok := map[string]string{"%E4%BD%A0": "你", "%e4%bd%a0x": "你x", "a+b%20c": "a+b c", "%2F": "/"}
	for in, want := range ok {
		got, err := DecodeURIComponent(in)
		if err != nil || got != want {
			t.Errorf("decodeURIComponent(%q) = %q, %v，期望 %q", in, got, err, want)
		}
	}
	for _, in := range []string{"%", "%E0%A4", "%C0%80", "%ED%A0%80", "%F4%90%80%80"} {
		if _, err := DecodeURIComponent(in); err == nil {
			t.Errorf("decodeURIComponent(%q) 应当报错", in)
		}
	}
	if got := EncodeURIComponent("a b&c/é😀-_.!~*()'"); got != "a%20b%26c%2F%C3%A9%F0%9F%98%80-_.!~*()'" {
		t.Errorf("encodeURIComponent = %q", got)
	}
}

func TestMarshalIndent(t *testing.T) {
	v := Obj("a", []any{}, "b", NewObject(), "c", []any{1.0, Obj("d", " ")}, "e", "x")
	got, err := MarshalIndent(v, "  ")
	if err != nil {
		t.Fatal(err)
	}
	want := "{\n  \"a\": [],\n  \"b\": {},\n  \"c\": [\n    1,\n    {\n      \"d\": \" \"\n    }\n  ],\n  \"e\": \"x\"\n}"
	if string(got) != want {
		t.Errorf("MarshalIndent =\n%s\n期望\n%s", got, want)
	}
}

// encoding/json 总会把 U+2028、U+2029 写成转义序列，JSON.stringify 不会。
func TestLineSeparatorsNotEscaped(t *testing.T) {
	type wrapped struct {
		S string `json:"s"`
	}
	got := string(MustMarshal(wrapped{S: "a b c\\u2028"}))
	if want := "{\"s\":\"a b c\\\\u2028\"}"; got != want {
		t.Errorf("Marshal = %q，期望 %q", got, want)
	}
}
