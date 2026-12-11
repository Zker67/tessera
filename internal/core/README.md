# internal/core

业务核心：G1 把 Node 版业务核心逐模块移植成 Go（Node 版源码和测试见提交 `bf6b048`）。行为与 Node 版保持一致：校验规则与报错文案、错误码、乐观锁、幂等、操作历史、游标分页、金额和日期计算都保持一致。

## 用法

```go
db, err := store.Open("data/tessera.db")        // 打开并执行迁移
c := core.NewCtx(db, core.Owner)                 // 操作者：Owner（界面）、System，或 MCP 令牌对应的 Actor
page, err := core.ListSubscriptions(c, query)    // query 是 JSON 解码后的值（*jscompat.Object 或 nil）
if err != nil {
	status, body := core.ErrorBodyOf(err)        // 领域错误 → HTTP 状态 + { error: { code, message, retryable, details } }
}
out, _ := jscompat.Marshal(page)                 // 与 JSON.stringify 相同的输出（不转义 <>&）
```

- 入口层把请求体、查询参数解码成 `jscompat.Decode` 的形式（`*jscompat.Object`、`[]any`、`float64`、`string`、`bool`、`nil`）再传进来，校验全部在 core 里做。
- 一个 `Ctx` 只在一个 goroutine 里用。`WithClock` 固定时间（测试、对照），`WithContext` 传入取消信号。
- 写操作在事务里执行；嵌套调用并入最外层事务。

## 文件对照

