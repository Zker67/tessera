package core

import (
	"context"
	"database/sql"
	"fmt"
	"time"

	"github.com/Zker67/tessera/internal/store"
)

// 操作入口：界面（含原生 App）、MCP、系统（调度器等）。
const (
	ChannelUI     = "ui"
	ChannelMCP    = "mcp"
	ChannelSystem = "system"
)

// Actor 是操作者。ID 用于幂等和操作历史的身份：界面为 "owner"，MCP 为令牌 ID；
// Label 写进操作历史，例如 "MCP · 令牌名"。
type Actor struct {
	Channel string `json:"channel"`
	ID      string `json:"id"`
	Label   string `json:"label"`
}

var (
	// Owner 是界面上的使用者本人。
	Owner = Actor{Channel: ChannelUI, ID: "owner", Label: "本人（界面）"}
	// System 是系统自身（调度器、启动初始化）。
	System = Actor{Channel: ChannelSystem, ID: "system", Label: "系统"}
)

// Ctx 是一次操作的执行上下文：数据库、操作者、时钟。
//
// 一个 Ctx 只在一个 goroutine 里使用（例如一个 HTTP 请求）。事务期间所有查询都走同一个事务；
// 嵌套的事务调用并入最外层事务（Node 版的嵌套事务出错时同样整体回滚）。
type Ctx struct {
	db    *store.DB
	Actor Actor
	clock func() time.Time
	goctx context.Context
	tx    *sql.Tx
}

// CtxOption 配置 Ctx。
type CtxOption func(*Ctx)

// WithClock 指定时钟（测试用固定时间）。
func WithClock(now func() time.Time) CtxOption { return func(c *Ctx) { c.clock = now } }

// WithContext 指定 context.Context（用于取消和超时）。
func WithContext(goctx context.Context) CtxOption { return func(c *Ctx) { c.goctx = goctx } }

// NewCtx 创建执行上下文，对应 Node 版 createCtx(handle, actor, { now })。
func NewCtx(db *store.DB, actor Actor, opts ...CtxOption) *Ctx {
	c := &Ctx{db: db, Actor: actor, clock: time.Now, goctx: context.Background()}
	for _, o := range opts {
		o(c)
	}
	return c
}

// As 返回使用另一个操作者、共享数据库和时钟的新 Ctx（不共享事务）。
func (c *Ctx) As(actor Actor) *Ctx {
	return &Ctx{db: c.db, Actor: actor, clock: c.clock, goctx: c.goctx}
}

// DB 返回数据库。
func (c *Ctx) DB() *store.DB { return c.db }

// Context 返回 context.Context。
func (c *Ctx) Context() context.Context { return c.goctx }

// Now 返回当前时间（UTC）。
func (c *Ctx) Now() time.Time { return c.clock().UTC() }

// nowString 是 Temporal.Instant#toString 格式的当前时间。
func (c *Ctx) nowString() string { return FormatInstant(c.Now()) }

// Settings 读取当前设置。
func (c *Ctx) Settings() (AppSettings, error) { return getSettings(c) }

type querier interface {
	ExecContext(ctx context.Context, query string, args ...any) (sql.Result, error)
	QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error)
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
}

// q 返回当前的执行者：事务中为事务，否则为数据库。
// 数据库只有一个连接，事务期间绕过事务直接查库会死锁，所以领域代码一律通过 q 访问。
func (c *Ctx) q() querier {
	if c.tx != nil {
		return c.tx
	}
	return c.db.SQL()
}

func (c *Ctx) exec(query string, args ...any) (sql.Result, error) {
	res, err := c.q().ExecContext(c.goctx, query, args...)
	if err != nil {
		return nil, fmt.Errorf("执行 SQL 失败: %w", err)
	}
	return res, nil
}

// InTx 在事务中执行 fn；已经在事务中时直接执行（并入外层事务）。
// fn 返回错误或 panic 时回滚。
func (c *Ctx) InTx(fn func() error) (err error) {
	if c.tx != nil {
		return fn()
	}
	tx, err := c.db.SQL().BeginTx(c.goctx, nil)
	if err != nil {
		return fmt.Errorf("开始事务失败: %w", err)
	}
	c.tx = tx
	defer func() {
		c.tx = nil
		if p := recover(); p != nil {
			_ = tx.Rollback()
			panic(p)
		}
		if err != nil {
			_ = tx.Rollback()
			return
		}
		if cerr := tx.Commit(); cerr != nil {
			err = fmt.Errorf("提交事务失败: %w", cerr)
		}
	}()
	return fn()
}

// inTxValue 是带返回值的 InTx。
func inTxValue[T any](c *Ctx, fn func() (T, error)) (T, error) {
	var out T
	err := c.InTx(func() error {
		v, err := fn()
		if err != nil {
			return err
		}
		out = v
		return nil
	})
	return out, err
}

// HealthStatus 是健康检查结果。
type HealthStatus struct {
	Status  string `json:"status"`
	Service string `json:"service"`
}

// ServiceName 是服务名。
const ServiceName = "tessera"

// GetHealth 返回 {status: "ok", service: "tessera"}。
func GetHealth() HealthStatus { return HealthStatus{Status: "ok", Service: ServiceName} }
