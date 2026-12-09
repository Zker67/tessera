// Package testserver 为集成测试启动一个真实的 Tessera 服务端。
//
// 默认在仓库根目录运行 `go run ./cmd/tessera-server`（Go 服务端，首次编译较慢，之后走 Go 的构建缓存）。
// 需要换成别的服务端（例如已经编译好的二进制）时，用两个环境变量换掉启动方式，接口合同不变：
//
//	TESSERA_TEST_SERVER      启动命令，按空白切分，例如 "./tessera-server"
//	TESSERA_TEST_SERVER_DIR  工作目录，相对仓库根目录，例如 "."
//
// 每次启动都用新的临时数据目录、随机端口（不会是 3000）和随机访问密码，
// 通过 TESSERA_DATA_DIR、PORT、HOST、TESSERA_PASSWORD 传给服务端；
// 服务端不读取 .env 文件，也不碰真实数据库。
package testserver

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

// Server 是一个正在运行的测试服务端。
type Server struct {
	// URL 是服务地址，例如 http://127.0.0.1:52341。
	URL string
	// Password 是这次启动用的访问密码（随机生成，测试结束即作废）。
	Password string
}

// startTimeout 是等待服务端可用的最长时间；`go run` 首次编译较慢。
const startTimeout = 3 * time.Minute

// Start 启动服务端，等到 /api/health 可用后返回；测试结束时结束整个进程树。
func Start(t testing.TB) *Server {
	t.Helper()
	root, err := repoRoot()
	if err != nil {
		t.Fatal(err)
	}
	args := strings.Fields(os.Getenv("TESSERA_TEST_SERVER"))
	if len(args) == 0 {
		args = []string{"go", "run", "./cmd/tessera-server"}
	}
	dir := os.Getenv("TESSERA_TEST_SERVER_DIR")
	if dir == "" {
		dir = "."
	}
	if !filepath.IsAbs(dir) {
		dir = filepath.Join(root, dir)
	}
	bin, err := exec.LookPath(args[0])
	if err != nil {
		t.Fatalf("找不到启动服务端的命令 %q：%v（可用 TESSERA_TEST_SERVER 指定）", args[0], err)
	}

	port := freePort(t)
	password := randomHex(t, 18)
	data := t.TempDir()

	cmd := exec.Command(bin, args[1:]...)
	cmd.Dir = dir
	cmd.Env = append(cleanEnv(),
		"TESSERA_DATA_DIR="+data,
		"PORT="+strconv.Itoa(port),
		"HOST=127.0.0.1",
		"TESSERA_PASSWORD="+password,
		"TESSERA_SCHEDULER_INTERVAL_MS=3600000",
		"TESSERA_RATES_AUTO_SYNC=false",
	)
	var out syncBuffer
	cmd.Stdout, cmd.Stderr = &out, &out
	prepare(cmd)
	if err := cmd.Start(); err != nil {
		t.Fatalf("启动服务端失败：%v", err)
	}
	exited := make(chan error, 1)
	go func() { exited <- cmd.Wait() }()
	t.Cleanup(func() {
		select {
		case <-exited:
			return
		default:
		}
		killTree(cmd)
		select {
		case <-exited:
		case <-time.After(15 * time.Second):
			t.Logf("服务端进程 %d 没有按时退出", cmd.Process.Pid)
		}
	})

	s := &Server{URL: "http://127.0.0.1:" + strconv.Itoa(port), Password: password}
	deadline := time.Now().Add(startTimeout)
	for {
		if healthy(s.URL) {
			return s
		}
		select {
		case err := <-exited:
			t.Fatalf("服务端提前退出：%v\n%s", err, out.String())
		case <-time.After(150 * time.Millisecond):
		}
		if time.Now().After(deadline) {
			t.Fatalf("服务端 %s 内没有就绪：\n%s", startTimeout, out.String())
		}
	}
}

// repoRoot 从当前目录向上找仓库根目录（有 cmd/tessera-server 的目录）。
func repoRoot() (string, error) {
	dir, err := os.Getwd()
	if err != nil {
		return "", err
	}
	for {
		if _, err := os.Stat(filepath.Join(dir, "cmd", "tessera-server", "main.go")); err == nil {
			return dir, nil
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			return "", errors.New("找不到仓库根目录（cmd/tessera-server/main.go）")
		}
		dir = parent
	}
}

// cleanEnv 去掉会改变服务端行为的变量，避免读到开发机上的配置。
func cleanEnv() []string {
	var env []string
	for _, kv := range os.Environ() {
		name, _, _ := strings.Cut(kv, "=")
		switch upper := strings.ToUpper(name); {
		case strings.HasPrefix(upper, "TESSERA_"), strings.HasPrefix(upper, "NTFY_"),
			upper == "PORT", upper == "HOST", upper == "COOKIE_SECURE":
			continue
		}
		env = append(env, kv)
	}
	return env
}

func freePort(t testing.TB) int {
	t.Helper()
	for range 10 {
		l, err := net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			t.Fatal(err)
		}
		port := l.Addr().(*net.TCPAddr).Port
		l.Close()
		if port != 3000 {
			return port
		}
	}
	t.Fatal("找不到空闲端口")
	return 0
}

func randomHex(t testing.TB, n int) string {
	t.Helper()
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		t.Fatal(err)
	}
	return hex.EncodeToString(b)
}

func healthy(base string) bool {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, base+"/api/health", nil)
	if err != nil {
		return false
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return false
	}
	res.Body.Close()
	return res.StatusCode == http.StatusOK
}

// syncBuffer 收集服务端输出，启动失败时附在错误里。
type syncBuffer struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

func (b *syncBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.Write(p)
}

func (b *syncBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.String()
}
