# AGENTS.md — Tessera

本文件是 AI 助手的项目入口。每次新会话先读本文件，再读 `README.md` 和相关计划。

## 项目定位

Tessera 是个人使用的订阅与权益台账。Web 界面和 MCP 两个入口共用一个业务核心和一个 SQLite 数据库。只有一个使用者，没有用户体系。

## 启动流程

1. 读 `README.md`：当前状态和文档结构。
2. 读 `docs/product-scope.md`：首版做什么、不做什么。这里的决定优先于需求包的"建议"。
3. 读 `docs/architecture/overview.md`：分层规则、数据模型和 MCP 工具基线。
4. 读 `plans/README.md`：当前在哪个阶段。
5. 涉及具体业务规则时，按编号查 `docs/requirements/`（如 RULE-007、AC-012）。需求包的开发约束见 `docs/requirements/AGENTS.md`。
6. 信息放在哪个文件，以 `docs/architecture/source-of-truth.md` 为准。

## 不变量

- `docs/requirements/` 是原始需求，只读。需求调整记在 `docs/product-scope.md`，不改原文。
- REST 路由和 MCP 工具只调用 `@tessera/core` 的领域服务，不在入口层写业务规则，也不直接访问数据库。`core` 不依赖 Express、MCP SDK 或 React。
- 未知、0、不限量、长期有效分别表达；不编造余额、费用、日期或付款。
- 在本系统标记"已关闭续费"只是记录变更，任何响应都不能声称已经向供应商取消。
- 金额存十进制字符串 + 币种，用 BigInt 定点运算；不同币种不直接相加，空币种不默认成 USD 或 CNY。
- 数据库结构变更只通过 `drizzle-kit generate` 生成迁移（`packages/core/drizzle/`），不手改迁移文件。
- 示例和测试只用虚构数据。

## 验证方式

- 改代码后运行 `vp check` 和 `vp run -r test`；涉及前端时再跑 `vp run -r build`。
- 集成测试连接真实的 SQLite 文件和真实的 HTTP 服务，不 mock。
- 界面外观（布局、配色、动画）不用无头浏览器截图自验，改完说明改了什么、怎么验证，由用户在真实浏览器里确认。
- 仓库锁定 pnpm 12.15，不要用其他主版本的全局 pnpm 安装依赖，见 `docs/operations.md`。

## 目录职责

| 目录/文件            | 用途                       | 默认权限                           |
| -------------------- | -------------------------- | ---------------------------------- |
| `apps/`、`packages/` | 源码                       | 读写                               |
| `docs/requirements/` | 原始需求包                 | 只读                               |
| `docs/` 其余部分     | 当前项目长期事实           | 读写                               |
| `plans/`             | 路线图、阶段计划、验收记录 | 读写，变更时同步 `plans/README.md` |
| `references/`        | 外部资料索引               | 读写                               |
| `.agents/rules/`     | 项目级 AI 规则             | 只读，除非任务要求维护规则         |

## 授权边界

- commit、push、创建远程仓库、部署都需要用户对本仓库单独明确授权。
- 新增依赖前，先按官方文档核对稳定版本，并说明原因；依赖版本写进 `pnpm-workspace.yaml` 的 catalog。
