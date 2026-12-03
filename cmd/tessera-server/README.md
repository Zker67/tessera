# cmd/tessera-server

Tessera 服务端：一个二进制同时提供 REST API（`/api`）、MCP（`/mcp`）和提醒调度。业务逻辑在 [`internal/server`](../../internal/server/README.md) 和 [`internal/core`](../../internal/core/README.md)。

```sh
go build -o tessera-server ./cmd/tessera-server

TESSERA_PASSWORD=至少8个字符 ./tessera-server          # 启动服务（等同 serve）
./tessera-server seed-demo [--reset]                     # 在 ./data/demo/ 写入演示库
PORT=3000 ./tessera-server healthcheck                   # 请求本机 /api/health，成功时退出码 0
```

- 环境变量见 [`internal/server/README.md`](../../internal/server/README.md)；不读取 `.env` 文件。
- 收到 SIGINT / SIGTERM 时先停止提醒调度，再等待进行中的请求结束（最多 10 秒），最后关闭数据库。
- 引入 `time/tzdata`：时区数据库嵌入在二进制里，运行环境不需要系统 zoneinfo。
- 启动失败（例如访问密码少于 8 个字符、端口无效）时把原因打印到标准错误并以退出码 1 结束。
