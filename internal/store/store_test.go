package store

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

// freshSchema 是 Node 版新建数据库的结构（internal/parity/node/gen-fixtures.ts 生成）。
type freshSchema struct {
	Objects []struct {
		Type    string  `json:"type"`
		Name    string  `json:"name"`
		TblName string  `json:"tbl_name"`
		SQL     *string `json:"sql"`
	} `json:"objects"`
	Migrations []migrationRow `json:"migrations"`
}

type migrationRow struct {
	ID            any    `json:"id"`
	Hash          string `json:"hash"`
	CreatedAt     int64  `json:"created_at"`
	CreatedAtType string `json:"created_at_type"`
}

func loadFreshSchema(t *testing.T) freshSchema {
	t.Helper()
	b, err := os.ReadFile(filepath.Join("..", "core", "testdata", "fresh_schema.json"))
	if err != nil {
		t.Fatalf("读取基准失败: %v", err)
	}
	var fs freshSchema
	if err := json.Unmarshal(b, &fs); err != nil {
		t.Fatalf("解析基准失败: %v", err)
	}
	return fs
}

func openTemp(t *testing.T, name string) *DB {
	t.Helper()
	db, err := Open(filepath.Join(t.TempDir(), name))
	if err != nil {
		t.Fatalf("打开数据库失败: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })
	return db
}

// schemaOf 读取 sqlite_master（与生成基准时的查询相同）和迁移记录。
func schemaOf(t *testing.T, db *sql.DB) freshSchema {
	t.Helper()
	var fs freshSchema
	rows, err := db.Query(`select type, name, tbl_name, sql from sqlite_master order by type, name`)
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var o struct {
			Type    string  `json:"type"`
			Name    string  `json:"name"`
			TblName string  `json:"tbl_name"`
			SQL     *string `json:"sql"`
		}
		if err := rows.Scan(&o.Type, &o.Name, &o.TblName, &o.SQL); err != nil {
			t.Fatal(err)
		}
		fs.Objects = append(fs.Objects, o)
	}
	rows.Close()
	rows, err = db.Query(`select id, hash, created_at, typeof(created_at) from "__drizzle_migrations" order by created_at`)
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var m migrationRow
		if err := rows.Scan(&m.ID, &m.Hash, &m.CreatedAt, &m.CreatedAtType); err != nil {
			t.Fatal(err)
		}
		fs.Migrations = append(fs.Migrations, m)
	}
	rows.Close()
	return fs
}

func assertSchema(t *testing.T, got, want freshSchema) {
	t.Helper()
	if len(got.Objects) != len(want.Objects) {
		t.Fatalf("对象数量 %d，预期 %d", len(got.Objects), len(want.Objects))
	}
	for i := range want.Objects {
		if !reflect.DeepEqual(got.Objects[i], want.Objects[i]) {
			g, _ := json.Marshal(got.Objects[i])
			w, _ := json.Marshal(want.Objects[i])
			t.Errorf("第 %d 个对象不同\n实际: %s\n预期: %s", i, g, w)
		}
	}
	if !reflect.DeepEqual(got.Migrations, want.Migrations) {
		t.Errorf("迁移记录不同\n实际: %+v\n预期: %+v", got.Migrations, want.Migrations)
	}
}

// 新建的数据库与 Node 版逐字一致：表、索引、建表语句（含 __drizzle_migrations）和迁移记录。
func TestFreshDatabaseMatchesNode(t *testing.T) {
	db := openTemp(t, "fresh.db")
	assertSchema(t, schemaOf(t, db.SQL()), loadFreshSchema(t))
}

// 重新打开不会重复执行迁移，也不会追加迁移记录。
func TestReopenDoesNotRerunMigrations(t *testing.T) {
	file := filepath.Join(t.TempDir(), "reopen.db")
	for i := 0; i < 3; i++ {
		db, err := Open(file)
		if err != nil {
			t.Fatalf("第 %d 次打开失败: %v", i+1, err)
		}
		got := schemaOf(t, db.SQL())
		db.Close()
		assertSchema(t, got, loadFreshSchema(t))
	}
}

