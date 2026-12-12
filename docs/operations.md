# 运行与部署说明

> 本文件维护项目如何启动、配置、构建、测试、打包和部署。README 只保留最短入口。

## 环境要求

| 工具                     | 版本                     | 说明                                                                        |
| ------------------------ | ------------------------ | --------------------------------------------------------------------------- |
| Go                       | 1.27.x                   | 服务端（仓库根 `go.mod`）和客户端（`app/go.mod`）                           |
| Node.js                  | 22.18 及以上（本机 26）  | 只给工具链用：Vite+、页面构建、MyGo 读取 `mygo.config.ts`                   |
| pnpm                     | 12.15.0                  | 由根 `package.json` 的 `devEngines` 锁定                                    |
| Vite+                    | 1.4.0                    | 开发依赖，命令为 `vp`                                                       |
| MyGo CLI                 | 1.0.0-beta.10            | 开发依赖 `mygo-cli`，与 `app/go.mod` 里的 `github.com/egoist/mygo` 同版本   |
| WebView2、NSIS           | 系统自带 / MyGo 自动下载 | Windows 客户端和安装包；`vp run mygo:doctor`（在 `app/` 下）检查            |
| Android SDK、NDK、JDK 21 | API 36、NDK 28           | 只有打 Android 包时需要；`keytool`、`apksigner` 来自 JDK 和 SDK build-tools |
| Docker                   | 可选                     | 只有构建部署镜像时需要                                                      |

### 关于 pnpm 版本

仓库锁定 pnpm 12.15。如果全局 `pnpm` 是其他主版本（例如 10.x），不要直接用它在本仓库安装依赖，否则 `node_modules` 会混用不同主版本，导致报错。可以用下面任一方式：

```bash
pnpm dlx pnpm@12.15.0 install      # 临时调用锁定版本
./node_modules/.bin/vp install     # 已安装过一次后，用 Vite+ 调用锁定版本
```

pnpm 工作区只有 `app` 一个包。增加前端依赖时，在 `app/` 下执行 `vp add <pkg>`，版本写入 `pnpm-workspace.yaml` 的 catalog。没有全局 `vp` 时，把 `vp` 换成 `./node_modules/.bin/vp`（`app/` 下是 `../node_modules/.bin/vp`）。

## 服务端

一个二进制 `tessera-server`（`cmd/tessera-server`），同时提供 REST API（`/api`）、MCP（`/mcp`）和提醒调度。不托管任何网页。

```bash
go build -o tessera-server ./cmd/tessera-server        # 或者直接 go run ./cmd/tessera-server

TESSERA_PASSWORD=<至少8个字符> ./tessera-server          # 启动服务（等同 serve），数据在 ./data/tessera.db
./tessera-server seed-demo [--reset]                     # 在 ./data/demo/ 写入演示库，见下文"演示数据"
PORT=3000 ./tessera-server healthcheck                   # 请求本机 /api/health，成功时退出码 0（容器健康检查用）
```

开发时用演示库启动在 3001（不要占用 3000）：

```bash
go run ./cmd/tessera-server seed-demo
TESSERA_DATA_DIR=data/demo PORT=3001 TESSERA_PASSWORD=<至少8个字符> go run ./cmd/tessera-server
```

收到 Ctrl+C / SIGTERM 时先停调度，再等待进行中的请求结束（最多 10 秒），最后关闭数据库。

### 配置

服务端**只读环境变量，不读 `.env` 文件**。本机运行时在命令前写变量，或者 `set -a; . ./my.env; set +a` 导出后再启动；部署时由 compose 的 `env_file` 注入。

