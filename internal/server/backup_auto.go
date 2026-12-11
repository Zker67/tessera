package server

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/Zker67/tessera/internal/core"
)

// 定时备份（2026-12-10）：TESSERA_BACKUP_INTERVAL_HOURS 大于 0 时开启，默认关闭。
// 自动备份写到 backups/tessera-auto-<UTC 时间>.db，与手动备份（tessera-<时间>.db）分开命名；
// 是否到期按最新一份自动备份文件名里的时间判断，所以重启后不会立刻重复备份。
// 超过 TESSERA_BACKUP_KEEP 份时只删最旧的自动备份，手动备份不动。

const (
	autoBackupPrefix = "tessera-auto-"
	autoBackupSuffix = ".db"
	// autoBackupLayout 是文件名里的时间格式（UTC，精确到秒，按字典序即时间顺序）
	autoBackupLayout = "2006-01-02T15-04-05Z"
	// backupCheckPeriod 是检查是否该备份的间隔：真正的备份间隔由 TESSERA_BACKUP_INTERVAL_HOURS 决定
	backupCheckPeriod = 30 * time.Minute
)

type autoBackupFile struct {
	name string
	at   time.Time
}

// listAutoBackups 按时间从旧到新列出备份目录里的自动备份；目录不存在时返回空。
func listAutoBackups(dir string) ([]autoBackupFile, error) {
	entries, err := os.ReadDir(dir)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("读取备份目录: %w", err)
	}
	var files []autoBackupFile
	for _, e := range entries {
		name := e.Name()
		if e.IsDir() || !strings.HasPrefix(name, autoBackupPrefix) || !strings.HasSuffix(name, autoBackupSuffix) {
			continue
		}
		at, err := time.Parse(autoBackupLayout, strings.TrimSuffix(strings.TrimPrefix(name, autoBackupPrefix), autoBackupSuffix))
		if err != nil {
			continue // 不是本程序生成的文件，不参与判断也不清理
		}
		files = append(files, autoBackupFile{name: name, at: at})
	}
	sort.Slice(files, func(i, j int) bool { return files[i].at.Before(files[j].at) })
	return files, nil
}

// AutoBackupIfDue 在距离上一份自动备份满一个间隔时备份一次，并清理超出保留份数的旧自动备份。
// 返回新备份的路径；没开启或没到期时返回空串。备份成功但清理失败时同时返回路径和错误。
func (s *Server) AutoBackupIfDue(ctx context.Context, now time.Time) (string, error) {
	if s.cfg.BackupInterval <= 0 {
		return "", nil
	}
	dir := s.cfg.BackupDir
	existing, err := listAutoBackups(dir)
	if err != nil {
		return "", err
	}
	if n := len(existing); n > 0 && now.Sub(existing[n-1].at) < s.cfg.BackupInterval {
		return "", nil
	}
	file := filepath.Join(dir, autoBackupPrefix+now.UTC().Format(autoBackupLayout)+autoBackupSuffix)
	c := core.NewCtx(s.db, core.System, core.WithContext(ctx))
	// 不论成败都记进备份历史（SV15）
	if err := s.locked(func() error {
		backupErr := s.db.Backup(ctx, file)
		if _, err := core.RecordBackup(c, core.BackupAttempt{Kind: "auto", File: file, SizeBytes: backupSize(file, backupErr), Err: backupErr}); err != nil {
			if backupErr != nil {
				return fmt.Errorf("%w（记录备份历史也失败: %v）", backupErr, err)
			}
			return fmt.Errorf("已备份到 %s，但记录备份历史失败: %w", file, err)
		}
		return backupErr
	}); err != nil {
		return "", err
	}
	if s.cfg.BackupKeep <= 0 {
		return file, nil
	}
	all, err := listAutoBackups(dir)
	if err != nil {
		return file, fmt.Errorf("已备份到 %s，但清理旧备份失败: %w", file, err)
	}
	var removed []string
	defer func() {
		// 已删掉的文件在历史里标记 removed_at；标记失败只影响历史显示，写日志
		if err := s.locked(func() error { return core.MarkBackupsRemoved(c, removed) }); err != nil {
			s.logger.Printf("标记已清理的备份失败: %v", err)
		}
	}()
	for i := 0; i < len(all)-s.cfg.BackupKeep; i++ {
		path := filepath.Join(dir, all[i].name)
		if err := os.Remove(path); err != nil {
			return file, fmt.Errorf("已备份到 %s，但清理旧备份失败: %w", file, err)
		}
		removed = append(removed, path)
	}
	return file, nil
}

// backupSize 返回备份成功后文件的字节数；备份失败或读不到大小时为 nil。
func backupSize(file string, backupErr error) *int64 {
	if backupErr != nil {
		return nil
	}
	info, err := os.Stat(file)
	if err != nil {
		return nil
	}
	size := info.Size()
	return &size
}

// startBackupLoop 在开启定时备份时启动后检查一次，之后每 30 分钟检查是否到了备份间隔。
func (s *Server) startBackupLoop(ctx context.Context, done chan<- struct{}) {
	go func() {
		defer close(done)
		if s.cfg.BackupInterval <= 0 {
			return
		}
		run := func() {
			file, err := s.AutoBackupIfDue(ctx, time.Now())
			switch {
			case err != nil && ctx.Err() == nil:
				s.logger.Printf("定时备份失败: %v", err)
			case file != "":
				s.logger.Printf("已定时备份到 %s", file)
			}
		}
		run()
		ticker := time.NewTicker(backupCheckPeriod)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				run()
			}
		}
	}()
}
