// Package store 负责 SQLite 数据库文件：打开连接、设置 pragma、执行嵌入的 drizzle 迁移、在线备份。
//
// 表结构与 Node 版（packages/core/drizzle）完全相同，两边可以互相打开对方创建的数据库。
package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	_ "modernc.org/sqlite" // 纯 Go 的 SQLite 驱动，注册为 "sqlite"
)

// DB 是打开的数据库。只有一个底层连接：所有读写按顺序执行，
// 与 Node 版 better-sqlite3 单连接、同步执行的行为一致，也避免了 SQLite 的写锁竞争。
type DB struct {
	sql  *sql.DB
	path string
}

// Open 打开（必要时创建）数据库文件，开启 WAL 和外键，并执行全部迁移。
// path 为 ":memory:" 时使用内存数据库（不支持 WAL，只用于临时用途）。
func Open(path string) (*DB, error) {
	if path != ":memory:" {
		abs, err := filepath.Abs(path)
		if err != nil {
			return nil, fmt.Errorf("store: 解析数据库路径: %w", err)
		}
		path = abs
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			return nil, fmt.Errorf("store: 创建数据目录: %w", err)
		}
	}
	db, err := sql.Open("sqlite", dsn(path))
	if err != nil {
		return nil, fmt.Errorf("store: 打开数据库: %w", err)
	}
	// 单连接：pragma 只需设置一次，事务和普通查询不会交错
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)
	db.SetConnMaxLifetime(0)
	db.SetConnMaxIdleTime(0)
	if err := db.Ping(); err != nil {
		db.Close()
		return nil, fmt.Errorf("store: 连接数据库: %w", err)
	}
	if err := migrate(context.Background(), db); err != nil {
		db.Close()
		return nil, err
	}
	return &DB{sql: db, path: path}, nil
}

// dsn 拼出 modernc.org/sqlite 的连接串：每个连接都设置这些 pragma，写事务用 BEGIN IMMEDIATE。
func dsn(path string) string {
	params := []string{
		"_pragma=foreign_keys(1)",
		"_pragma=busy_timeout(5000)",
		"_txlock=immediate",
	}
	if path != ":memory:" {
		params = append(params, "_pragma=journal_mode(WAL)", "_pragma=synchronous(FULL)")
	}
	return path + "?" + strings.Join(params, "&")
}

// SQL 返回底层的 *sql.DB，供领域层执行手写 SQL。
func (d *DB) SQL() *sql.DB { return d.sql }

// Path 返回数据库文件的绝对路径（内存数据库为 ":memory:"）。
func (d *DB) Path() string { return d.path }

// Close 关闭数据库。
func (d *DB) Close() error { return d.sql.Close() }

// Backup 用 VACUUM INTO 生成一致的单文件副本，服务运行中也可以执行。
// 目标文件已存在时失败（与 Node 版相同）。
func (d *DB) Backup(ctx context.Context, target string) error {
	abs, err := filepath.Abs(target)
	if err != nil {
		return fmt.Errorf("store: 解析备份路径: %w", err)
	}
	if err := os.MkdirAll(filepath.Dir(abs), 0o755); err != nil {
		return fmt.Errorf("store: 创建备份目录: %w", err)
	}
	if _, err := d.sql.ExecContext(ctx, "VACUUM INTO ?", abs); err != nil {
		return fmt.Errorf("store: 备份数据库: %w", err)
	}
	return nil
}

// Pragma 读取一个 pragma 的值（用于自检和测试）。
func (d *DB) Pragma(ctx context.Context, name string) (string, error) {
	if strings.ContainsAny(name, " ;'\"") {
		return "", errors.New("store: 非法的 pragma 名称")
	}
	var v any
	if err := d.sql.QueryRowContext(ctx, "PRAGMA "+name).Scan(&v); err != nil {
		return "", err
	}
	return fmt.Sprint(v), nil
}
