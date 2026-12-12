# Tessera

> **AI 助手**：请先阅读 [AGENTS.md](./AGENTS.md)，再开始任何操作。

个人使用的订阅与权益台账：记录自己拥有的订阅服务、套餐来源、有效期、续费状态、费用、积分或额度、滚存规则、用途场景，以及功能、管理和取消续费入口。在 Windows 电脑和 Android 手机的客户端里维护；外部 Agent 通过 MCP 读写同一份数据。

名字取自古罗马的 _tessera_：一种小骨牌或陶片，用作领取权益的凭证。

## 下载

到 [Releases](https://github.com/Zker67/tessera/releases/latest) 下载：

| 文件                          | 说明                                                                                       |
| ----------------------------- | ------------------------------------------------------------------------------------------ |
| `Tessera-<版本>-Setup.exe`    | Windows 安装版（推荐），装在当前用户目录，不需要管理员权限；之后在「版本与更新」里自动更新 |
| `Tessera-<版本>-Portable.zip` | Windows 便携版，解压后运行 `Tessera.exe`                                                   |
| `Tessera-<版本>-Android.apk`  | Android 安装包；新版本下载后覆盖安装，登录和设置都会保留                                   |

客户端要连一个自己部署的服务端（Docker 镜像，见 [deploy/README.md](deploy/README.md)）：第一次打开时填服务地址和服务端的访问密码。每个版本的改动见 [CHANGELOG.md](CHANGELOG.md)。

## 当前状态

| 阶段               | 状态                                                                                                                                                                                                                                                    |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 需求包             | 已就绪，见 [docs/requirements/](docs/requirements/README.md)                                                                                                                                                                                            |
| 产品范围与技术选型 | 已确认，见 [产品范围](docs/product-scope.md)、[技术选型](docs/architecture/tech-stack.md)                                                                                                                                                               |
| 首版（Node）       | M0–M4 完成，2026-12-02 改写为 Go + MyGo，Node 代码在 G6 删除（最后一个包含它的提交是 `bf6b048`），见 [归档计划](plans/archive/2026-10-23-tessera-v1/00-overview.md)                                                                                     |
| Go + MyGo 重写     | G1、G2、G4、G5、G6 完成；G3 已上线 `https://tessera.zker67.com`（2026-12-11），MCP、通知渠道和恢复演练待验收；Android 真机已装正式签名 APK 并走过主要页面（2026-12-09），界面外观待用户确认。见 [计划](plans/2026-12-02-go-mygo-rewrite/00-overview.md) |
| 体验升级（E1–E5）  | 2026-12-09：自动汇率与统一换算、服务预设与品牌图标、首页总览卡与预设新建、24 个月统计、账单日历；服务端与自动测试完成，界面待用户验收。见 [计划](plans/2026-12-09-ux-upgrade/00-overview.md)                                                            |
| 多渠道通知（SV18） | 2026-12-11：Telegram、企业微信群机器人、飞书应用机器人、通用 Webhook，在客户端「设置 → 提醒」里配置；删除 ntfy。自动测试完成，界面和真实渠道待用户验收。见 [计划](plans/2026-12-11-notification-channels/00-overview.md)                                |
| 公开发布           | 2026-12-11 开源（MIT，见下方「许可证」），0.2.0 起在 GitHub Releases 发布，Windows 版自动更新。发布步骤见 [运行与部署说明](docs/operations.md#发布新版本)                                                                                               |
| 部署               | 2026-12-11 部署到个人 VPS，地址 `https://tessera.zker67.com`（Cloudflare 橙云 + Caddy），正式数据库在服务器数据卷里。见 [deploy/README.md](deploy/README.md#线上实例)                                                                                   |

## 核心需求

- [x] 订阅台账：名称、分类、到期、用途、入口；同一服务的多个账号分开管理
- [x] 费用：月费用、真实费用、币种；实付、月均折算、预计续费分开统计
- [x] 权益：积分和其他额度、余额观测时间、滚存规则、已知批次
- [x] 状态：使用状态和自动续费分开；未知值不当成 0
- [x] 自动记账：填了开始日期按周期补记历史付款，开着自动续费的订阅扣费日后自动记一笔；可改可删
- [x] 服务端提醒：扣费、到期、激活截止、额度失效、优惠结束
- [x] 通用 MCP：查询、搜索、新增、修改、删除或归档，与界面遵守同一套规则
- [x] 可部署；Windows 客户端和 Android 客户端连同一个服务端

完整的取舍见 [产品范围](docs/product-scope.md)。

## 技术选型

| 层级     | 技术                                                                                                                 |
| -------- | -------------------------------------------------------------------------------------------------------------------- |
| 服务端   | Go 1.27，标准库 `net/http`，一个进程同时负责 REST、`/mcp` 和提醒调度（`cmd/tessera-server`）                         |
| 业务核心 | `internal/core`：校验、状态、费用口径、余额、提醒、幂等、乐观锁（REST 与 MCP 共用）                                  |
| 数据存储 | SQLite（`modernc.org/sqlite`，纯 Go），迁移嵌入二进制                                                                |
| MCP      | 官方 Go SDK，Streamable HTTP，Bearer 令牌                                                                            |
| 客户端   | MyGo 1.0.0-beta.10（Windows 桌面 + Android）+ React 19 + TypeScript 7 + Tailwind CSS 4 + Animate UI + TanStack Query |
| 工具链   | Vite+（`vp`）+ pnpm 12（只有 `app` 一个工作区包）；Go `testing` 集成测试                                             |
| 部署     | 单个静态二进制的 Docker 镜像（`deploy/`）                                                                            |

理由和限制见 [技术选型](docs/architecture/tech-stack.md)。

## 使用方法

```bash
pnpm dlx pnpm@12.15.0 install                     # 首次安装前端依赖（仓库锁定 pnpm 12.15）
go run ./cmd/tessera-server seed-demo             # 写入演示库 data/demo/tessera.db
TESSERA_DATA_DIR=data/demo PORT=3001 TESSERA_PASSWORD=<至少8个字符> go run ./cmd/tessera-server
vp run dev                                        # 另开终端：启动客户端开发窗口（app/ 的 mygo:dev）
```

| 检查与构建                                | 命令                                             |
| ----------------------------------------- | ------------------------------------------------ |
| 服务端测试                                | `go vet ./... && go test ./... && gofmt -l .`    |
| 客户端 Go 测试（在 `app/` 下）            | `go vet ./... && go test ./...`                  |
| 格式化 + lint + 类型检查 / 测试 / 构建    | `vp check`、`vp run -r test`、`vp run -r build`  |
| Windows 安装包 / Android APK（`app/` 下） | `vp run mygo:build`、`vp run mygo:build:android` |

没有全局 `vp` 时，用 `./node_modules/.bin/vp`。更多说明见 [运行与部署说明](docs/operations.md) 和 [客户端说明](app/README.md)。

## 文档结构

```text
tessera/
├── AGENTS.md                     # AI 协作入口
├── cmd/tessera-server/           # 服务端入口：serve、seed-demo、healthcheck
├── internal/                     # 服务端：业务核心、存储与迁移、REST / MCP、演示数据
├── app/                          # MyGo 客户端（Windows + Android）
├── deploy/                       # Dockerfile、compose.yaml
├── tools/presets/                # 服务预设源表（Subnook 上游 + 增量）、生成器与图标转换脚本
├── scripts/                      # 维护脚本：release.sh（带签名打包并建草稿 Release）
├── CHANGELOG.md                  # 每个版本的改动，也是自动更新的更新说明
├── LICENSE                       # MIT（Subnook 来源的预设与图标除外）
├── THIRD_PARTY_NOTICES.md        # 第三方许可声明（Subnook 预设与图标，PolyForm Noncommercial 1.0.0）
├── .ui/                          # 界面设计合同（方向 D「票根 + 镶嵌」）
├── docs/
│   ├── requirements/             # 原始需求包（只读）
│   ├── product-scope.md          # 首版范围与取舍
│   ├── architecture/             # 架构概览、技术选型、项目结构、信息源
│   ├── operations.md             # 运行、打包与部署
│   ├── api.md                    # REST 接口合同
│   └── mcp.md                    # MCP 接入说明
├── plans/                        # 路线图与阶段计划
├── references/                   # 外部资料索引
└── .agents/rules/                # 项目级 AI 规则
```

文档总入口：[docs/README.md](docs/README.md)。

## 许可证

Tessera 自己的代码和文档采用 [MIT](LICENSE)。来自 [capllen/Subnook](https://github.com/capllen/Subnook) 的服务预设和品牌图标仍按 PolyForm Noncommercial 1.0.0，只能用于非商业用途；这部分和其他第三方素材的范围见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
