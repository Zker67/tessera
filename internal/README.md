# internal

Tessera 的服务端（Go，2026-12-02 从 Node 版改写，计划见 `plans/2026-12-02-go-mygo-rewrite/`）。这里的包只能被本模块 `github.com/Zker67/tessera` 引用。

| 目录                              | 内容                                                                                      |
| --------------------------------- | ----------------------------------------------------------------------------------------- |
| [`core/`](core/README.md)         | 业务核心：领域规则、视图、金额、余额、提醒、鉴权（G1 从 Node 版逐模块移植）               |
| [`store/`](store/README.md)       | SQLite：打开数据库、pragma、嵌入的 SQL 迁移、`VACUUM INTO` 备份                           |
| [`jscompat/`](jscompat/README.md) | 在 Go 里复现 Node 版依赖的 JavaScript 语义：有序对象、JSON、字符串、数字、`localeCompare` |
| [`server/`](server/README.md)     | HTTP 入口：REST API（`/api`）、MCP（`/mcp`）、提醒调度和 ntfy（G2）                       |
| [`demo/`](demo/README.md)         | 演示数据和 `seed-demo` 子命令                                                             |
| [`presets/`](presets/README.md)   | 内置服务预设目录（嵌入的 `catalog.json`，由 `tools/presets/gen` 生成）                    |

依赖方向：`cmd/tessera-server` → `server`、`demo` → `core` → `store`、`jscompat`、`presets`。`core` 不依赖 `net/http` 和 MCP SDK。`store` 与 `jscompat` 互不依赖。`server` 只调用 `core` 的导出函数，不直接写 SQL（备份调用 `store` 的 `VACUUM INTO`）。

验证（在仓库根目录）：

```sh
go test ./...
go vet ./...
gofmt -l .
```