| Go 文件                                         | Node 版                                  | 内容                                                                                                                                                                                                                      |
| ----------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `context.go`                                    | `domain/context.ts`、`index.ts`          | `Ctx`、操作者、事务、`GetHealth`                                                                                                                                                                                          |
| `errors.go`                                     | `domain/errors.ts`                       | 错误码、HTTP 状态、`ErrorBodyOf`                                                                                                                                                                                          |
| `enums.go`                                      | `domain/enums.ts`                        | 枚举取值（顺序与 Node 版相同）                                                                                                                                                                                            |
| `values.go`、`cycles.go`、`tz.go`、`tznames.go` | `domain/values.ts`、`domain/cycles.ts`   | ID、精度日期、Temporal 语义、定点金额、日历月推算、时区                                                                                                                                                                   |
| `zod.go`                                        | （Zod 4）                                | 只实现 core 用到的 Zod 子集：校验、报错文案、`toJSONSchema`                                                                                                                                                               |
| `fields.go`、`entities.go`                      | `domain/fields.ts`、`domain/entities.ts` | 字段类型和 13 类实体的定义、规则、依赖                                                                                                                                                                                    |
| `models.go`                                     | `db/schema.ts`                           | 表结构、行类型、查询辅助                                                                                                                                                                                                  |
| `records.go`                                    | `domain/records.ts`                      | 通用增删改查、乐观锁、幂等、操作历史、分页                                                                                                                                                                                |
| `views.go`                                      | `domain/views.ts`                        | 订阅列表与详情、服务搜索、入口、近期事件、续费方式                                                                                                                                                                        |
| `money.go`                                      | `domain/money.ts`                        | 月均费用、支出汇总、汇率换算                                                                                                                                                                                              |
| `list_sort.go`                                  | 无（Go 版新增，2026-12-11）              | 订阅列表排序（SV5）：名称（拼音）/ 下一个事件 / 最近修改 / 月均金额（同币种内比较），方向与游标分页                                                                                                                       |
| `usage_counts.go`                               | 无（Go 版新增，2026-12-11）              | 通用列表 `with_counts`（SV16）：分类、标签、服务、账号被引用的次数                                                                                                                                                        |
| `backups.go`                                    | 无（Go 版新增，2026-12-11）              | 备份历史（SV15）：记录每次手动 / 定时备份的结果、标记被清理的文件、列出最近记录                                                                                                                                           |
| `autopay.go`                                    | 无（Go 版新增，2026-12-09）              | 按周期自动记账：往回补历史、扣费日后自动记一笔并推进下次扣费日、按当前价格重算                                                                                                                                            |
| `promo.go`                                      | 无（Go 版新增，2026-12-09）              | 优惠期：优惠截止前后的价格、权益包免费期记 0 元抵扣、价格拆解（原价、优惠幅度、截止日）                                                                                                                                   |
| `charge_quote.go`                               | 无（Go 版新增，2026-12-11）              | 一次扣费的金额（`next_charge`、事件和提醒的 `charge`）：按优惠期取价、费用性质（`cost`：要付钱 / 权益抵扣 / 免费 / 价格未知，带抵扣来源和原价）、会不会自动记账；抵扣和免费的照常是事件和日历条目，只是不计入合计、不提醒 |
| `rates.go`                                      | 无（Go 版新增，2026-12-09）              | 汇率簿（直接 / 反向 / 经 USD 交叉换算）、单笔换算、自动汇率写入与同步状态、服务视觉标识                                                                                                                                   |
| `projection.go`                                 | 无（Go 版新增，2026-12-09）              | 预计扣费和计划支出按周期展开并按已付覆盖期去重；统一总览（今年合计、月均、周均、未来 7/30 天 / 一年）                                                                                                                     |
| `renewal.go`                                    | 无（Go 版新增，2026-12-11）              | 续费方式 `renewal_mode`（自动 / 手动 / 不再续 / 无需 / 未知）的取值和判断；手动续费计入计划支出（SV12）                                                                                                                   |
| `analytics.go`                                  | 无（Go 版新增，2026-12-09）              | 24 个月统计：每月已付 + 预计，按分类、订阅、币种拆分                                                                                                                                                                      |
| `calendar.go`                                   | 无（Go 版新增，2026-12-09）              | 账单日历：每天的已付、预计、计划、overdue、unconfirmed 与可选事件，月度合计                                                                                                                                               |
| `presets.go`                                    | 无（Go 版新增，2026-12-09）              | 服务预设目录（转发 `internal/presets`）                                                                                                                                                                                   |
| `balances.go`                                   | `domain/balances.ts`                     | 余额观测与余额视图                                                                                                                                                                                                        |
| `reminders.go`                                  | `domain/reminders.ts`                    | 领域事件、提醒规则与提醒任务                                                                                                                                                                                              |
| `settings.go`                                   | `domain/settings.ts`                     | 应用设置                                                                                                                                                                                                                  |
| `auth.go`                                       | `domain/auth.ts`                         | 会话、访问令牌、App 设备（只存 SHA-256）                                                                                                                                                                                  |
| `describe.go`                                   | `domain/describe.ts`                     | 实体说明和输入 JSON Schema                                                                                                                                                                                                |
| `tools.go`                                      | 服务端 `mcp.ts` 的 inputSchema           | 16 个 MCP 工具的参数 schema：`ToolInputSchema`、`ParseToolInput`（提示与 TS SDK 校验结果相同）                                                                                                                            |
| `export.go`                                     | `domain/export.ts`                       | 全量导出                                                                                                                                                                                                                  |
| `legacy.go`                                     | `domain/legacy.ts`                       | 旧表格状态映射                                                                                                                                                                                                            |

## 测试

```sh
go test ./internal/core
```

- `records_test.go`、`ledger_test.go`、`reminders_test.go`、`balances_test.go`、`money_test.go`、`index_test.go`：逐条移植 Node 版核心测试的 49 个用例，每个用例使用临时目录里的真实 SQLite 文件。
- `autopay_test.go`：自动记账（Go 版新增，14 个场景）：往回补、往后记与推进扣费日、手动付款优先、修改与删除、改周期重新对齐、按当前价格重算、归档与恢复。
- `promo_test.go`：优惠期（10 个场景）：免费期与截止后的预测（抵扣只计数）、截止后价格未知、权益包免费期记 0 元抵扣且不计入实付和按月统计、自购打折、按当前价格重算、没填截止日时价格为 0 记抵扣 / 价格不为 0 只推进扣费日、价格拆解、优惠结束事件、默认提醒补写；一次扣费的金额（费用性质、抵扣来源、原价、不提醒、下一个事件）。
- `fixtures_test.go`：与 Node 版计算结果逐条比对（Zod 校验、Temporal、金额、JS 字符串、`describe`、稳定哈希），基准在 `testdata/`（基准来自 Node 版，生成脚本见提交 bf6b048）。
- `TESSERA_GEN_TZNAMES=1 go test ./internal/core -run TestZoneNamesUpToDate` 重新生成 `tznames.go`。
