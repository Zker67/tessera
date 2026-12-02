package core

import (
	"testing"

	"github.com/Zker67/tessera/internal/jscompat"
)

// 对应 packages/core/tests/index.test.ts。
func TestGetHealth(t *testing.T) {
	jsEqual(t, GetHealth(), jscompat.Obj("status", "ok", "service", "tessera"))
	eq(t, GetHealth(), HealthStatus{Status: "ok", Service: "tessera"})
}
