# internal/parity/node

对照工具的 Node 端，直接引用 `packages/core/src`，用 Node v26 直接运行 `.ts`，不需要构建，也不需要额外安装依赖。在仓库根目录运行：

| 脚本              | 用法                                                                         | 作用                                                                           |
| ----------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `dump-views.ts`   | `node internal/parity/node/dump-views.ts <数据库副本> <当前时间> <输出文件>` | 按 `../cases.json` 调用 Node 版核心，把结果写成 JSON；由 `parity_test.go` 调用 |
| `gen-fixtures.ts` | `node internal/parity/node/gen-fixtures.ts`                                  | 重新生成 `internal/core/testdata/` 下的对照基准                                |

`dump-views.ts` 会以读写方式打开数据库（WAL、迁移检查），只能传副本。
