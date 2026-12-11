package server

import (
	"context"
	"errors"
	"sync"
	"time"

	"github.com/Zker67/tessera/internal/core"
)

// 本文件对应 Node 版服务端的 scheduler.ts（提交 bf6b048）：按间隔重算提醒任务、清理过期的幂等键、发送到期的提醒。
// 外部渠道（notify_send.go）失败的任务记录原因，由用户在界面重试（退避重试由 core 的 MarkJobFailed 安排下次时间）。
// 2026-12-11 起外部渠道由 ntfy 改为客户端里配置的通知渠道（SV18）。

// TickResult 是一次调度的结果。
type TickResult struct {
	Sent   int `json:"sent"`
	Failed int `json:"failed"`
}

// RunSchedulerTick 执行一次调度：先自动记账，再按当前数据重算任务，最后处理到期任务。站内提醒到时间即视为送达；
// 渠道任务按渠道发送，结果同时记到渠道的最近结果。领域操作在核心锁内执行，等待外部渠道时释放锁。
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
		if job.Channel != "in_app" {
			var err error
			sendErr, err = s.deliverJob(ctx, c, job, deliver)
			if err != nil {
				return result, err
			}
			if ctx.Err() != nil {
				// 正在停止：任务保持待发送，下次启动再发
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

// deliverJob 把一个渠道任务发出去。sendErr 是要记到任务上的发送失败原因；err 是调度本身的错误。
func (s *Server) deliverJob(ctx context.Context, c *core.Ctx, job core.ReminderJob, deliver Deliver) (sendErr, err error) {
	var ch *core.DeliveryChannel
	var msg core.ReminderMessage
	err = s.locked(func() error {
		var err error
		if ch, err = core.ChannelForDelivery(c, job.Channel); err != nil {
			return err
		}
		msg, err = core.BuildReminderMessage(c, job)
		return err
	})
	if de, ok := core.AsDomainError(err); ok && de.Code == core.CodeNotFound && ch == nil {
		// 渠道在重算和发送之间被删除
		return errors.New("通知渠道已删除"), nil
	}
	if err != nil {
		return nil, err
	}
	if !ch.Enabled {
		return errors.New("通知渠道已停用"), nil
	}
	sendErr = deliver(ctx, ch, msg)
	if ctx.Err() != nil {
		return nil, nil
	}
	err = s.locked(func() error { return core.RecordChannelResult(c, ch.ID, sendErr) })
	return sendErr, err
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
		deliver = s.SendToChannel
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
