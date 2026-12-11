package server

import (
	"context"
	"os"
	"testing"
	"time"
)

// SV15 备份历史走真实 HTTP、真实文件：手动备份成功和失败、定时备份清理都记进服务端。
func TestBackupHistoryAPI(t *testing.T) {
	ctx := context.Background()

	t.Run("手动备份成功：返回记录，历史里有文件和大小", func(t *testing.T) {
		s := startServer(t, nil)
		empty := s.api("/api/backups", callInit{})
		expectEqual(t, "空历史", len(items(empty.body, "items")), 0)
		expectEqual(t, "没有成功的", get(empty.body, "last_success"), nil)

		r := s.api("/api/backup", callInit{method: "POST"})
		expectEqual(t, "status", r.status, 201)
		file := get(r.body, "file").(string)
		expectEqual(t, "record.file", get(r.body, "record.file"), file)

		h := s.api("/api/backups", callInit{})
		expectEqual(t, "条数", len(items(h.body, "items")), 1)
		expectEqual(t, "kind", get(h.body, "items.0.kind"), "manual")
		expectEqual(t, "ok", get(h.body, "items.0.ok"), true)
		info, err := os.Stat(file)
		if err != nil {
			t.Fatal(err)
		}
		expectEqual(t, "size", get(h.body, "items.0.size_bytes"), float64(info.Size()))
		expectEqual(t, "last_success", get(h.body, "last_success.file"), file)
	})

	t.Run("手动备份失败：返回错误，历史里记下失败原因", func(t *testing.T) {
		s := startServer(t, nil)
		// 备份目录的位置被一个普通文件占了，建目录会失败
		if err := os.WriteFile(s.cfg.BackupDir, []byte("x"), 0o644); err != nil {
			t.Fatal(err)
		}
		r := s.api("/api/backup", callInit{method: "POST"})
		if r.status == 201 {
			t.Fatal("备份目录不可用时不应成功")
		}
		h := s.api("/api/backups", callInit{})
		expectEqual(t, "ok", get(h.body, "items.0.ok"), false)
		expectEqual(t, "size", get(h.body, "items.0.size_bytes"), nil)
		if msg, _ := get(h.body, "items.0.error").(string); msg == "" {
			t.Fatal("应记下失败原因")
		}
		expectEqual(t, "last_success", get(h.body, "last_success"), nil)
	})

	t.Run("定时备份：记为 auto，超出保留份数被删的文件标记 removed_at", func(t *testing.T) {
		s := startServer(t, map[string]string{"TESSERA_BACKUP_INTERVAL_HOURS": "1", "TESSERA_BACKUP_KEEP": "1"})
		t0 := time.Date(2026, 12, 10, 0, 0, 0, 0, time.UTC)
		first, err := s.srv.AutoBackupIfDue(ctx, t0)
		if err != nil {
			t.Fatal(err)
		}
		second, err := s.srv.AutoBackupIfDue(ctx, t0.Add(time.Hour))
		if err != nil {
			t.Fatal(err)
		}
		h := s.api("/api/backups", callInit{})
		expectEqual(t, "条数", len(items(h.body, "items")), 2)
		expectEqual(t, "新的在前", get(h.body, "items.0.file"), second)
		expectEqual(t, "kind", get(h.body, "items.0.kind"), "auto")
		expectEqual(t, "新的还在", get(h.body, "items.0.removed_at"), nil)
		expectEqual(t, "旧的", get(h.body, "items.1.file"), first)
		if at, _ := get(h.body, "items.1.removed_at").(string); at == "" {
			t.Fatal("被清理的备份应标记 removed_at")
		}
		if _, err := os.Stat(first); !os.IsNotExist(err) {
			t.Fatal("旧的自动备份文件应已删除")
		}
	})
}
