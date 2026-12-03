import { useQuery } from "@tanstack/react-query";
import { api, type Query } from "@/lib/api";
import { keys } from "@/lib/queries";
import type { ReminderJob, Upcoming } from "@/lib/types";

// 近期页的数据：未来 30 天事件、待核对、待更新余额（GET /api/upcoming），以及提醒任务。

export function useUpcoming() {
  return useQuery<Upcoming>({ queryKey: keys.upcoming, queryFn: () => api.upcoming(30) });
}

async function allJobs(query: Query): Promise<ReminderJob[]> {
  const items: ReminderJob[] = [];
  let cursor: string | null = null;
  do {
    const page = await api.reminderJobs({ ...query, limit: 100, cursor });
    items.push(...page.items);
    cursor = page.next_cursor;
  } while (cursor);
  return items;
}

const IN_APP = { unacknowledged_only: true, status: "sent,failed", channel: "in_app" };
const FAILED = { status: "failed" };

/** 还没处理的站内提醒（已发送或发送失败）。 */
export function useInAppReminders() {
  return useQuery<ReminderJob[]>({ queryKey: keys.jobs(IN_APP), queryFn: () => allJobs(IN_APP) });
}

/** 发送失败的提醒（任何渠道），可以重试。 */
export function useFailedReminders() {
  return useQuery<ReminderJob[]>({ queryKey: keys.jobs(FAILED), queryFn: () => allJobs(FAILED) });
}
