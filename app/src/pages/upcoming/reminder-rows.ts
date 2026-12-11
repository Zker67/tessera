import { costLook } from "@/lib/cost";
import { localDate } from "@/lib/format";
import { isPaymentEvent } from "@/lib/renewal";
import type { ChargeQuote, ReminderJob, UpcomingEvent } from "@/lib/types";

// 近期页「未处理提醒」的行：同一个订阅、同一类事件、同一天的提醒合成一行（提前 7 天、3 天各发一条时只显示一行），
// 处理时把这一行的提醒全部标记已处理。另外把 3 天内（含已过期）的扣费事件（含手动续费的付款日）也列进来，
// 让还没发提醒的扣费也能直接确认（Subnook UP1）；同一次扣费已有提醒时不重复。
// 不用付钱的扣费（权益抵扣、免费）没有要处理的事，不进这里，只在时间线上显示。
// 发送失败的提醒（任何渠道）挂在对应的行上，给「重试」。

export interface ReminderRow {
  key: string;
  subscriptionId: string | null;
  eventType: string;
  /** 事件的日历日 */
  date: string | null;
  /** 服务端给的标题（订阅标题，额度失效时带批次名） */
  title: string;
  /** 可以标记已处理的站内提醒（已发送或发送失败，且没处理过） */
  ackJobIds: string[];
  /** 发送失败的提醒（任何渠道），可以重试 */
  failed: ReminderJob[];
  /** 只来自 3 天内的扣费事件，还没有对应的提醒 */
  fromEvent: boolean;
  /** 扣费类的这一次金额（服务端按优惠期取价）；其他事件、不知道时为 null */
  charge: ChargeQuote | null;
}

export function rowKey(subscriptionOrTarget: string, eventType: string, date: string | null) {
  return `${subscriptionOrTarget}|${eventType}|${date ?? "?"}`;
}

export function reminderRows(
  inApp: ReminderJob[],
  failed: ReminderJob[],
  events: UpcomingEvent[],
): ReminderRow[] {
  const rows = new Map<string, ReminderRow>();
  const ensure = (job: ReminderJob) => {
    const date = localDate(job.event_at);
    const key = rowKey(job.subscription_id ?? job.target_id, job.event_type, date);
    let row = rows.get(key);
    if (!row) {
      row = {
        key,
        subscriptionId: job.subscription_id,
        eventType: job.event_type,
        date,
        title: job.title,
        ackJobIds: [],
        failed: [],
        fromEvent: false,
        charge: null,
      };
      rows.set(key, row);
    }
    row.charge ??= job.charge ?? null;
    return row;
  };
  for (const job of inApp) {
    if (job.channel !== "in_app" || job.acknowledged_at) continue;
    if (job.status !== "sent" && job.status !== "failed") continue;
    const row = ensure(job);
    if (!row.ackJobIds.includes(job.id)) row.ackJobIds.push(job.id);
    if (job.status === "failed" && !row.failed.some((j) => j.id === job.id)) row.failed.push(job);
  }
  for (const job of failed) {
    if (job.status !== "failed") continue;
    const row = ensure(job);
    if (!row.failed.some((j) => j.id === job.id)) row.failed.push(job);
  }
  for (const ev of events) {
    if (!isPaymentEvent(ev.event_type) || ev.days_left > 3) continue;
    if (costLook(ev.charge).noCharge) continue;
    const date = localDate(ev.event_at);
    const key = rowKey(ev.subscription_id, ev.event_type, date);
    if (rows.has(key)) continue;
    rows.set(key, {
      key,
      subscriptionId: ev.subscription_id,
      eventType: ev.event_type,
      date,
      title: ev.title,
      ackJobIds: [],
      failed: [],
      fromEvent: true,
      charge: ev.charge,
    });
  }
  return [...rows.values()].sort(
    (a, b) =>
      (a.date ?? "9999").localeCompare(b.date ?? "9999") ||
      Number(isPaymentEvent(b.eventType)) - Number(isPaymentEvent(a.eventType)) ||
      a.title.localeCompare(b.title, "zh-CN"),
  );
}

/** 时间线上要显示的事件：设置里关掉「显示抵扣和免费」时滤掉不用付钱的扣费。 */
export function visibleEvents(events: UpcomingEvent[], showNoCharge: boolean): UpcomingEvent[] {
  return showNoCharge ? events : events.filter((ev) => !costLook(ev.charge).noCharge);
}

/** 未来事件按日期分组（时间线左侧的日期戳）。 */
export function groupByDate(events: UpcomingEvent[]): { date: string; events: UpcomingEvent[] }[] {
  const groups = new Map<string, UpcomingEvent[]>();
  for (const ev of events) {
    const date = localDate(ev.event_at) ?? ev.event_at.slice(0, 10);
    const list = groups.get(date) ?? [];
    list.push(ev);
    groups.set(date, list);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, list]) => ({ date, events: list }));
}

const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

/** 日期戳的小字：「12月 周四」。 */
export function stampCaption(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const weekday = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1)).getUTCDay();
  return `${m}月 ${WEEKDAYS[weekday]}`;
}
