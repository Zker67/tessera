# internal/testserver

给 Go 集成测试启动一个真实的 Tessera 服务端：`testserver.Start(t)` 返回地址和这次的访问密码，测试结束时结束整个进程树。

- 默认在仓库根目录运行 `go run ./cmd/tessera-server`（Go 服务端）。第一次要编译，之后走 Go 的构建缓存；等待就绪的上限是 3 分钟。
- 每次都用新的临时数据目录、随机端口（不会是 3000）和随机访问密码，通过环境变量传给服务端；会去掉开发机上 `TESSERA_*`、`NTFY_*`、`PORT`、`HOST`、`COOKIE_SECURE` 这些变量。服务端不读 `.env`，不碰真实数据库。
- 需要换成别的服务端（例如已经编译好的二进制）时，接口合同不变，只换启动方式：

| 环境变量                  | 作用                     | 例子               |
| ------------------------- | ------------------------ | ------------------ |
| `TESSERA_TEST_SERVER`     | 启动命令（按空白切分）   | `./tessera-server` |
| `TESSERA_TEST_SERVER_DIR` | 工作目录，相对仓库根目录 | `.`                |

`proc_windows.go` / `proc_other.go` 分别用 `taskkill /T` 和进程组结束服务端及其子进程（`go run` 会再启动一个编译出来的程序）。
