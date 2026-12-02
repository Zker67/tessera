# internal

Tessera 的 Go 版后端（Go + MyGo 重写，计划见 `plans/2026-12-02-go-mygo-rewrite/`）。这里的包只能被本模块 `github.com/Zker67/tessera` 引用。

| 目录                              | 内容                                                                                      |
| --------------------------------- | ----------------------------------------------------------------------------------------- |
| [`core/`](core/README.md)         | 业务核心：Node 版 `packages/core` 的逐模块移植（G1）                                      |
| [`store/`](store/README.md)       | SQLite：打开数据库、pragma、嵌入的 drizzle 迁移、`VACUUM INTO` 备份                       |
| [`jscompat/`](jscompat/README.md) | 在 Go 里复现 Node 版依赖的 JavaScript 语义：有序对象、JSON、字符串、数字、`localeCompare` |
| [`parity/`](parity/README.md)     | Node 版与 Go 版的对照工具和基准生成脚本                                                   |

依赖方向：`parity` → `core` → `store`、`jscompat`；`store` 与 `jscompat` 互不依赖。G2 的 `cmd/`（REST、MCP、调度器）只调用 `core` 的导出函数，不直接写 SQL。

验证（在仓库根目录）：

```sh
go test ./...
go vet ./...
gofmt -l .
```
