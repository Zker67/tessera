# AGENTS.md — Tessera

本文件是 AI 助手的项目入口。每次新会话先读本文件，再读 `README.md` 和相关计划。

## 项目定位

Tessera 是个人使用的订阅与权益台账。两个入口：MyGo 客户端（Windows 桌面 + Android）通过 REST 访问，外部 Agent 通过 MCP 访问；两者共用一个 Go 服务端（业务核心 + 一个 SQLite 数据库）。只有一个使用者，没有用户体系，不提供浏览器访问。

## 启动流程

1. 读 `README.md`：当前状态和文档结构。
2. 读 `docs/product-scope.md`：首版做什么、不做什么。这里的决定优先于需求包的"建议"。
3. 读 `docs/architecture/overview.md`：分层规则、数据模型和 MCP 工具基线。
4. 读 `plans/README.md`：当前在哪个阶段。
5. 涉及具体业务规则时，按编号查 `docs/requirements/`（如 RULE-007、AC-012）。需求包的开发约束见 `docs/requirements/AGENTS.md`。
6. 信息放在哪个文件，以 `docs/architecture/source-of-truth.md` 为准。
7. 改界面前读 `.ui/`（设计合同）和 `app/README.md`。

## 不变量

- `docs/requirements/` 是原始需求，只读。需求调整记在 `docs/product-scope.md`，不改原文。
- REST 路由和 MCP 工具（`internal/server`）只调用 `internal/core` 的领域函数，不在入口层写业务规则，也不直接写 SQL。`internal/core` 不依赖 `net/http` 和 MCP SDK。客户端（`app/`）只通过 REST 访问服务端，不引用服务端的 Go 包。
- 未知、0、不限量、长期有效分别表达；不编造余额、费用或日期。付款只有一个例外：按周期自动记账（`internal/core/autopay.go`，2026-12-09 起），生成的付款标记为 `confirmation = auto`，用户可以改、可以删，改过的不再被系统改动，删掉的那一期不再补回。规则见 `docs/product-scope.md`「范围调整（2026-12-09）」。
- 在本系统标记"已关闭续费"只是记录变更，任何响应都不能声称已经向供应商取消。
- 金额存十进制字符串 + 币种，用 `math/big` 定点运算；不同币种不直接相加，空币种不默认成 USD 或 CNY。
- 数据库结构变更只通过往 `internal/store/migrations` 追加 SQL 迁移，并同步 `meta/_journal.json`；已发布的迁移不改，`__drizzle_migrations` 的写法保持不变（做法见 `internal/store/migrations/README.md`）。
- 示例和测试只用虚构数据。密钥库、密码、真实数据库不进仓库。

## 验证方式

- 服务端（仓库根）：`go vet ./...`、`go test ./...`，`gofmt -l .` 没有输出（包括 `app/`）。
- 客户端（`app/` 下）：`go vet ./...`、`go test ./...`（会启动真实的 Go 服务端）。
- 前端与文档（仓库根）：`vp check`、`vp run -r test`、`vp run -r build`。
- 集成测试连接真实的 SQLite 文件和真实的 HTTP 服务，不 mock。
- 界面外观（布局、配色、动画、图标）不用无头浏览器截图自验，改完说明改了什么、怎么验证，由用户在真实窗口和手机上确认。
- 仓库锁定 pnpm 12.15，不要用其他主版本的全局 pnpm 安装依赖，见 `docs/operations.md`。

## 目录职责

| 目录/文件            | 用途                                                     | 默认权限                           |
| -------------------- | -------------------------------------------------------- | ---------------------------------- |
| `cmd/`               | 服务端可执行程序（`tessera-server`）                     | 读写                               |
| `internal/`          | 服务端：业务核心、存储与迁移、HTTP / MCP 入口、演示数据  | 读写                               |
| `app/`               | MyGo 客户端（独立的 `app/go.mod` + React 页面）          | 读写                               |
| `deploy/`            | Dockerfile、`compose.yaml`、环境变量模板                 | 读写                               |
| `.ui/`               | 界面设计合同；`prototypes/` 是选定方向时的原型，只作参考 | 读写（先改合同再改代码）           |
| `docs/requirements/` | 原始需求包                                               | 只读                               |
| `docs/` 其余部分     | 当前项目长期事实                                         | 读写                               |
| `plans/`             | 路线图、阶段计划、验收记录                               | 读写，变更时同步 `plans/README.md` |
| `references/`        | 外部资料索引                                             | 读写                               |
| `.agents/rules/`     | 项目级 AI 规则                                           | 只读，除非任务要求维护规则         |

## 授权边界

- commit、push、创建远程仓库、部署都需要用户对本仓库单独明确授权。
- 新增依赖前，先按官方文档核对稳定版本，并说明原因；Go 依赖写进 `go.mod` / `app/go.mod`，前端依赖版本写进 `pnpm-workspace.yaml` 的 catalog。
