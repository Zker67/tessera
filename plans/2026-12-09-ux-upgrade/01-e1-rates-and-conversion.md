# 阶段 E1：30+ 币种自动汇率、交叉换算与统一口径引擎

上级：[00-overview.md](./00-overview.md) · 状态：`[partial]`（实现与自动测试完成，界面待用户验收）

吸收积压项：`SV3`（锚点漂移）、`SV4`（预测展开）、`SV6`（列表换算价）、`SV7`（自动拉取汇率）、`SV13`（预测按已付覆盖期去重）。

## 1. 目标

1. 服务端自动每日拉取 30+ 常用币种实时汇率并支持手动刷新，彻底告别手填汇率。
2. 汇率换算支持通过 `USD` 中转交叉换算，任意两币种均可换算，同时坚守「缺汇率绝不按 1:1 静默相加」。
3. 订阅列表和详情视图直接携带服务端换算后的展示币种价格（`≈ CN¥xx`）。
4. 统一并修准所有统计口径：修复 `same_day` 月末锚点漂移、支持预测窗口内多期展开与已付覆盖期去重，并输出首页/花费页共用的「当年周均/月均/总额」与「未来 7 天 / 30 天 / 一年」数据。

## 2. 参考源码位置（`capllen/Subnook` @ `7c8da20`）

| 学习内容                                                                                                                      | 上游源码路径（`https://github.com/capllen/Subnook`）                | 本地笔记                                                                                           |
| ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| 30+ 币种定义、地区前缀符号（`CN¥`/`US$`/`JP¥`）、0 位小数与格式化                                                             | `Subnook/app/src/main/java/com/subnook/app/data/Currencies.kt`      | [04-presets-data.md §2.1](../../references/external-repos/capllen__Subnook/04-presets-data.md)     |
| `open.er-api.com` 每日汇率拉取、缓存与 USD 交叉换算                                                                           | `Subnook/app/src/main/java/com/subnook/app/data/RatesRepository.kt` | [04-presets-data.md §2.2](../../references/external-repos/capllen__Subnook/04-presets-data.md)     |
| 锚点日不漂移推算、窗口内多期展开（`occurrences`）、当年平均（`calendarYearCost`）与未来 7/30/365 天（`upcomingCost`）统一口径 | `Subnook/app/src/main/java/com/subnook/app/domain/Billing.kt`       | [02-billing-logic.md §2、§4](../../references/external-repos/capllen__Subnook/02-billing-logic.md) |
| 列表项旁显示 `≈ CN¥xx`                                                                                                        | `Subnook/app/src/main/java/com/subnook/app/ui/home/HomeScreen.kt`   | [01-ui-interaction.md §3](../../references/external-repos/capllen__Subnook/01-ui-interaction.md)   |

> 差异注意：Subnook 在 `RatesRepository.kt` 中缺汇率时会静默按 1:1 返回原值且用 `Double` 运算；Tessera 改为 `math/big` 定点运算并显式返回 `missing_rates`，不静默按 1:1 相加。

## 3. 不变量

- 金额存储与所有换算/汇总均使用十进制字符串 + `math/big` 定点运算。
- 汇率记录必须保留真实的 `source` 和上游发布的 `as_of`（YYYY-MM-DD），不用拉取时间冒充汇率日期。
- 自动拉取失败时绝不清空或覆盖已有 `exchange_rates` 记录；手工录入的汇率（`source != "open.er-api.com"`）在同日期优先级不低于自动汇率。
- 缺失汇率或未知币种时，明确列出 `missing_rates`，不静默按 1:1 混入总金额。

## 4. 涉及文件与模块

### 服务端（Go）

| 文件                                               | 改动内容                                                                                                                                                                                                                                                                                                                                                                                |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `internal/core/cycles.go`                          | 修正 `same_day` 锚点漂移（SV3）：以 `start_at`（无则 `activated_at` / 当前 `next_charge_at`）的日作为固定锚点，大月恢复锚点日、小月取月末                                                                                                                                                                                                                                               |
| `internal/core/rates.go`（新增）                   | 定义受支持的 39 种常用币种清单（与 `app/src/lib/currencies.ts` 对齐）、批量写入自动汇率领域函数 `UpsertFetchedRates`（同 `base/quote/source/as_of` 幂等更新，记录最近同步状态到 `settings` 表）                                                                                                                                                                                         |
| `internal/core/money.go`                           | ① `latestRate` 升级为三步查找：直连 `from→to` → 反向 `to→from` → 通过 `USD` 交叉换算（返回双条 `RateUsed`）；② 新增单笔金额换算函数 `ConvertSingle`（供列表视图与日历复用）；③ 预测逻辑支持窗口内按周期展开多期（SV4）并按已确认付款覆盖期去重（SV13），每条带 `projected: bool`；④ `SpendingSummary` 新增 `Overview`（当年周/月/年均值、未来 7/30/365 天换算与原币汇总、Top 订阅构成） |
| `internal/core/settings.go`                        | 未显式设置 `display_currency` 时默认返回 `"CNY"`（显式置 `null` 仍表示关闭换算）；新增只读同步状态字段或独立设置键 `rates_last_synced_at`、`rates_last_as_of`、`rates_last_error`                                                                                                                                                                                                       |
| `internal/core/views.go`                           | `SubscriptionView` 新增 `ConvertedPrice *ConvertedPriceView`（含当前价换算、月均换算、目标币种、汇率 `as_of`、是否缺失汇率）（SV6）                                                                                                                                                                                                                                                     |
| `internal/server/config.go`                        | 新增环境变量：`TESSERA_RATES_AUTO_SYNC`（默认 `true`）、`TESSERA_RATES_URL`（默认 `https://open.er-api.com/v6/latest/USD`）、`TESSERA_RATES_INTERVAL_HOURS`（默认 `24`）                                                                                                                                                                                                                |
| `internal/server/rates_sync.go`（新增）            | 实现 HTTP 拉取客户端（10s 超时、解析 `result == "success"` / `time_last_update_utc` / `rates` 映射）、校验正十进制数并调用 `core.UpsertFetchedRates`；支持测试时注入 mock HTTP client                                                                                                                                                                                                   |
| `internal/server/scheduler.go`                     | 调度器启动后与每 24 小时执行一次汇率同步（放锁外做网络请求，拿到数据再持锁写库，不阻塞请求）                                                                                                                                                                                                                                                                                            |
| `internal/server/routes.go`                        | 新增 `POST /api/exchange-rates/refresh`（手动立即刷新汇率，返回更新条数、汇率日期与状态）与 `GET /api/exchange-rates/status`                                                                                                                                                                                                                                                            |
| `docs/api.md`、`docs/mcp.md`、`docs/operations.md` | 同步新增接口、字段与环境变量文档                                                                                                                                                                                                                                                                                                                                                        |

