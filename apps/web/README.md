# @tessera/web

Tessera 的 Web 界面。响应式布局：电脑上是左侧导航栏，手机上是底部导航栏。所有页面都直接调用 `apps/server` 的 REST 接口，不使用模拟数据。

## 技术

- React 19 + TypeScript 7 + Tailwind CSS 4
- 组件：优先用 [Animate UI](https://animate-ui.com/)（Base UI 版本，`@animate-ui/react` + `motion`），缺的部分用 shadcn/ui（`base-nova` 风格）补齐；图标用 Lucide
- 路由：TanStack Router，路由在代码里定义（`src/router.tsx`），每个页面单独打包、按需加载
- 数据：TanStack Query。不使用 Zustand；筛选条件存在 URL 查询参数里
- 提示消息：sonner

## 页面

| 路径                      | 页面                                                                                                                                        |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `/login`                  | 输入访问密码登录                                                                                                                            |
| `/`                       | 概览：30 天内的事件和剩余天数、需要核对的订阅、待更新的余额、未处理的站内提醒，以及三块费用摘要（实际支出 / 月均等效 / 预计扣费）           |
| `/subscriptions`          | 订阅列表：搜索和筛选，条件保存在 URL 里；电脑上是表格，手机上是卡片；点"加载更多"翻页，并显示总数                                           |
| `/subscriptions/new`      | 新建订阅：只有服务必填，可以在表单里直接新建服务和账号；`?service_id=`、`?parent=` 用来预填                                                 |
| `/subscriptions/$id`      | 订阅详情：概览、权益与余额（含额度批次）、付款、入口与用途、子订阅、提醒、变更历史；快捷操作包括记录余额、续费状态、编辑、归档 / 恢复、删除 |
| `/subscriptions/$id/edit` | 编辑订阅：保存时带上 `version`；如果遇到版本冲突，会提示重新加载                                                                            |
| `/services`               | 服务列表，以及分类、标签管理                                                                                                                |
| `/services/$id`           | 服务详情：服务字段、账号、用途场景、入口和该服务下的订阅                                                                                    |
| `/reminders`              | 全局 / 订阅提醒规则（新建、启用、停用、删除）；提醒任务按状态查看，失败的可以重试                                                           |
| `/settings`               | 时区、展示币种、余额过期天数；汇率；MCP 令牌（创建后只显示一次明文，可复制；可吊销）；MCP 连接说明；导出、备份、ntfy 状态、退出登录         |

## 目录

| 路径                               | 内容                                                                                                |
| ---------------------------------- | --------------------------------------------------------------------------------------------------- |
| `src/main.tsx`                     | 挂载 QueryClient、Router、Toaster；会话失效（401）时跳回登录页                                      |
| `src/router.tsx`                   | 全部路由、登录守卫、URL 查询参数的校验                                                              |
| `src/pages/`                       | 各页面                                                                                              |
| `src/components/app-shell.tsx`     | 外框：桌面侧栏（Animate UI Highlight 指示当前页）、手机底部导航、标志                               |
| `src/components/record-form.tsx`   | 通用记录表单，由字段描述驱动：可折叠分组；编辑时只提交改动的字段；按字段显示错误；处理版本冲突      |
| `src/components/record-dialog.tsx` | 用弹窗新建 / 编辑记录、确认删除（显示阻止删除的依赖）                                               |
| `src/components/sections.tsx`      | 详情页复用的列表：入口、用途场景、提醒规则、变更历史                                                |
| `src/components/common.tsx`        | 状态徽标、日期 / 金额显示、空状态、错误状态、确认框等                                               |
| `src/components/money.tsx`         | 按币种分别列出的合计，以及换算说明（使用的汇率、日期、来源）                                        |
| `src/components/ui/`               | shadcn 组件源码；其中带动画的已由 Animate UI CLI 换成 `@animate-ui/react/primitives/base-ui/*`      |
| `src/lib/api.ts`                   | 有类型的 API 客户端和 `ApiError`（含 `code`、`issues`、`dependents`）；新建请求带 `Idempotency-Key` |
| `src/lib/types.ts`                 | 与后端返回结构对应的类型                                                                            |
| `src/lib/queries.ts`               | QueryClient、查询键、按游标取完整列表的 `listAll`、写操作后统一刷新                                 |
| `src/lib/fields.ts`                | 各类记录的表单字段描述                                                                              |
| `src/lib/labels.ts`                | 枚举值和字段名的中文标签；界面不直接显示英文枚举值                                                  |
| `src/lib/format.ts`                | 日期、金额、数字的显示规则：未知值显示为"未知"，不会显示成 0                                        |
| `src/lib/utils.ts`                 | 重新导出 `cn`，供 shadcn CLI（`components.json`）定位                                               |

## 显示约定

- 未知、0、不限量、长期有效分开显示。余额留空表示"看过但不知道具体数值"。
- 金额按原币分别显示，不同币种不会相加。换算结果会注明使用的汇率、日期和来源，缺少汇率时会说明。
- 没有时区的时间会标注"时区未知"。
- 续费状态只更新本系统里的记录，界面会明确提示"没有向服务商取消"。
- 状态徽标总是同时显示文字和颜色；所有操作都可以点击完成，不依赖鼠标悬停。

## 添加组件

```bash
# 仓库锁定 pnpm 12.15，CLI 内部会调用 pnpm，需要确保 PATH 上的 pnpm 是 12.x
pnpm dlx shadcn@latest add <name>              # 先用 shadcn 添加
pnpm dlx @animate-ui/cli@latest animate <name> # 再换成 Animate UI 的动画版本
```

## 运行

```bash
vp run dev     # 开发服务器；/api 与 /mcp 代理到 http://localhost:3000
vp run build   # tsc -b + 生产构建
```

`@/*` 指向 `src/*`。生产环境由 `apps/server` 托管 `dist/`（设置 `TESSERA_WEB_DIST`）。
