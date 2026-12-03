package core

import (
	"testing"

	"github.com/Zker67/tessera/internal/jscompat"
)

// 对应 Node 版核心测试 index.test.ts（提交 bf6b048）。
func TestGetHealth(t *testing.T) {
	jsEqual(t, GetHealth(), jscompat.Obj("status", "ok", "service", "tessera"))
	eq(t, GetHealth(), HealthStatus{Status: "ok", Service: "tessera"})
}
