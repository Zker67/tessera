# internal/remote

访问 Tessera 服务端的 HTTP 客户端，由 `services.go` 调用。走系统代理（MyGo 的 `netproxy`），本机地址直连。

| 函数 / 类型        | 作用                                                                                                      |
| ------------------ | --------------------------------------------------------------------------------------------------------- |
| `NormalizeBaseURL` | 整理用户填的服务地址：没写协议时补 `https://`，去掉查询串、末尾的 `/` 和 `/api`，拒绝带用户名密码的地址   |
| `Client.Health`    | `GET /api/health`，确认地址上是 Tessera 服务                                                              |
| `Client.AppToken`  | `POST /api/auth/app-token`，用访问密码换取设备令牌                                                        |
| `Client.Logout`    | 用令牌调用 `POST /api/auth/logout`，吊销本机设备（令牌已失效也算成功）                                    |
| `Client.Do`        | 转发页面的请求：只允许 `/api/` 下的路径和 GET / POST / PATCH / PUT / DELETE，换令牌和登录接口不对页面开放 |
| `NetError`         | 请求没发出去（断网、地址错、证书无效），说明是给用户看的中文                                              |
| `StatusError`      | 服务端返回的错误体 `{ error: { code, message, retryable } }`                                              |

测试：`remote_test.go` 对真实服务端检查地址整理、路径限制、换令牌、吊销后 401 等。
