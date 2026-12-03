import { useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getRouteApi, useNavigate } from "@tanstack/react-router";
import {
  CalendarClock,
  CircleHelp,
  CloudOff,
  Coins,
  LayoutGrid,
  Plus,
  RotateCw,
} from "lucide-react";
import { mosaicData } from "@/components/mosaic/mosaic-data";
import { MosaicLegend, MosaicRestRows, SpendMosaic } from "@/components/mosaic/spend-mosaic";
import { ConversionNote, CurrencyLines, Money } from "@/components/money/money";
import { EmptyState } from "@/components/ui/empty-state";
import { Panel } from "@/components/ui/panel";
import { Skeleton } from "@/components/ui/skeleton";
import { Tip } from "@/components/ui/tooltip";
import { shortDate, todayIso } from "@/lib/format";
import { useOverlay } from "@/lib/overlay";
import { useDesktopLayout } from "@/lib/platform";
import { errorMessage, keys } from "@/lib/queries";
import { useSubscriptionList } from "@/lib/subscriptions";
import { SpendSummary } from "./spend-summary";
import { noteFor, useThisMonth, useThisYear } from "./spending-queries";
import { TrendPanel } from "./trend-chart";

// 花费页（.ui/layouts.md、Subnook §6.4）：
// - 头部：本月实付和未来 30 天预计分开显示（每个币种一行），今年实付；换算合计只作附注。
// - 月均拼图：每个币种一块，表示当前订阅的月均结构，不随选中的月份变化；无法折算、由权益包承担各一行。
// - 近 6 个月实付：点柱子看这个月各币种的实付（?month=）。
// - 未来 30 天预计扣费的明细，金额或日期未知的单列。
// 桌面整页在一栏里滚动（顶栏和导航不动）；手机整页滚动。

const route = getRouteApi("/app/spending");

export function SpendingPage() {
  const desktop = useDesktopLayout();
  const search = route.useSearch();
  const navigate = useNavigate();
  const selectMonth = (month: string | undefined) =>
    void navigate({ to: "/spending", search: { month }, replace: true });
  const month = useThisMonth();
  const queryClient = useQueryClient();

  // 本月都没加载到（服务器连不上等）：整页说明原因并给重试，不留一排空面板
  if (month.isError && !month.data) {
    return (
      <EmptyState
        icon={CloudOff}
        text={`花费加载失败：${errorMessage(month.error)}`}
        className={desktop ? "h-full" : "pt-16"}
        action={{
          label: "重试",
          icon: RotateCw,
          variant: "secondary",
          onClick: () => void queryClient.refetchQueries({ queryKey: keys.spending }),
        }}
      />
    );
  }

  const trend = (
    <TrendPanel
      selected={search.month}
      onSelect={selectMonth}
      className={desktop ? "col-span-8" : undefined}
    />
  );

  if (!desktop) {
    return (
      <div className="grid gap-3">
        <SpendSummary />
        <MosaicPanel desktop={false} />
        {trend}
        <ForecastPanel />
        <YearPanel />
      </div>
    );
  }
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto grid max-w-[1240px] grid-cols-12 content-start items-start gap-3.5 px-6 pt-5 pb-10">
        <SpendSummary className="col-span-7" />
        <YearPanel className="col-span-5" />
        <MosaicPanel desktop className="col-span-12" />
        {trend}
        <ForecastPanel className="col-span-4" />
      </div>
    </div>
  );
}

function MosaicPanel({ desktop, className }: { desktop: boolean; className?: string }) {
  const navigate = useNavigate();
  const creating = useOverlay("new");
  const month = useThisMonth();
  const subs = useSubscriptionList("");
  const byId = useMemo(() => new Map((subs.data ?? []).map((s) => [s.id, s])), [subs.data]);
  const monthly = month.data?.monthly_equivalent;
  const data = useMemo(() => (monthly ? mosaicData(monthly, byId) : null), [monthly, byId]);
  const open = (id: string) => void navigate({ to: "/subscriptions/$id", params: { id } });

  return (
    <Panel
      title="月均拼图"
      icon={LayoutGrid}
      className={className}
      tag={
        monthly && (
          <span className="ml-0.5">
            <Tip content={monthly.description} side="top">
              <button
                type="button"
                aria-label="月均的口径"
                className="grid size-6 place-items-center rounded-[6px] text-ink-3 hover:bg-sunk hover:text-ink-2"
              >
                <CircleHelp aria-hidden className="size-4" />
              </button>
            </Tip>
          </span>
        )
      }
    >
      {!data || !subs.data ? (
        <div className="grid gap-3.5 desk:grid-cols-[1.27fr_1fr]">
          <Skeleton className="aspect-[400/250] rounded-[8px]" />
          {desktop && <Skeleton className="aspect-[400/250] rounded-[8px]" />}
        </div>
      ) : data.blocks.length === 0 && data.unknown.length === 0 && data.viaParent.length === 0 ? (
        <EmptyState
          icon={LayoutGrid}
          text="还没有能折算月均的订阅"
          action={{ label: "新建订阅", icon: Plus, onClick: () => creating.show() }}
        />
      ) : (
        <div className="grid gap-3">
          {data.blocks.length > 0 && (
            <div
              className={
                data.blocks.length > 1
                  ? "grid items-start gap-3.5 desk:grid-cols-[1.27fr_1fr]"
                  : "grid gap-3.5"
              }
            >
              {data.blocks.map((b, i) => (
                <SpendMosaic
                  key={b.currency}
                  block={b}
                  height={desktop ? (data.blocks.length > 1 ? 280 : 200) : i === 0 ? 250 : 170}
                  onOpen={open}
                />
              ))}
            </div>
          )}
          <MosaicLegend blocks={data.blocks} />
          <MosaicRestRows unknown={data.unknown} viaParent={data.viaParent} onOpen={open} />
          <ConversionNote converted={monthly ? noteFor(monthly.totals, monthly.converted) : null} />
        </div>
      )}
    </Panel>
  );
}

