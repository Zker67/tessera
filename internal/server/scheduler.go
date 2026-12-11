package server

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/Zker67/tessera/internal/core"
)

// 本文件对应 Node 版服务端的 scheduler.ts（提交 bf6b048）：按间隔重算提醒任务、清理过期的幂等键、发送到期的提醒；
// ntfy 失败的任务记录原因，由用户在界面重试（退避重试由 core 的 MarkJobFailed 安排下次时间）。

// Deliver 发送一条 ntfy 提醒；返回的错误信息会写进任务的 last_error。
type Deliver func(ctx context.Context, job core.ReminderJob) error

// TickResult 是一次调度的结果。
type TickResult struct {
	Sent   int `json:"sent"`
	Failed int `json:"failed"`
}

// ntfyTimeout 与 Node 版的 AbortSignal.timeout(10_000) 相同。
const ntfyTimeout = 10 * time.Second

// NtfyDeliver 返回向 ntfy 推送的 Deliver：POST 到 topic 地址，中文标题放在查询参数里（HTTP 头只能是 ASCII），
// 非 2xx 视为失败。错误信息与 Node 版（fetch）相同：地址无效为 "Invalid URL"，网络错误为 "fetch failed"，
// 超时为 "The operation was aborted due to timeout"，非 2xx 为 "ntfy 返回 HTTP <状态码>"。
func NtfyDeliver(cfg *Config, client *http.Client) Deliver {
	if client == nil {
		client = http.DefaultClient
	}
	return func(ctx context.Context, job core.ReminderJob) error {
		if cfg.Ntfy == nil {
			return errors.New("未配置 NTFY_URL，无法发送 ntfy 通知")
		}
		target, err := ntfyURL(cfg.Ntfy.URL, "Tessera · "+core.EventLabels[job.EventType])
		if err != nil {
			return err
		}
		body := job.Title + "\n" + core.EventLabels[job.EventType] + "：" + job.EventAt
		ctx, cancel := context.WithTimeout(ctx, ntfyTimeout)
		defer cancel()
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, target, strings.NewReader(body))
		if err != nil {
			return errors.New("Invalid URL")
		}
		req.Header.Set("Content-Type", "text/plain; charset=utf-8")
		if cfg.Ntfy.Token != "" {
			req.Header.Set("Authorization", "Bearer "+cfg.Ntfy.Token)
		}
		res, err := client.Do(req)
		if err != nil {
			if errors.Is(err, context.DeadlineExceeded) {
				return errors.New("The operation was aborted due to timeout")
			}
			return errors.New("fetch failed")
		}
		defer res.Body.Close()
		if res.StatusCode < 200 || res.StatusCode > 299 {
			return fmt.Errorf("ntfy 返回 HTTP %d", res.StatusCode)
		}
		return nil
	}
}

// ntfyURL 对应 new URL(url) 后 searchParams.set("title", ...)、set("tags", "calendar")：
// 保留原有参数的顺序，同名参数替换第一个并删除其余，查询串按 application/x-www-form-urlencoded 重新编码。
func ntfyURL(raw, title string) (string, error) {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || u.Scheme == "" || u.Opaque != "" || u.Host == "" {
		return "", errors.New("Invalid URL")
	}
	type pair struct{ k, v string }
	var params []pair
	if u.RawQuery != "" {
		for _, seg := range strings.Split(u.RawQuery, "&") {
			if seg == "" {
				continue
			}
			k, v, _ := strings.Cut(seg, "=")
			params = append(params, pair{formDecode(k), formDecode(v)})
		}
	}
	set := func(k, v string) {
		out := params[:0:0]
		found := false
		for _, p := range params {
			if p.k == k {
				if !found {
					out = append(out, pair{k, v})
					found = true
				}
				continue
			}
			out = append(out, p)
		}
		if !found {
			out = append(out, pair{k, v})
		}
		params = out
	}
	set("title", title)
	set("tags", "calendar")
	parts := make([]string, len(params))
	for i, p := range params {
		parts[i] = formEncode(p.k) + "=" + formEncode(p.v)
	}
	u.RawQuery = strings.Join(parts, "&")
	u.ForceQuery = false
	return u.String(), nil
}

func formDecode(s string) string {
	s = strings.ReplaceAll(s, "+", " ")
	out := make([]byte, 0, len(s))
	for i := 0; i < len(s); i++ {
		if s[i] == '%' && i+2 < len(s) {
			if b, ok := unhex2(s[i+1], s[i+2]); ok {
				out = append(out, b)
				i += 2
				continue
			}
		}
		out = append(out, s[i])
	}
	return toValidUTF8(out)
}

