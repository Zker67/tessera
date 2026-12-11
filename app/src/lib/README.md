# lib/

数据层和工具函数，不含界面。

| 文件                                 | 作用                                                                                                                                                                                |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `api.ts`                             | 请求层：`request()` 经 Go 的 `API.request` 发请求，错误统一成 `ApiError`；`api` 是各接口的封装；`useReachable()` 是最近一次请求是否连上服务器                                       |
| `queries.ts`                         | TanStack Query 客户端、查询键、通用列表、`useMetaSchema`、写操作 `useWrite`（成功后刷新业务数据，失败弹提示；409 提示「数据已被修改」）                                             |
| `form.ts`                            | 表单纯逻辑：按 meta 的 JSON Schema 校验、只取改动的字段、409 后把别处的改动合进来（`rebase`）                                                                                       |
| `records.ts`                         | 归档 / 恢复（带撤销提示）                                                                                                                                                           |
| `charge.ts`                          | 扣费确认：扣费计划（金额用服务端的 `next_charge`、扣费日、下一个扣费日、覆盖期）、票面金额与说明（抵扣 / 免费取 `cost.ts`，自动记账）、已付款、这期没扣、关闭续费（都可撤销）       |
| `cost.ts`                            | 费用性质（服务端的 `cost`）的统一表达：`costLook` 给金额位的「抵扣」「免费」、删除线原价、抵扣胶囊和说明；「· 3 项抵扣」计数文字；本机的「显示抵扣和免费」偏好（`useShowNoCharge`） |
| `cycle.ts`                           | 计费周期「每 N 月 / 年」与 `billing_cycle` / `billing_cycle_months` 的换算                                                                                                          |
| `currencies.ts`                      | 常用币种和中文名                                                                                                                                                                    |
| `search.ts`                          | 本地模糊匹配（忽略大小写、全半角、空格）                                                                                                                                            |
| `search-params.ts`                   | 各页地址参数（筛选、排序、分段、选中项）的校验和类型                                                                                                                                |
| `system.ts`                          | 打开外链、复制、导出（Go 的 `System` 绑定；浏览器里有退路）                                                                                                                         |
| `connection.ts`                      | 连接与登录：`useConnection`、`useSetServer`、`useSignIn`、`useSignOut`，令牌失效时的 `markSignedOut`                                                                                |
| `theme.ts`                           | 外观：读写保存的外观（Go 设到窗口上），`useIsDark()` 跟随 `prefers-color-scheme`                                                                                                    |
| `subscriptions.ts`                   | 订阅列表数据：订阅页按页取（`useSubscriptionPages`，搜索、筛选、状态、排序都在服务端，状态数量用 `status_counts`），其他页面要全部订阅时用 `useSubscriptionList`；票面余额          |
| `overlay.ts`                         | `useOverlay(name)`：弹层开关放在地址的 `?overlay=` 里，Android 返回键先关弹层                                                                                                       |
| `updates.ts`                         | 自动更新：跟随 Go 的 `updateChanged` 事件，发现新版本时提示「去更新」，设置里的检查、安装和状态文字（Go 侧见 `app/updates.go`）                                                     |
| `toast.ts`                           | 提示：`notify.success / error / info / undo / action`（撤销停留 8 秒；悬停、键盘焦点、窗口在后台时暂停计时）                                                                        |
| `platform.ts`                        | 运行环境：是否在 MyGo 里、是否 Android、是否有窗口顶栏、`useDesktopLayout()`（宽度 ≥ 720）                                                                                          |
| `format.ts`                          | 日期、天数、金额的格式化（金额只做字符串处理，不做浮点运算）                                                                                                                        |
| `labels.ts`、`fields.ts`、`types.ts` | 枚举中文名、各类记录的表单字段（控件、首屏 / 更多、快捷值）和接口类型                                                                                                               |
| `category.ts`                        | 分类名对应的配色键（`data-cat`）                                                                                                                                                    |
| `motion.ts`                          | 动效 token：fast 120ms、base 200ms、slow 320ms                                                                                                                                      |
| `ticket-flight.ts`                   | 手机上点票根打开详情时票根飞到头部：`useTicketFlight()` 给票根起视图过渡名，详情头部用同名；不支持或减少动态效果时直接切换                                                          |
| `channels.ts`                        | 通知渠道：类型、各类型的配置项（对应服务端 `channelSpecs`）、请求头文本解析、`useChannels()`、`useChannelLabel()`（提醒任务的渠道显示成站内 / 渠道名 / 已删除的渠道）（有单元测试） |
| `hooks.ts`                           | `useDebounced`、`useHotkey`                                                                                                                                                         |
