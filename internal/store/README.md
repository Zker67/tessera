# internal/store

SQLite 数据库文件的打开、迁移和备份。驱动是纯 Go 的 `modernc.org/sqlite`（不需要 cgo）。

## 行为

- `Open(path)`：创建目录、打开文件、执行未执行的迁移。连接参数：`foreign_keys=ON`、`busy_timeout=5000`、`journal_mode=WAL`、`synchronous=FULL`，写事务用 `BEGIN IMMEDIATE`。只有一个底层连接，读写按顺序执行（与 Node 版 better-sqlite3 单连接一致）。
- 迁移：`migrations/` 是 `packages/core/drizzle` 的副本（`.sql` 逐字节相同），按 `--> statement-breakpoint` 切分后在一个事务里执行；`__drizzle_migrations` 的建表语句、`hash`（文件内容 SHA-256）、`created_at`（`_journal.json` 的 `when`）和"是否已执行"的判断与 drizzle-orm 0.45 完全相同。Node 版和 Go 版可以互相打开对方创建的数据库，不会重复执行迁移。
- `Backup(ctx, target)`：`VACUUM INTO` 在线备份，目标文件已存在时报错。
- `Pragma(ctx, name)`：读取一个 pragma 的值，名称里不能有空格、分号和引号。

## 测试

```sh
go test ./internal/store
```

覆盖：新建库的结构与 Node 版逐字一致、重复打开不重跑迁移、旧库只补执行缺少的迁移且保留数据、pragma 与外键生效、备份、嵌入的迁移与 `packages/core/drizzle` 一致（Node 版新增迁移后这个测试会失败，提醒同步）。
