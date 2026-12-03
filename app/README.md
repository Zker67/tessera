# Tessera 客户端（app/）

Tessera 的 MyGo 客户端，覆盖 Windows 桌面和 Android 手机。Go 只负责两件事：

1. **连接与登录**：保存服务地址，用访问密码换取本机设备令牌（`POST /api/auth/app-token`），令牌存进系统凭据库（Windows 凭据管理器 / Android Keystore），退出时吊销并删除。
2. **带令牌转发请求**：页面通过 `API.request` 发请求，Go 带上令牌转发给服务端，交回状态码和原始 JSON。**令牌不进页面。**

另有一个外观绑定（`Appearance`），把跟随系统 / 浅色 / 深色设到窗口上，页面跟着 `prefers-color-scheme` 变；一个系统绑定（`System`），负责用系统浏览器打开入口链接、写剪贴板、把 `/api/export` 的 JSON 存到用户选的位置（Android 走系统的「保存到」）。界面、导航、数据层全在 React 里，一个 Web 窗口，桌面和手机两套布局。REST 合同见 [docs/api.md](../docs/api.md)。

## 目录

| 路径                                | 内容                                                                    |
| ----------------------------------- | ----------------------------------------------------------------------- |
| `main.go`                           | 入口：单实例、读设置、绑定服务、开窗口                                  |
| `services.go`                       | 绑定给页面的服务：`Connection`、`API`、`Appearance`                     |
| `system.go`                         | 绑定 `System`：`OpenURL`（只允许 http/https）、`CopyText`、`ExportData` |
| `prefs.go`                          | 客户端设置 `settings.json`（服务地址、设备信息、外观；不含令牌）        |
| `window.go`                         | 窗口守卫：只允许站内导航，外链交给系统浏览器，右键菜单只留编辑项        |
| `services_test.go`                  | 集成测试：对真实服务端走一遍登录、请求、退出、令牌失效                  |
| `system_test.go`                    | 导出文件名、拒绝非 http(s) 链接                                         |
| [`internal/`](internal/README.md)   | 内部包：HTTP 客户端、测试用服务端                                       |
| [`resources/`](resources/README.md) | 应用图标                                                                |
| [`src/`](src/README.md)             | React 页面                                                              |
| `mygo.config.ts`                    | MyGo 配置（名称、标识、开发地址、产物目录）                             |
| `vite.config.ts`                    | Vite+ 配置和 MyGo / Go 命令（`vp run mygo:*`、`go:*`）                  |
| `build/`、`dist/`、`.mygo/`         | 构建产物，不入库                                                        |

## 常用命令

在 `app/` 下执行（没有全局 `vp` 时用 `../node_modules/.bin/vp`）。依赖由仓库根统一安装，见 [docs/operations.md](../docs/operations.md)。

| 命令                        | 作用                                                                                   |
| --------------------------- | -------------------------------------------------------------------------------------- |
| `vp run mygo:dev`           | 开发：启动 Vite（端口 5175）并打开「Tessera Dev」窗口，改 Go 代码自动重编译重启        |
| `vp run mygo:build`         | 打包 Windows：`build/windows-amd64/Tessera.exe` 和安装包 `tessera-setup-*.exe`         |
| `vp run mygo:android`       | 在连着的 Android 手机或模拟器上开发（`mygo dev -platform android`）                    |
| `vp run mygo:build:android` | 打包 Android：`build/android/tessera-*.apk` 和 `.aab`（未配置 keystore 时用调试签名）  |
| `vp run mygo:generate`      | 改了绑定的 Go 类型或方法后，重新生成 `src/mygo.ts`（dev / build 也会自动生成）         |
| `vp run mygo:doctor`        | 检查 Go、WebView2、Android SDK / NDK / JDK 是否就绪                                    |
| `vp run go:test`、`go:vet`  | Go 集成测试和静态检查                                                                  |
| `vp test`                   | 页面单元测试（票根整理、金额日期格式、表单校验、周期换算、排序、扣费计划、拼图布局等） |
| `vp run build`              | 只构建页面（`tsc --noEmit` + `vp build`）                                              |

`vp run mygo:*` 会把 `node_modules/.bin` 加进 PATH；直接运行 `mygo dev` 会因为找不到 `vp` 而失败。

### 连服务端

开发时先在仓库根按 [docs/operations.md](../docs/operations.md) 启动服务端（演示库可用 `TESSERA_DATA_DIR=data/demo PORT=3001`，不要占用 3000），然后在首次使用页填 `http://127.0.0.1:3001` 和访问密码。

手机上：服务端用 `HOST=0.0.0.0` 启动后填电脑的局域网地址，或者 `adb reverse tcp:3001 tcp:3001` 后填 `http://127.0.0.1:3001`。请求由 Go 发出，不受 WebView 的明文 HTTP 限制。

### 测试用服务端

`go test` 默认在 `apps/server` 运行 `node src/index.ts`，每次用临时数据目录、随机端口和随机密码，不读 `.env`、不碰真实数据库。换成 Go 服务端时设置 `TESSERA_TEST_SERVER`（启动命令）和 `TESSERA_TEST_SERVER_DIR`（相对仓库根的工作目录），见 [internal/testserver](internal/testserver/README.md)。

## 约定

- 宽度 < 720 用手机布局，≥ 720 用桌面布局，Windows 窗口缩窄时也切换（因此窗口最小宽度是 360，而不是设计稿的 1024）。
- 页面状态都在地址里：筛选、选中的订阅、弹层（`?overlay=`）。Android 返回键等于浏览器后退，会先关弹层、再退页面。
- 开发时打开 `/gallery` 能看到全部组件和票根的各种状态（不需要登录，生产构建里没有这一页）。
- 界面外观由用户在真实窗口里确认，不用截图判断。
