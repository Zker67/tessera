# 项目结构总览

> 当前项目的目录结构、职责边界和层级索引以本文件为准。

## 目录

```text
tessera/
├── README.md / AGENTS.md / CLAUDE.md   # 入口与协作
├── .agents/rules/                      # 项目级 AI 规则
├── .ui/                                # 界面设计合同（Flutter 客户端的设计依据）
├── apps/
│   ├── app/                            # Flutter 客户端（Android / Windows），不属于 pnpm 工作区
│   │   ├── lib/                        # theme / api / auth / shell / widgets / features
│   │   ├── test/                       # 单元、组件测试和连接真实服务端的集成测试
│   │   ├── assets/fonts/               # Barlow Condensed（OFL）
│   │   └── android/、windows/          # 平台工程（flutter create 生成）
│   ├── web/                            # @tessera/web：React 界面
│   └── server/                         # @tessera/server：Express 服务进程
│       ├── src/
│       │   ├── index.ts                # 入口：读配置、打开数据库、启动调度和 HTTP
│       │   ├── app.ts                  # Express 应用：登录、会话校验、/api、/mcp、托管前端
│       │   ├── routes.ts               # REST 路由（只做参数转换）
│       │   ├── mcp.ts                  # MCP 工具与 Bearer 鉴权
│       │   ├── scheduler.ts            # 提醒调度与 ntfy 发送
│       │   ├── config.ts、http.ts      # 环境变量、错误响应与工具函数
│       └── tests/                      # 真实 HTTP / MCP / ntfy 集成测试
├── packages/
│   └── core/                           # @tessera/core：业务核心（界面与 MCP 共用）
│       ├── src/db/                     # Drizzle 表结构、数据库连接与备份
│       ├── src/domain/                 # 领域服务（见架构概览“领域层模块”）
│       ├── drizzle/                    # 生成的迁移 SQL
│       └── tests/                      # 真实 SQLite 集成测试（按 AC 编号）
├── deploy/                             # Dockerfile、compose.yaml、.env.example
├── docs/
│   ├── requirements/                   # 原始需求包（只读）
│   ├── product-scope.md                # 首版范围与取舍
│   ├── architecture/                   # 架构、选型、结构、信息源
│   ├── operations.md                   # 运行、配置、测试、部署、备份
│   ├── api.md                          # REST 接口合同
│   └── mcp.md                          # MCP 接入说明与工具
├── plans/                              # 路线图与验收记录
├── references/                         # 外部文档与外部仓库参考
├── package.json                        # 根脚本（dev / ready）
├── pnpm-workspace.yaml                 # 工作区与依赖版本 catalog
├── vite.config.ts                      # 全仓库 fmt / lint 配置
├── .dockerignore
└── tsconfig.json
```

## 应用源码层

| 路径             | 包名                  | 职责                                                            | 说明                                                                                |
| ---------------- | --------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `apps/web/`      | `@tessera/web`        | Web 界面：展示、表单、筛选，通过 `/api` 调用服务端              | 见 [apps/web/README.md](../../apps/web/README.md)                                   |
| `apps/app/`      | `tessera_app`（Dart） | Android / Windows 原生客户端，用 App 令牌通过 `/api` 调用服务端 | 见 [apps/app/README.md](../../apps/app/README.md)；Flutter 工程，不在 pnpm 工作区内 |
| `apps/server/`   | `@tessera/server`     | REST 路由、`/mcp` 端点、提醒调度、托管前端产物                  | 见 [apps/server/README.md](../../apps/server/README.md)                             |
| `packages/core/` | `@tessera/core`       | Zod schema、Drizzle 表结构、领域服务                            | 见 [packages/core/README.md](../../packages/core/README.md)                         |

依赖方向：`web / app → (HTTP) → server → core`。`core` 不依赖 Express、MCP SDK 或 React。分层规则见 [架构概览](./overview.md#分层规则)。

## 文档与协作层

| 路径             | 职责                                |
| ---------------- | ----------------------------------- |
| `README.md`      | 项目总览、快速启动和文档分流        |
| `AGENTS.md`      | AI 助手协作入口、约束和项目不变量   |
| `.agents/rules/` | 项目级可自动加载规则                |
| `.ui/`           | 界面设计合同：token、组件、页面布局 |
| `docs/`          | 当前项目的长期事实                  |
| `plans/`         | 阶段计划、执行过程和验收状态        |
| `references/`    | 外部资料索引                        |

## 运行与产物

以下内容不入库（见 `.gitignore` 和 `apps/app/.gitignore`）：`node_modules/`、`dist/`、Flutter 的 `build/` 与 `.dart_tool/`、`.env*`（`.env.example` 除外）、日志、`data/`（SQLite 数据库与在线备份，本地开发默认在 `apps/server/data/`，容器内在 `/data`）。
