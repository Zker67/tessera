# Tessera 客户端（app/）

Tessera 的 MyGo 客户端，覆盖 Windows 桌面和 Android 手机。Go 只负责两件事：

1. **连接与登录**：保存服务地址，用访问密码换取本机设备令牌（`POST /api/auth/app-token`），令牌存进系统凭据库（Windows 凭据管理器 / Android Keystore），退出时吊销并删除。
2. **带令牌转发请求**：页面通过 `API.request` 发请求，Go 带上令牌转发给服务端，交回状态码和原始 JSON。**令牌不进页面。**

另有一个外观绑定（`Appearance`），把跟随系统 / 浅色 / 深色设到窗口上，页面跟着 `prefers-color-scheme` 变；一个系统绑定（`System`），负责用系统浏览器打开入口链接、写剪贴板、把 `/api/export` 的 JSON 存到用户选的位置（Android 走系统的「保存到」）。界面、导航、数据层全在 React 里，一个 Web 窗口，桌面和手机两套布局。REST 合同见 [docs/api.md](../docs/api.md)。

## 目录

| 路径                                | 内容                                                                        |
| ----------------------------------- | --------------------------------------------------------------------------- |
| `main.go`                           | 入口：单实例、读设置、绑定服务、开窗口                                      |
| `services.go`                       | 绑定给页面的服务：`Connection`、`API`、`Appearance`                         |
| `system.go`                         | 绑定 `System`：`OpenURL`（只允许 http/https）、`CopyText`、`ExportData`     |
| `prefs.go`                          | 客户端设置 `settings.json`（服务地址、设备信息、外观；不含令牌）            |
| `window.go`                         | 窗口守卫：只允许站内导航，外链交给系统浏览器，右键菜单只留编辑项            |
| `services_test.go`                  | 集成测试：对真实服务端走一遍登录、请求、退出、令牌失效                      |
| `system_test.go`                    | 导出文件名、拒绝非 http(s) 链接                                             |
| [`internal/`](internal/README.md)   | 内部包：HTTP 客户端、测试用服务端                                           |
| [`resources/`](resources/README.md) | 随应用分发的资源：应用图标 `icon.png`                                       |
| [`brand/`](brand/README.md)         | 图标的 SVG 源文件、Android 自适应图标前景层、栅格化程序（`go run ./brand`） |
| `installer.nsh`                     | Windows 安装程序的简体中文界面（`windows.installerInclude`）                |
| [`src/`](src/README.md)             | React 页面                                                                  |
| `mygo.config.ts`                    | MyGo 配置（名称、标识、开发地址、产物目录、安装程序、Android 图标与签名）   |
| `vite.config.ts`                    | Vite+ 配置和 MyGo / Go 命令（`vp run mygo:*`、`go:*`）                      |
| `build/`、`dist/`、`.mygo/`         | 构建产物，不入库                                                            |

## 常用命令

在 `app/` 下执行（没有全局 `vp` 时用 `../node_modules/.bin/vp`）。依赖由仓库根统一安装，见 [docs/operations.md](../docs/operations.md)。

| 命令                        | 作用                                                                                        |
| --------------------------- | ------------------------------------------------------------------------------------------- |
| `vp run mygo:dev`           | 开发：启动 Vite（端口 5175）并打开「Tessera Dev」窗口，改 Go 代码自动重编译重启             |
| `vp run mygo:build`         | 打包 Windows：`build/windows-amd64/Tessera.exe` 和安装包 `tessera-setup-*.exe`              |
| `vp run mygo:android`       | 在连着的 Android 手机或模拟器上开发（`mygo dev -platform android`）                         |
| `vp run mygo:build:android` | 打包 Android：`build/android/tessera-*.apk` 和 `.aab`（没导出签名密码时用调试签名，见下文） |
| `vp run mygo:generate`      | 改了绑定的 Go 类型或方法后，重新生成 `src/mygo.ts`（dev / build 也会自动生成）              |
| `vp run mygo:doctor`        | 检查 Go、WebView2、Android SDK / NDK / JDK 是否就绪                                         |
| `vp run go:test`、`go:vet`  | Go 集成测试和静态检查                                                                       |
| `vp test`                   | 页面单元测试（票根整理、金额日期格式、表单校验、周期换算、排序、扣费计划、拼图布局等）      |
| `vp run build`              | 只构建页面（`tsc --noEmit` + `vp build`）                                                   |

`vp run mygo:*` 会把 `node_modules/.bin` 加进 PATH；直接运行 `mygo dev` 会因为找不到 `vp` 而失败。

### 连服务端

