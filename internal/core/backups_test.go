package core

import (
	"errors"
	"fmt"
	"testing"
)

func TestBackupHistory(t *testing.T) {
	t.Run("SV15：成功和失败都记录，新的在前；last_success 是最近一次成功", func(t *testing.T) {
		env := setup(t, defaultTestNow)
		size := int64(4096)
		must(RecordBackup(env.ctx, BackupAttempt{Kind: "auto", File: "/data/backups/a.db", SizeBytes: &size}))(t)
		env.setNow("2027-01-16T02:00:00Z")
		failed := must(RecordBackup(env.ctx, BackupAttempt{Kind: "manual", File: "/data/backups/b.db",
			SizeBytes: &size, Err: errors.New("磁盘已满")}))(t)
		eq(t, failed.OK, false)
		eq(t, deref(failed.Error), "磁盘已满")
		isNil(t, failed.SizeBytes) // 失败时不记大小

		h := must(ListBackups(env.ctx, nil))(t)
		eq(t, len(h.Items), 2)
		eq(t, h.Items[0].File, "/data/backups/b.db")
		eq(t, h.Items[0].CreatedAt, "2027-01-16T02:00:00Z")
		eq(t, h.Items[1].OK, true)
		eq(t, val(t, h.Items[1].SizeBytes), int64(4096))
		eq(t, val(t, h.LastSuccess).File, "/data/backups/a.db")
	})

	t.Run("SV15：清理掉的文件标记 removed_at，记录还在", func(t *testing.T) {
		env := setup(t, defaultTestNow)
		must(RecordBackup(env.ctx, BackupAttempt{Kind: "auto", File: "/x/old.db"}))(t)
		must(RecordBackup(env.ctx, BackupAttempt{Kind: "auto", File: "/x/new.db"}))(t)
		mustOK(t, MarkBackupsRemoved(env.ctx, []string{"/x/old.db"}))
		byFile := map[string]BackupRecord{}
		for _, r := range must(ListBackups(env.ctx, nil))(t).Items {
			byFile[r.File] = r
		}
		eq(t, deref(byFile["/x/old.db"].RemovedAt), "2027-01-15T02:00:00Z")
		isNil(t, byFile["/x/new.db"].RemovedAt)
	})

	t.Run("SV15：只保留最近 200 条；limit 默认 20、最多 100；没有记录时为空列表", func(t *testing.T) {
		env := setup(t, defaultTestNow)
		empty := must(ListBackups(env.ctx, nil))(t)
		eq(t, len(empty.Items), 0)
		isNil(t, empty.LastSuccess)
		for i := range backupHistoryKeep + 5 {
			must(RecordBackup(env.ctx, BackupAttempt{Kind: "auto", File: fmt.Sprintf("/x/%03d.db", i)}))(t)
		}
		var n int
		mustOK(t, env.ctx.q().QueryRowContext(env.ctx.goctx, `SELECT count(*) FROM "backups"`).Scan(&n))
		eq(t, n, backupHistoryKeep)
		eq(t, len(must(ListBackups(env.ctx, nil))(t).Items), 20)
		eq(t, len(must(ListBackups(env.ctx, 500))(t).Items), 100)
		// 删掉的是最旧的
		eq(t, must(ListBackups(env.ctx, 1))(t).Items[0].File, fmt.Sprintf("/x/%03d.db", backupHistoryKeep+4))
		_, err := ListBackups(env.ctx, 0)
		expectError(t, err, CodeValidationFailed)
		_, err = RecordBackup(env.ctx, BackupAttempt{Kind: "weekly", File: "/x/y.db"})
		expectError(t, err, CodeValidationFailed)
	})
}
