# 订阅与权益管理软件需求包

版本：1.0　整理日期：2026-10-23　语言：简体中文

本包供 Codex 等开发 Agent 阅读和实施，内容为产品需求、使用形态、字段、业务规则、通用 MCP 能力和验收标准。它不含应用代码、真实订阅资料或账号凭证。

## 用户明确要求

1. 管理订阅的名字、分类、到期时间、积分及数量、滚存、取消续费入口、功能入口和具体用途场景。
2. 保留现有台账中的费用、币种、套餐、订阅方式、订阅状态、有效期、滚存月数和软件关联。
3. 软件具有前端和后端，服务可部署，支持多平台。
4. 提供通用 MCP，方便外部 Agent 读取、搜索、新增、修改和删除业务记录。
5. 本包只定义需求和形态。技术栈、编程语言、框架、数据库、部署厂商及具体客户端实现均未指定。

资料从哪里取得、外部 Agent 如何搬运资料，由用户自己的工作流程决定。软件提供通用读写能力即可，不需要感知来源系统，也不需要内置特定来源集成、迁移 Agent 或专用迁移平台。

## 阅读顺序

| 文件 | 用途 |
| --- | --- |
| [AGENTS.md](AGENTS.md) | 开发 Agent 的任务边界与实施要求 |
| [START_HERE_PROMPT.md](START_HERE_PROMPT.md) | 可直接复制给开发 Agent 的启动任务 |
| [docs/01_product_requirements.md](docs/01_product_requirements.md) | 产品目标、范围与功能需求 |
| [docs/02_product_shape_and_flows.md](docs/02_product_shape_and_flows.md) | 多端形态、页面与关键流程 |
| [docs/03_data_dictionary.md](docs/03_data_dictionary.md) | 业务对象、字段及原台账字段的归属 |
| [docs/04_business_rules.md](docs/04_business_rules.md) | 状态、费用、Pass、额度和滚存规则 |
| [docs/05_mcp_capabilities.md](docs/05_mcp_capabilities.md) | 面向外部 Agent 的通用 MCP 读写能力 |
| [docs/06_acceptance_criteria.md](docs/06_acceptance_criteria.md) | 可观察的业务结果与验收用例 |
| [docs/07_delivery_phases.md](docs/07_delivery_phases.md) | 分阶段实施及完成标准 |
| [docs/08_open_decisions.md](docs/08_open_decisions.md) | 开发时需要确定的形态选择 |
| [docs/09_requirement_traceability.md](docs/09_requirement_traceability.md) | 原始要求的覆盖对应 |

## 如何解释需求

- **明确要求**：用户直接提出，必须满足，除非用户后续修改。
- **建议首版或建议默认**：为形成完整可用产品补充的行为规则，可采用等效设计。
- **后续增强**：不作为首版默认验收门槛。
- **待定**：由用户和实施 Agent 在开发时确定，不代表本包已经作出选择。

具体对象名、工具名和字段拆分用于说明业务含义，可以按实际工程映射。文档中的数值示例均为虚构数据。用户最新指令优先于任何前序方案；具体技术建议不属于本包约束。

## 首版结果

用户能够在约定的多个平台访问同一份订阅资料，通过界面或 MCP 管理服务、权益、费用、时间和入口，并获得清楚的状态与余额信息。建议同时完成提醒及基本的数据保护和运行维护能力。

仅有模拟页面、临时数据或接口示意，不能单独视为完成带前后端、可部署、多平台、支持 MCP 的产品。

文档采用 UTF-8 Markdown，文件名使用英文，正文采用中文，便于不同系统和开发工具读取。
