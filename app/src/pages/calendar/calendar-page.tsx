import { useMemo } from "react";
import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { CloudOff, RotateCw } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { useShowNoCharge } from "@/lib/cost";
import { todayIso } from "@/lib/format";
import { useDesktopLayout } from "@/lib/platform";
import { errorMessage } from "@/lib/queries";
import type { CalendarSearch } from "@/lib/search-params";
import type { CalendarEntry } from "@/lib/types";
import { useBillingCalendar, visibleCalendar } from "./calendar-data";
import { monthOf, resolveDay } from "./calendar-dates";
import { CalendarGrid, type CalendarNav } from "./calendar-grid";
import { DayDetail, MonthUnpaid } from "./day-detail";

// 账单日历（.ui/layouts.md「账单日历」）。月份、选中的日期、「含到期等」都在地址里（?month= ?day= ?events=all），
// 页内切换替换当前历史，刷新和 Android 返回键都按地址恢复。数据全部来自 GET /api/calendar，客户端不推算扣费日。
// 桌面：左栏月历撑满整栏，右栏选中日明细 + 本月待付，各自滚动；手机：月历在上、明细在下，整页滚动。

const route = getRouteApi("/app/calendar");

const NO_ENTRIES: CalendarEntry[] = [];

export function CalendarPage() {
  const desktop = useDesktopLayout();
  const search = route.useSearch();
  const navigate = useNavigate();
  const localToday = todayIso();
  const month = search.month ?? monthOf(localToday);
  const events = search.events === "all";
  const query = useBillingCalendar(month, events);
  // 设置里关掉「显示抵扣和免费」时滤掉不用付钱的条目（合计、笔数本来就不含它们）
  const showNoCharge = useShowNoCharge();
  const raw = query.data?.month === month ? query.data : undefined;
  const data = useMemo(() => raw && visibleCalendar(raw, showNoCharge), [raw, showNoCharge]);
  const today = data?.today ?? localToday;

  const byDate = useMemo(
    () => new Map((data?.days ?? []).map((d) => [d.date, d.entries] as const)),
    [data],
  );
  const billDays = useMemo(
    () =>
      (data?.days ?? [])
        .filter((d) => d.entries.some((e) => e.kind !== "event"))
        .map((d) => d.date),
    [data],
  );
  const selected = resolveDay(month, search.day, today, billDays);

  const go = (next: CalendarSearch) =>
    void navigate({ to: "/calendar", search: (prev) => ({ ...prev, ...next }), replace: true });
  // 切月时不带日期（按 resolveDay 选）；点上月末 / 下月初的格子时一起切月
  const onNavigate = (next: CalendarNav) =>
    go(next.month ? { month: next.month, day: next.day } : { day: next.day });
  const onToday = () => go({ month: undefined, day: undefined });
  const onEvents = (on: boolean) => go({ events: on ? "all" : undefined });

  if (query.isError && !query.data) {
    return (
      <EmptyState
        icon={CloudOff}
        text={`日历加载失败：${errorMessage(query.error)}`}
        className={desktop ? "h-full" : "pt-16"}
        action={{
          label: "重试",
          icon: RotateCw,
          variant: "secondary",
          onClick: () => void query.refetch(),
        }}
      />
    );
  }

  const grid = (
    <CalendarGrid
      month={month}
      selected={selected}
      today={today}
      data={data}
      events={events}
      fill={desktop}
      onNavigate={onNavigate}
      onToday={onToday}
      onEvents={onEvents}
    />
  );
  const detail = (
    <DayDetail
      date={selected}
      today={today}
      entries={byDate.get(selected) ?? NO_ENTRIES}
      loading={!data}
    />
  );

  if (!desktop) {
    return (
      <div className="grid gap-5">
        {grid}
        {detail}
      </div>
    );
  }
  return (
    <div className="grid h-full min-h-0 grid-cols-[minmax(0,1fr)_minmax(320px,400px)]">
      <div className="min-h-0 overflow-y-auto">
        <div className="flex h-full min-h-[600px] flex-col px-5 pt-4 pb-5">{grid}</div>
      </div>
      <div className="min-h-0 overflow-y-auto border-l border-line">
        <div className="grid content-start gap-5 px-5 pt-4 pb-10">
          {detail}
          <MonthUnpaid data={data} selected={selected} onPick={(day) => go({ day })} />
        </div>
      </div>
    </div>
  );
}
