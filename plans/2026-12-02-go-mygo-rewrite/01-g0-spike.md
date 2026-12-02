# G0 环境与验证

上级：[00-overview.md](./00-overview.md)。状态：`[in-progress]`。

> 执行调整（2026-12-02）：S1、S2、S4 不另写一次性的 `spikes/` 代码，直接在 G1 的正式包里用测试验证；S3 在 G2 实现 MCP 时验证；S5 由 G4 的客户端骨架完成。每项结论仍写在本文「结论」一节。

## 目标

动手重写前，把 [技术选型](../../docs/architecture/tech-stack.md#2026-12-02-重新选型go--mygo) 里标为"待验证"的项逐一跑通。每项只写最小代码，验证完把结论写回本文和技术选型；验证代码放在 `spikes/`（不进入正式目录，G1 开始前删除）。

## 工具链

| 工具      | 要求                                                                   | 检查                                      |
| --------- | ---------------------------------------------------------------------- | ----------------------------------------- |
| Go        | 1.27.x（与 CuePad、vibe-atlas 一致）                                   | `go version`                              |
| MyGo CLI  | 0.11.1，用 `go tool` 方式锁在 `go.mod`（照 appshelf）                  | `go tool mygo version`                    |
| Android   | Flutter 阶段已装 SDK 36.1、JDK 21、NDK 28.2；MyGo 需要 SDK + NDK + JDK | `go tool mygo doctor` 中 Android 各项通过 |
| Node/pnpm | 仍用于 React 前端（Vite+、pnpm 12.15）                                 | 沿用 [运行说明](../../docs/operations.md) |

安装任何新工具前先告诉用户装什么、装到哪里。

## 验证项

| #   | 验证                         | 做法                                                                                                                                                               | 通过标准                                                                                                  |
| --- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| S1  | 直接打开现有数据库           | 用 `modernc.org/sqlite` 打开 `apps/server/data/tessera.db` 的**副本**，读 `__drizzle_migrations` 和几张业务表                                                      | 读出的记录与 Node 版一致；WAL、外键开启；迁移执行器能判断"两份基线迁移已执行"                             |
| S2  | 校验与 schema                | 选 `subscriptions` 和 `entitlements` 两类对象，用 Go 结构体 + `google/jsonschema-go` 生成 schema 并校验输入                                                        | 现有 Zod 规则（必填、枚举、金额格式、日期精度、互斥字段）要么由 schema 覆盖，要么列出需要领域层手写的规则 |
| S3  | MCP                          | `modelcontextprotocol/go-sdk` 起 Streamable HTTP 服务，`auth.RequireBearerToken` 校验库里已有的 `tsr_` 令牌，实现 `describe_schema` 和一个写工具（只返回固定结果） | Claude Code 能连上并调用；只读令牌调用写工具返回 `forbidden`                                              |
| S4  | 日期与金额                   | 月末对齐推算（`same_day`、`month_end`）、带精度日期解析、`math/big` 定点加减与折算                                                                                 | 现有 `cycles`、`values`、`money` 测试中的用例在 Go 里全部通过                                             |
| S5  | MyGo 跑在 Android 和 Windows | MyGo 0.11 React 模板；Go 层用 HTTPS 请求一个接口，令牌存进系统 secrets；底部导航（手机）和侧边导航（桌面）各一个空页面                                             | Windows 和 Android 真机都能启动、调用 Go 方法、发出网络请求、读写 secrets                                 |

S1–S4 在本机完成；S5 需要用户连接 Android 真机。

## 产出

- 本文"结论"一节：每项通过 / 不通过、发现的限制。
- 技术选型中的"待验证"列改成验证结论。
- 不通过的项：先在对话里给出替代方案，用户确认后再改选型和计划。

## 结论

（G0 执行后填写）

## 回滚

`spikes/` 是独立目录，删除即可，不影响现有代码。
