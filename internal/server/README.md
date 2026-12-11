# internal/server

服务端的 HTTP 入口（G2 从 Node 版服务端移植，源码见提交 bf6b048）：REST API（`/api`）、MCP（`/mcp`，Streamable HTTP）、提醒调度和通知渠道发送（Telegram、企业微信群机器人、飞书应用机器人、通用 Webhook）。处理函数只做参数转换，规则全部在 `internal/core`。

## 用法

```go
cfg, err := server.LoadConfig(nil)          // 读取环境变量，规则与 config.ts 相同
db, err := store.Open(cfg.DatabaseFile)
srv := server.New(db, cfg)                  // http.Handler
sched := srv.StartScheduler(nil)            // 立即调度一次，之后按间隔；nil 表示用 SendToChannel 发到各通知渠道
defer sched.Stop()
http.ListenAndServe(addr, srv)
```

入口程序见 [`cmd/tessera-server`](../../cmd/tessera-server/README.md)。

## 环境变量

| 变量                            | 默认值      | 说明                                                                                                             |
| ------------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------- |
| `TESSERA_PASSWORD`              | （必填）    | 访问密码，少于 8 个字符（按 UTF-16 长度）拒绝启动                                                                |
| `TESSERA_DATA_DIR`              | `data`      | 数据目录，数据库为 `tessera.db`，备份写到 `backups/`                                                             |
| `PORT`                          | `3000`      | 按 `Number()` 转换，必须是 0–65535 的整数                                                                        |
| `HOST`                          | `127.0.0.1` | 监听地址                                                                                                         |
| `COOKIE_SECURE`                 | `false`     | 等于 `true` 时会话 Cookie 带 `Secure`                                                                            |
| `NTFY_URL`、`NTFY_TOKEN`        | —           | 已移除（2026-12-11 删除 ntfy）：设置了只打印一条提示，通知渠道在客户端里配置                                     |
| `TESSERA_SCHEDULER_INTERVAL_MS` | `60000`     | 调度间隔；与 `setInterval` 相同，不是 1–2147483647 时按 1 毫秒                                                   |
| `TESSERA_BACKUP_INTERVAL_HOURS` | `0`         | 定时备份间隔，0–720 的整数，0 表示关闭；超出范围拒绝启动                                                         |
| `TESSERA_BACKUP_KEEP`           | `14`        | 保留的自动备份份数，0–1000 的整数，0 表示不清理；超出范围拒绝启动                                                |
| `TESSERA_TRUSTED_PROXIES`       | `loopback`  | 逗号分隔的 `loopback`、`private`、IP、CIDR；有无效项拒绝启动；空串按 `loopback`                                  |
| `TESSERA_PUBLIC_URL`            | —           | 外部 Agent 访问本服务的地址，http / https、不带查询和账号，否则拒绝启动；经设置接口只读返回 `public_url`（SV17） |
| `TESSERA_WEB_DIST`              | —           | 已移除：Go 版不托管前端，设置了只打印一条提示                                                                    |

## 文件

| 文件             | Node 版                     | 内容                                                                                                                                            |
| ---------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `config.go`      | `config.ts`                 | 环境变量和启动校验                                                                                                                              |
| `app.go`         | `app.ts`                    | 中间件顺序、登录与会话、App 令牌、`/api` 鉴权（Cookie / Bearer、来源检查）、登录限速                                                            |
| `routes.go`      | `routes.ts`                 | `/api` 下的业务路由、自动 OPTIONS、JSON 404                                                                                                     |
| `httpcompat.go`  | `http.ts` 和 HTTP 框架行为  | latin1 读取 URL 与请求头、querystring、JSON 请求体、`res.json`（弱 ETag、304）、HTML 404                                                        |
| `mcp.go`         | `mcp.ts`                    | `auth.RequireBearerToken` 校验 `tsr_` 令牌、按调用者构建 MCP 服务、18 个工具                                                                    |
| `scheduler.go`   | `scheduler.ts`              | 调度、按渠道发送、优雅停止                                                                                                                      |
| `notify_send.go` | 无（Go 版新增，2026-12-11） | 通知渠道的发送：Telegram sendMessage、企业微信 markdown、飞书 tenant_access_token + 卡片、通用 Webhook；10 秒超时，错误里不带请求地址并抹掉密钥 |
| `rates_sync.go`  | 无（Go 版新增，2026-12-09） | 自动汇率：拉取 open.er-api.com 格式的接口（锁外请求、持锁写库）、按间隔检查、手动刷新                                                           |
| `backup_auto.go` | 无（Go 版新增，2026-12-10） | 定时备份（默认关闭）：按最新自动备份文件名里的时间判断是否到期，持锁备份并记进备份历史，只清理自动备份（清掉的在历史里标 `removed_at`）         |

