# pages/setup

首次使用页 `/setup`（[.ui/layouts.md](../../../../.ui/layouts.md)「首次使用」）：

1. **服务地址**：交给 Go 的 `Connection.setServer`，检查 `/api/health` 是不是 Tessera 服务，通过后保存。
2. **登录**：访问密码 + 设备名（默认取系统设备名），`Connection.signIn` 换取设备令牌，存进系统凭据库，然后进入近期页。

令牌失效（服务端返回 401）或退出登录后也回到这里，服务地址保留，直接从第 2 步开始，可以点「更换」回第 1 步。错误（连不上、不是 Tessera 服务、密码不对、尝试次数过多）就地显示在输入框下面，文字来自 Go 或服务端。
