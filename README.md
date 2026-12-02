# Tessera

> **AI 助手**：请先阅读 [AGENTS.md](./AGENTS.md)，再开始任何操作。

个人使用的订阅与权益台账：记录自己拥有的订阅服务、套餐来源、有效期、续费状态、费用、积分或额度、滚存规则、用途场景，以及功能、管理和取消续费入口。可以在电脑和手机的浏览器里维护；外部 Agent 通过 MCP 读写同一份数据。

名字取自古罗马的 _tessera_：一种小骨牌或陶片，用作领取权益的凭证。

## 当前状态

| 阶段               | 状态                                                                                                                |
| ------------------ | ------------------------------------------------------------------------------------------------------------------- |
| 需求包             | 已就绪，见 [docs/requirements/](docs/requirements/README.md)                                                        |
| 产品范围与技术选型 | 已确认，见 [产品范围](docs/product-scope.md)、[技术选型](docs/architecture/tech-stack.md)                           |
| M0–M4              | 已完成：业务核心、REST、MCP、提醒与 ntfy、Web 界面、Docker 部署文件；75 个集成测试通过                              |
| M5 验收            | 记录见 [验收记录](plans/archive/2026-10-23-tessera-v1/90-acceptance.md)；界面外观和手机布局待浏览器确认             |
| 部署               | 暂不部署；以后自行部署到云服务器                                                                                    |
| Go + MyGo 重写     | 已规划：服务端改 Go、客户端改 MyGo（Windows + Android），见 [计划](plans/2026-12-02-go-mygo-rewrite/00-overview.md) |

## 核心需求

- [x] 订阅台账：名称、分类、到期、用途、入口；同一服务的多个账号分开管理
- [x] 费用：月费用、真实费用、币种；实付、月均折算、预计续费分开统计
- [x] 权益：积分和其他额度、余额观测时间、滚存规则、已知批次
- [x] 状态：使用状态和自动续费分开；未知值不当成 0
- [x] 服务端提醒：扣费、到期、激活截止、额度失效
- [x] 通用 MCP：查询、搜索、新增、修改、删除或归档，与界面遵守同一套规则
- [x] 可部署，电脑和手机都能用

完整的取舍见 [产品范围](docs/product-scope.md)。

## 技术选型

| 层级     | 技术                                                                                   |
| -------- | -------------------------------------------------------------------------------------- |
| 前端     | React 19 + TypeScript 7 + Tailwind CSS 4 + shadcn/ui（base-nova）+ Animate UI + Lucide |
| 后端     | Node.js 26 + Express 5，单进程同时负责 REST、`/mcp` 和提醒调度                         |
| 业务核心 | `@tessera/core`：Zod + Drizzle + 领域服务（界面与 MCP 共用）                           |
| 数据存储 | SQLite（better-sqlite3）                                                               |
| MCP      | 官方 TypeScript SDK v2，Streamable HTTP，Bearer 令牌                                   |
| 工具链   | Vite+（`vp`）+ pnpm 12 workspace；Vitest 集成测试                                      |

理由和限制见 [技术选型](docs/architecture/tech-stack.md)。

## 使用方法

```bash
pnpm dlx pnpm@12.15.0 install   # 首次安装（仓库锁定 pnpm 12.15）
vp run dev                      # 启动前端和服务端
vp check                        # 格式化 + lint + 类型检查
vp run -r test                  # 测试
vp run -r build                 # 构建
```

没有全局 `vp` 时，用 `./node_modules/.bin/vp`。更多说明见 [运行与部署说明](docs/operations.md)。

## 文档结构

```text
tessera/
├── AGENTS.md                     # AI 协作入口
├── app/                          # MyGo 客户端（Windows + Android）
├── internal/                     # Go 服务端：业务核心、存储（重写中）
├── apps/web/                     # Web 界面
├── apps/server/                  # 服务进程
├── packages/core/                # 业务核心
├── deploy/                       # Dockerfile、compose.yaml
├── docs/
│   ├── requirements/             # 原始需求包（只读）
│   ├── product-scope.md          # 首版范围与取舍
│   ├── architecture/             # 架构概览、技术选型、项目结构、信息源
│   ├── operations.md             # 运行与部署
│   ├── api.md                    # REST 接口合同
│   └── mcp.md                    # MCP 接入说明
├── plans/                        # 路线图与阶段计划
├── references/                   # 外部资料索引
└── .agents/rules/                # 项目级 AI 规则
```

文档总入口：[docs/README.md](docs/README.md)。
