# internal/store/migrations

数据库迁移，通过 `go:embed` 编进程序（只嵌入 `*.sql` 和 `meta/_journal.json`），`store.Open` 启动时自动执行未执行的迁移。

- `0000_init.sql`、`0001_app_devices.sql` 是 Node 版用 drizzle 生成的（提交 bf6b048），现有数据库的 `__drizzle_migrations` 里记着它们的 hash。**已发布的迁移不能修改**，`.gitattributes` 禁止换行符转换，`TestReleasedMigrationsUnchanged` 会检查内容。
- `0002_auto_payment_skips.sql`（2026-12-09，手写）：自动记账的「这一期不补」记录。
- `0005_notification_channels.sql`（2026-12-11，手写）：通知渠道表；渠道为 `ntfy` 的提醒规则改为 `in_app`（删除 ntfy）。
- `0007_backups.sql`（2026-12-11，手写）：备份历史表（SV15），每次在线备份和定时备份的结果。

## 修改数据库结构

首版生成迁移的工具已随 Node 代码在 G6 删除，新迁移手写：

1. 新建 `NNNN_<变更名>.sql`（编号接着上一份）。多条语句之间用单独一行 `--> statement-breakpoint` 分隔；整份迁移在一个事务里执行。语句写法照已有文件（反引号标识符、`ALTER TABLE` / `CREATE TABLE` / `CREATE INDEX`）。
2. 在 `meta/_journal.json` 的 `entries` 末尾追加一项：`idx` 递增、`version` 写 `"6"`、`when` 写当前的毫秒时间戳（必须大于上一项）、`tag` 与文件名相同（不带 `.sql`）、`breakpoints` 写 `true`。`when` 会写进 `__drizzle_migrations.created_at`，是判断"是否已执行"的唯一依据。
3. `__drizzle_migrations` 的表结构和写法（`hash` = 文件内容 SHA-256，`created_at` = `when`）保持不变，不要改 `migrate.go` 里的建表语句。
4. 同步 `internal/core` 的 `models.go`（表结构）和相关领域代码；更新 `internal/core/testdata/fresh_schema.json`：在 `objects` 里加上新表 / 索引的 `sqlite_master` 记录，在 `migrations` 里追加一行（`hash` 和 `created_at`），否则 `TestFreshDatabaseMatchesNode` 会失败。
5. 运行 `go test ./internal/store ./internal/core ./internal/server`，再用一份真实数据库的副本启动服务端确认迁移能执行。
