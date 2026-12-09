# API 与接口说明

> 本文件维护 REST 接口和通用数据合同。MCP 工具见 [MCP 接入说明](./mcp.md)。两者调用同一组领域服务（`internal/core`），规则一致。

## 鉴权

| 入口                         | 方式                                                                                                                                                                              |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/api/*`（会话 Cookie）      | 访问密码登录后获得会话 Cookie `tessera_session`（HttpOnly、SameSite=Lax，30 天）。带 `Origin` 头的写请求必须与站点同源。接口保留，但 G6 起已没有浏览器客户端，手工调试时可用      |
| `/api/*`（原生 App）         | `Authorization: Bearer tsa_…`（设备令牌，由 `POST /api/auth/app-token` 换取，不过期、可吊销）。请求带 `Authorization` 头时只按设备令牌校验，不回退到 Cookie，也不做 `Origin` 检查 |
| `/mcp`                       | `Authorization: Bearer tsr_…`，令牌分只读和读写。MCP 令牌不能访问 `/api/*`，设备令牌也不能访问 `/mcp`                                                                             |
| `/api/health`、`/api/auth/*` | 无需登录                                                                                                                                                                          |

## REST 接口

### 登录

| 方法与路径                 | 说明                                                                                                                                                                                                     |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/auth/login`     | 体 `{ "password": "…" }`；同一来源 10 分钟内最多尝试 10 次                                                                                                                                               |
| `POST /api/auth/app-token` | 原生 App 换取设备令牌。体 `{ "password": "…", "device_name": "…"（1–80 字）, "platform": "android" / "windows" / "other" }`；与登录共用限速。返回 201 `{ token: "tsa_…", device }`，明文令牌只返回这一次 |
| `POST /api/auth/logout`    | 带 Cookie：删除当前会话；带设备令牌：吊销该设备                                                                                                                                                          |
| `GET /api/auth/session`    | `{ "authenticated": true / false, "via": "cookie" / "app" / null, "device_id"?: "dev_…" }`；`device_id` 只在设备令牌时返回                                                                               |
| `GET /api/health`          | `{ "status": "ok", "service": "tessera" }`                                                                                                                                                               |

### 通用记录

`:type` 取值：`categories`、`tags`、`services`、`accounts`、`subscriptions`、`entitlements`、`balance_observations`、`credit_batches`、`payments`、`links`、`use_cases`、`reminder_rules`、`exchange_rates`。

| 方法与路径                                             | 说明                                                                                    |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| `GET /api/records/:type`                               | 列表。查询参数：各类型的等值筛选字段、`include_archived`、`cursor`、`limit`（≤100）     |
| `GET /api/records/:type/:id`                           | 单条记录（含 `version`）                                                                |
| `POST /api/records/:type`                              | 新增；可带 `Idempotency-Key` 头。新建返回 201，同一请求重试返回 200 和 `replayed: true` |
| `PATCH /api/records/:type/:id`                         | 体 `{ "version": 3, "data": { …要修改的字段 } }`                                        |
| `DELETE /api/records/:type/:id?version=3&mode=archive` | `mode`：`archive`（服务 / 账号 / 订阅的默认值）、`restore`、`delete`                    |
| `GET /api/meta`                                        | 对象类型、全部枚举、写入约定                                                            |
| `GET /api/meta/:type`                                  | 该类型新建 / 更新字段的 JSON Schema                                                     |

### 订阅视图与业务查询

| 方法与路径                                          | 说明                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/subscriptions`                            | 订阅列表视图（带 `converted_price`：按展示币种换算的价格和月均，缺汇率时 `missing`；带 `price_breakdown`：现价、原价、优惠幅度、优惠截止和之后的价格，没有优惠信息时为 `null`；`service` 带 `preset_key`、`icon_key`、`brand_color`）。参数：`q`、`service_id`、`account_id`、`category_id`、`tag`、`source_type`、`usage_status`、`auto_renew`、`credit_based`、`availability`、`needs_attention`、`include_archived`、`sort`（`title` / `next_event` / `updated`）、`cursor`、`limit` |
| `GET /api/subscriptions/:id`                        | 详情：订阅视图、权益与余额、付款、子服务、入口、用途、提醒规则与任务、周期预览、修改历史。订阅视图的 `auto_charge` 为 true 表示扣费日一过会自动记账                                                                                                                                                                                                                                                                                                                                     |
| `POST /api/subscriptions/:id/renewal`               | 体 `{ "auto_renew": "off", "version": 2, "checked_at"?: "2027-01-01", "note"?: "…" }`；只更新本系统记录，返回 `vendor_action_performed: false`                                                                                                                                                                                                                                                                                                                                          |
| `POST /api/subscriptions/:id/auto-payments/reprice` | 把这个订阅没改过的自动记账（`confirmation = auto`）改成当前价格（没有时用续费价格），返回 `{ subscription_id, updated, amount, currency, note }`；价格未知返回 `validation_failed`。只用于价格填错后整体改正                                                                                                                                                                                                                                                                            |
| `GET /api/search/services`                          | 按用途找服务：`q`、`tag`、`category_id`、`available_only`（默认 true）、`cursor`、`limit`                                                                                                                                                                                                                                                                                                                                                                                               |
| `GET /api/links`                                    | `service_id` 或 `subscription_id`；订阅级入口覆盖服务级同类入口                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `GET /api/upcoming?days=30`                         | 未来事件、待核对订阅、需要核对的余额                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `GET /api/spending`                                 | `from`、`to`、`forecast_days`、`display_currency`（`none` 表示不换算）。预计续费在窗口内按周期展开每一次扣费（`occurrence`、`projected`），已有付款覆盖的那一期不重复计入；另带 `overview`：今年合计（今年已付，含提前记录的付款 + 今天到年底预计，已付覆盖期去重）、月均、周均、未来 7 天 / 30 天 / 一年、今年花费构成，按展示币种换算，缺汇率的不计入合计                                                                                                                             |
| `GET /api/spending/analytics`                       | 24 个月统计：`months_back`、`months_forward`（各 1–24，默认 12）、`display_currency`。每月 `paid` / `projected` / `total` 及 `by_category`、`by_subscription`、`by_currency`；`next_year` 是未来一年汇总；`overview` 同上                                                                                                                                                                                                                                                               |
| `GET /api/calendar`                                 | 账单日历：`month`（YYYY-MM，默认本月）、`events=all`（叠加到期等非扣费事件）、`display_currency`。`days[].entries[].kind`：`payment` / `refund` / `scheduled` / `overdue` / `unconfirmed` / `event`；`summary` 为合计 / 已付 / 待付                                                                                                                                                                                                                                                     |
| `POST /api/cycle-preview`                           | 只读的期次预览：体 `{ billing_cycle, billing_cycle_months?, cycle_anchor?, base_date, start_at?, count? }`，返回之后几次扣费日；`same_day` 以开始订阅日的日为锚点，月末不漂移                                                                                                                                                                                                                                                                                                           |
| `GET /api/presets`                                  | 内置服务预设目录（Subnook 264 条 + Tessera 增量，PolyForm Noncommercial 1.0.0，见 `THIRD_PARTY_NOTICES.md`）：`categories`、`presets[]`（纯服务名、默认参考价、币种、周期、默认自动续费、品牌色、是否有图标，以及可选订阅层级 `plans[]`）                                                                                                                                                                                                                                               |
| `GET /api/exchange-rates/status`                    | 自动汇率状态：`auto_sync`、`as_of`（上游给出的汇率日期）、`currency_count`、`last_success_at`、`last_error`、`display_currency`                                                                                                                                                                                                                                                                                                                                                         |
| `POST /api/exchange-rates/refresh`                  | 立即从汇率源拉取一次：成功返回 `{ result: { updated, as_of, source }, status }`；失败返回 502 `rates_fetch_failed`（已有汇率不变）                                                                                                                                                                                                                                                                                                                                                      |
| `GET /api/balances`                                 | `subscription_id` 或 `entitlement_id`                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `POST /api/balances`                                | 追加余额观测 `{ entitlement_id, value, value_kind?, observed_at, source_note? }`；可带 `Idempotency-Key`                                                                                                                                                                                                                                                                                                                                                                                |

### 提醒、设置、令牌、历史、导出

| 方法与路径                                                           | 说明                                                                                                                                                                                                     |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/reminder-jobs`                                             | 分页返回。`status`（逗号分隔：`pending,sent,failed,cancelled`）、`channel`（`in_app` / `ntfy`）、`subscription_id`、`unacknowledged_only`、`order`（按计划时间，`asc` 默认 / `desc`）、`cursor`、`limit` |
| `POST /api/reminder-jobs/:id/retry`                                  | 重试失败的任务                                                                                                                                                                                           |
| `POST /api/reminder-jobs/:id/acknowledge`                            | 标记站内提醒已处理                                                                                                                                                                                       |
| `GET /api/settings`、`PATCH /api/settings`                           | `time_zone`、`display_currency`（没设置过时为 `CNY`，设为 `null` 表示不换算）、`balance_stale_days`；返回中附带 `ntfy_configured`                                                                        |
| `GET /api/tokens`、`POST /api/tokens`、`POST /api/tokens/:id/revoke` | MCP 令牌。创建体 `{ name, scope: "read" / "write" }`，明文 `token` 只在创建响应里返回一次                                                                                                                |
| `GET /api/app-devices`、`POST /api/app-devices/:id/revoke`           | App 设备列表与吊销。设备对象 `{ id, name, platform, created_at, last_used_at, revoked_at }`，不含令牌；重复吊销保持原吊销时间                                                                            |
| `GET /api/audit`                                                     | `entity_type`、`entity_id`、`limit`                                                                                                                                                                      |
| `GET /api/export`                                                    | 导出全部业务数据（JSON，含自动记账「不补」记录 `auto_payment_skips`），不含令牌、App 设备、会话和幂等记录                                                                                                |
| `POST /api/backup`                                                   | 在数据目录 `backups/` 下生成在线备份（`VACUUM INTO`）                                                                                                                                                    |

## 通用合同

| 规则     | 内容                                                                                                                                                        |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 字段命名 | API 字段与数据库列同名（snake_case）                                                                                                                        |
| 记录 ID  | `<前缀>_<ULID>`，时间有序；前缀见 `GET /api/meta`                                                                                                           |
| 部分更新 | 未提交的字段保持原值；显式 `null` 只对可空字段生效；`0` 是明确的零；未知字段返回校验错误                                                                    |
| 乐观锁   | 更新、删除必须带 `version`；不一致返回 409 `version_conflict`，`details.current` 为当前记录                                                                 |
| 幂等     | 相同身份 + 相同请求标识：内容相同返回原结果，内容不同返回 409 `idempotency_conflict`；保留 7 天                                                             |
| 写入结果 | `{ result: created / updated / unchanged / archived / restored / deleted, entity_type, id, version, record, changed_fields?, affected?, replayed?, note? }` |
| 分页     | `{ items, total, has_more, next_cursor }`；数据不变时不漏项、不重复                                                                                         |
| 日期     | `YYYY-MM-DD`（只有日期）、`YYYY-MM-DDTHH:mm[:ss]`（时区未知）、带 `Z` / `±HH:mm`（明确时区）。视图里的 `dates.*` 附带 `precision` 和 `time_zone_assumed`    |
| 金额     | 十进制字符串（最多 6 位小数）+ ISO 4217 币种；币种可为空，表示未知，不会默认成 USD 或 CNY                                                                   |

### 错误

```json
{
  "error": {
    "code": "validation_failed",
    "message": "输入无效：end_at: …",
    "retryable": false,
    "details": { "issues": [{ "field": "end_at", "message": "…" }] }
  }
}
```

| `code`                                                            | HTTP |
| ----------------------------------------------------------------- | ---- |
| `validation_failed`                                               | 400  |
| `unauthorized`                                                    | 401  |
| `forbidden`                                                       | 403  |
| `not_found`                                                       | 404  |
| `version_conflict`、`idempotency_conflict`、`dependency_conflict` | 409  |
| `internal`                                                        | 500  |

## 变更规则

- API 或 schema 变更要写清兼容性影响。数据库变更在 `internal/store/migrations` 追加 SQL 迁移并登记 `meta/_journal.json`（做法见 [migrations/README.md](../internal/store/migrations/README.md)），服务启动时自动执行。
- 计划阶段的草案写在 `plans/`，确定后的合同同步到本文件。

### 变更记录

| 日期       | 变更                                                                                                                                                                                                                                                                                                                                                                                                                                                           | 兼容性                                                                                                                                                                                     |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 2026-11-02 | 新增原生 App 设备令牌：`POST /api/auth/app-token`、`GET /api/app-devices`、`POST /api/app-devices/:id/revoke`；`/api/*` 接受 `Bearer tsa_…`；`/api/auth/session` 增加 `via`、`device_id`；新增表 `app_devices`（迁移 `0001_app_devices`）                                                                                                                                                                                                                      | 向后兼容：Cookie 登录、`Origin` 检查和 MCP 行为不变；`session` 只增加字段。通过设备令牌的写入，操作历史入口记为 `ui`                                                                       |
| 2026-12-09 | 体验升级（E1–E5）：自动汇率（`GET /api/exchange-rates/status`、`POST /api/exchange-rates/refresh`，经 USD 交叉换算）、`GET /api/presets`、`POST /api/cycle-preview`、`GET /api/spending/analytics`、`GET /api/calendar`；订阅视图加 `converted_price` 与服务视觉字段；`/api/spending` 加 `overview`、预计按周期展开；`services` 加 `preset_key`、`icon_key`、`brand_color`（迁移 `0003_service_visuals`）；未设置的展示币种默认 `CNY`；`same_day` 锚点不再漂移 | 只增加字段和接口。行为变化：预计续费的 `items` 可能多于一条 / 订阅（`next_charge_at` 是这一笔的扣费日）；没设置过展示币种时开始按 CNY 换算；月末扣费日推算修正                             |
| 2026-12-09 | 优惠期：订阅加 `promo_end_at`（迁移 `0004_subscription_promo`）；订阅视图加 `price_breakdown` 和 `dates.promo_end_at`；预计续费 `basis` 增加 `promo_price`；提醒事件增加 `promo_end`（默认提前 7 天）                                                                                                                                                                                                                                                          | 只增加字段。行为变化：填了优惠截止日的订阅，截止前按当前价格、截止起按续费价格预测和自动记账；赠送 / 试用 / 权益包来源在截止后开始自动记账；没填截止日的权益包续费开着时也会推进下次扣费日 |