### 客户端（React + TypeScript）

| 文件                                                     | 改动内容                                                                                                                                   |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `app/src/lib/types.ts`                                   | 补充 `ConvertedPriceView`、`RatesSyncStatus`、`SpendingOverview` 类型                                                                      |
| `app/src/lib/currencies.ts`                              | 补充币种紧凑地区符号表（`CN¥`、`US$`、`JP¥`、`HK$`、`NT$`、`€`、`£`、`₩`、`Ft ` 等）与 0 小数币种集合（`JPY`、`KRW`、`VND`、`IDR`、`HUF`） |
| `app/src/components/money/money.tsx`                     | 扩展紧凑格式输出（整数省略 `.00`、字母符号后留空格）；新增 `<ConvertedHint>` 组件（显示 `≈ CN¥xx`）                                        |
| `app/src/components/ticket/ticket.ts`、`ticket-card.tsx` | 当订阅原币 ≠ 展示币种且 `converted_price` 有值时，在票面价格旁/下方轻量显示 `≈ CN¥xx`                                                      |
| `app/src/pages/library/rates.tsx`                        | 顶部增加自动汇率同步状态栏（上次更新日期、来源、`立即更新汇率` 按钮、失败提示），手工新增汇率仍可用                                        |
| `app/src/pages/settings/sections.tsx`                    | 偏好分区支持一键切换展示币种（含显示最新汇率同步日期与手动刷新入口）                                                                       |

## 5. 关键口径设计

### 5.1 USD 中转交叉换算精度

- 假设库内只有 `USD → CNY = 7.25` 和 `USD → JPY = 155.00`，要换算 `JPY 960 → CNY`：
  - 使用 `math/big` 一次高精度运算：`units * rate(USD→CNY) / rate(USD→JPY)`，最后按目标币种精度（2 位或 0 位）四舍五入，避免中间截断误差。
  - `rates_used` 返回两条记录（`USD→JPY` 反向 + `USD→CNY` 正向），前端 tooltip 可追溯。

### 5.2 当年月均 / 周均 / 总额口径（确保首页与花费页 100% 一致）

- **当年总支出** = `今年 1 月 1 日至今天已确认付款净额（含 auto 自动记账，减退款）` + `今天之后至今年 12 月 31 日的预计自动续费展开金额（按已付覆盖期去重）`。
- **当年月均** = `当年总支出 ÷ 12`。
- **当年周均** = `当年总支出 ÷ 52`（或按当年实际天数 `× 7 / 365` 统一公式，代码与文档写死同一公式）。
- **未来 7 天 / 30 天 / 一年** = 分别以 `7 / 30 / 365` 天为窗口展开预计扣费，全部由服务端计算。

## 6. 验收标准

1. `go test ./internal/core/... ./internal/server/...` 覆盖：
   - `same_day` 锚点 `2026-01-31` → `02-28` → `03-31` → `04-30` → `05-31` 不漂移；
   - USD 交叉换算 `JPY → CNY`、`EUR → HKD` 精度与 `rates_used` 正确；缺汇率时返回 `missing_rates` 且不按 1:1 混入；
   - `open.er-api.com` 成功/超时/非 200/脏数据四种 mock 场景，失败不覆盖旧汇率；
   - 月付订阅在 365 天预测窗口展开 12 期，已提前确认付款的当期不重复计入；
   - `GET /api/subscriptions` 返回 `converted_price`，展示币种切换后立即变化。
2. 前端 `vp check`、`vp run -r test` 通过，票根列表在展示币种为 `CNY` 时，美元/日元/欧元订阅旁可见 `≈ CN¥xx`。

## 7. 失败分支与回滚

- 若上游 `open.er-api.com` 发生接口格式变更，只需替换 `TESSERA_RATES_URL` 或扩展一个解析适配器，不影响 `exchange_rates` 表结构。
- 若需回退自动汇率：设置 `TESSERA_RATES_AUTO_SYNC=false`，删除 `source = 'open.er-api.com'` 的行即可完全恢复纯手工汇率状态。
