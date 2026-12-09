import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { CircleHelp, CloudOff, LayoutGrid, Plus, RotateCw } from "lucide-react";
import { mosaicData } from "@/components/mosaic/mosaic-data";
import { MosaicLegend, MosaicRestRows, SpendMosaic } from "@/components/mosaic/spend-mosaic";
import { ConversionNote } from "@/components/money/money";
import { EmptyState } from "@/components/ui/empty-state";
import { Panel } from "@/components/ui/panel";
import { Skeleton } from "@/components/ui/skeleton";
import { Tip } from "@/components/ui/tooltip";
import { useOverlay } from "@/lib/overlay";
import { useDesktopLayout } from "@/lib/platform";
import { errorMessage, keys } from "@/lib/queries";
import { useSubscriptionList } from "@/lib/subscriptions";
import { chartBasis, originalCurrencies, rangeOf } from "./analytics-data";
import { CategoryDonut } from "./category-donut";
import { CurrencyBreakdown } from "./currency-breakdown";
import { SpendHeroCard } from "./spend-hero-card";
import { noteFor, useSpendingAnalytics, useThisMonth } from "./spending-queries";
import { SpendingRanking } from "./spending-ranking";
import { TrendPanel } from "./trend-chart";

// 花费页（.ui/layouts.md「花费」、Subnook §6）：
// - 支出总览卡：今年周均 / 月均 / 合计和未来 7 天 / 30 天 / 一年（与首页同一张卡）。
// - 24 个月柱状图：点一列选中这个月（?month=YYYY-MM），下方分类环形图、花费排行、按原始币种都只看这个月；
//   未选时是「未来一年」。图表下方保留「未计入」「无法预计」两个台账缺口入口。
// - 月均拼图：每个币种一块，表示当前订阅的月均结构，不随选中的月份变化；无法折算、由权益包承担各一行。
// 手机单栏、整页滚动；桌面 12 列网格，整页在一栏里滚动（顶栏和导航不动）。

const route = getRouteApi("/app/spending");

export function SpendingPage() {
  const desktop = useDesktopLayout();
  const search = route.useSearch();
  const navigate = useNavigate();
  const selectMonth = (month: string | undefined) =>
    void navigate({ to: "/spending", search: { month }, replace: true });
  const month = useThisMonth();
  const analytics = useSpendingAnalytics();
  const queryClient = useQueryClient();
  const [picked, setPicked] = useState<string>();

  const data = analytics.data;
  const currencies = useMemo(() => (data ? originalCurrencies(data.months) : []), [data]);
  const basis = useMemo(() => (data ? chartBasis(data, picked) : null), [data, picked]);
  const range = useMemo(() => (data ? rangeOf(data, search.month) : null), [data, search.month]);

  // 都没加载到（服务器连不上等）：整页说明原因并给重试，不留一排空面板
  const failed = (month.isError && !month.data) || (analytics.isError && !data);
  if (failed) {
    const error = month.isError ? month.error : analytics.error;
    return (
      <EmptyState
        icon={CloudOff}
        text={`花费加载失败：${errorMessage(error)}`}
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
      data={data}
      basis={basis}
      range={range}
      currencies={currencies}
      onPickCurrency={setPicked}
      onSelect={selectMonth}
      desktop={desktop}
      className={desktop ? "col-span-12" : undefined}
    />
  );

  if (!desktop) {
    return (
      <div className="grid gap-3">
        <SpendHeroCard variant="spending" />
        {trend}
        <CategoryDonut range={range} basis={basis} desktop={false} />
        <SpendingRanking range={range} />
        <CurrencyBreakdown range={range} />
        <MosaicPanel desktop={false} />
      </div>
    );
  }
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto grid max-w-[1240px] grid-cols-12 content-start gap-3.5 px-6 pt-5 pb-10">
        <SpendHeroCard variant="spending" className="col-span-12" />
        {trend}
        <CategoryDonut range={range} basis={basis} desktop className="col-span-6" />
        <SpendingRanking range={range} className="col-span-6" />
        <CurrencyBreakdown range={range} className="col-span-5" />
        <MosaicPanel desktop className="col-span-7" />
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
