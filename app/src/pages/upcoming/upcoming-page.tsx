import { useMemo } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ChevronRight, CircleAlert, CloudOff, RefreshCw, RotateCw } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { Panel } from "@/components/ui/panel";
import { Tip } from "@/components/ui/tooltip";
import { useShowNoCharge } from "@/lib/cost";
import { localDate, shortDate } from "@/lib/format";
import { useDesktopLayout } from "@/lib/platform";
import { errorMessage } from "@/lib/queries";
import { useSubscriptionList } from "@/lib/subscriptions";
import type { SubscriptionView, Upcoming } from "@/lib/types";
import { SpendHeroCard } from "@/pages/spending/spend-hero-card";
import { ReminderList, RemindersHeading } from "./reminder-list";
import { reminderRows, visibleEvents } from "./reminder-rows";
import { Timeline, TimelineHeading } from "./timeline";
import { useFailedReminders, useInAppReminders, useUpcoming } from "./upcoming-queries";

// 近期页（.ui/layouts.md）：本月实付（每个币种一行，换算只作附注）；未处理提醒（确认付款、这期没扣、已处理、重试）；
// 「需核对 N 个」和待更新余额的入口；未来 30 天事件，按日期排列的票根。
// 桌面：左栏本月实付、提醒、需核对，右栏 30 天时间线，各自滚动；手机：整页滚动，依次排列。

export function UpcomingPage() {
  const desktop = useDesktopLayout();
  const upcoming = useUpcoming();
  const inApp = useInAppReminders();
  const failed = useFailedReminders();
  const subs = useSubscriptionList("");
  const byId = useMemo(
    () => new Map((subs.data ?? []).map((s) => [s.id, s] as const)),
    [subs.data],
  );
  const showNoCharge = useShowNoCharge();
  const events = useMemo(
    () => (upcoming.data ? visibleEvents(upcoming.data.events, showNoCharge) : undefined),
    [upcoming.data, showNoCharge],
  );
  const rows = useMemo(
    () =>
      inApp.data && failed.data && upcoming.data
        ? reminderRows(inApp.data, failed.data, upcoming.data.events)
        : undefined,
    [inApp.data, failed.data, upcoming.data],
  );

  const loadError = upcoming.error ?? inApp.error ?? failed.error;
  if (loadError && !upcoming.data) {
    return (
      <EmptyState
        icon={CloudOff}
        text={`近期加载失败：${errorMessage(loadError)}`}
        className={desktop ? "h-full" : "pt-16"}
        action={{
          label: "重试",
          icon: RotateCw,
          variant: "secondary",
          onClick: () => {
            void upcoming.refetch();
            void inApp.refetch();
            void failed.refetch();
          },
        }}
      />
    );
  }

  const reminders = (
    <section aria-label="待处理提醒" className="grid gap-2.5">
      <RemindersHeading count={rows?.length} />
      <ReminderList rows={rows} subs={byId} />
    </section>
  );
  const attention = <AttentionEntries data={upcoming.data} subs={byId} />;
  const timeline = (
    <section aria-label="30 天内的事件" className="grid gap-3">
      <TimelineHeading />
      <Timeline events={events} subs={byId} />
    </section>
  );

  if (!desktop) {
    return (
      <div className="grid gap-5">
        <SpendHeroCard variant="home" />
        {reminders}
        {attention}
        {timeline}
      </div>
    );
  }
  return (
    <div className="grid h-full min-h-0 grid-cols-[minmax(340px,440px)_minmax(0,1fr)]">
      <div className="min-h-0 overflow-y-auto border-r border-line">
        <div className="grid content-start gap-5 px-5 pt-4 pb-10">
          <SpendHeroCard variant="home" />
          {reminders}
          {attention}
        </div>
      </div>
      <div className="min-h-0 overflow-y-auto">
        <div className="mx-auto max-w-[760px] px-7 pt-4 pb-10">{timeline}</div>
      </div>
    </div>
  );
}

/** 需核对的订阅入口和待更新的余额。 */
function AttentionEntries({
  data,
  subs,
}: {
  data: Upcoming | undefined;
  subs: Map<string, SubscriptionView>;
}) {
  const navigate = useNavigate();
  if (!data) return null;
  const review = data.review_items.length;
  const stale = data.stale_balances;
  if (review === 0 && stale.length === 0) return null;
  return (
    <div className="grid gap-3">
      {review > 0 && (
        <button
          type="button"
          onClick={() => void navigate({ to: "/subscriptions", search: { status: "review" } })}
          className="flex min-h-12 w-full items-center gap-2.5 rounded-[14px] border border-dashed border-[color-mix(in_srgb,var(--red)_55%,var(--line))] px-3.5 text-left font-semibold text-red transition-colors duration-120 ease-ui hover:bg-red/6 desk:min-h-11"
        >
          <CircleAlert aria-hidden className="size-[18px] shrink-0" />
          <span className="flex-1">
            <span className="num text-[17px]">{review}</span> 个订阅需核对
          </span>
          <ChevronRight aria-hidden className="size-4 shrink-0" />
        </button>
      )}
      {stale.length > 0 && (
        <Panel title="余额待更新" icon={RefreshCw} count={stale.length}>
          <ul className="grid">
            {stale.map((b) => {
              const sub = subs.get(b.subscription_id);
              const observed = b.latest?.observed_at ? localDate(b.latest.observed_at) : null;
              return (
                <li key={b.entitlement_id}>
                  <Tip content={b.latest?.statement ?? b.reason ?? "还没有记录过余额"} side="top">
                    <button
                      type="button"
                      onClick={() =>
                        void navigate({
                          to: "/subscriptions/$id",
                          params: { id: b.subscription_id },
                          search: { tab: "balances" },
                        })
                      }
                      className="flex min-h-11 w-full items-center gap-2.5 rounded-[8px] px-1.5 text-left hover:bg-sunk desk:min-h-9"
                    >
                      <span className="min-w-0 flex-1 truncate text-[14px]">
                        {sub?.service.name ?? "订阅"}
                        <span className="ml-1.5 text-ink-2">{b.name}</span>
                      </span>
                      <span className="text-[12.5px] whitespace-nowrap text-ink-3">
                        {observed ? (
                          <>
                            上次 <span className="num text-[14px]">{shortDate(observed)}</span>
                          </>
                        ) : (
                          "从未记录"
                        )}
                      </span>
                      <ChevronRight aria-hidden className="size-4 shrink-0 text-ink-3" />
                    </button>
                  </Tip>
                </li>
              );
            })}
          </ul>
        </Panel>
      )}
    </div>
  );
}
