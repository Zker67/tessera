import { useNavigate } from "@tanstack/react-router";
import { cn } from "cn";
import { CalendarDays, CalendarX } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { chargeAmountText } from "@/lib/charge";
import { costLook } from "@/lib/cost";
import { daysUntil, localDate } from "@/lib/format";
import { isPaymentEvent } from "@/lib/renewal";
import { useTicketFlight } from "@/lib/ticket-flight";
import type { SubscriptionView, UpcomingEvent } from "@/lib/types";
import { EventTicket } from "./event-ticket";
import { groupByDate, stampCaption } from "./reminder-rows";

// 未来 30 天（.ui/layouts.md）：按日期排列的票根，左侧是日期戳（日 + 「12月 周四」），滚动时日期戳吸顶。
// 3 天内的日期数字变红。点票根打开订阅详情。
// 不用付钱的扣费（权益抵扣、免费）照常排进来，票面写「抵扣」和来源、原价画删除线，日期数字不变红；
// 设置里关掉「显示抵扣和免费」时由近期页先滤掉（visibleEvents）。

export function Timeline({
  events,
  subs,
}: {
  events: UpcomingEvent[] | undefined;
  subs: Map<string, SubscriptionView>;
}) {
  const navigate = useNavigate();
  const fly = useTicketFlight();
  if (!events) {
    return (
      <div className="grid gap-3" aria-busy>
        {[0, 1, 2].map((i) => (
          <div key={i} className="grid grid-cols-[50px_minmax(0,1fr)] gap-2.5">
            <Skeleton className="mx-auto mt-2 h-10 w-9" />
            <Skeleton className="h-[92px] rounded-[14px]" />
          </div>
        ))}
      </div>
    );
  }
  if (events.length === 0) {
    return <EmptyState icon={CalendarX} text="30 天内没有已知事件" className="py-8" />;
  }
  return (
    <ol className="grid gap-3">
      {groupByDate(events).map((group) => {
        // 只有不用付钱的扣费时，日期数字不催
        const soon =
          (daysUntil(group.date) ?? 99) <= 3 &&
          group.events.some((ev) => !costLook(ev.charge).noCharge);
        return (
          <li key={group.date} className="grid grid-cols-[50px_minmax(0,1fr)] items-start gap-2.5">
            <div className="sticky top-0 z-[1] grid justify-items-center bg-bg pt-2 pb-1">
              <span
                className={cn(
                  "num text-[30px] leading-none font-bold",
                  soon ? "text-red" : "text-ink",
                )}
              >
                {group.date.slice(8)}
              </span>
              <span className="text-[11.5px] whitespace-nowrap text-ink-2">
                {stampCaption(group.date)}
              </span>
            </div>
            <div className="grid gap-2">
              {group.events.map((ev) => {
                const sub = subs.get(ev.subscription_id);
                const isCharge = isPaymentEvent(ev.event_type);
                const cost = isCharge ? costLook(ev.charge) : undefined;
                return (
                  <EventTicket
                    key={`${ev.event_type}-${ev.target_id}-${ev.event_at}`}
                    compact
                    sub={sub}
                    title={ev.title}
                    eventType={ev.event_type}
                    label={ev.label}
                    date={localDate(ev.event_at)}
                    amount={isCharge ? chargeAmountText(ev.charge) : undefined}
                    cost={cost}
                    note={
                      cost?.noCharge
                        ? cost.label
                        : ev.target_type === "credit_batches" &&
                            sub &&
                            ev.title.startsWith(sub.title)
                          ? ev.title.slice(sub.title.length).replace(/^[\s·]+/, "") || null
                          : null
                    }
                    onOpen={(event) =>
                      void navigate({
                        to: "/subscriptions/$id",
                        params: { id: ev.subscription_id },
                        search:
                          ev.target_type === "credit_batches" ? { tab: "balances" } : undefined,
                        viewTransition: fly(event.currentTarget, sub),
                      })
                    }
                  />
                );
              })}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function TimelineHeading() {
  return (
    <h2 className="flex items-center gap-2 text-[15px] font-[650] desk:text-[14.5px]">
      <CalendarDays aria-hidden className="size-[18px] text-ink-2" />
      30 天内
      <span aria-hidden className="h-px flex-1 bg-line" />
    </h2>
  );
}
