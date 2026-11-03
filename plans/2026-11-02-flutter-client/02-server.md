# F2 服务端适配

状态：`[done]`：2026-11-02 完成；迁移 `0001_app_devices`，测试 85 个全部通过（新增 10 个）。

## 目标

让原生 App 安全地调用现有 `/api/*`，不改变 Web 端和 MCP 的行为。

## 决定：不做 OpenAPI，改为手写 Dart 客户端（2026-11-02）

路线图原本建议导出 OpenAPI 并生成 Dart 客户端。读代码后发现：`@tessera/core` 只有**请求**用 Zod 定义（`/api/meta/:type` 已经能输出 JSON Schema），**响应**（订阅视图、待处理事项、花费汇总等）都是 TypeScript interface，没有运行时 schema。要生成有用的 OpenAPI，就得给全部视图再写一份 schema，或引入 TS → JSON Schema 的生成工具（还要和 TypeScript 7 兼容），成本高于单人项目的收益。

因此偏离作者偏好"多语言客户端用 OpenAPI"，改为：

- Dart 端手写 API 客户端和模型，只覆盖 App 实际用到的接口。
- 用**连接真实服务**的集成测试保证两边一致（启动真实 `apps/server` 和临时 SQLite），不 mock。
- 以后视图改用 Zod 定义时，再评估生成 OpenAPI。

## 接口合同（F3 按此实现）

### 数据

新增表 `app_devices`（通过 `drizzle-kit generate` 生成迁移），不与 MCP 令牌共用表：

| 字段           | 说明                               |
| -------------- | ---------------------------------- |
| `id`           | `dev_<ULID>`                       |
| `name`         | 设备名，1–80 个字符                |
| `platform`     | `android` / `windows` / `other`    |
| `token_hash`   | 令牌的 SHA-256，唯一；明文不落库   |
| `created_at`   | 创建时间                           |
| `last_used_at` | 最近使用时间（最多每分钟更新一次） |
| `revoked_at`   | 吊销时间；非空即失效               |

对外的 `AppDevice` 对象就是上表去掉 `token_hash`。

### 接口

| 方法与路径                         | 鉴权           | 说明                                                                                                                                                                  |
| ---------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/auth/app-token`         | 无（访问密码） | 体 `{ password, device_name, platform }`。与 `/api/auth/login` 共用限速（同一来源 10 分钟 10 次）。成功返回 201 `{ token: "tsa_…", device: AppDevice }`；密码错误 401 |
| `GET /api/auth/session`            | 可选           | 新增字段：`{ authenticated, via: "cookie" / "app" / null, device_id? }`，原有 `authenticated` 不变                                                                    |
| `POST /api/auth/logout`            | 可选           | 带 App 令牌时吊销该设备；带 Cookie 时行为不变                                                                                                                         |
| `GET /api/app-devices`             | 需要           | 设备列表 `AppDevice[]`                                                                                                                                                |
| `POST /api/app-devices/:id/revoke` | 需要           | 吊销设备，返回 `AppDevice`；重复吊销保持原吊销时间                                                                                                                    |

### 鉴权规则

- 请求带 `Authorization: Bearer …` 时只按 App 令牌校验，不再回退到 Cookie：`tsa_` 前缀且未吊销才放行，否则 401 `unauthorized`（"访问令牌无效或已吊销"）。
- MCP 令牌（`tsr_`）不能访问 `/api/*`；App 令牌不能访问 `/mcp`。
- 带 App 令牌的写请求不做 Origin 检查（不涉及 Cookie，没有跨站借用会话的问题）。没有 Bearer 时，Cookie 和 Origin 规则保持原样。
- App 令牌没有过期时间，靠吊销失效。
- 操作历史：设备创建和吊销写入 `audit_log`；通过 App 令牌的业务写入，入口记为 `ui`（与 Web 界面同属用户界面）。
- 导出（`/api/export`）不包含 `app_devices`。

## 实现清单

1. `packages/core`：`app_devices` 表和迁移；领域函数 `createAppDevice`、`verifyAppToken`、`listAppDevices`、`revokeAppDevice`；从 `index.ts` 导出。
2. `apps/server`：`/api/auth/app-token`；`/api` 鉴权中间件支持 Bearer；`/api/auth/session`、`/api/auth/logout` 扩展；设备列表与吊销路由。
3. 集成测试（真实 SQLite + 真实 HTTP）：换取令牌、密码错误、限速与登录共用、Bearer 读写、写请求无 Origin、吊销后 401、`tsr_` 访问 `/api` 被拒、`tsa_` 访问 `/mcp` 被拒、带令牌登出即吊销、session 返回 `via`、导出不含设备。
4. 文档：`docs/api.md`（鉴权表和新接口）、`docs/architecture/overview.md`（数据模型和运行时结构）。

## 不变量

- 现有 75 个测试全部通过；Web 端登录、Cookie、Origin 检查和 MCP 行为不变。
- REST 路由只调用 `@tessera/core` 的函数；`core` 不依赖 Express。

## 验收

`vp check`、`vp run -r test`、`vp run -r build` 全部通过。

## 回滚

撤销上述代码改动，并删除新增的迁移文件和 `app_devices` 表（只影响 App 设备，不影响业务数据）。
