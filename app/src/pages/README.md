# pages/

页面，每个页面（或一组相关页面）一个目录。路由在 [../router.tsx](../router.tsx)。

| 路径                                        | 路由                                   | 状态                                        |
| ------------------------------------------- | -------------------------------------- | ------------------------------------------- |
| [`setup/`](setup/README.md)                 | `/setup`                               | 首次使用：服务地址 → 访问密码               |
| [`subscriptions/`](subscriptions/README.md) | `/subscriptions`、`/subscriptions/$id` | 列表用真实数据；详情只有票根头部，其余在 G5 |
| [`settings/`](settings/README.md)           | `/settings`（桌面）、`/me`（手机）     | 服务器与本机设备、外观、退出登录；其余在 G5 |
| [`gallery/`](gallery/README.md)             | `/gallery`                             | 组件陈列，只在开发时有                      |
| `placeholder-page.tsx`                      | `/upcoming`、`/spending`、`/library`   | 占位，G5 实现；另有 404 页                  |

写新页面时：

- 手机和桌面各写一个布局组件（`useDesktopLayout()` 选择），数据钩子共用；桌面整窗不滚动、各栏自己滚动，手机整页滚动。
- 筛选、选中项、分段等状态放进路由的 search 参数（`validateSearch`），返回时原样恢复；弹层用 `useOverlay`。
- 只用 `components/ui` 和 `components/ticket` 的组件，文案简短，说明放 tooltip。
