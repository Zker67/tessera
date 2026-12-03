# internal/store/migrations/meta

`_journal.json` 列出迁移的顺序、标签和 `when` 时间戳（格式沿用 drizzle），`when` 会写进 `__drizzle_migrations.created_at`。已有的两项来自 Node 版（提交 bf6b048），不要改；新增迁移时在末尾追加，做法见 [../README.md](../README.md#修改数据库结构)。
