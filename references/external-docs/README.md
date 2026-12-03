# 外部文档

> 本目录记录外部官方文档、标准、教程、论文或资料站点。

## 建议结构

重要资料可以按来源建子目录：

```text
references/external-docs/
├── README.md
└── source-slug/
    ├── README.md        # 来源、版本、许可、适用范围
    ├── structure.md     # 上游文档结构或目录摘要
    ├── notes.md         # 与当前项目相关的摘录和判断
    └── snapshots/       # 可选，小段合规摘录或本地生成摘要
```

只是一条轻量链接时，可以先登记在下面的表格；值得长期跟踪时再建子目录。

## 文档索引

| 名称                             | 来源                                                      | 版本/日期                                         | 用途                                                                 | 状态   |
| -------------------------------- | --------------------------------------------------------- | ------------------------------------------------- | -------------------------------------------------------------------- | ------ |
| Vite+ Guide                      | https://viteplus.dev/guide/                               | 1.4.0；2026-10-23 查阅                            | `vp create` 模板、monorepo、`vp run`、`fmt` 配置                     | 已采纳 |
| Announcing Vite+ Beta            | https://voidzero.dev/posts/announcing-vite-plus-beta      | 2026-07-02                                        | 确认 Vite+ 发布状态                                                  | 已参考 |
| TypeScript 7.0 发布报道（InfoQ） | https://www.infoq.com/news/2026/08/typescript-7-released/ | 2026-08                                           | 确认 TS 7 已正式发布                                                 | 已参考 |
| MCP TypeScript SDK               | https://github.com/modelcontextprotocol/typescript-sdk    | v2.3.1；2026-10-23 查阅                           | `@modelcontextprotocol/express`、`requireBearerAuth`、`registerTool` | 已采纳 |
| Drizzle ORM：SQLite 入门         | https://orm.drizzle.team/docs/get-started-sqlite          | 2026-10-23 查阅（文档以 `drizzle-orm@rc` 为主）   | better-sqlite3 驱动接入方式、`drizzle-kit generate` 迁移             | 已采纳 |
| Node.js `node:sqlite`            | https://nodejs.org/api/sqlite.html                        | Node 26.8.1 文档，Stability 1.2 Release candidate | 评估内置 SQLite，暂不采用                                            | 未采纳 |
| shadcn/ui Vite 安装              | https://ui.shadcn.com/docs/installation/vite              | shadcn 4.22.1                                     | Tailwind、`@` 别名、`init -b base -p nova`                           | 已采纳 |
| Animate UI                       | https://animate-ui.com/                                   | 2026-10-23 查阅                                   | 前端动画组件（通过 shadcn registry 安装）                            | 已采纳 |
| Claude Code：MCP                 | https://code.claude.com/docs/en/mcp                       | 2026-10-23 查阅                                   | `claude mcp add --transport http` 与 Bearer 头配置                   | 已采纳 |
| Codex：MCP                       | https://developers.openai.com/codex/mcp                   | 2026-10-23 查阅                                   | `config.toml` 中 `url` 与 `bearer_token_env_var`                     | 已采纳 |
| ntfy：Publishing                 | https://docs.ntfy.sh/publish/                             | 2026-10-23 查阅                                   | HTTP 发布、`title` / `tags` 查询参数、Bearer 访问令牌                | 已采纳 |

## 采纳记录

- Vite+ monorepo 模板 → 仓库根配置（`pnpm-workspace.yaml`、`vite.config.ts`），见 [技术选型](../../docs/architecture/tech-stack.md)。
- shadcn `base-nova`、Animate UI → 原用于 `apps/web`（已于 G6 下线，见提交 `bf6b048`）；现由 MyGo 客户端沿用，见 [app/src/components/ui/README.md](../../app/src/components/ui/README.md)。
- MCP TypeScript SDK v2 → 原用于 Node 版 `apps/server/src/mcp.ts`（提交 `bf6b048`）；现服务端改用 Go SDK，见 [MCP 接入说明](../../docs/mcp.md)。客户端配置写法仍见该文。
- Drizzle ORM、`node:sqlite` → 只用于 Node 版；Go 版沿用 drizzle 生成的迁移 SQL，见 [internal/store/README.md](../../internal/store/README.md)。
