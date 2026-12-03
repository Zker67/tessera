# deploy

Tessera 的部署文件：一个 Docker 镜像，里面只有一个 Go 二进制（`cmd/tessera-server`），同时提供 REST API、`/mcp` 端点和提醒调度。不再托管 Web 界面。数据库是一个 SQLite 文件，放在数据卷里。

## 文件

| 文件           | 说明                                                                                            |
| -------------- | ----------------------------------------------------------------------------------------------- |
| `Dockerfile`   | 多阶段构建：`CGO_ENABLED=0` 编译 → `scratch` 运行镜像，只放二进制和 CA 证书，时区数据编进二进制 |
| `compose.yaml` | 单服务 + 数据卷 `tessera-data`，端口只绑定 `127.0.0.1`                                          |
| `.env.example` | 环境变量模板，复制为 `deploy/.env` 后填写                                                       |

镜像以 uid 1000 运行，数据目录 `/data`，健康检查用 `tessera-server healthcheck` 请求本机 `/api/health`。

## 在服务器上部署

```bash
git clone <仓库地址> tessera && cd tessera/deploy
cp .env.example .env            # 填写 TESSERA_PASSWORD（至少 8 个字符）等
docker compose up -d --build    # 构建并后台启动
docker compose logs -f          # 查看日志
docker compose ps               # 健康状态应为 healthy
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
| 在线备份     | App“设置 → 备份”，或带登录 Cookie / App 令牌 `POST /api/backup`；副本写在数据卷的 `backups/` 下             |
| 取出备份文件 | `docker compose cp tessera:/data/backups ./backups`                                                         |
| 从备份恢复   | 停止服务 → 把备份文件复制为数据卷里的 `tessera.db`（同时删除旧的 `tessera.db-wal`、`tessera.db-shm`）→ 启动 |
| 导出 JSON    | `GET /api/export`；不包含访问令牌、会话和 App 设备                                                          |

运行镜像是 `scratch`，里面没有 shell，不能 `docker compose exec` 进去操作。恢复备份时用一个临时容器挂载同一个数据卷，例如：

```bash
docker compose down
docker run --rm -v tessera_tessera-data:/data -v "$PWD/backups:/backup" alpine \
  sh -c 'cp /backup/tessera-<时间>.db /data/tessera.db && rm -f /data/tessera.db-wal /data/tessera.db-shm && chown 1000:1000 /data/tessera.db'
docker compose up -d
```

数据卷的实际名称带 compose 项目名前缀（这里是 `tessera_tessera-data`），可以用 `docker volume ls` 确认。备份副本是完整的数据库文件，里面有访问令牌的哈希和会话，请当作敏感文件保管。恢复后原来的 MCP 令牌和 App 设备令牌仍然有效。

## 带上现有数据

现有的真实数据库（Node 版时期留下的，表结构与 Go 版相同）在本机 `C:\Users\Windows\.tessera\data-from-node\`，见 [docs/operations.md](../docs/operations.md#真实数据)。大部分数据在 `tessera.db-wal` 里，`tessera.db` 和 `tessera.db-wal` 必须一起复制（`tessera.db-shm` 不用带）。首次部署时：

1. 把这两个文件复制到服务器上的一个目录，例如 `~/tessera-import/`。
2. `docker volume create tessera_tessera-data` 先建好数据卷（还没启动过服务）。
3. 用临时容器把文件放进数据卷，并交给 uid 1000，然后启动：

   ```bash
   docker run --rm -v tessera_tessera-data:/data -v "$HOME/tessera-import:/import:ro" alpine \
     sh -c 'cp /import/tessera.db /import/tessera.db-wal /data/ && chown 1000:1000 /data/tessera.db /data/tessera.db-wal'
   docker compose up -d --build
   ```

4. 启动时 Go 服务端会合并 WAL、补上缺少的迁移。用客户端登录确认订阅都在，然后在"设置 → 数据"做一次在线备份。

也可以先在本机用这份数据的副本启动 Go 服务端，做一次在线备份得到一个已合并 WAL 的单文件，再只上传这个文件（复制为数据卷里的 `tessera.db`）。会话、MCP 令牌（`tsr_`）和 App 设备令牌（`tsa_`）都存在数据库里，带过去后继续有效。访问密码不在数据库里，由 `.env` 的 `TESSERA_PASSWORD` 决定。

## 环境变量

完整列表见 [internal/server/README.md](../internal/server/README.md#环境变量) 和 [docs/operations.md](../docs/operations.md#配置)。
