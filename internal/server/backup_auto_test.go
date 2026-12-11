package server

import (
	"context"
	"database/sql"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"testing"
	"time"

	_ "modernc.org/sqlite"

	"github.com/Zker67/tessera/internal/core"
	"github.com/Zker67/tessera/internal/jscompat"
)

func TestBackupConfig(t *testing.T) {
	cfg, err := LoadConfig(env(map[string]string{"TESSERA_PASSWORD": "12345678"}))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.BackupInterval != 0 || cfg.BackupKeep != 14 {
		t.Fatalf("定时备份默认应关闭、保留 14 份：%v %d", cfg.BackupInterval, cfg.BackupKeep)
	}
	cfg, err = LoadConfig(env(map[string]string{"TESSERA_PASSWORD": "12345678",
		"TESSERA_BACKUP_INTERVAL_HOURS": "24", "TESSERA_BACKUP_KEEP": "0"}))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.BackupInterval != 24*time.Hour || cfg.BackupKeep != 0 {
		t.Fatalf("定时备份配置 %v %d", cfg.BackupInterval, cfg.BackupKeep)
	}
	for k, vals := range map[string][]string{
		"TESSERA_BACKUP_INTERVAL_HOURS": {"-1", "1.5", "abc", "721"},
		"TESSERA_BACKUP_KEEP":           {"-1", "2.5", "x", "1001"},
	} {
		for _, v := range vals {
			if _, err := LoadConfig(env(map[string]string{"TESSERA_PASSWORD": "12345678", k: v})); err == nil {
				t.Errorf("%s=%q 应报错", k, v)
			}
		}
	}
}

func backupNames(t *testing.T, dir string) []string {
	t.Helper()
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, e := range entries {
		names = append(names, e.Name())
	}
	sort.Strings(names)
	return names
}

func TestAutoBackup(t *testing.T) {
	ctx := context.Background()

	t.Run("默认关闭时不备份", func(t *testing.T) {
		s := startServer(t, nil)
		file, err := s.srv.AutoBackupIfDue(ctx, time.Now())
		if err != nil || file != "" {
			t.Fatalf("关闭时不应备份：%q %v", file, err)
		}
		if _, err := os.Stat(s.cfg.BackupDir); !os.IsNotExist(err) {
			t.Fatal("关闭时不应创建备份目录")
		}
	})

	t.Run("按间隔备份、只清理自动备份", func(t *testing.T) {
		s := startServer(t, map[string]string{"TESSERA_BACKUP_INTERVAL_HOURS": "6", "TESSERA_BACKUP_KEEP": "2"})
		// 写一条业务数据，确认备份里有
		created := s.api("/api/records/categories", callInit{method: "POST", json: jscompat.Obj("name", "备份测试分类")})
		if created.status != 201 {
			t.Fatalf("新建分类 %d %v", created.status, created.body)
		}
		// 一份手动备份，清理时不能动它
		if manual := s.api("/api/backup", callInit{method: "POST"}); manual.status != 201 {
			t.Fatalf("手动备份 %d", manual.status)
		}

		t0 := time.Date(2026, 12, 10, 1, 0, 0, 0, time.UTC)
		first, err := s.srv.AutoBackupIfDue(ctx, t0)
		if err != nil || filepath.Base(first) != "tessera-auto-2026-12-10T01-00-00Z.db" {
			t.Fatalf("第一次应备份：%q %v", first, err)
		}
		db, err := sql.Open("sqlite", first)
		if err != nil {
			t.Fatal(err)
		}
		var n int
		if err := db.QueryRow("SELECT count(*) FROM categories WHERE name = ?", "备份测试分类").Scan(&n); err != nil || n != 1 {
			t.Fatalf("备份文件里应有刚写的分类：%d %v", n, err)
		}
		db.Close()

		if file, err := s.srv.AutoBackupIfDue(ctx, t0.Add(5*time.Hour)); err != nil || file != "" {
			t.Fatalf("不满间隔不应备份：%q %v", file, err)
		}
		for i := 1; i <= 3; i++ {
			if file, err := s.srv.AutoBackupIfDue(ctx, t0.Add(time.Duration(6*i)*time.Hour)); err != nil || file == "" {
				t.Fatalf("第 %d 个间隔应备份：%q %v", i, file, err)
			}
		}

		var autos, manuals []string
		for _, name := range backupNames(t, s.cfg.BackupDir) {
			if strings.HasPrefix(name, "tessera-auto-") {
				autos = append(autos, name)
			} else {
				manuals = append(manuals, name)
			}
		}
		want := []string{"tessera-auto-2026-12-10T13-00-00Z.db", "tessera-auto-2026-12-10T19-00-00Z.db"}
		if strings.Join(autos, ",") != strings.Join(want, ",") {
			t.Fatalf("应只保留最近 2 份自动备份：%v", autos)
		}
		if len(manuals) != 1 || !strings.HasPrefix(manuals[0], "tessera-") {
			t.Fatalf("手动备份应保留：%v", manuals)
		}
	})

	t.Run("调度器启动后立即做一次定时备份", func(t *testing.T) {
		s := startServer(t, map[string]string{"TESSERA_BACKUP_INTERVAL_HOURS": "24"})
		sc := s.srv.StartScheduler(func(context.Context, *core.DeliveryChannel, core.ReminderMessage) error { return nil })
		defer sc.Stop()
		deadline := time.Now().Add(10 * time.Second)
		for {
			files, err := listAutoBackups(s.cfg.BackupDir)
			if err != nil {
				t.Fatal(err)
			}
			if len(files) == 1 {
				break
			}
			if time.Now().After(deadline) {
				t.Fatalf("10 秒内没有生成定时备份：%v", files)
			}
			time.Sleep(50 * time.Millisecond)
		}
	})

	t.Run("保留份数为 0 时不清理", func(t *testing.T) {
		s := startServer(t, map[string]string{"TESSERA_BACKUP_INTERVAL_HOURS": "1", "TESSERA_BACKUP_KEEP": "0"})
		t0 := time.Date(2026, 12, 10, 0, 0, 0, 0, time.UTC)
		for i := 0; i < 3; i++ {
			if _, err := s.srv.AutoBackupIfDue(ctx, t0.Add(time.Duration(i)*time.Hour)); err != nil {
				t.Fatal(err)
			}
		}
		if names := backupNames(t, s.cfg.BackupDir); len(names) != 3 {
			t.Fatalf("应保留全部 3 份：%v", names)
		}
	})
}
