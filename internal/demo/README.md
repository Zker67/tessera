# internal/demo

演示数据：把虚构的订阅、权益、付款、入口和用途写进一个独立的演示库，用于在 App 里看效果。对应 `apps/server/scripts/seed-demo.ts`，数据逐项相同，全部通过 `internal/core` 的领域函数写入（与 REST / MCP 同一套校验和审计）。

| 文件      | 内容                                                                            |
| --------- | ------------------------------------------------------------------------------- |
| `data.go` | 原型数据（13 个订阅、7 个分类），日期是原型里的日期                             |
| `demo.go` | `Seed`（写入数据，按今天平移日期）、`Run`（`seed-demo` 子命令：安全检查和输出） |

## 用法

```sh
tessera-server seed-demo           # 在当前目录的 data/demo/ 创建演示库
tessera-server seed-demo --reset   # 删除整个 data/demo/ 后重建
TESSERA_DATA_DIR=data/demo TESSERA_PASSWORD=... tessera-server
```

安全约束与 Node 版相同：只写当前目录下的 `data/demo/`；设置了 `TESSERA_DATA_DIR` 且不指向该目录时拒绝；演示库已存在时必须加 `--reset`。日期以 `Asia/Shanghai` 的今天为基准平移（原型里的"今天"是 2026-11-02）。

`internal/parity` 的 Go → Node 对照也用 `Seed` 写入基础数据。
