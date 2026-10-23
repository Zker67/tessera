# @tessera/core

Tessera 的业务核心。界面使用的 REST 接口（`apps/server`）和 MCP 工具都只调用这里的函数，所以两个入口遵守同一套规则。本包不依赖 Express、MCP SDK 或 React。

## 目录

| 路径               | 内容                                                                                                 |
| ------------------ | ---------------------------------------------------------------------------------------------------- |
| `src/db/schema.ts` | Drizzle 表结构（列名与 API 字段同名）                                                                |
| `src/db/client.ts` | `openDatabase(file)`：打开 SQLite（WAL、外键）并执行迁移；`backupDatabase()` 在线备份                |
| `src/domain/`      | 领域服务，模块说明见 [架构概览](../../docs/architecture/overview.md#领域层模块packagescoresrcdomain) |
| `drizzle/`         | `drizzle-kit generate` 生成的迁移 SQL（不手改）                                                      |
| `tests/`           | 集成测试：每个测试一个真实的 SQLite 文件，时间可控，用例按 AC 编号命名                               |

## 主要入口

| 函数                                                                                          | 用途                                                        |
| --------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `createCtx(handle, actor, { now? })`                                                          | 执行上下文：数据库、操作者（ui / mcp / system）、时钟、设置 |
| `createRecord` / `updateRecord` / `deleteRecord` / `getRecord` / `listRecords`                | 13 类对象的通用增删改查，带乐观锁、幂等和操作历史           |
| `listSubscriptions` / `getSubscriptionDetail` / `searchServices` / `getServiceLinks`          | 订阅视图、详情、按用途找服务、入口                          |
| `getSpendingSummary` / `monthlyEquivalent`                                                    | 实际支出、月均折算、预计续费                                |
| `getBalances` / `recordBalance`                                                               | 余额视图与记录余额                                          |
| `getUpcomingEvents` / `setRenewalStatus`                                                      | 待处理事项、续费记录                                        |
| `syncReminderJobs` / `dueReminderJobs` / `markJobSent` / `markJobFailed` / `retryReminderJob` | 提醒任务                                                    |
| `createAccessToken` / `verifyAccessToken` / `createSession` / `verifySession`                 | 令牌与会话                                                  |
| `describeAll` / `describeEntity`                                                              | 字段 JSON Schema 和枚举                                     |
| `exportData`                                                                                  | 导出业务数据                                                |

## 使用

内部包，不打包、不发布。其他工作区通过 `"@tessera/core": "workspace:*"` 引用，直接导入 `src/*.ts`（Node 26 类型剥离）。

```bash
vp test                                          # 在本目录运行集成测试
npx --no-install drizzle-kit generate --name x   # 修改 schema.ts 后生成迁移
```