并发：Node 版单线程，一个请求的领域操作做完才处理下一个。这里用一把锁串行化所有领域操作（REST、MCP、调度器共用），等待外部渠道响应时释放。

## 测试

`go test ./internal/server` 逐条移植了 Node 版服务端测试的 4 个文件（api 10 条、app-devices 10 条、mcp 14 条、scheduler 2 条），用真实 HTTP 服务（随机端口）、真实 SQLite 临时文件、go-sdk 的 MCP 客户端；`notify_api_test.go` 用本地 httptest 服务按各家接口合同充当 Telegram、企业微信、飞书和 Webhook（渠道增删改、测试消息、密钥不外泄、失败重试）；另有配置的测试，以及自动记账的 HTTP 全流程（`autopay_api_test.go`：新建即补历史、删除不补回、按当前价格重算、调度器同步）。G2 时与 Node 版逐请求对照过 197 条请求（对照工具在 G6 随 Node 代码一起删除，见提交 bf6b048 的 `internal/parity`）。

## 与 Node 版的差异

| 差异                                                                                                                 | 原因                                                                                 |
| -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| 不托管前端，`TESSERA_WEB_DIST` 去掉                                                                                  | Web 端下线                                                                           |
| 登录限速的可信代理可配置（`TESSERA_TRUSTED_PROXIES`），默认仍是 `loopback`；Node 版固定 `trust proxy = "loopback"`   | 容器部署时反向代理经 Docker 网关（私有地址）连入，只信任回环会把所有请求算成同一来源 |
| 不读取 `.env` 文件（Node 版 `npm start` 用 `--env-file-if-exists=.env`）                                             | 部署时由 compose 的 `env_file` 注入；本机运行请自行导出环境变量                      |
| `tools/list` 按工具名排序；`annotations` 的键顺序为 destructiveHint、idempotentHint、readOnlyHint                    | go-sdk 的实现方式，取值相同                                                          |
| 调用不存在的工具：JSON-RPC 错误码（-32602）和文字（`Tool x not found`）相同，但 2026-07-28 协议下 HTTP 状态是 400    | go-sdk 按新协议把 InvalidParams 映射成 HTTP 400，TS SDK 仍回 200                     |
| 旧协议（2025-11-25 及更早）的 POST 回 `application/json`，Node 版回 SSE；`initialize` 结果多一个 `logging` 能力      | 用 go-sdk 的无状态 + JSON 响应模式；两种响应格式都是 Streamable HTTP 规范允许的      |
| `GET` / `DELETE /mcp` 回 405 纯文本（`Allow: POST`），Node 版回 405 JSON-RPC 错误体；`/mcp` 的其他传输层错误文字不同 | go-sdk 自带的传输层处理                                                              |
| 支持的协议版本：两边都支持 2026-07-28、2025-11-25、2025-06-18、2025-03-26、2024-11-05；TS SDK 另外接受 2024-10-07    | go-sdk v1.9.0 的版本表                                                               |
| 路径里有非法的 `%` 转义（如 `%zz`）时回 400 纯文本，Node 版回 404 HTML 或 500 JSON                                   | Go 标准库在进入处理函数前就拒绝这种请求                                              |
| 请求体只支持 UTF-8，以及 identity、gzip、deflate 压缩；utf-16 等字符集和 br、zstd 压缩回 500                         | Node 版用 iconv 和 zlib 支持更多组合，界面和 App 都不会用到                          |
| `Origin` 的主机名解析是 WHATWG URL 的子集（不做 IDNA 转换）                                                          | 同源判断只比较 `host`，界面和 App 发送的都是 ASCII 主机名                            |
| 响应没有 `Connection: keep-alive`、`Keep-Alive: timeout=5`；Node 不认识的 HTTP 方法回 400 并断开连接                 | Node http 与 Go net/http 的差别，对客户端没有影响                                    |
| 启动日志打印实际监听的端口（`PORT=0` 时是随机端口）                                                                  | 便于随机端口启动时找到服务                                                           |
