# 运行与部署说明

> 本文件维护项目如何启动、配置、构建、测试和部署。README 只保留最短入口。

## 环境要求

| 工具    | 版本                    | 说明                                                                          |
| ------- | ----------------------- | ----------------------------------------------------------------------------- |
| Node.js | 26.x（初始化时 26.8.1） | 服务端直接运行 `.ts`（Node 内置类型剥离），日期计算用内置 `Temporal`          |
| pnpm    | 12.15.0                 | 由根 `package.json` 的 `devEngines` 锁定                                      |
| Vite+   | 1.4.0                   | 作为开发依赖安装在仓库内，命令为 `vp`                                         |
| Docker  | 可选                    | 只有构建部署镜像时需要                                                        |
| Flutter | 3.47.x stable           | 只有开发 `apps/app`（Android / Windows 客户端）时需要，见下文"Flutter 客户端" |

### 关于 pnpm 版本

仓库锁定 pnpm 12.15。如果全局 `pnpm` 是其他主版本（例如 10.x），不要直接用它在本仓库安装依赖，否则 `node_modules` 会混用不同主版本，导致报错。可以用下面任一方式：

```bash
pnpm dlx pnpm@12.15.0 install      # 临时调用锁定版本
./node_modules/.bin/vp install     # 已安装过一次后，用 Vite+ 调用锁定版本
```

增加依赖时，在对应工作区目录里执行 `vp add <pkg>`，版本会写入 `pnpm-workspace.yaml` 的 catalog。

## 本地启动

```bash
pnpm dlx pnpm@12.15.0 install             # 首次安装
cp apps/server/.env.example apps/server/.env   # 填写访问密码
vp run dev                                # 同时启动 apps/web（Vite）和 apps/server（端口 3000）
```

打开 Vite 输出的地址，用 `.env` 里的 `TESSERA_PASSWORD` 登录。`/api` 和 `/mcp` 请求由 Vite 代理到 `http://localhost:3000`。数据库默认在 `apps/server/data/tessera.db`，这个目录不入库。

没有全局安装 `vp` 时，把 `vp` 换成 `./node_modules/.bin/vp`（Windows 下为 `node_modules\.bin\vp`）。

只想用一个进程跑起完整应用（和部署时一样），先构建前端，再让服务端托管它：

```bash
vp run --filter @tessera/web build
TESSERA_WEB_DIST=../web/dist vp run --filter @tessera/server start
```

## 配置

服务端从环境变量读取配置；本地开发时会自动读取 `apps/server/.env`（存在时）。

| 变量                            | 默认值                   | 说明                                                          |
| ------------------------------- | ------------------------ | ------------------------------------------------------------- |
| `TESSERA_PASSWORD`              | 无（必填）               | 界面访问密码，至少 8 个字符。缺少时服务拒绝启动               |
| `TESSERA_DATA_DIR`              | `data`（相对于启动目录） | 数据目录：数据库 `tessera.db` 和在线备份 `backups/`           |
| `TESSERA_TIMEZONE`              | `Asia/Shanghai`          | 没有时区的日期按此时区换算；可在界面设置里覆盖                |
| `PORT`                          | `3000`                   | 监听端口                                                      |
| `HOST`                          | `127.0.0.1`              | 监听地址；容器内为 `0.0.0.0`                                  |
| `COOKIE_SECURE`                 | `false`                  | 部署在 HTTPS 反向代理后面时设为 `true`                        |
| `TESSERA_WEB_DIST`              | 无                       | 前端构建产物目录；设置后由服务端托管界面                      |
| `NTFY_URL`                      | 无                       | ntfy topic 完整地址；不设置时 ntfy 渠道的提醒会失败并记录原因 |
| `NTFY_TOKEN`                    | 无                       | 私有 ntfy 服务的访问令牌                                      |
| `TESSERA_SCHEDULER_INTERVAL_MS` | `60000`                  | 提醒调度间隔                                                  |

真实值放在 `.env` 里（不入库），仓库只提供 `apps/server/.env.example` 和 `deploy/.env.example`。

## 测试与构建

```bash
vp check          # 格式化检查 + lint + 类型检查（全仓库）
vp check --fix    # 自动修复格式问题
vp run -r test    # 各工作区测试（core 用真实 SQLite 文件；server 启动真实 HTTP 服务，MCP 用官方 SDK 客户端）
vp run -r build   # 构建（apps/web 产出 dist/）
vp run ready      # 以上三项依次执行
```

`docs/requirements/`、`packages/core/drizzle/`（生成的迁移）和 `apps/app/`（Flutter 工程）不参与格式化（见根 `vite.config.ts` 的 `fmt.ignorePatterns`）。`vp` 命令不覆盖 `apps/app`，它用 Flutter 自己的工具检查。

### 修改数据库结构

```bash
cd packages/core
# 修改 src/db/schema.ts 后：
npx --no-install drizzle-kit generate --name <变更名>
```

新的迁移文件写在 `packages/core/drizzle/`，服务启动时自动执行。

### 演示数据

