# deploy

Tessera 的部署文件：一个 Docker 镜像，里面跑一个 Node 进程，同时提供 Web 界面、REST API、`/mcp` 端点和提醒调度。数据库是一个 SQLite 文件，放在数据卷里。

## 文件

| 文件           | 说明                                                                     |
| -------------- | ------------------------------------------------------------------------ |
| `Dockerfile`   | 多阶段构建：构建前端 → 安装服务端运行依赖（含 better-sqlite3）→ 运行镜像 |
| `compose.yaml` | 单服务 + 数据卷 `tessera-data`，端口只绑定 `127.0.0.1`                   |
| `.env.example` | 环境变量模板，复制为 `deploy/.env` 后填写                                |

## 在服务器上部署

```bash
git clone <仓库地址> tessera && cd tessera/deploy
cp .env.example .env            # 填写 TESSERA_PASSWORD 等
docker compose up -d --build    # 构建并后台启动
docker compose logs -f          # 查看日志
```

服务默认监听 `127.0.0.1:3000`。需要用反向代理对外提供 HTTPS，并把 `.env` 里的 `COOKIE_SECURE` 改为 `true`。Caddy 示例：

```text
tessera.example.com {
  reverse_proxy 127.0.0.1:3000
}
```

## 常用操作

| 操作         | 命令                                                                                                        |
| ------------ | ----------------------------------------------------------------------------------------------------------- |
| 停止         | `docker compose down`（数据卷保留）                                                                         |
| 升级         | `git pull && docker compose up -d --build`；启动时会自动执行数据库迁移                                      |
| 在线备份     | 界面“设置 → 备份”，或 `curl -X POST` 调用 `/api/backup`（需要登录）；副本写在数据卷的 `backups/` 下         |
| 取出备份文件 | `docker compose cp tessera:/data/backups ./backups`                                                         |
| 从备份恢复   | 停止服务 → 把备份文件复制为数据卷里的 `tessera.db`（同时删除旧的 `tessera.db-wal`、`tessera.db-shm`）→ 启动 |
| 导出 JSON    | 界面“设置 → 导出”，或 `GET /api/export`；不包含访问令牌和会话                                               |

备份副本是完整的数据库文件，里面有访问令牌的哈希和会话，请当作敏感文件保管。恢复后原来的 MCP 令牌仍然有效。

## 环境变量

完整列表见 [docs/operations.md](../docs/operations.md#配置)。
