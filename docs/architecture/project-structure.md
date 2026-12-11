# 项目结构总览

> 当前项目的目录结构、职责边界和层级索引以本文件为准。

## 目录

```text
tessera/
├── README.md / AGENTS.md / CLAUDE.md   # 入口与协作
├── CHANGELOG.md                        # 每个版本的改动，也是 Windows 自动更新的更新说明
├── LICENSE / THIRD_PARTY_NOTICES.md    # MIT（Subnook 预设与图标除外）与第三方声明
├── scripts/                            # 维护脚本：release.sh（带签名打包并建草稿 Release）
├── .agents/rules/                      # 项目级 AI 规则
├── .ui/                                # 界面设计合同：token、组件、布局、原型（prototypes/）、数字字体（fonts/）
├── go.mod / go.sum                     # 服务端 Go module：github.com/Zker67/tessera
├── cmd/
│   └── tessera-server/                 # 服务端入口：serve、seed-demo、healthcheck
├── internal/                           # 服务端内部包
│   ├── core/                           # 业务核心（领域函数、表结构、校验、视图）；testdata/ 是行为基准
│   ├── store/                          # SQLite 连接、嵌入的迁移（migrations/）、在线备份
│   ├── server/                         # REST、/mcp、提醒调度与通知渠道发送、环境变量
│   ├── demo/                           # 演示数据
│   └── jscompat/                       # 与首版保持一致所需的 JavaScript 语义（有序 JSON、字符串、数字）
├── app/                                # MyGo 客户端：独立的 Go module github.com/Zker67/tessera/app
│   ├── main.go、services.go、system.go # 窗口、绑定给页面的服务（连接、请求转发、外观、系统）
│   ├── updates.go                      # Windows 自动更新（GitHub Releases，签名校验）
│   ├── internal/                       # HTTP 客户端、测试用服务端
│   ├── src/                            # React 页面、组件、数据层
│   ├── brand/                          # 图标 SVG 源文件和栅格化程序
│   ├── resources/                      # 随应用分发的资源（icon.png）
│   ├── installer.nsh                   # Windows 安装程序的简体中文界面
│   └── mygo.config.ts、vite.config.ts  # MyGo 与 Vite+ 配置
├── deploy/                             # Dockerfile、compose.yaml、.env.example
├── docs/
│   ├── requirements/                   # 原始需求包（只读）
│   ├── product-scope.md                # 首版范围与取舍
│   ├── architecture/                   # 架构、选型、结构、信息源
│   ├── operations.md                   # 运行、配置、测试、打包、部署、备份
│   ├── api.md                          # REST 接口合同
│   └── mcp.md                          # MCP 接入说明与工具
├── plans/                              # 路线图与验收记录
├── references/                         # 外部文档与外部仓库参考
├── package.json                        # 根脚本（dev / ready），锁定 pnpm 12.15
├── pnpm-workspace.yaml                 # 工作区（只有 app）与依赖版本 catalog
├── vite.config.ts                      # 全仓库 fmt / lint 配置
├── .gitattributes                      # 文本文件一律 LF
├── .dockerignore
└── tsconfig.json
```

## 源码层

| 路径                 | 职责                                                            | 说明                                                                  |
| -------------------- | --------------------------------------------------------------- | --------------------------------------------------------------------- |
| `cmd/tessera-server` | 服务端可执行程序：读配置、打开数据库、启动调度和 HTTP           | 见 [cmd/tessera-server/README.md](../../cmd/tessera-server/README.md) |
| `internal/`          | 服务端：业务核心、存储与迁移、REST / MCP 入口、演示数据         | 见 [internal/README.md](../../internal/README.md)                     |
| `app/`               | MyGo 客户端（Windows + Android）：Go 层只做连接、令牌、请求转发 | 见 [app/README.md](../../app/README.md)                               |
| `deploy/`            | 单镜像部署文件                                                  | 见 [deploy/README.md](../../deploy/README.md)                         |

依赖方向：`app → (HTTP) → internal/server → internal/core → internal/store`。客户端只通过 REST 调用服务端，不引用服务端的 Go 包（两个独立的 Go module）。`internal/core` 不依赖 `net/http` 和 MCP SDK。分层规则见 [架构概览](./overview.md#分层规则)。

首版的 Node 实现（服务端、业务核心、Web 界面）在 G6 删除，最后一个包含它的提交是 `bf6b048`。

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

以下内容不入库（见 `.gitignore` 和 `app/.gitignore`）：`node_modules/`、`dist/`、`app/build/`（安装包、APK）、`app/.mygo/`、`.env*`（`.env.example` 除外）、日志、`data/`（SQLite 数据库与在线备份：本机默认在启动目录下的 `data/`，容器内在 `/data`）。

仓库外的文件：本机真实库（`C:\Users\Windows\.tessera\data\`）、Node 版留下的数据目录（`C:\Users\Windows\.tessera\data-from-node\`，没有业务数据）、Android 签名密钥库与密码（`C:\Users\Windows\.tessera\android\`），见 [运行与部署说明](../operations.md)。