| 变量                            | 默认值                                        | 说明                                                                                                                                 |
| ------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `TESSERA_PASSWORD`              | 无（必填）                                    | 访问密码，至少 8 个字符。缺少时服务拒绝启动                                                                                          |
| `TESSERA_DATA_DIR`              | `data`（相对于启动目录）                      | 数据目录：数据库 `tessera.db` 和在线备份 `backups/`                                                                                  |
| `TESSERA_TIMEZONE`              | `Asia/Shanghai`                               | 没有时区的日期按此时区换算；可在客户端设置里覆盖                                                                                     |
| `PORT`                          | `3000`                                        | 监听端口                                                                                                                             |
| `HOST`                          | `127.0.0.1`                                   | 监听地址；容器内为 `0.0.0.0`，手机直连电脑调试时也用它                                                                               |
| `COOKIE_SECURE`                 | `false`                                       | 部署在 HTTPS 反向代理后面时设为 `true`                                                                                               |
| `TESSERA_SCHEDULER_INTERVAL_MS` | `60000`                                       | 提醒调度间隔                                                                                                                         |
| `TESSERA_RATES_AUTO_SYNC`       | `true`                                        | 设为 `false` 关闭自动拉取汇率（仍可在资料页「立即更新」）                                                                            |
| `TESSERA_RATES_URL`             | open.er-api.com 的 USD 接口                   | 以 USD 为基准的汇率接口（open.er-api.com 格式）                                                                                      |
| `TESSERA_RATES_INTERVAL_HOURS`  | `24`                                          | 自动拉取间隔（1–720 小时）；失败后 1 小时内不重试，不覆盖已有汇率                                                                    |
| `TESSERA_BACKUP_INTERVAL_HOURS` | `0`（关闭）                                   | 定时备份间隔（0–720 小时），大于 0 时开启，见[备份与恢复](#备份与恢复)                                                               |
| `TESSERA_BACKUP_KEEP`           | `14`                                          | 保留的自动备份份数（0–1000），0 表示不清理；手动备份不受影响                                                                         |
| `TESSERA_PUBLIC_URL`            | 不设置                                        | 外部 Agent 访问本服务的地址（如 `https://tessera.example.com`），客户端新建 MCP 令牌时生成的接入配置用它；不设置时用客户端连接的地址 |
| `TESSERA_TRUSTED_PROXIES`       | `loopback`（compose 里是 `loopback,private`） | 登录限速取来源地址时跳过的代理：`loopback`、`private`、IP 或 CIDR，逗号分隔                                                          |

外部通知（Telegram、企业微信群机器人、飞书应用机器人、通用 Webhook）不用环境变量，在客户端「设置 → 提醒 → 通知渠道」里添加；密钥存在数据库里，所以数据库文件和备份要按密钥保管（导出的 JSON 不含通知渠道）。2026-12-11 起 `NTFY_URL`、`NTFY_TOKEN` 不再读取，设置了启动时只打印一条提示。

部署用的模板是 `deploy/.env.example`。逐项的校验规则见 [internal/server/README.md](../internal/server/README.md#环境变量)。

### Node 版留下的数据目录

G6 删除 Node 代码前，原来的数据目录原样移出了仓库，放在：

| 位置                                        | 内容                                                                                               |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `C:\Users\Windows\.tessera\data-from-node\` | 原数据目录原样搬出：`tessera.db`、`tessera.db-wal`、`tessera.db-shm`，以及演示库 `demo/tessera.db` |
| `C:\Users\Windows\.tessera\node-server.env` | Node 版本地开发用的环境变量文件（含当时的访问密码），只在本机                                      |

**这里没有业务数据**（2026-12-09 核对：服务、订阅、付款都是 0 条），部署时不需要带上它。真实数据在下面的本机真实库里。

### 本机真实库

| 位置                              | 内容                                                                                                                                              |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `C:\Users\Windows\.tessera\data\` | 真实的订阅数据（2026-12-09 从 Notion 导入）。2026-12-11 已迁到服务器，**从此只当存档**，正式库见 [deploy/README.md](../deploy/README.md#线上实例) |

不要再用这个目录启动服务端，否则本机和服务器两份数据各改各的；要在本机看真实数据，先从服务器取一份备份，用副本启动。演示库 `data/demo` 只放虚构数据，不要往里写真实数据，也不要把真实库放进仓库。

以后要迁移一个已有的数据库时注意：数据可能还在 `tessera.db-wal` 里，**`tessera.db` 和 `tessera.db-wal` 必须放在一起复制**，只复制 `tessera.db` 会丢数据。Go 服务端打开旧库时会自动补上缺少的迁移。在本机试用时先复制一份，用副本启动：`TESSERA_DATA_DIR=<副本目录> TESSERA_PASSWORD=... go run ./cmd/tessera-server`。

## 客户端（MyGo）

`app/` 是 Windows 桌面和 Android 客户端，完整说明见 [app/README.md](../app/README.md)。常用命令（在 `app/` 下执行）：

```bash
vp run mygo:dev             # 开发：Vite 端口 5175，打开「Tessera Dev」窗口（仓库根的 vp run dev 等同）
vp run mygo:android         # 在连着的 Android 手机或模拟器上开发
vp run mygo:doctor          # 检查 Go、WebView2、Android SDK / NDK / JDK
```

开发时先按上文用演示库启动服务端，再在客户端的首次使用页填 `http://127.0.0.1:3001` 和访问密码。手机连服务端：服务端用 `HOST=0.0.0.0` 启动后填电脑的局域网地址，或者 `adb reverse tcp:3001 tcp:3001` 后填 `http://127.0.0.1:3001`。

## 打包

在 `app/` 下执行，产物在 `app/build/`（不入库）。

| 平台    | 命令                        | 产物                                                                                                              |
| ------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Windows | `vp run mygo:build`         | `build/windows-amd64/Tessera.exe` 和安装包 `build/windows-amd64/tessera-setup-<版本>-amd64.exe`（带简体中文界面） |
| Android | `vp run mygo:build:android` | `build/android/tessera-<版本>.apk` 和 `.aab`                                                                      |

图标源文件是 `app/brand/*.svg`，改完在 `app/` 下运行 `go run ./brand` 重新生成 PNG，见 [app/brand/README.md](../app/brand/README.md)。

### Android 正式签名

| 项目   | 位置                                                                                                                             |
| ------ | -------------------------------------------------------------------------------------------------------------------------------- |
| 密钥库 | `C:\Users\Windows\.tessera\android\tessera-release.jks`（PKCS12，别名 `tessera`，RSA 4096，有效期 10000 天）                     |
| 密码   | `C:\Users\Windows\.tessera\android\tessera-release.env`，内容是一行 `MYGO_ANDROID_KEYSTORE_PASSWORD=...`（密钥口令与库口令相同） |
| 换位置 | 设环境变量 `TESSERA_ANDROID_KEYSTORE` 指向别的 `.jks`                                                                            |

打正式签名的包（Git Bash，在 `app/` 下）：

```bash
set -a; . ~/.tessera/android/tessera-release.env; set +a
vp run mygo:build:android
```

`mygo.config.ts` 只在 `MYGO_ANDROID_KEYSTORE_PASSWORD` 有值时才配置密钥库；没导出密码时 MyGo 用调试密钥签名，并打印 `Signed with the debug key` 警告。确认签名：

```bash
"$ANDROID_HOME/build-tools/36.1.0/apksigner.bat" verify --print-certs build/android/tessera-0.1.0.apk
# 证书应为 CN=Tessera, O=Tessera；调试签名是 CN=Android Debug
```

**密钥库丢了会怎样**：Android 只接受同一把密钥签名的更新。密钥库或密码丢失后，新版本无法覆盖安装，只能卸载旧版再装（手机上的本地设置和登录状态会丢，服务端数据不受影响）。请把 `tessera-release.jks` 和 `tessera-release.env` 一起备份到仓库以外的安全位置（例如密码管理器的附件），**不要放进仓库**。

### 自动更新

Windows 版从 GitHub Releases（`Zker67/tessera`）自动更新，0.2.0 起生效（0.1.0 没有更新功能，要手动装一次 0.2.0）。程序侧见 [app/README.md](../app/README.md#自动更新)：按设置 →「版本与更新」里的方式检查（默认启动约 3 秒后检查一次），发现新版本时提示「去更新」，下载更新包、校验签名后替换程序并重启。Android 不能自己更新，新版本的 APK 覆盖安装。

## 发布新版本

更新包用 Ed25519 私钥签名，程序只接受内置公钥（`app/mygo.config.ts` 的 `updates.publicKey`）能验证的包。私钥在本机 `%AppData%\mygo\update-keys\tessera\mygo-update.key`，**不进仓库**，另外在密码管理器里留一份：丢了它，已安装的程序就再也收不到更新；别人拿到它就能给用户推代码。上一层文件夹里的 `mygo-update.key` 和其他子文件夹是别的项目的，不要用，也不要覆盖。Android 安装包用的是另一把密钥（见上文「Android 正式签名」）。

1. 改 `app/mygo.config.ts` 的 `version`（`app/package.json` 的 `version` 跟着改），在仓库根 `CHANGELOG.md` 加同名小节（如 `## 0.3.0`）：它就是更新说明，没有这一节打包会失败。
2. 提交并推送，打上 `v<版本>` 标签并推送。
3. 运行 `bash scripts/release.sh`：检查工作区干净、标签在远端且是当前提交、有更新说明，然后带私钥打包 Windows、正式签名打包 Android，在 GitHub 上建这个版本的草稿 Release，上传安装版、便携版、APK 和自动更新用的两个文件。详见 [scripts/README.md](../scripts/README.md)。不用 `mygo build -upload`，它还会上传 `install.ps1` 和 `SHA256SUMS`。
4. 检查草稿里的文件，再正式发布：`gh release edit v<版本> --repo Zker67/tessera --draft=false --latest`。发布后它成为 latest，已安装的程序读 `releases/latest/download/update-windows-amd64.json` 发现它。

撤回某个版本：把它的 Release 删除或改回草稿，已安装的程序就不再看到它。

测试打包结果的更新：把旧版本的程序文件夹复制到临时目录，设环境变量 `TESSERA_UPDATE_DIR=<新版本的 app/build/windows-amd64>` 运行旧程序，它从这个文件夹读清单和更新包（同样校验签名）。在 `app/` 下运行 `TESSERA_LIVE=1 go test -run GithubFeedLive .`，按程序的方式从 GitHub 取一次最新的清单。

## 测试与构建

```bash
# 仓库根
go vet ./... && go test ./...   # 服务端：真实 SQLite 临时文件、真实 HTTP 服务、MCP 用官方 Go SDK 客户端
gofmt -l .                      # 没有输出才算通过（包括 app/）
vp check                        # 格式化检查 + lint + 类型检查（页面代码、配置、Markdown）
vp check --fix                  # 自动修复格式问题
vp run -r test                  # 页面单元测试（app）
vp run -r build                 # 构建页面（app 产出 dist/）
vp run ready                    # vp 的三项依次执行

# app/ 下
go vet ./... && go test ./...   # 客户端集成测试：自动在仓库根 go run ./cmd/tessera-server 启动一个临时服务端
```

`docs/requirements/` 和 `app/src/mygo.ts`（`mygo generate` 生成）不参与格式化（见根 `vite.config.ts` 的 `fmt.ignorePatterns`）。

仓库根的 `.gitattributes` 让所有文本文件以 LF 检出（本机开着 `core.autocrlf`）；`internal/store/migrations/` 另有规则，禁止任何换行符转换。

### 修改数据库结构

在 `internal/store/migrations/` 追加一份手写的 SQL 迁移，并在 `meta/_journal.json` 末尾登记；已发布的迁移不改，`__drizzle_migrations` 的写法保持不变。服务启动时自动执行。完整步骤见 [internal/store/migrations/README.md](../internal/store/migrations/README.md)。

### 演示数据

想在客户端里看一套完整的虚构数据（与设计原型 `.ui/prototypes/data.js` 一致），用独立的演示库，不碰日常数据库：

```bash
go run ./cmd/tessera-server seed-demo            # 写入 ./data/demo/tessera.db
go run ./cmd/tessera-server seed-demo --reset    # 演示库已存在时删除后重建
TESSERA_DATA_DIR=data/demo PORT=3001 TESSERA_PASSWORD=<至少8个字符> go run ./cmd/tessera-server
```

- 数据目录固定为当前目录下的 `data/demo/`；设置了指向其他目录的 `TESSERA_DATA_DIR` 时拒绝执行，已有演示库时必须加 `--reset`。
- 日期以运行当天为基准平移（原型里的"今天"是 2026-11-02），所以近期事件、提醒和余额陈旧度每次重建都和原型的相对关系一致。
- 内容：13 个订阅（含 Pass 与其附带订阅、试用、待激活、已到期、需核对）、权益与余额观测、额度批次、付款、链接、用途、默认提醒规则外加一条"扣费前 7 天"全局规则、USD→CNY 7.11 汇率。全部通过 `internal/core` 的领域函数写入，操作历史记为"演示数据"。
- 重建前先停掉正在使用演示库的服务（Windows 下文件被占用时无法删除）。

## 部署

线上实例：`https://tessera.zker67.com`（2026-12-11 起），所在服务器、更新和回滚步骤见 [deploy/README.md](../deploy/README.md#线上实例)。

用 `deploy/` 里的 Docker 文件部署，步骤见 [deploy/README.md](../deploy/README.md)。要点：

- 单个容器（`scratch` 镜像里只有 `tessera-server` 和 CA 证书），数据库放在数据卷 `tessera-data`（容器内 `/data`）。本地构建：`docker build -f deploy/Dockerfile .`。
- 端口只绑定 `127.0.0.1`，由反向代理对外提供 HTTPS，并设 `COOKIE_SECURE=true`。
- 登录限速按来源地址计数，`compose.yaml` 默认信任 `loopback,private` 以跳过 Docker 网关；前面套 Cloudflare 橙云时的配置见 [deploy/README.md](../deploy/README.md#真实来源地址)。
- 升级时重新构建并启动，迁移自动执行。

带上现有数据：首次部署要带上[本机真实库](#本机真实库)，不要从空库开始。把 `tessera.db` 和 `tessera.db-wal` 一起复制到服务器，在首次启动前放进数据卷，步骤见 [deploy/README.md](../deploy/README.md#带上现有数据)。也可以先在本机用副本启动 Go 服务端，在客户端"设置 → 数据"里做一次在线备份，得到一个已合并 WAL 的单文件，再上传这个文件。

## 备份与恢复

| 方式                                                  | 内容                                                | 用途                 |
| ----------------------------------------------------- | --------------------------------------------------- | -------------------- |
| 在线备份（客户端"设置 → 数据"或 `POST /api/backup`）  | 完整的数据库文件副本，包含令牌哈希和会话            | 整库恢复             |
| JSON 导出（客户端"设置 → 数据"或 `GET /api/export`）  | 全部业务数据，不含令牌、会话                        | 自己留存、查看或迁移 |
| 定时备份（`TESSERA_BACKUP_INTERVAL_HOURS`，默认关闭） | 与在线备份相同，文件名 `tessera-auto-<UTC 时间>.db` | 不用记着手动点       |

定时备份开启后，服务端启动时检查一次，之后每 30 分钟检查一次：距离最新一份自动备份满一个间隔就备份（按文件名里的时间判断，重启不会重复备份）。超过 `TESSERA_BACKUP_KEEP` 份时删除最旧的自动备份，手动备份不动。

每次在线备份和定时备份，不论成败都记进服务端的备份历史（`backups` 表，保留最近 200 条），客户端「设置 → 数据」显示上次备份或失败原因和最近 10 条记录，换设备也能看到；被定时清理的文件在记录里标「文件已清理」。定时备份失败时也会写服务端日志。备份只写在服务器的数据目录里，异地保存要自己定期取回，例如 `docker compose cp tessera:/data/backups ./backups`。

从备份恢复：停止服务 → 用备份文件替换数据目录里的 `tessera.db`，并删除 `tessera.db-wal`、`tessera.db-shm` → 启动。容器里的做法见 [deploy/README.md](../deploy/README.md#常用操作)。

## 故障排查

| 现象                                                                | 原因与处理                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 启动报"请设置环境变量 TESSERA_PASSWORD"                             | 缺少访问密码，或少于 8 个字符。服务端不读 `.env`，要先导出变量                                                                                                                                                                               |
| `gofmt -l .` 列出一堆文件                                           | 文件被转成了 CRLF。确认仓库根 `.gitattributes` 存在，然后 `git add --renormalize .` 或重新检出                                                                                                                                               |
| `app/` 下 `go test` 第一次很慢                                      | 测试服务端用 `go run ./cmd/tessera-server` 启动，第一次要编译；之后走构建缓存                                                                                                                                                                |
| `vp check` 报 "Expected at least one target file"                   | 仓库不是独立的 git 仓库时，会继承上级目录的 `.gitignore`。确认 `tessera/.git` 存在                                                                                                                                                           |
| pnpm 报 "node_modules was installed with a different major version" | 用了非 12.x 的全局 pnpm，按上文"关于 pnpm 版本"重新安装                                                                                                                                                                                      |
| 安装报 `ERR_PNPM_IGNORED_BUILDS`                                    | pnpm 12 默认拒绝未审核的依赖安装脚本。新依赖确实需要运行脚本时，在 `pnpm-workspace.yaml` 的 `allowBuilds` 里设为 `true`，不需要时设为 `false`（esbuild 已设为 `false`）                                                                      |
| Android 包是调试签名                                                | 打包前没有导出 `MYGO_ANDROID_KEYSTORE_PASSWORD`，见上文"Android 正式签名"                                                                                                                                                                    |
| `mygo build` 报找不到 `vp`                                          | 直接运行了 `mygo build`。用 `vp run mygo:build`，它会把 `node_modules/.bin` 加进 PATH                                                                                                                                                        |
| 通知渠道的提醒状态为"失败"                                          | 设置里该渠道的第二行写着最近一次失败原因，点「发送测试消息」复现。常见原因：Telegram 没先给机器人发过消息、Chat ID 不对；企业微信 Webhook 地址失效；飞书应用没开机器人能力或接收者不在可用范围；服务器连不上对方接口。修好后在提醒上手动重试 |
| 登录提示"尝试次数过多"                                              | 同一来源 10 分钟内失败超过 10 次，等待后再试                                                                                                                                                                                                 |
