# internal/parity

Node 版与 Go 版业务核心的对照工具：在同一份数据的两个副本上分别运行两边的核心，逐个用例比较 JSON 结果。

## 运行

需要 `node`（v26，直接运行 `.ts`）和仓库里已安装的 `node_modules`。默认跳过，设置环境变量后运行：

```sh
TESSERA_PARITY=1 go test ./internal/parity -run TestParity -v
```

| 环境变量             | 作用                                                              |
| -------------------- | ----------------------------------------------------------------- |
| `TESSERA_PARITY=1`   | 开启对照                                                          |
| `TESSERA_PARITY_DB`  | 快照库路径，默认 `<系统临时目录>/tessera-parity/demo-snapshot.db` |
| `TESSERA_PARITY_OUT` | 保存两端完整结果的目录（排查差异用）                              |

快照只读：两端各自在 `t.TempDir()` 里的副本（连同 `-wal`、`-shm`）上运行。

## 对照内容

- **演示快照（Node → Go）**：Node 版建的库由 Go 打开，确认不重跑迁移、读出的结果相同。
- **Go 新建的库（Go → Node）**：`seed_test.go` 用 Go 版领域函数写入 `apps/server/scripts/seed-demo.ts` 的演示数据，再补上归档与恢复、硬删除、退款与调整、幂等重放、改续费、提醒发送失败等写操作，然后由 Node 打开同一份数据比较。
- 每个方向按 `cases.json` 的两个固定"当前时间"各跑一遍。用例覆盖订阅列表（筛选、排序、搜索、逐页翻完）、全部订阅详情、支出汇总（换算、日期范围、预测）、近期事件、服务搜索、余额、入口、提醒任务、通用列表、`describe`、设置、操作历史、导出和迁移记录，以及各类校验错误。
- 比较前把 `mask` 列出的字段（`exported_at`）替换掉；结果不同的用例报告第一处差异的路径和两边的值，只有键顺序不同的单独列出。

| 文件             | 内容                                                  |
| ---------------- | ----------------------------------------------------- |
| `cases.json`     | 用例、固定时间、屏蔽字段                              |
| `parity_test.go` | Go 端：复制数据库、调用 Node 脚本、运行 Go 核心、比较 |
| `seed_test.go`   | Go → Node 方向的种子数据                              |
| `node/`          | Node 端脚本（见 [node/README.md](node/README.md)）    |
