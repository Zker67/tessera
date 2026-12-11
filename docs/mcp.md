# MCP 接入说明

Tessera 在 `/mcp` 提供 MCP 端点，传输方式为 Streamable HTTP，用 Bearer 令牌鉴权。外部 Agent 通过它读写的是界面使用的同一份数据，规则也相同：工具和 REST 接口调用的是同一组领域服务。

## 1. 创建访问令牌

在界面“设置 → MCP 访问令牌”里创建：

| 权限         | 能做什么                                               |
| ------------ | ------------------------------------------------------ |
| `read` 只读  | 所有查询工具；调用写入工具时，服务端返回 `forbidden`   |
| `write` 读写 | 查询 + 新增、修改、归档 / 删除、记录余额、更新续费记录 |

令牌（`tsr_` 开头）只在创建时显示一次，数据库里只保存哈希。不用了就在同一页面吊销，吊销后立即失效。

## 2. 配置客户端

最省事的做法：在客户端「设置 → MCP 令牌」新建令牌后，对话框里直接给出下面两种配置，地址和令牌都已填好，点「复制」即可。地址默认是客户端连接服务端用的地址；Agent 要从别处访问（例如客户端走局域网 IP、Agent 走域名）时，在服务端设置环境变量 `TESSERA_PUBLIC_URL`（见 [operations.md](./operations.md)），配置片段和「MCP 地址」都会改用它。

下面以 `https://tessera.example.com/mcp` 为例。本地开发时是 `http://localhost:3000/mcp`。

### Claude Code

```bash
claude mcp add --transport http --scope user tessera https://tessera.example.com/mcp \
  --header "Authorization: Bearer tsr_xxx"
```

`--scope user` 让所有项目都能用；不加时只在当前项目可用。

### Codex

在 `~/.codex/config.toml` 或项目的 `.codex/config.toml` 里：

```toml
[mcp_servers.tessera]
url = "https://tessera.example.com/mcp"
bearer_token_env_var = "TESSERA_MCP_TOKEN"
```

再在启动 Codex 的环境里设置 `TESSERA_MCP_TOKEN=tsr_xxx`（Windows：`setx TESSERA_MCP_TOKEN "tsr_xxx"`，之后新开的终端生效；macOS / Linux：在 `~/.zshrc` 或 `~/.bashrc` 里 `export`）。

