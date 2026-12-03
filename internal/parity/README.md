# internal/parity

Node 版与 Go 版的对照工具，分两层：

- **核心层**（`TestParity`）：在同一份数据的两个副本上分别运行两边的业务核心，逐个用例比较 JSON 结果。
- **HTTP 层**（`TestHTTPParity`）：在两个副本上分别启动 Node 服务端（`node apps/server/src/index.ts`）和 Go 服务端（现场编译 `cmd/tessera-server`），发送同一组请求并比较状态码、关键响应头和响应体。

## 运行

需要 `node`（v26，直接运行 `.ts`）和仓库里已安装的 `node_modules`。默认跳过，设置环境变量后运行：

```sh
TESSERA_PARITY=1 go test ./internal/parity -v                      # 两层都跑
TESSERA_PARITY=1 go test ./internal/parity -run TestHTTPParity -v  # 只跑 HTTP 层
```

| 环境变量             | 作用                                                                              |
| -------------------- | --------------------------------------------------------------------------------- |
| `TESSERA_PARITY=1`   | 开启对照                                                                          |
| `TESSERA_PARITY_DB`  | 快照库路径，默认 `<系统临时目录>/tessera-parity/demo-snapshot.db`                 |
| `TESSERA_PARITY_OUT` | 保存两端完整结果的目录（排查差异用），HTTP 层写 `TestHTTPParity-*.{node,go}.json` |

快照只读：两端各自在 `t.TempDir()` 里的副本（连同 `-wal`、`-shm`）上运行。

## 对照内容

- **演示快照（Node → Go）**：Node 版建的库由 Go 打开，确认不重跑迁移、读出的结果相同。
- **Go 新建的库（Go → Node）**：`seed_test.go` 用 Go 版领域函数写入 `apps/server/scripts/seed-demo.ts` 的演示数据，再补上归档与恢复、硬删除、退款与调整、幂等重放、改续费、提醒发送失败等写操作，然后由 Node 打开同一份数据比较。
- 每个方向按 `cases.json` 的两个固定"当前时间"各跑一遍。用例覆盖订阅列表（筛选、排序、搜索、逐页翻完）、全部订阅详情、支出汇总（换算、日期范围、预测）、近期事件、服务搜索、余额、入口、提醒任务、通用列表、`describe`、设置、操作历史、导出和迁移记录，以及各类校验错误。
- 比较前把 `mask` 列出的字段（`exported_at`）替换掉；结果不同的用例报告第一处差异的路径和两边的值，只有键顺序不同的单独列出。

## HTTP 层

- 两个服务端都用随机端口（避开 3000、3001）、临时数据目录、测试密码和 1 小时的调度间隔启动；源库为演示快照和 Go 新建的库各一次。
- 请求顺序见 `http_scenario_test.go`：登录与会话、坏请求体（坏 JSON、数组、字符串、不支持的字符集）、App 设备令牌、Cookie 与 Bearer 不互相回退、来源检查、元数据、订阅视图与各种查询参数、通用记录增删改查（含 409、幂等重放与冲突、路径参数解码失败）、续费、余额、提醒任务、设置、令牌、App 设备、操作历史、导出、备份、未知路由与 OPTIONS、HTML 404、`/mcp` 鉴权失败的各种情形、`tools/list` 原始响应，以及通过 go-sdk 客户端调用全部 16 个工具（含参数校验失败、只读令牌写入、未知工具），最后是登出和登录限速。
- 易变值在比较前替换：测试开始之后生成的 ID 按出现顺序编号（`<sub#1>`），测试开始之后的时间写成 `<now>`，令牌写成 `<tsr>` / `<tsa>`，Cookie、ETag、Content-Length 和备份路径也替换掉。快照里原有的 ID 和时间保持原样。
- `explainedHTTPDiffs` 列出已知差异（不算失败），原因见 [../server/README.md](../server/README.md)。

| 文件                    | 内容                                                     |
| ----------------------- | -------------------------------------------------------- |
| `cases.json`            | 用例、固定时间、屏蔽字段                                 |
| `parity_test.go`        | Go 端：复制数据库、调用 Node 脚本、运行 Go 核心、比较    |
| `seed_test.go`          | Go → Node 方向的种子数据（演示数据来自 `internal/demo`） |
| `http_test.go`          | HTTP 层：启动两端服务、记录与替换易变值、比较            |
| `http_scenario_test.go` | HTTP 层的请求顺序                                        |
| `node/`                 | Node 端脚本（见 [node/README.md](node/README.md)）       |