function YearPanel({ className }: { className?: string }) {
  const year = useThisYear();
  const data = year.data?.actual;
  return (
    <Panel
      title="今年实付"
      icon={Coins}
      className={className}
      tag={
        <span className="num ml-1 rounded-[6px] bg-sunk px-1.5 text-[13px] text-ink-2">
          {todayIso().slice(0, 4)}
        </span>
      }
    >
      {data ? (
        <div className="grid gap-1">
          <CurrencyLines totals={data.totals} size="lg" empty="今年还没有付款记录" />
          <ConversionNote converted={noteFor(data.totals, data.converted)} />
        </div>
      ) : (
        <Skeleton className="h-8 w-32" />
      )}
    </Panel>
  );
}

function ForecastPanel({ className }: { className?: string }) {
  const navigate = useNavigate();
  const month = useThisMonth();
  const forecast = month.data?.forecast;
  const open = (id: string) => void navigate({ to: "/subscriptions/$id", params: { id } });
  const items = [...(forecast?.items ?? [])].sort((a, b) =>
    a.next_charge_at.localeCompare(b.next_charge_at),
  );
  return (
    <Panel
      title="30 天预计扣费"
      icon={CalendarClock}
      count={forecast ? items.length : undefined}
      className={className}
    >
      {!forecast ? (
        <div className="grid gap-2">
          <Skeleton className="h-9" />
          <Skeleton className="h-9" />
          <Skeleton className="h-9" />
        </div>
      ) : (
        <div className="grid gap-2">
          {items.length === 0 ? (
            <p className="py-2 text-[14px] text-ink-3">30 天内没有可预计的扣费</p>
          ) : (
            <ul className="grid">
              {items.map((item) => (
                <li key={`${item.subscription_id}-${item.next_charge_at}`}>
                  <button
                    type="button"
                    onClick={() => open(item.subscription_id)}
                    className="grid min-h-11 w-full grid-cols-[52px_minmax(0,1fr)_auto] items-center gap-2.5 rounded-[8px] px-1.5 text-left hover:bg-sunk desk:min-h-9"
                  >
                    <span className="num text-[16px] text-ink-2">
                      {shortDate(item.next_charge_at) ?? item.next_charge_at}
                    </span>
                    <span className="truncate text-[14px]">{item.title}</span>
                    <Money amount={item.amount} currency={item.currency} className="text-[17px]" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {forecast.pending.length > 0 && (
            <div className="grid gap-0.5 border-t border-line pt-2">
              <p className="flex items-center gap-1.5 text-[12.5px] text-ink-3">
                <CircleHelp aria-hidden className="size-3.5" />
                金额或日期未知
                <span className="num text-[14px] text-ink-2">{forecast.pending.length}</span>
              </p>
              {forecast.pending.map((p) => (
                <Tip key={p.subscription_id} content={p.reason} side="top">
                  <button
                    type="button"
                    onClick={() => open(p.subscription_id)}
                    className="flex min-h-10 items-center gap-2 rounded-[8px] px-1.5 text-left text-[13.5px] text-ink-2 hover:bg-sunk hover:text-ink desk:min-h-8"
                  >
                    <span className="min-w-0 flex-1 truncate">{p.title}</span>
                    {p.next_charge_at && (
                      <span className="num text-[15px]">{shortDate(p.next_charge_at)}</span>
                    )}
                  </button>
                </Tip>
              ))}
            </div>
          )}
        </div>
      )}
    </Panel>
  );
}
