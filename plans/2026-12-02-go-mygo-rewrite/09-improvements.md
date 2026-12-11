# 需要服务端配合的改进候选

上级：[00-overview.md](./00-overview.md)。

重写期间 REST / MCP 合同和表结构冻结（见 [00-overview.md「不做」](./00-overview.md#范围)），客户端只能按现有合同实现，需要服务端改动的想法都登记在这里。迁移完成后逐条单独评估，不随 G6 一起做。

- 来源：SV18 来自用户 2026-12-11 的决定（见 [产品范围「多渠道通知」](../../docs/product-scope.md)）；SV1–SV13 来自 [Subnook 借鉴清单「7. 09-improvements 候选」](../../references/external-repos/capllen__Subnook/05-adoption.md#7-09-improvements-候选)（表中「来源」列是借鉴清单里的条目编号）；SV14–SV17 来自 G5 实现时客户端代码和页面 README 里记下的限制。
- 改合同的条目，同时改 [docs/api.md](../../docs/api.md) 或 [docs/mcp.md](../../docs/mcp.md)；改表结构的条目，在 `internal/store/migrations` 新增 SQL 迁移并登记 `meta/_journal.json`，已发布的迁移不修改。
- 规则仍以 `AGENTS.md` 的不变量为准：未知 ≠ 0、不编造付款（2026-12-09 起按周期自动记账例外）、关闭续费只改本系统、不同币种不相加。

## 总表

| 编号 | 标题                         | 涉及层                                  | 来源               | 状态        |
| ---- | ---------------------------- | --------------------------------------- | ------------------ | ----------- |
| SV1  | 「扣费日已过，待确认」提示   | core、REST、MCP                         | C2、UP1            | `[dropped]` |
| SV2  | 原子且幂等的确认付款端点     | core、REST、MCP                         | UP1、C6            | `[dropped]` |
| SV3  | 修正 `same_day` 锚点漂移     | core                                    | 02 §2              | `[done]`    |
| SV4  | 预测展开窗口内的多次扣费     | core、REST、MCP                         | SP4                | `[done]`    |
| SV5  | 列表排序方向与按月均排序     | core、REST、MCP                         | SL1                | `[done]`    |
| SV6  | 列表视图给出换算后的价格     | core、REST、MCP                         | SL7                | `[done]`    |
| SV7  | 汇率自动拉取                 | server、表结构                          | LB8                | `[done]`    |
| SV8  | ntfy 消息带链接、按订阅替换  | server                                  | NT1–NT3、UP4       | `[dropped]` |
| SV9  | 提醒发送时间可设置           | core、设置                              | ST6                | `[done]`    |
| SV10 | 花费按月份 × 分类 / 服务拆分 | core、REST、MCP                         | SP1                | `[done]`    |
| SV11 | 新建表单的下次扣费日预览     | core、REST                              | SF3                | `[done]`    |
| SV12 | 表达「手动续费计划」         | core、表结构、REST、MCP                 | C12                | `[done]`    |
| SV13 | 预测按已付款覆盖期去重       | core                                    | 02 §5              | `[done]`    |
| SV14 | 提醒确认可撤销               | core、REST、MCP                         | G5 客户端          | `[done]`    |
| SV15 | 备份历史存服务端             | server、表结构、REST                    | G5 客户端          | `[done]`    |
| SV16 | 使用次数由服务端返回         | core、REST、MCP                         | G5 客户端          | `[done]`    |
| SV17 | MCP 客户端配置片段           | REST（或只改客户端）                    | G5 客户端          | `[done]`    |
| SV18 | 多渠道通知                   | core、server、表结构、REST、MCP、客户端 | 用户（2026-12-11） | `[done]`    |

## SV1 「扣费日已过，待确认」提示 `[dropped]`

- **结论（2026-12-09）**：改为按周期自动记账（[产品范围](../../docs/product-scope.md#范围调整2026-12-09自动记账)），扣费日一过服务端直接记账并推进下次扣费日，不再有「待确认」状态。

- **现状**：开了自动续费、`next_charge_at` 已过、也没有付款覆盖这一期的订阅，客户端只能靠站内提醒任务发现（`app/src/pages/upcoming/reminder-list.tsx` 补上「3 天内还没有提醒的扣费」，过期的不补）。提醒被处理或没生成时，确认入口就消失了。
- **建议**：在订阅视图的 attention 里新增一项（如 `charge_date_passed`），由 core 判断；`GET /api/upcoming` 的待核对项和 `list_subscriptions` / `get_upcoming_events` 同步返回。
- **影响面**：core 视图；REST `GET /api/subscriptions`、`/api/upcoming`；MCP 两个读工具的输出；客户端近期页、票根状态、订阅列表的「需核对」筛选；docs/api.md、docs/mcp.md 补枚举值。不改表结构。

## SV2 原子且幂等的确认付款端点 `[dropped]`

- **结论（2026-12-09）**：会自动记账的订阅不再需要手动确认；其余订阅的手动确认量很小，暂不新增端点。

- **现状**：`app/src/lib/charge.ts` 的「已付款」要发三个请求（记付款 → 改 `next_charge_at` → 逐个 `POST /api/reminder-jobs/:id/acknowledge`），中途失败只能提示停在哪一步；撤销也要反向发多个请求。
- **建议**：新增 `POST /api/subscriptions/:id/charges`（体：`version`、`charge_date`、`amount`、`currency`、`next_charge_at`、`request_id`），在一个事务里写付款、推进下次扣费日、确认对应提醒，返回新的订阅 `version` 和付款 ID；「这期没扣」用同一端点不带金额。对应新增 MCP 写工具（如 `confirm_charge`）。
- **影响面**：core 新领域函数；REST 新路由；MCP 新工具（工具数从 16 变 17）；客户端 `lib/charge.ts`、近期页、订阅详情头部；docs/api.md、docs/mcp.md。不改表结构（幂等沿用现有 `request_id` 机制）。

## SV3 修正 `same_day` 锚点漂移 `[done]`

- **完成**：2026-12-09 在[体验升级计划](../2026-12-09-ux-upgrade/00-overview.md)中实现并通过自动测试（提交 `0112663`）。

- **现状**：按月 `same_day` 推算下次扣费日时，以当前 `next_charge_at` 为起点；29–31 日扣费的订阅经过小月后锚点日会变小（1/31 → 2/28 → 3/28）。客户端只展示服务端的 `cycle_preview`，不自己推算。
- **建议**：`same_day` 时锚点日取 `cycle_anchor`，没有时取 `start_at` 或最初的扣费日，推算每一期都回到锚点日（不足的月份取月末）。
- **影响面**：只改 core 的周期推算（`internal/core/cycles.go`）和对应测试；REST / MCP 输出形状不变，数值修正；docs 不改合同，只在 docs/api.md 的周期说明补一句。

## SV4 预测展开窗口内的多次扣费 `[done]`

- **完成**：2026-12-09 在[体验升级计划](../2026-12-09-ux-upgrade/00-overview.md)中实现并通过自动测试（提交 `0112663`）。

- **现状**：`GET /api/spending` 的未来 N 天预测每个订阅只算下一次扣费；窗口长于周期时（如按周订阅）少算。合同只有「未来 30 天」，影响小。
- **建议**：预测在窗口内按周期展开多次扣费，每条标注为推算（如 `projected: true`）。
- **影响面**：core 花费汇总；REST `/api/spending`、MCP `get_spending_summary` 的预测项；客户端花费页（`app/src/pages/spending/`）；docs/api.md、docs/mcp.md。优先级低。

## SV5 列表排序方向与按月均排序 `[done]`

- **结论（2026-12-11）**：`GET /api/subscriptions` 和 MCP `list_subscriptions` 新增 `order`（`asc` / `desc`），`sort` 新增 `monthly`；实现在 `internal/core/list_sort.go`，规则见 [docs/api.md「订阅列表排序」](../../docs/api.md#订阅列表排序)。和建议的差别：方向用单独的 `order` 参数（与 `/api/reminder-jobs` 一致），不用 `-monthly` 前缀；`next_event` 改为与客户端原来的规则一致（没有事件、已到期、已归档依次排后，方向只在组内生效），名称改按拼音排。月均的币种组顺序：展示币种在前，其余按代码。客户端订阅页改为服务端排序，删除 `sortSubscriptions` / `sortTickets`，排序依据加上「月均金额」；状态胶囊的数量仍在本地算，所以列表仍取完整结果。**后续（2026-12-11）**：订阅列表每页带 `status_counts`，新增 `usage_status_in`（多选使用状态），订阅页改为每次取 50 张、滚到末尾附近接着取；花费、近期、父订阅选择仍取完整列表（它们要用全部数据计算）。

- **现状**：订阅页的「排序依据和方向」在客户端本地排序（`app/src/lib/subscriptions.ts`、`pages/subscriptions/subscriptions-page.tsx`），分页大时要先取完整列表。
- **建议**：`GET /api/subscriptions` 的 `sort` 支持方向（如 `sort=-monthly`）和按月均金额排序（同币种内比较，未知排最后，不跨币种换算）。
- **影响面**：core 列表视图；REST 查询参数；MCP `list_subscriptions` 参数；客户端订阅页可以改为服务端排序；docs/api.md、docs/mcp.md。

## SV6 列表视图给出换算后的价格 `[done]`

- **完成**：2026-12-09 在[体验升级计划](../2026-12-09-ux-upgrade/00-overview.md)中实现并通过自动测试（提交 `0112663`）。

- **现状**：列表只给原币价格，客户端不换算（`app/src/components/money/README.md`：只格式化服务端给的十进制字符串）。需要按展示币种看时没有数据。
- **建议**：列表视图在设置了展示币种时附带换算后的金额和所用汇率的日期；没有汇率时明确返回「无法换算」，不默认 0。
- **影响面**：core 视图；REST `GET /api/subscriptions`；MCP `list_subscriptions`；客户端票面价格胶囊；docs/api.md、docs/mcp.md。

## SV7 汇率自动拉取 `[done]`

- **完成**：2026-12-09 在[体验升级计划](../2026-12-09-ux-upgrade/00-overview.md)中实现并通过自动测试（提交 `0112663`）。

- **现状**：汇率全部手动录入（`app/src/pages/library/rates.tsx`），没有内置汇率。
- **建议**：服务端可选地定时拉取汇率，`exchange_rates` 记录来源 `source` 和来源给出的 `as_of`（不是拉取时间）；拉取失败不覆盖已有汇率。
- **影响面**：server 调度器；配置新增环境变量（拉取地址、开关）；可能需要给 `exchange_rates` 加列（新增迁移）；客户端资料页「汇率」显示来源；docs/operations.md 的环境变量表。

## SV8 ntfy 消息带链接、按订阅替换 `[dropped]`

- **结论（2026-12-11）**：并入 [SV18 多渠道通知](#sv18-多渠道通知-planned)。跳转链接和「同一订阅同一事件更新原消息」改为所有渠道共用的规则，按各渠道能力实现；ntfy 本身已决定删除。

- **现状**：ntfy 消息只有文字，点开不能定位到订阅；同一订阅的多条提醒会堆积。
- **建议**：消息带打开 App 的链接（依赖 App 深链，MyGo `App.OnOpenURL`）；用 ntfy 的消息替换（同一订阅同一事件用固定的 `X-Sequence-ID` 或等价机制）；标题写「谁、什么时候、做什么」。
- **影响面**：`internal/server/scheduler.go`；客户端要注册深链（`app/mygo.config.ts`、`main.go`）；docs/operations.md 的 ntfy 说明。不改 REST / MCP。

## SV9 提醒发送时间可设置 `[done]`

- **结论（2026-12-11）**：设置新增 `reminder_time`（24 小时制 `HH:MM`，默认 `09:00`，存在 `settings` 键值表，不加迁移）。改提醒时间或时区时在同一事务里重算，还没发出的任务的计划时间跟着改（以前改时区也不会改已排好的任务，一并修正）；已发送、失败的不动。客户端在「设置 → 提醒 → 发送时间」选择，每半小时一档。

- **现状**：只有日期的提醒固定在当地 09:00 触发；设置页「偏好」只有时区、展示币种、余额过期天数和外观（`app/src/pages/settings/sections.tsx`）。
- **建议**：设置里新增提醒时间（如 `reminder_time`，默认 `09:00`），提醒任务按它计算触发时刻；修改后重算未发送的任务。
- **影响面**：core 设置和提醒计算；`settings` 表新增一项（键值表则不需要迁移）；REST 设置接口；客户端设置「提醒」分区；docs/api.md。

## SV10 花费按月份 × 分类 / 服务拆分 `[done]`

- **完成**：2026-12-09 在[体验升级计划](../2026-12-09-ux-upgrade/00-overview.md)中实现并通过自动测试（提交 `0112663`）。

- **现状**：花费页的近 6 个月柱状图只能按币种画总额（`app/src/pages/spending/trend-chart.tsx`），点某个月看不到拆分。
- **建议**：`GET /api/spending` 增加按月份和分类、按服务汇总的分组（每个币种分开，不相加）。
- **影响面**：core 花费汇总；REST `/api/spending`；MCP `get_spending_summary`；客户端花费页；docs/api.md、docs/mcp.md。

## SV11 新建表单的下次扣费日预览 `[done]`

- **完成**：2026-12-09 在[体验升级计划](../2026-12-09-ux-upgrade/00-overview.md)中实现并通过自动测试（提交 `0112663`）。

- **现状**：`cycle_preview` 只在订阅详情里有（已保存的订阅）；新建表单（`app/src/pages/subscriptions/subscription-form.tsx`）不能按周期、对齐方式、起始日预览扣费日，客户端也不自己推算。
- **建议**：新增只读端点（如 `POST /api/cycle-preview`，体为周期、月数、对齐方式、起始日），返回之后几次扣费日。
- **影响面**：core 周期推算导出；REST 新路由；客户端新建 / 编辑表单；docs/api.md。MCP 可不加。

## SV12 表达「手动续费计划」 `[done]`

- **结论（2026-12-11）**：用户要求系统性改动，不做最小改法。`auto_renew` 整体改为 `renewal_mode`（`auto` / `manual` / `none` / `not_applicable` / `unknown`），迁移 `0006_renewal_mode.sql`（`on` → `auto`、`off` → `none`）。手动续费按周期展开全部期数，作为计划支出 `planned` 与预计扣费分开返回（费用摘要、统一总览、24 个月统计、日历）；不自动记账；新提醒事件 `manual_renewal`。规则见 [产品范围「续费方式与手动续费」](../../docs/product-scope.md#范围调整2026-12-11续费方式与手动续费)。和建议的差别：预测展开全部期数而不只下一期，否则「今年还要花多少」仍会少算。

- **现状**：`auto_renew` 只有开 / 关 / 未知，「每期手动付款、打算继续」和「已关闭续费、不再续」都只能记成关。RULE-007 允许把手动续费单独展示为计划支出。
- **建议**：增加续费方式字段（如 `renewal_mode`：`auto` / `manual` / `none` / `unknown`）或等价枚举，手动续费的下一期进入预测并标注为计划。
- **影响面**：表结构（新增迁移）；core 枚举、视图、预测；REST / MCP 输入 schema 和输出；客户端表单、徽标、近期页；docs/api.md、docs/mcp.md。改动最大，单独评估。

## SV13 预测按已付款覆盖期去重 `[done]`

- **完成**：2026-12-09 在[体验升级计划](../2026-12-09-ux-upgrade/00-overview.md)中实现并通过自动测试（提交 `0112663`）。

- **现状**：提前确认付款后，如果 `next_charge_at` 还没推进，这一期仍会计入未来预测，可能重复。
- **建议**：已有付款的覆盖期包含某次扣费日时，这次扣费不再计入预测。
- **影响面**：只改 core 预测逻辑和测试；REST / MCP 形状不变；docs/api.md 的预测口径补一句。

## SV14 提醒确认可撤销 `[done]`

- **结论（2026-12-11）**：新增 `POST /api/reminder-jobs/:id/unacknowledge`（`core.UnacknowledgeReminderJob`）。近期页「已处理」、订阅详情的「已处理」提示里可以撤销；「已付款」「这期没扣」撤销时一并恢复提醒；订阅详情的提醒任务对已处理的给「取消已处理」。和建议的差别：与「已处理」一样不写操作历史（提醒任务不是记录类型）；MCP 没有处理提醒的工具，不加。

- **现状**：`POST /api/reminder-jobs/:id/acknowledge` 没有反向操作。`app/src/lib/charge.ts` 的「已付款」「这期没扣」撤销时只删付款、改回下次扣费日，已经确认的提醒恢复不了；近期页单独点「已处理」（`pages/upcoming/reminder-list.tsx`）也不给撤销。
- **建议**：新增 `POST /api/reminder-jobs/:id/unacknowledge`（清空 `acknowledged_at`，写操作历史）；SV2 落地后，确认付款端点的撤销一并恢复提醒。MCP 视需要加参数或工具。
- **影响面**：core 提醒；REST 新路由；客户端近期页、`lib/charge.ts` 的撤销；docs/api.md。不改表结构。

## SV15 备份历史存服务端 `[done]`

- **结论（2026-12-11）**：新表 `backups`（迁移 `0007_backups.sql`），手动备份（`POST /api/backup`）和定时备份不论成败都记一条：时间、`manual` / `auto`、文件、大小、失败原因；定时清理删掉的文件记 `removed_at`。新增 `GET /api/backups`（`{ items, last_success }`），服务端只保留最近 200 条。实现在 `internal/core/backups.go`，备份本身仍在 server 层。客户端「设置 → 数据」改读服务端：上次备份 / 失败原因和最近 10 条记录，删除本机 localStorage 的记录并清掉旧键。和建议的差别：不加 MCP 工具（备份是运维操作，按原建议只做 REST）。

- **进展（2026-12-10）**：可选部分「保留份数和定时备份」已做：`TESSERA_BACKUP_INTERVAL_HOURS`（默认 0 即关闭）、`TESSERA_BACKUP_KEEP`（默认 14），实现在 `internal/server/backup_auto.go`，见 [docs/operations.md](../../docs/operations.md#备份与恢复)。备份历史记录与 `GET /api/backups` 仍未做。

- **现状**：服务端不记录备份历史，设置页「上次备份 / 上次失败」只存在这台设备的 localStorage（`app/src/pages/settings/README.md`、`settings-data.ts`），换设备或清缓存就看不到；备份文件只能进服务器的 `backups/` 目录查看。
- **建议**：`POST /api/backup` 的结果（时间、文件名、大小、成功或失败原因）由服务端记录，新增 `GET /api/backups` 列出最近若干次；可选：保留份数和定时备份。
- **影响面**：server 备份；新表或设置项（新增迁移）；REST 新路由；客户端设置「数据」分区改读服务端；docs/api.md、docs/operations.md 的备份一节。

## SV16 使用次数由服务端返回 `[done]`

- **结论（2026-12-11）**：`GET /api/records/:type?with_counts=true` 和 MCP `list_records` 的 `with_counts`，分类、标签返回 `usage_counts.services`，服务返回 `accounts`、`subscriptions`，账号返回 `subscriptions`；含已归档的引用（与客户端原来的口径相同）；其他类型返回校验错误。实现在 `internal/core/usage_counts.go`。客户端资料页改用它，删除 `countBy`、`tagUsage`、`useSubscriptionRecords`，分类 / 服务 / 账号页签不再为了计数取服务、账号和订阅全量。

- **现状**：资料页的「每个标签被几个服务用到」「每个服务 / 账号有几个订阅」在客户端按外键计数（`app/src/pages/library/library-data.ts` 的 `tagUsage`、`countBy`），要先把服务和订阅列表全部取回；数据多了以后会变慢，也和分页冲突。
- **建议**：通用列表 `GET /api/records/:type`（categories、tags、services、accounts）可选返回使用次数（如 `with_counts=true` 时附 `usage_count`），或新增一个汇总端点。
- **影响面**：core 通用列表；REST 查询参数；MCP `list_records` 可同步；客户端资料页各页签；docs/api.md。不改表结构。

## SV17 MCP 客户端配置片段 `[done]`

- **结论（2026-12-11）**：新建令牌的对话框在令牌下面给出「Claude Code / Codex」两个页签的接入配置，地址和令牌已填好，可一键复制（`app/src/pages/settings/mcp-snippets.ts`）。Claude Code 是一条 `claude mcp add --transport http --scope user …` 命令；Codex 是 `config.toml` 一段（令牌走环境变量 `TESSERA_MCP_TOKEN`，不写进文件）加 Windows / macOS·Linux 两种设环境变量的写法。服务端新增可选环境变量 `TESSERA_PUBLIC_URL`，经 `GET /api/settings` 只读返回 `public_url`（不进数据库和导出），设置了时配置片段和「MCP 地址」都用它。写法核对于 2026-12-11 的官方文档。和建议的差别：`public_url` 放在设置接口里，没有放进 `GET /api/meta`（meta 是对象说明，不是服务端配置）。

- **现状**：设置「MCP 令牌」分区只给可复制的 MCP 地址（`app/src/pages/settings/sections.tsx`），创建令牌后的明文只显示一次（`token-dialog.tsx`）；用户要自己按 [docs/mcp.md](../../docs/mcp.md) 拼 Claude Code / Codex 的配置。
- **建议**：创建令牌的对话框直接给出可复制的配置片段（Claude Code 的 `claude mcp add --transport http ...` 命令、Codex 的配置写法），地址取服务端的对外地址。服务端对外地址可能和客户端填的不同（反向代理），可以在 `GET /api/meta` 或设置里提供 `public_url`；不需要时只改客户端。
- **影响面**：客户端令牌对话框；可选的 REST 字段或设置项；docs/mcp.md 的接入示例保持一致。不改 MCP 工具。

## SV18 多渠道通知 `[done]`

- **结论（2026-12-11）**：已实现，首批 Telegram、企业微信群机器人、飞书应用机器人、通用 Webhook，ntfy 已删除。深链和编辑原消息暂缓。执行见 [2026-12-11-notification-channels](../2026-12-11-notification-channels/00-overview.md)。

- **现状**：外部通知只有 ntfy，地址和令牌写在环境变量 `NTFY_URL`、`NTFY_TOKEN` 里（`internal/server/scheduler.go`）；提醒规则和提醒任务的 `channel` 只有 `in_app` / `ntfy` 两个值；客户端看不到也改不了通知配置，只能从 `GET /api/settings` 的 `ntfy_configured` 知道有没有配。
- **建议**：按 [产品范围「多渠道通知」](../../docs/product-scope.md) 实现：
  1. 新表 `notification_channels`（ID、名称、类型、启用、配置 JSON、订阅的事件、最近一次结果），新增迁移；密钥字段只写不读。
  2. core：渠道的增删改、事件订阅、按渠道生成提醒任务（去重键用渠道 ID）；站内提醒照旧。ntfy 删除：渠道为 `ntfy` 的规则改为站内，未发送的 `ntfy` 任务取消，历史保留；删除 ntfy 推送代码和 `NTFY_URL` / `NTFY_TOKEN`。
  3. server：发送层改成「统一消息结构 → 各渠道适配器」，每种渠道一个适配器（格式、签名、能否更新原消息）；新增「发送测试消息」。
  4. REST：`/api/notification-channels` 增删改查和 `POST .../:id/test`；`GET /api/reminder-jobs` 的 `channel` 筛选改为渠道 ID；`ntfy_configured` 删除，改为渠道摘要（启用了几个渠道、最近一次失败）。
  5. MCP：`list_reminders` 的渠道筛选同步；渠道配置不开放给 MCP（含密钥）。
  6. 客户端：「设置 → 通知渠道」页，按类型显示要填的字段、测试按钮、状态点；深链打开订阅详情（MyGo `App.OnOpenURL`）。
- **影响面**：表结构；core 提醒；server 调度与发送；REST、MCP 合同；客户端设置页与深链；docs/api.md、docs/mcp.md、docs/operations.md（环境变量与排障）、docs/architecture/overview.md 的提醒一节。改动大，产品范围里的 4 项已于 2026-12-11 确定（首批 Telegram、企业微信群机器人、飞书应用机器人、通用 Webhook；密钥存数据库；删除 ntfy；不做每日摘要），按此拆阶段。
