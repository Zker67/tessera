# internal/store/migrations

`packages/core/drizzle` 的副本，通过 `go:embed` 编进程序（只嵌入 `*.sql` 和 `meta/_journal.json`）。

- 不要手改：drizzle 用 `.sql` 文件内容的 SHA-256 作为 hash，`.sql` 必须与 Node 版逐字节一致。`.gitattributes` 禁止换行符转换。
- Node 版用 `drizzle-kit generate` 新增迁移后，把新的 `.sql` 和 `meta/_journal.json` 原样复制过来，再运行 `vp check --fix internal/store/migrations`（只会给 `_journal.json` 补上末尾换行）；`TestEmbeddedMigrationsMatchNode` 会检查两边是否一致。
