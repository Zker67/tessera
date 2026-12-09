# pages/

页面，每个页面（或一组相关页面）一个目录。路由在 [../router.tsx](../router.tsx)。

| 路径                                        | 路由                                   | 状态                                                                  |
| ------------------------------------------- | -------------------------------------- | --------------------------------------------------------------------- |
| [`setup/`](setup/README.md)                 | `/setup`                               | 首次使用：服务地址 → 访问密码                                         |
| [`upcoming/`](upcoming/README.md)           | `/upcoming`                            | 近期：本月实付、待处理提醒、需核对与待更新余额入口、30 天事件         |
| [`calendar/`](calendar/README.md)           | `/calendar`                            | 账单日历：月历图标网格、选中日明细（就地已付款 / 这期没扣）、本月待付 |
| [`subscriptions/`](subscriptions/README.md) | `/subscriptions`、`/subscriptions/$id` | 列表（搜索、筛选、排序）、详情四个分段、新建与编辑                    |
| [`spending/`](spending/README.md)           | `/spending`                            | 花费：支出总览，24 个月柱状图联动分类环形图、排行、原始币种，月均拼图 |
| [`library/`](library/README.md)             | `/library`                             | 资料：服务、账号、分类与标签、汇率                                    |
| [`settings/`](settings/README.md)           | `/settings`（桌面）、`/me`（手机）     | 提醒规则、MCP 令牌、连接与设备、偏好、导出与备份、退出登录            |
| [`search/`](search/README.md)               | `/search`                              | 手机全屏搜索（桌面是 Ctrl+K 浮层）                                    |
| [`gallery/`](gallery/README.md)             | `/gallery`                             | 组件陈列，只在开发时有                                                |
| `not-found-page.tsx`                        | 其他路径                               | 404 页                                                                |

写新页面时：

- 手机和桌面各写一个布局组件（`useDesktopLayout()` 选择），数据钩子共用；桌面整窗不滚动、各栏自己滚动，手机整页滚动。
- 筛选、选中项、分段等状态放进路由的 search 参数（`validateSearch`），返回时原样恢复；弹层用 `useOverlay`。
- 只用 `components/ui` 和 `components/ticket` 的组件，文案简短，说明放 tooltip。
