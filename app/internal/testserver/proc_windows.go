package testserver

import (
	"os/exec"
	"strconv"
)

func prepare(*exec.Cmd) {}

// killTree 结束服务端和它启动的子进程（例如 `go run` 编译出的程序）。
func killTree(cmd *exec.Cmd) {
	if err := exec.Command("taskkill", "/T", "/F", "/PID", strconv.Itoa(cmd.Process.Pid)).Run(); err != nil {
		_ = cmd.Process.Kill()
	}
}
