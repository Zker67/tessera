// tessera-server 是 Tessera 的服务端（Go 版），对应 apps/server。
//
//	tessera-server                  启动服务（等同 serve）
//	tessera-server serve            启动服务：REST API（/api）、MCP（/mcp）和提醒调度
//	tessera-server seed-demo [--reset]
//	                                在当前目录的 data/demo/ 写入演示库，已存在时需要 --reset
//	tessera-server healthcheck      请求本机 /api/health，用于容器健康检查
//
// 配置全部来自环境变量，见 internal/server/config.go 和 deploy/.env.example。
package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"syscall"
	"time"

	// 强制使用嵌入的时区数据库：运行镜像里没有系统 zoneinfo
	_ "time/tzdata"

	"github.com/Zker67/tessera/internal/core"
	"github.com/Zker67/tessera/internal/demo"
	"github.com/Zker67/tessera/internal/server"
	"github.com/Zker67/tessera/internal/store"
)

func main() {
	args := os.Args[1:]
	cmd := "serve"
	if len(args) > 0 {
		cmd, args = args[0], args[1:]
	}
	var err error
	switch cmd {
	case "serve":
		err = serve()
	case "seed-demo":
		err = seedDemo(args)
	case "healthcheck":
		err = healthcheck()
	case "-h", "--help", "help":
		fmt.Println("用法：tessera-server [serve | seed-demo [--reset] | healthcheck]")
		return
	default:
		err = fmt.Errorf("未知的子命令 %q。用法：tessera-server [serve | seed-demo [--reset] | healthcheck]", cmd)
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func serve() error {
	cfg, err := server.LoadConfig(nil)
	if err != nil {
		return err
	}
	for _, w := range cfg.Warnings {
		log.Print(w)
	}
	db, err := store.Open(cfg.DatabaseFile)
	if err != nil {
		return err
	}
	defer db.Close()
	if err := core.EnsureDefaultReminderRules(core.NewCtx(db, core.System)); err != nil {
		return err
	}
	srv := server.New(db, cfg)
	scheduler := srv.StartScheduler(nil)
	defer scheduler.Stop()

	ln, err := net.Listen("tcp", net.JoinHostPort(cfg.Host, strconv.Itoa(cfg.Port)))
	if err != nil {
		return err
	}
	port := ln.Addr().(*net.TCPAddr).Port
	log.Printf("tessera server listening on http://%s:%d", cfg.Host, port)
	log.Printf("database: %s", cfg.DatabaseFile)
	log.Print("只提供 /api 和 /mcp，不托管前端")

	httpServer := &http.Server{Handler: srv, ReadHeaderTimeout: 60 * time.Second}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	errc := make(chan error, 1)
	go func() { errc <- httpServer.Serve(ln) }()
	select {
	case err := <-errc:
		if !errors.Is(err, http.ErrServerClosed) {
			return err
		}
	case <-ctx.Done():
		// 优雅停止：先停调度，再停止接收新请求并等待进行中的请求结束，最后关闭数据库
		scheduler.Stop()
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if err := httpServer.Shutdown(shutdownCtx); err != nil {
			return err
		}
	}
	return nil
}

func seedDemo(args []string) error {
	reset := false
	for _, a := range args {
		switch a {
		case "--reset":
			reset = true
		default:
			return fmt.Errorf("seed-demo 不认识参数 %q（只支持 --reset）", a)
		}
	}
	cwd, err := os.Getwd()
	if err != nil {
		return err
	}
	return demo.Run(demo.Options{Cwd: cwd, DataDir: os.Getenv("TESSERA_DATA_DIR"), Reset: reset, Now: time.Now(), Out: os.Stdout})
}

// healthcheck 请求 http://127.0.0.1:$PORT/api/health，200 时退出码为 0。
func healthcheck() error {
	port := os.Getenv("PORT")
	if port == "" {
		port = "3000"
	}
	client := &http.Client{Timeout: 3 * time.Second}
	res, err := client.Get("http://127.0.0.1:" + port + "/api/health")
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("健康检查返回 HTTP %d", res.StatusCode)
	}
	return nil
}
