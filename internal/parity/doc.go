// Package parity 是 Node 版与 Go 版业务核心的对照工具。
//
// 对照测试默认跳过，设置 TESSERA_PARITY=1 后运行（需要 node 和仓库里已安装的 node_modules）：
//
//	TESSERA_PARITY=1 go test ./internal/parity -run TestParity -v
//
// TESSERA_PARITY_DB 可指定快照库，默认是系统临时目录下的 tessera-parity/demo-snapshot.db。
// 快照只读不写：两端各自在临时目录里的副本上运行。用例见 cases.json，Node 端见 node/dump-views.ts。
package parity
