//go:build !windows

package testserver

import (
	"os/exec"
	"syscall"
	"time"
)

// prepare 让服务端自成一个进程组，结束时连同子进程一起结束。
func prepare(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
}

func killTree(cmd *exec.Cmd) {
	pgid := -cmd.Process.Pid
	_ = syscall.Kill(pgid, syscall.SIGTERM)
	time.AfterFunc(5*time.Second, func() { _ = syscall.Kill(pgid, syscall.SIGKILL) })
}
