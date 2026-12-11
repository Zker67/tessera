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

### 真实来源地址

登录和换取 App 令牌按来源地址限速（每 10 分钟 10 次）。服务端从直连地址开始，沿 `X-Forwarded-For` 从右往左跳过 `TESSERA_TRUSTED_PROXIES` 里的代理，第一个不可信的地址就是来源。`compose.yaml` 默认设为 `loopback,private`，因为反向代理经 Docker 网关（私有地址）连进容器；如果不跳过这一跳，所有请求会算成同一个来源，别人试错 10 次密码你也会被锁 10 分钟。

- **反向代理直接面对客户端**（例如 Cloudflare 灰云）：用默认值即可。Caddy 默认不采信客户端发来的 `X-Forwarded-*`，会把 `X-Forwarded-For` 设成直连客户端的地址。
- **前面还有 Cloudflare 橙云**：Caddy 看到的直连地址是 Cloudflare 节点，默认会把 `X-Forwarded-For` 改写成节点地址。要按真实客户端限速，需要两边都信任 Cloudflare 的地址段（<https://www.cloudflare.com/ips/>）：Caddy 全局选项 `servers { trusted_proxies static <Cloudflare 地址段> }`，以及 `.env` 里 `TESSERA_TRUSTED_PROXIES=loopback,private,<同样的地址段>`。不配置时服务照常可用，只是限速按 Cloudflare 节点计数。
  - 另一种做法（线上实例在用）：不改 Caddy 全局和 `.env`，只在 tessera 的站点块里加一个 Cloudflare 地址段的 `remote_ip` 匹配器，匹配时 `header_up X-Forwarded-For {http.request.header.CF-Connecting-IP}`，不匹配的直连请求照常反代、不采信这个头。这样同一台机器上的其他站点不受影响。
- 端口只绑定 `127.0.0.1`。如果改成对外监听，外部请求也会经 Docker 网关进来，`private` 会让伪造的 `X-Forwarded-For` 被采信，这时要把它从列表里去掉。

## 常用操作

| 操作         | 命令                                                                                                                                       |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| 停止         | `docker compose down`（数据卷保留）                                                                                                        |
| 升级         | `git pull && docker compose up -d --build`；启动时会自动执行数据库迁移                                                                     |
| 在线备份     | App“设置 → 备份”，或带登录 Cookie / App 令牌 `POST /api/backup`；副本写在数据卷的 `backups/` 下                                            |
| 定时备份     | 默认关闭；`.env` 设 `TESSERA_BACKUP_INTERVAL_HOURS`（如 `24`）后重启开启，写 `backups/tessera-auto-*.db`，保留份数见 `TESSERA_BACKUP_KEEP` |
| 取出备份文件 | `docker compose cp tessera:/data/backups ./backups`                                                                                        |
| 从备份恢复   | 停止服务 → 把备份文件复制为数据卷里的 `tessera.db`（同时删除旧的 `tessera.db-wal`、`tessera.db-shm`）→ 启动                                |
| 导出 JSON    | `GET /api/export`；不包含访问令牌、会话和 App 设备                                                                                         |

运行镜像是 `scratch`，里面没有 shell，不能 `docker compose exec` 进去操作。恢复备份时用一个临时容器挂载同一个数据卷，例如：

```bash
docker compose down
docker run --rm -v tessera_tessera-data:/data -v "$PWD/backups:/backup" alpine \
  sh -c 'cp /backup/tessera-<时间>.db /data/tessera.db && rm -f /data/tessera.db-wal /data/tessera.db-shm && chown 1000:1000 /data/tessera.db'
docker compose up -d
```

数据卷的实际名称带 compose 项目名前缀（这里是 `tessera_tessera-data`），可以用 `docker volume ls` 确认。备份副本是完整的数据库文件，里面有访问令牌的哈希和会话，请当作敏感文件保管。恢复后原来的 MCP 令牌和 App 设备令牌仍然有效。

## 带上现有数据

首次部署要带上本机的真实库（仓库外，位置见 [docs/operations.md](../docs/operations.md#本机真实库)），不要从空库开始。Node 版留下的数据目录里没有业务数据，不用带。迁移数据库时，`tessera.db` 和 `tessera.db-wal` 必须一起复制（`tessera.db-shm` 不用带）。复制前先停掉本机正在使用这个库的服务端，首次启动前：

1. 把这两个文件复制到服务器上的一个目录，例如 `~/tessera-import/`。
2. `docker volume create tessera_tessera-data` 先建好数据卷（还没启动过服务）。
3. 用临时容器把文件放进数据卷，并交给 uid 1000，然后启动：

   ```bash
   docker run --rm -v tessera_tessera-data:/data -v "$HOME/tessera-import:/import:ro" alpine \
     sh -c 'cp /import/tessera.db /import/tessera.db-wal /data/ && chown 1000:1000 /data/tessera.db /data/tessera.db-wal'
   docker compose up -d --build
   ```

4. 启动时 Go 服务端会合并 WAL、补上缺少的迁移。用客户端登录确认订阅都在，然后在"设置 → 数据"做一次在线备份。

也可以先在本机用这份数据库的副本启动 Go 服务端，做一次在线备份得到一个已合并 WAL 的单文件，再只上传这个文件（复制为数据卷里的 `tessera.db`）。会话、MCP 令牌（`tsr_`）和 App 设备令牌（`tsa_`）都存在数据库里，带过去后继续有效。访问密码不在数据库里，由 `.env` 的 `TESSERA_PASSWORD` 决定。

## 线上实例

2026-12-11 起在个人 VPS 上运行，客户端和 MCP 都连 `https://tessera.zker67.com`。这里只记和仓库有关的事实；服务器登录、Caddy 和 DNS 的操作记录在运维 Skill `ssh-zker67-ops`（`references/vps/racknerd-ffc7e57/services.md`）。

| 项     | 值                                                                                                                                                  |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| 服务器 | RackNerd VPS，`/opt/tessera/`（`docker-compose.yml` + `.env`）；服务器上没有源码，镜像在本机构建后上传                                              |
| 入口   | Cloudflare 橙云 → Caddy（与同机其他站点共用）→ `127.0.0.1:3200` → 容器 `3000`；来源地址的处理见上文「真实来源地址」的另一种做法                     |
| 数据   | 外部数据卷 `tessera_tessera-data`，是**唯一的正式库**；本机 `~/.tessera/data` 从这天起只当存档。定时备份每 24 小时一次，保留 14 份                  |
| `.env` | `TESSERA_PASSWORD`、`COOKIE_SECURE=true`、`TESSERA_PUBLIC_URL=https://tessera.zker67.com`、`TESSERA_TRUSTED_PROXIES=loopback,private`、定时备份两项 |

更新：

```bash
docker build -f deploy/Dockerfile -t tessera:latest .     # 本机，仓库根目录
# 服务器：先留回滚点
docker tag tessera:latest tessera:prev
# 本机上传
docker save tessera:latest | gzip -1 | ssh <服务器> 'gunzip | docker load'
# 服务器
cd /opt/tessera && docker compose up -d                   # 启动时自动执行迁移
```

回滚：服务器上 `docker tag tessera:prev tessera:latest && docker compose up -d`。新版本已经跑过迁移时，旧镜像不一定认得新表结构，先按上文「从备份恢复」用升级前的备份恢复数据库。

## 环境变量

完整列表见 [internal/server/README.md](../internal/server/README.md#环境变量) 和 [docs/operations.md](../docs/operations.md#配置)。
