# lib/

数据层和工具函数，不含界面。

| 文件                                 | 作用                                                                                                                                          |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `api.ts`                             | 请求层：`request()` 经 Go 的 `API.request` 发请求，错误统一成 `ApiError`；`api` 是各接口的封装；`useReachable()` 是最近一次请求是否连上服务器 |
| `queries.ts`                         | TanStack Query 客户端、查询键、通用列表、写操作 `useWrite`（成功后刷新业务数据，失败弹提示）                                                  |
| `connection.ts`                      | 连接与登录：`useConnection`、`useSetServer`、`useSignIn`、`useSignOut`，令牌失效时的 `markSignedOut`                                          |
| `theme.ts`                           | 外观：读写保存的外观（Go 设到窗口上），`useIsDark()` 跟随 `prefers-color-scheme`                                                              |
| `subscriptions.ts`                   | 订阅列表数据（按搜索词取全量、本地按状态筛选）、搜索面板数据、票面余额                                                                        |
| `overlay.ts`                         | `useOverlay(name)`：弹层开关放在地址的 `?overlay=` 里，Android 返回键先关弹层                                                                 |
| `toast.ts`                           | 提示：`notify.success / error / info / undo`（带「撤销」，停留 8 秒）                                                                         |
| `platform.ts`                        | 运行环境：是否在 MyGo 里、是否 Android、是否有窗口顶栏、`useDesktopLayout()`（宽度 ≥ 720）                                                    |
| `format.ts`                          | 日期、天数、金额的格式化（金额只做字符串处理，不做浮点运算）                                                                                  |
| `labels.ts`、`fields.ts`、`types.ts` | 从 apps/web 移植的枚举中文名、字段定义和接口类型                                                                                              |
| `category.ts`                        | 分类名对应的配色键（`data-cat`）                                                                                                              |
| `motion.ts`                          | 动效 token：fast 120ms、base 200ms、slow 320ms                                                                                                |
| `hooks.ts`                           | `useDebounced`、`useHotkey`                                                                                                                   |