// 只执行过第一份迁移的旧库（例如旧版 Node 建的库）打开后只补执行后面的迁移。
func TestAppliesOnlyPendingMigrations(t *testing.T) {
	migrations, err := Migrations()
	if err != nil {
		t.Fatal(err)
	}
	if len(migrations) < 2 {
		t.Fatalf("应有至少两份迁移，实际 %d", len(migrations))
	}
	file := filepath.Join(t.TempDir(), "old.db")
	raw, err := sql.Open("sqlite", file)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := raw.Exec(createMigrationsTableSQL); err != nil {
		t.Fatal(err)
	}
	for _, stmt := range migrations[0].Statements {
		if _, err := raw.Exec(stmt); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := raw.Exec(`INSERT INTO "__drizzle_migrations" ("hash", "created_at") VALUES(?, ?)`,
		migrations[0].Hash, migrations[0].FolderMillis); err != nil {
		t.Fatal(err)
	}
	// 写一行数据，确认补迁移不影响已有数据
	if _, err := raw.Exec(`INSERT INTO "categories" ("id", "version", "created_at", "updated_at", "name") VALUES ('cat_1', 1, 'x', 'x', '旧数据')`); err != nil {
		t.Fatal(err)
	}
	raw.Close()

	db, err := Open(file)
	if err != nil {
		t.Fatalf("打开旧库失败: %v", err)
	}
	defer db.Close()
	assertSchema(t, schemaOf(t, db.SQL()), loadFreshSchema(t))
	var name string
	if err := db.SQL().QueryRow(`SELECT name FROM categories WHERE id = 'cat_1'`).Scan(&name); err != nil || name != "旧数据" {
		t.Fatalf("已有数据应保留，实际 %q, %v", name, err)
	}
}

func TestPragmas(t *testing.T) {
	db := openTemp(t, "pragma.db")
	ctx := context.Background()
	want := map[string]string{
		"journal_mode": "wal",
		"foreign_keys": "1",
		"busy_timeout": "5000",
		"synchronous":  "2", // FULL
	}
	for name, w := range want {
		got, err := db.Pragma(ctx, name)
		if err != nil {
			t.Fatal(err)
		}
		if got != w {
			t.Errorf("PRAGMA %s = %s，预期 %s", name, got, w)
		}
	}
	if _, err := db.Pragma(ctx, "journal_mode; DROP TABLE x"); err == nil {
		t.Errorf("非法的 pragma 名称应当报错")
	}
	// 外键生效：引用不存在的服务时插入失败
	_, err := db.SQL().Exec(`INSERT INTO "accounts" ("id", "version", "created_at", "updated_at", "service_id", "alias") VALUES ('acc_1', 1, 'x', 'x', 'svc_missing', 'a')`)
	if err == nil {
		t.Errorf("外键约束应当生效")
	}
}

func TestBackup(t *testing.T) {
	db := openTemp(t, "live.db")
	if _, err := db.SQL().Exec(`INSERT INTO "tags" ("id", "version", "created_at", "updated_at", "name") VALUES ('tag_1', 1, 'x', 'x', '备份')`); err != nil {
		t.Fatal(err)
	}
	target := filepath.Join(t.TempDir(), "nested", "backup.db")
	if err := db.Backup(context.Background(), target); err != nil {
		t.Fatalf("备份失败: %v", err)
	}
	if err := db.Backup(context.Background(), target); err == nil {
		t.Errorf("目标已存在时应当失败")
	}
	copyDB, err := Open(target)
	if err != nil {
		t.Fatalf("打开备份失败: %v", err)
	}
	defer copyDB.Close()
	var name string
	if err := copyDB.SQL().QueryRow(`SELECT name FROM tags WHERE id = 'tag_1'`).Scan(&name); err != nil || name != "备份" {
		t.Fatalf("备份里应有数据，实际 %q, %v", name, err)
	}
	assertSchema(t, schemaOf(t, copyDB.SQL()), loadFreshSchema(t))
}

// 嵌入的迁移 SQL 必须与 packages/core/drizzle 逐字节一致（hash 按文件内容计算），_journal.json 内容一致
// （仓库的格式化工具会给它补上末尾换行，所以按 JSON 比较）。Node 版新增迁移后这里会失败，提醒同步。
func TestEmbeddedMigrationsMatchNode(t *testing.T) {
	src := filepath.Join("..", "..", "packages", "core", "drizzle")
	if _, err := os.Stat(src); err != nil {
		t.Skipf("找不到 %s", src)
	}
	nodeJournal, err := os.ReadFile(filepath.Join(src, "meta", "_journal.json"))
	if err != nil {
		t.Fatal(err)
	}
	embedded, err := migrationsFS.ReadFile("migrations/meta/_journal.json")
	if err != nil {
		t.Fatal(err)
	}
	var nodeValue, embeddedValue any
	if err := json.Unmarshal(nodeJournal, &nodeValue); err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(embedded, &embeddedValue); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(nodeValue, embeddedValue) {
		t.Errorf("_journal.json 与 Node 版不同，请重新复制 packages/core/drizzle")
	}
	migrations, err := Migrations()
	if err != nil {
		t.Fatal(err)
	}
	for _, m := range migrations {
		nodeSQL, err := os.ReadFile(filepath.Join(src, m.Tag+".sql"))
		if err != nil {
			t.Fatal(err)
		}
		embeddedSQL, err := migrationsFS.ReadFile("migrations/" + m.Tag + ".sql")
		if err != nil {
			t.Fatal(err)
		}
		if !bytes.Equal(nodeSQL, embeddedSQL) {
			t.Errorf("%s.sql 与 Node 版不同", m.Tag)
		}
	}
}
