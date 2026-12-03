# internal/store

SQLite 数据库文件的打开、迁移和备份。驱动是纯 Go 的 `modernc.org/sqlite`（不需要 cgo）。

## 行为

- `Open(path)`：创建目录、打开文件、执行未执行的迁移。连接参数：`foreign_keys=ON`、`busy_timeout=5000`、`journal_mode=WAL`、`synchronous=FULL`，写事务用 `BEGIN IMMEDIATE`。只有一个底层连接，读写按顺序执行（与 Node 版的单连接行为一致）。
- 迁移：`migrations/` 里的 `.sql` 按 `--> statement-breakpoint` 切分后在一个事务里执行；`__drizzle_migrations` 的建表语句、`hash`（文件内容 SHA-256）、`created_at`（`_journal.json` 的 `when`）和"是否已执行"的判断沿用 Node 版 drizzle-orm 0.45 的写法，所以 Node 版创建的数据库（包括现有的 `tessera.db`）可以直接打开，不会重复执行迁移。新增迁移的做法见 [migrations/README.md](migrations/README.md)。
- `Backup(ctx, target)`：`VACUUM INTO` 在线备份，目标文件已存在时报错。
- `Pragma(ctx, name)`：读取一个 pragma 的值，名称里不能有空格、分号和引号。

## 测试

```sh
go test ./internal/store
```

覆盖：新建库的结构与 Node 版逐字一致（基准 `internal/core/testdata/fresh_schema.json`）、重复打开不重跑迁移、旧库只补执行缺少的迁移且保留数据、pragma 与外键生效、备份、已发布的迁移内容不变且 `when` 递增。