以上两种配置方式核对于 2026-12-11 的官方文档：[Claude Code MCP](https://code.claude.com/docs/en/mcp)、[Codex MCP](https://developers.openai.com/codex/mcp)。不支持 claude.ai 网页端，因为它需要 OAuth。

## 3. 工具

| 工具                          | 权限 | 用途                                                                                                                                                                                                                                       |
| ----------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `describe_schema`             | 读   | 对象类型、字段 JSON Schema、枚举取值和写入约定                                                                                                                                                                                             |
| `search_services`             | 读   | 按用途关键词 / 标签 / 分类找服务，默认只返回当前可用的                                                                                                                                                                                     |
| `list_subscriptions`          | 读   | 筛选订阅，返回可用性、待核对项、下一个事件、月均折算；`sort` + `order` 排序（含按月均金额，规则见 [api.md「订阅列表排序」](./api.md#订阅列表排序)），`usage_status_in` 多选使用状态，游标分页，每页带 `status_counts`                      |
| `get_subscription`            | 读   | 订阅详情：日期（含精度）、费用、权益与余额、入口、子服务、提醒、修改历史                                                                                                                                                                   |
| `get_balances`                | 读   | 权益规则、最新余额（数值、性质、观测时间）、已知到期批次                                                                                                                                                                                   |
| `get_upcoming_events`         | 读   | 未来 N 天的扣费、手动续费付款日、到期、截止、额度失效、优惠结束，以及待核对项；扣费事件带 `charge`（这一次的金额、费用性质 `cost`：要付钱 / 权益抵扣 / 免费 / 价格未知、抵扣来源、原价、会不会自动记账），抵扣和免费的一次照常列出但不提醒 |
| `get_spending_summary`        | 读   | 实际支出、月均折算、预计自动扣费 `forecast`、手动续费计划支出 `planned` 分开返回，按原币汇总，可选换算；权益抵扣、免费的一期只计数（`covered_count`、`free_count`）；带统一总览 `overview`                                                 |
| `get_spending_analytics`      | 读   | 按月统计（默认过去 12 + 未来 12 个月）：已付 + 预计 + 计划，按分类 / 订阅 / 币种拆分                                                                                                                                                       |
| `get_billing_calendar`        | 读   | 某个月每天的已付、预计（scheduled）、计划（planned）、overdue、unconfirmed，每条带费用性质 `cost`（权益抵扣、免费的照常列出，不计入合计和笔数，另计 `covered_count`、`free_count`），可叠加到期等事件                                      |
| `get_service_links`           | 读   | 功能、管理、取消续费、定价等入口                                                                                                                                                                                                           |
| `list_reminders`              | 读   | 提醒任务及状态、失败原因；可按状态、渠道、订阅筛选，游标分页                                                                                                                                                                               |
| `list_records` / `get_record` | 读   | 按类型读取原始记录（含 `version`）；`list_records` 带 `with_counts` 时分类、标签、服务、账号附带 `usage_counts`                                                                                                                            |
| `create_record`               | 写   | 新增任意业务对象，可带 `request_id`                                                                                                                                                                                                        |
| `update_record`               | 写   | 部分更新，必须带 `version`                                                                                                                                                                                                                 |
| `delete_record`               | 写   | 归档 / 恢复 / 删除，必须带 `version`                                                                                                                                                                                                       |
| `record_balance`              | 写   | 追加一次余额观测，可带 `request_id`                                                                                                                                                                                                        |
| `set_renewal_status`          | 写   | 更新本系统记录的续费方式 `renewal_mode`（auto / manual / none / not_applicable / unknown），不会向服务商取消                                                                                                                               |

通知渠道（含机器人 Token 等密钥）不开放给 MCP，只能在客户端里配置；`list_reminders` 的 `channel` 是 `in_app` 或通知渠道 ID。

可以通过 `create_record` / `update_record` 写入的对象类型：`categories`、`tags`、`services`、`accounts`、`subscriptions`、`entitlements`、`balance_observations`、`credit_batches`、`payments`、`links`、`use_cases`、`reminder_rules`、`exchange_rates`。

## 4. 行为约定

| 约定     | 说明                                                                                                                                                                                                           |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 记录 ID  | 带类型前缀（`svc_`、`acc_`、`sub_`、`ent_`、`pay_`……），按 ID 定位；名称相同不代表同一条记录                                                                                                                   |
| 部分更新 | 未提交的字段保持原值；显式 `null` 清空；`0` 是明确的零；提交未知字段会报错                                                                                                                                     |
| 乐观锁   | `update_record` / `delete_record` 的 `version` 与当前版本不一致时返回 `version_conflict`，并附带当前记录；重新读取后再改                                                                                       |
| 幂等     | 相同令牌 + 相同 `request_id`：内容相同返回第一次的结果（`replayed: true`），内容不同返回 `idempotency_conflict`。记录保留 7 天                                                                                 |
| 自动记账 | 服务端按周期自动记的付款 `confirmation = auto`，计入实付。不能手动写入 `auto`；改了就变成 `user_confirmed`；删掉表示这一期没扣，之后不再补回。规则见 [产品范围](./product-scope.md#范围调整2026-12-09自动记账) |
| 分页     | 返回 `total`、`has_more`、`next_cursor`；末页 `next_cursor` 为 `null`。翻页期间如果数据有变化，排在当前位置之前的新记录不会出现在后续页，需要从第一页重新查                                                    |
| 未知值   | 不知道就留空或用 `unknown`，不要填 0；余额的 `observed_at` 是实际看到数值的时间                                                                                                                                |
| 续费     | `set_renewal_status` 的返回带 `vendor_action_performed: false`；回复用户时只能说“已更新记录”                                                                                                                   |
| 删除     | 服务、账号、订阅默认归档；仍被引用的对象不会被硬删除，会返回依赖列表；删除分类只会把服务改为未分类                                                                                                             |
| 操作历史 | 每次写入都会记下令牌名称（`MCP · <令牌名>`）、时间和变更内容，在订阅详情的修改历史里可以看到                                                                                                                   |

## 5. 错误

工具出错时返回 `isError: true`，`structuredContent` 为：

```json
{
  "error": {
    "code": "version_conflict",
    "message": "…",
    "retryable": false,
    "details": { "current_version": 3 }
  }
}
```

| `code`                 | 含义                                      | 处理                   |
| ---------------------- | ----------------------------------------- | ---------------------- |
| `validation_failed`    | 输入无效，`details.issues` 列出字段和原因 | 修正字段后重试         |
| `not_found`            | 对象不存在                                | 检查 ID                |
| `version_conflict`     | 记录已被修改                              | 重新读取后再改         |
| `idempotency_conflict` | `request_id` 已用于不同内容               | 换一个 `request_id`    |
| `dependency_conflict`  | 仍被引用，`details.dependents` 列出依赖   | 改用归档，或先处理引用 |
| `forbidden`            | 令牌只有读取权限                          | 换用读写令牌           |
| `internal`             | 服务器内部错误（`retryable: true`）       | 稍后重试               |

令牌无效或已吊销时，连接阶段直接返回 HTTP 401。

## Go 服务端的协议层差异（2026-12-02）

服务端改用官方 Go SDK（`github.com/modelcontextprotocol/go-sdk` v1.9.0）后，工具名、参数 schema、输出结构和鉴权都与原 TS 版一致，以下协议层细节不同，均在 MCP 规范允许范围内：

| 情况                   | Go 版                          | 原 TS 版             |
| ---------------------- | ------------------------------ | -------------------- |
| 调用不存在的工具       | JSON-RPC 错误 -32602，HTTP 400 | 同样的错误，HTTP 200 |
| `GET /mcp`             | 405 纯文本                     | 405 JSON-RPC 错误体  |
| 旧协议版本的 POST 响应 | JSON                           | SSE                  |
| `initialize` 能力      | 多一个 `logging`               | —                    |
| `tools/list`           | 按工具名排序                   | 按注册顺序           |
