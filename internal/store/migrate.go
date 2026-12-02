package store

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"embed"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math"
	"strconv"
	"strings"
)

// migrationsFS 是 packages/core/drizzle 的副本：.sql 逐字节相同（.gitattributes 禁止换行符转换），
// drizzle 用文件内容的 SHA-256 作为 hash，所以内容必须完全一致；_journal.json 内容相同，只多了末尾换行。
//
//go:embed migrations/*.sql migrations/meta/_journal.json
var migrationsFS embed.FS

// MigrationsTable 是 drizzle 记录已执行迁移的表。
const MigrationsTable = "__drizzle_migrations"

// createMigrationsTableSQL 与 drizzle-orm 0.45 的 SQLiteSyncDialect.migrate 逐字相同，
// 这样 sqlite_master 里保存的建表语句也与 Node 版创建的数据库一致。
const createMigrationsTableSQL = "\n\t\t\tCREATE TABLE IF NOT EXISTS \"" + MigrationsTable + "\" (\n\t\t\t\tid SERIAL PRIMARY KEY,\n\t\t\t\thash text NOT NULL,\n\t\t\t\tcreated_at numeric\n\t\t\t)\n\t\t"

// statementBreakpoint 是 drizzle-kit 生成的语句分隔标记。
const statementBreakpoint = "--> statement-breakpoint"

// Migration 是一份迁移，含义与 drizzle 的 readMigrationFiles 相同。
type Migration struct {
	Tag string
	// FolderMillis 是 _journal.json 里的 when，写入 __drizzle_migrations.created_at，
	// 也是判断是否已执行的唯一依据
	FolderMillis int64
	// Hash 是迁移文件内容的 SHA-256 十六进制，只记录、不参与判断
	Hash string
	// Statements 是按 "--> statement-breakpoint" 切分后的语句（原样保留首尾空白）
	Statements []string
}

type journal struct {
	Entries []struct {
		Idx         int    `json:"idx"`
		When        int64  `json:"when"`
		Tag         string `json:"tag"`
		Breakpoints bool   `json:"breakpoints"`
	} `json:"entries"`
}

// Migrations 读取嵌入的迁移，顺序以 _journal.json 为准。
func Migrations() ([]Migration, error) {
	raw, err := migrationsFS.ReadFile("migrations/meta/_journal.json")
	if err != nil {
		return nil, fmt.Errorf("store: 读取迁移日志: %w", err)
	}
	var j journal
	if err := json.Unmarshal(raw, &j); err != nil {
		return nil, fmt.Errorf("store: 解析迁移日志: %w", err)
	}
	out := make([]Migration, 0, len(j.Entries))
	for _, e := range j.Entries {
		content, err := migrationsFS.ReadFile("migrations/" + e.Tag + ".sql")
		if err != nil {
			return nil, fmt.Errorf("store: 找不到迁移文件 %s.sql: %w", e.Tag, err)
		}
		sum := sha256.Sum256(content)
		out = append(out, Migration{
			Tag:          e.Tag,
			FolderMillis: e.When,
			Hash:         hex.EncodeToString(sum[:]),
			Statements:   strings.Split(string(content), statementBreakpoint),
		})
	}
	return out, nil
}

// migrate 按 drizzle 迁移器的规则执行：取 created_at 最大的一条记录，
// 执行所有 when 大于它的迁移，并在同一个事务里写入 (hash, created_at)。
func migrate(ctx context.Context, db *sql.DB) error {
	migrations, err := Migrations()
	if err != nil {
		return err
	}
	if _, err := db.ExecContext(ctx, createMigrationsTableSQL); err != nil {
		return fmt.Errorf("store: 创建迁移记录表: %w", err)
	}
	var (
		lastCreated any
		hasLast     bool
	)
	row := db.QueryRowContext(ctx, `SELECT id, hash, created_at FROM "`+MigrationsTable+`" ORDER BY created_at DESC LIMIT 1`)
	var id, hash any
	switch err := row.Scan(&id, &hash, &lastCreated); {
	case err == sql.ErrNoRows:
	case err != nil:
		return fmt.Errorf("store: 读取迁移记录: %w", err)
	default:
		hasLast = true
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("store: 开始迁移事务: %w", err)
	}
	defer tx.Rollback() //nolint:errcheck // 提交成功后回滚是空操作
	for _, m := range migrations {
		if hasLast && !(jsNumber(lastCreated) < float64(m.FolderMillis)) {
			continue
		}
		for _, stmt := range m.Statements {
			if _, err := tx.ExecContext(ctx, stmt); err != nil {
				return fmt.Errorf("store: 执行迁移 %s: %w", m.Tag, err)
			}
		}
		if _, err := tx.ExecContext(ctx,
			`INSERT INTO "`+MigrationsTable+`" ("hash", "created_at") VALUES(?, ?)`, m.Hash, m.FolderMillis); err != nil {
			return fmt.Errorf("store: 记录迁移 %s: %w", m.Tag, err)
		}
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("store: 提交迁移: %w", err)
	}
	return nil
}

// jsNumber 复现 drizzle 里 Number(lastDbMigration[2]) 的转换。
func jsNumber(v any) float64 {
	switch x := v.(type) {
	case nil:
		return 0
	case int64:
		return float64(x)
	case float64:
		return x
	case []byte:
		return jsNumber(string(x))
	case string:
		s := strings.TrimSpace(x)
		if s == "" {
			return 0
		}
		f, err := strconv.ParseFloat(s, 64)
		if err != nil {
			return math.NaN()
		}
		return f
	}
	return math.NaN()
}
