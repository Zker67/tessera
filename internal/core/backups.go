package core

import (
	"github.com/Zker67/tessera/internal/jscompat"
)

// 备份历史（SV15）：每次在线备份（手动或定时）不论成败都记一条，换设备也能看到上次备份和失败原因。
// 备份本身（VACUUM INTO、写文件、清理旧文件）在入口层做，这里只记录结果；历史只保留最近 backupHistoryKeep 条。
// 定时备份清理掉的文件记下 removed_at，历史里仍能看到那次备份。按 ID（时间有序）排新旧。

// BackupKindValues 是备份来源：manual 设置页「在线备份」，auto 定时备份。
var BackupKindValues = []string{"manual", "auto"}

const backupHistoryKeep = 200

// BackupRecord 是一次备份的记录。
type BackupRecord struct {
	ID        string `json:"id"`
	CreatedAt string `json:"created_at"`
	Kind      string `json:"kind"`
	// File 是服务器上的备份文件路径（失败时是本来要写的路径）
	File      string `json:"file"`
	SizeBytes *int64 `json:"size_bytes"`
	OK        bool   `json:"ok"`
	// Error 是失败原因；成功时为 null
	Error *string `json:"error"`
	// RemovedAt 是定时备份超出保留份数、文件被删除的时间
	RemovedAt *string `json:"removed_at"`
}

var tblBackups = newTable("backups", BackupRecord{})

// BackupAttempt 是入口层执行一次备份后的结果。Err 不为 nil 表示失败，SizeBytes 可以为 nil（不知道大小）。
type BackupAttempt struct {
	Kind      string
	File      string
	SizeBytes *int64
	Err       error
}

// RecordBackup 记下一次备份的结果，并删掉超出保留条数的旧记录（只删记录，不动文件）。
func RecordBackup(c *Ctx, a BackupAttempt) (*BackupRecord, error) {
	if !containsString(BackupKindValues, a.Kind) {
		return nil, validation("kind", "备份来源应为 manual 或 auto")
	}
	rec := &BackupRecord{ID: NewID("bak"), CreatedAt: c.nowString(), Kind: a.Kind, File: a.File, OK: a.Err == nil}
	if a.Err != nil {
		msg := jscompat.SliceUTF16(a.Err.Error(), 1000)
		rec.Error = &msg
	} else {
		rec.SizeBytes = a.SizeBytes
	}
	return inTxValue(c, func() (*BackupRecord, error) {
		if _, err := c.exec(`INSERT INTO "backups" ("id", "created_at", "kind", "file", "size_bytes", "ok", "error", "removed_at") VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
			rec.ID, rec.CreatedAt, rec.Kind, rec.File, rec.SizeBytes, rec.OK, rec.Error, nil); err != nil {
			return nil, err
		}
		if _, err := c.exec(`DELETE FROM "backups" WHERE "id" NOT IN (SELECT "id" FROM "backups" ORDER BY "id" DESC LIMIT ?)`,
			backupHistoryKeep); err != nil {
			return nil, err
		}
		return rec, nil
	})
}

// MarkBackupsRemoved 记下这些备份文件已被删除（定时备份清理旧文件后调用）。
func MarkBackupsRemoved(c *Ctx, files []string) error {
	if len(files) == 0 {
		return nil
	}
	args := []any{c.nowString()}
	for _, f := range files {
		args = append(args, f)
	}
	_, err := c.exec(`UPDATE "backups" SET "removed_at" = ? WHERE "removed_at" IS NULL AND "file" IN (`+
		placeholders(len(files))+`)`, args...)
	return err
}

// BackupHistory 是最近的备份记录（新到旧），另给最近一次成功的备份（可能不在 items 里）。
type BackupHistory struct {
	Items       []BackupRecord `json:"items"`
	LastSuccess *BackupRecord  `json:"last_success"`
}

// ListBackups 返回最近 limit 条备份记录（默认 20，最多 100）。
func ListBackups(c *Ctx, limit any) (*BackupHistory, error) {
	n, err := clampLimit(limit, 20)
	if err != nil {
		return nil, err
	}
	items, err := queryRows[BackupRecord](c, tblBackups, `ORDER BY "id" DESC LIMIT ?`, n)
	if err != nil {
		return nil, err
	}
	last, err := queryFirst[BackupRecord](c, tblBackups, `WHERE "ok" = 1 ORDER BY "id" DESC`)
	if err != nil {
		return nil, err
	}
	return &BackupHistory{Items: items, LastSuccess: last}, nil
}