开发时先在仓库根按 [docs/operations.md](../docs/operations.md#服务端) 启动 Go 服务端（演示库：`go run ./cmd/tessera-server seed-demo` 后用 `TESSERA_DATA_DIR=data/demo PORT=3001`，不要占用 3000），然后在首次使用页填 `http://127.0.0.1:3001` 和访问密码。

手机上：服务端用 `HOST=0.0.0.0` 启动后填电脑的局域网地址，或者 `adb reverse tcp:3001 tcp:3001` 后填 `http://127.0.0.1:3001`。请求由 Go 发出，不受 WebView 的明文 HTTP 限制。

### 测试用服务端

`go test` 默认在仓库根运行 `go run ./cmd/tessera-server`（Go 服务端，第一次要编译），每次用临时数据目录、随机端口和随机密码，不碰真实数据库。要换成编译好的二进制时设置 `TESSERA_TEST_SERVER`（启动命令）和 `TESSERA_TEST_SERVER_DIR`（相对仓库根的工作目录），见 [internal/testserver](internal/testserver/README.md)。

## 打包

### Windows

`vp run mygo:build` 产出 `build/windows-amd64/Tessera.exe` 和安装包 `tessera-setup-<版本>-amd64.exe`。安装程序和卸载程序在中文系统上显示简体中文（`installer.nsh`，与 CuePad、vibe-atlas 相同）。程序图标取自 `resources/icon.png`。

### Android 正式签名

正式签名的密钥库放在仓库外，**仓库里不放密钥库和密码**：

| 项目   | 位置                                                                                                                      |
| ------ | ------------------------------------------------------------------------------------------------------------------------- |
| 密钥库 | `C:\Users\Windows\.tessera\android\tessera-release.jks`（别名 `tessera`）；可用环境变量 `TESSERA_ANDROID_KEYSTORE` 换路径 |
| 密码   | 同目录的 `tessera-release.env`，一行 `MYGO_ANDROID_KEYSTORE_PASSWORD=...`（MyGo 只从这个环境变量读密码）                  |

```bash
set -a; . ~/.tessera/android/tessera-release.env; set +a   # Git Bash，导出密码
vp run mygo:build:android                                   # 产出正式签名的 APK 和 AAB
```

`mygo.config.ts` 只在 `MYGO_ANDROID_KEYSTORE_PASSWORD` 有值时配置 `android.keystore`；没导出时 MyGo 用调试密钥签名，并打印 `Signed with the debug key`。用 `apksigner verify --print-certs` 确认证书是 `CN=Tessera, O=Tessera`，命令见 [docs/operations.md](../docs/operations.md#android-正式签名)。

**密钥库丢了**：Android 只接受同一把密钥签名的更新，丢了之后新版本装不上，只能卸载旧版重装（手机上的本地设置和登录会丢，服务端数据不受影响）。把 `.jks` 和 `.env` 一起备份到仓库以外的安全位置。

Android 8.0 及以上的启动器用自适应图标：前景层 `brand/icon-foreground.png` 叠在 `#29383C` 底色上；更早的系统用 `resources/icon.png`。

### 自动更新

Windows 版从本仓库的 GitHub Releases 自动更新（照 vibe-atlas）：`mygo.config.ts` 的 `updates` 写着公钥和仓库，打包时带上私钥（`MYGO_UPDATER_PRIVATE_KEY`）才会生成更新包和清单，发布步骤见 [docs/operations.md](../docs/operations.md#发布新版本)。

| 位置                 | 职责                                                                                                                                                                                                 |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `updates.go`         | 绑定 `Updates`：读状态、检查、安装、自动检查方式（存在 `settings.json`）。检查失败时重试；github.com 6 秒不响应或出错时改走 GitHub API 取同一个文件；`TESSERA_UPDATE_DIR` 从本地文件夹读更新，测试用 |
| `src/lib/updates.ts` | 跟随 `updateChanged` 事件；发现新版本时提示「去更新」                                                                                                                                                |
| 设置 →「版本与更新」 | 当前版本、检查更新 / 去更新、自动检查（启动时 / 定时 1、6、24 小时 / 不自动检查）                                                                                                                    |

开发模式、不带私钥打包的版本、程序所在的文件夹不能写入时不检查，设置里给「到 GitHub 下载新版本」。Android 不走自更新：新版本用同一把密钥签名后直接覆盖安装。

## 约定

- 宽度 < 720 用手机布局，≥ 720 用桌面布局，Windows 窗口缩窄时也切换（因此窗口最小宽度是 360，而不是设计稿的 1024）。
- 页面状态都在地址里：筛选、选中的订阅、弹层（`?overlay=`）。Android 返回键等于浏览器后退，会先关弹层、再退页面。
- 开发时打开 `/gallery` 能看到全部组件和票根的各种状态（不需要登录，生产构建里没有这一页）。
- 界面外观由用户在真实窗口里确认，不用截图判断。