// formEncode 是 URLSearchParams 的序列化规则：字母数字和 *-._ 原样，空格为 +，其余按 UTF-8 百分号编码。
func formEncode(s string) string {
	var b strings.Builder
	for i := 0; i < len(s); i++ {
		c := s[i]
		switch {
		case c >= 'a' && c <= 'z', c >= 'A' && c <= 'Z', c >= '0' && c <= '9', c == '*', c == '-', c == '.', c == '_':
			b.WriteByte(c)
		case c == ' ':
			b.WriteByte('+')
		default:
			fmt.Fprintf(&b, "%%%02X", c)
		}
	}
	return b.String()
}

// RunSchedulerTick 执行一次调度：先自动记账，再按当前数据重算任务，最后处理到期任务。站内提醒到时间即视为送达。
// 领域操作在核心锁内执行；等待 ntfy 时释放锁（与 Node 版 await 期间可以处理其他请求一致）。
func (s *Server) RunSchedulerTick(ctx context.Context, deliver Deliver) (TickResult, error) {
	var result TickResult
	c := core.NewCtx(s.db, core.System, core.WithContext(ctx))
	var due []core.ReminderJob
	err := s.locked(func() error {
		// 先自动记账（可能推进下次扣费日），再按新的日期重算提醒
		if _, err := core.SyncAutoPayments(c); err != nil {
			return err
		}
		if _, err := core.SyncReminderJobs(c); err != nil {
			return err
		}
		if _, err := core.PurgeIdempotencyKeys(c); err != nil {
			return err
		}
		var err error
		due, err = core.DueReminderJobs(c)
		return err
	})
	if err != nil {
		return result, err
	}
	for _, job := range due {
		var sendErr error
		if job.Channel == "ntfy" {
			sendErr = deliver(ctx, job)
			if ctx.Err() != nil {
				// 正在停止：任务保持待发送，下次启动再发（Node 版退出时同样丢下进行中的请求）
				return result, ctx.Err()
			}
		}
		err := s.locked(func() error {
			if sendErr != nil {
				return core.MarkJobFailed(c, job.ID, sendErr.Error())
			}
			return core.MarkJobSent(c, job.ID)
		})
		if err != nil {
			// Node 版：markJobSent 抛错时进入 catch，按失败记录
			if sendErr == nil {
				if ferr := s.locked(func() error { return core.MarkJobFailed(c, job.ID, err.Error()) }); ferr != nil {
					return result, ferr
				}
				result.Failed++
				continue
			}
			return result, err
		}
		if sendErr != nil {
			result.Failed++
		} else {
			result.Sent++
		}
	}
	return result, nil
}

// Scheduler 是运行中的提醒调度。
type Scheduler struct {
	cancel context.CancelFunc
	done   chan struct{}
	once   sync.Once
}

// Stop 停止调度并等待正在进行的一次调度结束。
func (sc *Scheduler) Stop() {
	sc.once.Do(func() {
		sc.cancel()
		<-sc.done
	})
}

// schedulerPeriod 按 Node 的 setInterval 规则换算间隔：不是 1–2147483647 毫秒（含 NaN）时取 1 毫秒。
func schedulerPeriod(ms float64) time.Duration {
	if !(ms >= 1 && ms <= 2147483647) {
		ms = 1
	}
	return time.Duration(ms * float64(time.Millisecond))
}

// StartScheduler 立即执行一次调度，之后按间隔执行；上一次还没结束时跳过本次。
// 同时启动自动汇率检查（TESSERA_RATES_AUTO_SYNC 关闭时不拉取）和定时备份（默认关闭），Stop 时一并等待结束。
func (s *Server) StartScheduler(deliver Deliver) *Scheduler {
	if deliver == nil {
		deliver = NtfyDeliver(s.cfg, nil)
	}
	ctx, cancel := context.WithCancel(context.Background())
	sc := &Scheduler{cancel: cancel, done: make(chan struct{})}
	ratesDone := make(chan struct{})
	s.startRatesLoop(ctx, ratesDone)
	backupDone := make(chan struct{})
	s.startBackupLoop(ctx, backupDone)
	tick := func() {
		if _, err := s.RunSchedulerTick(ctx, deliver); err != nil && ctx.Err() == nil {
			s.logger.Printf("提醒调度失败: %v", err)
		}
	}
	go func() {
		defer close(sc.done)
		defer func() { <-ratesDone; <-backupDone }()
		tick()
		ticker := time.NewTicker(schedulerPeriod(s.cfg.SchedulerInterval))
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				tick()
			}
		}
	}()
	return sc
}