想在界面或 App 里看一套完整的虚构数据（与设计原型 `plans/2026-11-02-flutter-client/prototypes/data.js` 一致），用独立的演示库，不碰日常数据库：

```bash
cd apps/server
pnpm run seed:demo                 # 写入 data/demo/tessera.db
pnpm run seed:demo -- --reset      # 演示库已存在时删除后重建
TESSERA_DATA_DIR=data/demo PORT=3001 pnpm start   # 用演示库启动（端口按需更换）
```

- 数据目录固定为 `apps/server/data/demo/`；设置了指向其他目录的 `TESSERA_DATA_DIR` 时脚本拒绝执行，已有演示库时必须加 `--reset`。
- 日期以运行当天为基准平移（原型里的"今天"是 2026-11-02），所以近期事件、提醒和余额陈旧度每次重建都和原型的相对关系一致。
- 内容：13 个订阅（含 Pass 与其附带订阅、试用、待激活、已到期、需核对）、权益与余额观测、额度批次、付款、链接、用途、默认提醒规则外加一条"扣费前 7 天"全局规则、USD→CNY 7.11 汇率。全部通过 `@tessera/core` 的领域函数写入，操作历史记为"演示数据"。
- 重建前先停掉正在使用演示库的服务（Windows 下文件被占用时无法删除）。

## Flutter 客户端

`apps/app` 是 Android / Windows 原生客户端，连接上面的服务端。详细说明见 [apps/app/README.md](../apps/app/README.md)。

| 工具        | 说明                                                                                                  |
| ----------- | ----------------------------------------------------------------------------------------------------- |
| Flutter SDK | 3.47.x stable（Dart 3.13）                                                                            |
| Android     | Android SDK（platform 36、build-tools 36.1、NDK 28.2）+ JDK 21                                        |
| Windows     | Visual Studio Build Tools（C++ 桌面开发工作负载）；需要开启 Windows「开发者模式」（插件依赖符号链接） |

```bash
cd apps/app
flutter analyze                 # 静态检查
flutter test                    # 单元 / 组件测试 + 连接真实服务端的集成测试
flutter run -d windows          # 在 Windows 上运行
flutter build apk --debug       # Android 调试包
```

- 集成测试 `test/api_integration_test.dart`、`test/api_full_integration_test.dart` 会用临时数据目录和随机端口自动启动 `apps/server`，不读取 `.env`，结束后清理。
- 手机连接开发服务器：服务端默认只监听 `127.0.0.1`，需要用 `HOST=0.0.0.0` 启动，App 里填电脑的局域网地址（如 `http://192.168.1.10:3000`）。明文 HTTP 只在 debug 构建允许。
- App 用访问密码换取 `tsa_` 开头的设备令牌，保存在系统安全存储里；接口见 [API 说明](./api.md)。

## 部署

用 `deploy/` 里的 Docker 文件部署，步骤见 [deploy/README.md](../deploy/README.md)。要点：

- 单个容器，数据库放在数据卷 `tessera-data`（容器内 `/data`）。
- 端口只绑定 `127.0.0.1`，由反向代理对外提供 HTTPS，并设 `COOKIE_SECURE=true`。
- 升级时重新构建并启动，迁移自动执行。

## 备份与恢复

| 方式                                        | 内容                                     | 用途                 |
| ------------------------------------------- | ---------------------------------------- | -------------------- |
| 在线备份（界面“设置”或 `POST /api/backup`） | 完整的数据库文件副本，包含令牌哈希和会话 | 整库恢复             |
| JSON 导出（`GET /api/export`）              | 全部业务数据，不含令牌、会话             | 自己留存、查看或迁移 |

从备份恢复：停止服务 → 用备份文件替换数据目录里的 `tessera.db`，并删除 `tessera.db-wal`、`tessera.db-shm` → 启动。恢复验证见 [验收记录](../plans/2026-10-23-tessera-v1/90-acceptance.md)。

## 故障排查

| 现象                                                                | 原因与处理                                                                                                                                                              |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 启动报“请设置环境变量 TESSERA_PASSWORD”                             | 缺少访问密码，或少于 8 个字符                                                                                                                                           |
| `vp check` 报 "Expected at least one target file"                   | 仓库不是独立的 git 仓库时，会继承上级目录的 `.gitignore`。确认 `tessera/.git` 存在                                                                                      |
| pnpm 报 "node_modules was installed with a different major version" | 用了非 12.x 的全局 pnpm，按上文“关于 pnpm 版本”重新安装                                                                                                                 |
| 安装报 `ERR_PNPM_IGNORED_BUILDS`                                    | pnpm 12 默认拒绝未审核的依赖安装脚本。新依赖确实需要运行脚本时，在 `pnpm-workspace.yaml` 的 `allowBuilds` 里设为 `true`，不需要时设为 `false`（esbuild 已设为 `false`） |
| ntfy 提醒状态为“失败”                                               | 查看提醒页面的失败原因；常见原因是没有设置 `NTFY_URL`，或 ntfy 服务不可达。恢复后可以手动重试                                                                           |
| 登录提示“尝试次数过多”                                              | 同一来源 10 分钟内失败超过 10 次，等待后再试                                                                                                                            |
