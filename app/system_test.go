package main

import (
	"testing"
	"time"
)

func TestExportName(t *testing.T) {
	got := exportName(time.Date(2026, 12, 2, 23, 59, 0, 0, time.Local))
	if got != "tessera-export-2026-12-02.json" {
		t.Fatalf("exportName = %q", got)
	}
}

// OpenURL 只放行 http / https，其他协议在调用系统浏览器之前就拒绝。
func TestOpenURLRejects(t *testing.T) {
	sys := &System{}
	for _, link := range []string{"", "file:///C:/Windows", "javascript:alert(1)", "ms-settings:", "https://", "ftp://example.com"} {
		if err := sys.OpenURL(link); err == nil {
			t.Errorf("OpenURL(%q) 应该被拒绝", link)
		}
	}
}
