package demo

import (
	"bytes"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/Zker67/tessera/internal/core"
	"github.com/Zker67/tessera/internal/store"
)

func TestRun(t *testing.T) {
	cwd := t.TempDir()
	now := time.Date(2026, 12, 2, 1, 0, 0, 0, time.UTC)
	run := func(dataDir string, reset bool) (string, error) {
		var out bytes.Buffer
		err := Run(Options{Cwd: cwd, DataDir: dataDir, Reset: reset, Now: now, Out: &out})
		return out.String(), err
	}

	t.Run("TESSERA_DATA_DIR 不是演示目录时拒绝", func(t *testing.T) {
		_, err := run("data", false)
		if !errors.Is(err, ErrAborted) || !strings.Contains(err.Error(), "不是演示目录") {
			t.Fatalf("期望拒绝，实际 %v", err)
		}
		if _, statErr := os.Stat(filepath.Join(cwd, "data")); !os.IsNotExist(statErr) {
			t.Fatal("拒绝时不应创建任何目录")
		}
	})

	t.Run("写入演示库", func(t *testing.T) {
		out, err := run(filepath.Join("data", "demo"), false)
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(out, "今天按 2026-12-02 计（原型日期平移 30 天）") ||
			!strings.Contains(out, `"subscriptions":13,"categories":7`) {
			t.Fatalf("输出:\n%s", out)
		}
		db, err := store.Open(filepath.Join(cwd, "data", "demo", "tessera.db"))
		if err != nil {
			t.Fatal(err)
		}
		defer db.Close()
		page, err := core.ListSubscriptions(core.NewCtx(db, core.Owner), nil)
		if err != nil {
			t.Fatal(err)
		}
		if page.Total != 13 {
			t.Fatalf("订阅 %d 条", page.Total)
		}
	})

	t.Run("已存在时必须 --reset", func(t *testing.T) {
		_, err := run("", false)
		if !errors.Is(err, ErrAborted) || !strings.Contains(err.Error(), "--reset") {
			t.Fatalf("期望拒绝，实际 %v", err)
		}
	})

	t.Run("--reset 重建", func(t *testing.T) {
		if _, err := run("", true); err != nil {
			t.Fatal(err)
		}
	})
}
