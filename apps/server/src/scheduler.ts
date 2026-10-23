import {
  createCtx,
  dueReminderJobs,
  EVENT_LABELS,
  markJobFailed,
  markJobSent,
  purgeIdempotencyKeys,
  SYSTEM,
  syncReminderJobs,
  type DatabaseHandle,
  type ReminderEvent,
  type ReminderJob,
} from "@tessera/core";
import type { ServerConfig } from "./config.ts";

export type Deliver = (job: ReminderJob) => Promise<void>;

// ntfy：POST 到 topic 地址。返回非 2xx 视为失败，由调度器记录并重试
export function ntfyDeliver(config: ServerConfig, fetchImpl: typeof fetch = fetch): Deliver {
  return async (job) => {
    if (!config.ntfy) throw new Error("未配置 NTFY_URL，无法发送 ntfy 通知");
    // 中文标题放在查询参数里（HTTP 头只能是 ASCII）
    const url = new URL(config.ntfy.url);
    url.searchParams.set("title", `Tessera · ${EVENT_LABELS[job.event_type as ReminderEvent]}`);
    url.searchParams.set("tags", "calendar");
    const headers: Record<string, string> = { "Content-Type": "text/plain; charset=utf-8" };
    if (config.ntfy.token) headers.Authorization = `Bearer ${config.ntfy.token}`;
    const res = await fetchImpl(url, {
      method: "POST",
      headers,
      body: `${job.title}\n${EVENT_LABELS[job.event_type as ReminderEvent]}：${job.event_at}`,
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`ntfy 返回 HTTP ${res.status}`);
  };
}

export interface TickResult {
  sent: number;
  failed: number;
}

// 一次调度：先按当前数据重算任务，再处理到期任务。站内提醒到时间即视为送达
export async function runSchedulerTick(
  handle: DatabaseHandle,
  deliverNtfy: Deliver,
): Promise<TickResult> {
  const ctx = createCtx(handle, SYSTEM);
  syncReminderJobs(ctx);
  purgeIdempotencyKeys(ctx);
  let sent = 0;
  let failed = 0;
  for (const job of dueReminderJobs(ctx)) {
    try {
      if (job.channel === "ntfy") await deliverNtfy(job);
      markJobSent(ctx, job.id);
      sent++;
    } catch (err) {
      markJobFailed(ctx, job.id, err instanceof Error ? err.message : String(err));
      failed++;
    }
  }
  return { sent, failed };
}

export function startScheduler(
  handle: DatabaseHandle,
  config: ServerConfig,
  deliverNtfy = ntfyDeliver(config),
) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runSchedulerTick(handle, deliverNtfy);
    } catch (err) {
      console.error("提醒调度失败", err);
    } finally {
      running = false;
    }
  };
  void tick();
  const timer = setInterval(() => void tick(), config.schedulerIntervalMs);
  timer.unref();
  return { stop: () => clearInterval(timer), tick };
}
