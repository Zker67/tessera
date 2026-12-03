# G0 环境与验证

上级：[00-overview.md](./00-overview.md)。状态：`[in-progress]`。

> 执行调整（2026-12-02）：S1、S2、S4 不另写一次性的 `spikes/` 代码，直接在 G1 的正式包里用测试验证；S3 在 G2 实现 MCP 时验证；S5 由 G4 的客户端骨架完成。每项结论仍写在本文「结论」一节。

## 目标

动手重写前，把 [技术选型](../../docs/architecture/tech-stack.md#2026-12-02-重新选型go--mygo) 里标为"待验证"的项逐一跑通。每项只写最小代码，验证完把结论写回本文和技术选型；验证代码放在 `spikes/`（不进入正式目录，G1 开始前删除）。

## 工具链

| 工具      | 要求                                                                           | 检查                                      |
| --------- | ------------------------------------------------------------------------------ | ----------------------------------------- |
| Go        | 1.27.x（与 CuePad、vibe-atlas 一致）                                           | `go version`                              |
| MyGo CLI  | 0.11.1，用 npm 的 `mygo-cli`（照 CuePad、vibe-atlas），经 `vp run mygo:*` 运行 | `vp run mygo:doctor`                      |
| Android   | Flutter 阶段已装 SDK 36.1、JDK 21、NDK 28.2；MyGo 需要 SDK + NDK + JDK         | `vp run mygo:doctor` 中 Android 各项通过  |
| Node/pnpm | 仍用于 React 前端（Vite+、pnpm 12.15）                                         | 沿用 [运行说明](../../docs/operations.md) |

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

| #   | 结论                                     | 说明                                                                                                                                                                                                                                                                                                                                         |
| --- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S1  | 通过                                     | Go 打开 Node 建的库（演示快照、真实库副本）不重跑迁移，`__drizzle_migrations` 不变；Node 打开 Go 新建的库也一样。新库的 `sqlite_master` 与 Node 逐字一致，WAL 和外键生效。迁移 SQL 用 `.gitattributes` 固定 LF，保证哈希与 drizzle 一致                                                                                                      |
| S2  | 通过，方案调整                           | 没有用 `google/jsonschema-go`：JSON Schema 校验器复现不了 Zod 的报错顺序和文案、trim 等规范化、refine 和跨字段规则。改为手写的 Zod 兼容子集（`internal/core/zod.go`），同一份定义既做校验又生成与 `z.toJSONSchema` 一致的 schema；与 Node 生成的 3702 个校验用例、全部 describe 输出逐字一致                                                 |
| S3  | 通过                                     | 官方 go-sdk v1.9.0，`auth.RequireBearerToken` + 无状态 Streamable HTTP；16 个工具的 inputSchema 与 Node 逐字节一致，只读令牌调用写工具返回 forbidden。协议层与 TS SDK 的差异（调用不存在的工具时 HTTP 400、`GET /mcp` 返回纯文本 405、旧协议回 JSON 而非 SSE、多一个 `logging` 能力）都在规范允许范围内，见 [docs/mcp.md](../../docs/mcp.md) |
| S4  | 通过                                     | 自定义精度日期复现 Temporal 语义（2704 个用例一致），嵌入 `time/tzdata`；月份推算自己实现 `same_day` / `month_end`，不用 `AddDate`；金额用 `math/big` 定点数（289 个用例一致）                                                                                                                                                               |
| S5  | Windows 通过；Android 构建通过，真机待测 | Windows：启动、调用 Go 方法、HTTP / HTTPS 请求、系统凭据读写删都通过（G4，`7a3a1e8`）。Android：`mygo doctor` 显示 SDK 36、NDK 28.2、JDK 21 就绪，调试签名 APK 构建成功；电脑没有连设备也没有模拟器，真机上的启动、请求和 Keystore 存令牌等用户连接设备后验证                                                                                |

G1 期间额外发现：Go 端设 `synchronous=FULL`（better-sqlite3 在 WAL 下默认 NORMAL），掉电不丢最后一次提交，不影响两边互通。

## 回滚

没有另建 `spikes/`，验证代码就是 G1 的正式测试，随 G1 一起回滚。
