# @tessera/server

Tessera 的服务进程。一个 Express 进程负责：

| 能力                                                   | 位置                                                     |
| ------------------------------------------------------ | -------------------------------------------------------- |
| 访问密码登录与会话（`/api/auth/*`）                    | `src/app.ts`                                             |
| 界面使用的 REST API（`/api/*`）                        | `src/routes.ts`，接口见 [docs/api.md](../../docs/api.md) |
| MCP 端点（`/mcp`，Streamable HTTP + Bearer 令牌）      | `src/mcp.ts`，工具见 [docs/mcp.md](../../docs/mcp.md)    |
| 提醒调度与 ntfy 发送                                   | `src/scheduler.ts`                                       |
| 托管 `apps/web` 构建产物（设置 `TESSERA_WEB_DIST` 时） | `src/app.ts`                                             |

路由和 MCP 工具只做参数转换和鉴权，业务规则全部在 `@tessera/core`。

## 运行

由 Node 直接运行 TypeScript 源码（Node 内置类型剥离），不打包。存在 `.env` 时会自动读取（模板见 `.env.example`）。

```bash
cp .env.example .env   # 填写 TESSERA_PASSWORD
vp run dev             # node --env-file-if-exists=.env --watch src/index.ts
vp run start           # 不监听文件变化
vp test                # 集成测试：真实 HTTP 服务、MCP SDK 客户端、本地 ntfy 模拟服务
```

环境变量的完整列表见 [docs/operations.md](../../docs/operations.md#配置)。
