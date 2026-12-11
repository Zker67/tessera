import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { cn } from "cn";
import {
  CalendarRange,
  ChartColumn,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  X,
} from "lucide-react";
import { CurrencyLines } from "@/components/money/money";
import { IconButton } from "@/components/ui/icon-button";
import { InfoTip } from "@/components/ui/info-tip";
import { Panel } from "@/components/ui/panel";
import { Segmented } from "@/components/ui/segmented";
import { Skeleton } from "@/components/ui/skeleton";
import { Tip } from "@/components/ui/tooltip";
import { compactMoney } from "@/lib/format";
import type { MoneySummary, SpendingAnalytics } from "@/lib/types";
import {
  UNKNOWN_CURRENCY,
  amountOf,
  basisMoney,
  initialScrollLeft,
  missingRates,
  monthBars,
  type Bar,
  type Basis,
  type Range,
} from "./analytics-data";
import { LedgerGaps } from "./ledger-gaps";
import { monthLabel } from "./spending-queries";

// 24 个月柱状图（.ui/components.md「24 个月柱状图」、Subnook §6）：
// 过去 12 个月 + 本月 + 未来 11 个月，柱高 = 整月合计；已付实色、预计浅色加虚线顶，本月上下分段。
// 点一列选中这个月（写进 ?month=），下方环形图、排行、币种都切到这个月；再点一次、点空白处或 Esc 取消，回到「未来一年」。
// 图表区单独横向滑动（浏览器按手势方向锁定，不影响页面竖滑），打开时本月停在左侧约 22%；桌面标题行有 ‹ › 翻页。
// 没有展示币种时只画一个原币种（标题行切换），不同币种不相加。

export interface TrendPanelProps {
  data: SpendingAnalytics | undefined;
  basis: Basis | null;
  range: Range | null;
  /** 没有展示币种时可选的原币种 */
  currencies: string[];
  onPickCurrency: (currency: string) => void;
  onSelect: (month: string | undefined) => void;
  desktop: boolean;
  className?: string;
}

const PAID = "bg-[color-mix(in_srgb,var(--ink)_55%,var(--card))]";
const PAID_ON = "bg-ink";
const PROJECTED =
  "bg-[color-mix(in_srgb,var(--ink)_16%,var(--card))] border-t-[1.5px] border-dashed border-[color-mix(in_srgb,var(--ink)_50%,var(--card))]";
const PROJECTED_ON =
  "bg-[color-mix(in_srgb,var(--ink)_32%,var(--card))] border-t-[1.5px] border-dashed border-ink";
// 计划支出（手动续费）：浅色斜纹，和预计自动扣费区分开（RULE-007 分开表达）
const PLANNED =
  "bg-[repeating-linear-gradient(135deg,color-mix(in_srgb,var(--ink)_26%,var(--card))_0_2px,color-mix(in_srgb,var(--ink)_8%,var(--card))_2px_5px)] border-t-[1.5px] border-dashed border-[color-mix(in_srgb,var(--ink)_50%,var(--card))]";
const PLANNED_ON =
  "bg-[repeating-linear-gradient(135deg,color-mix(in_srgb,var(--ink)_48%,var(--card))_0_2px,color-mix(in_srgb,var(--ink)_18%,var(--card))_2px_5px)] border-t-[1.5px] border-dashed border-ink";

function reducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function TrendPanel({
  data,
  basis,
  range,
  currencies,
  onPickCurrency,
  onSelect,
  desktop,
  className,
}: TrendPanelProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const positioned = useRef(false);
  const [edges, setEdges] = useState({ start: true, end: true });
  const bars = data && basis ? monthBars(data.months, basis) : [];
  const selected = range?.month ?? undefined;
  const hasBars = bars.length > 0;

  function updateEdges() {
    const el = scroller.current;
    if (!el) return;
    const start = el.scrollLeft <= 1;
    const end = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1;
    // 滚动时只在到达 / 离开两端时才更新，避免每帧重渲染
    setEdges((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
  }

  // 首次有柱子时定位：地址里选中的月份（没有就是本月）停在左侧约 22%
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || positioned.current || !hasBars) return;
    const target = selected ?? bars.find((b) => b.current)?.month;
    const col = target ? el.querySelector<HTMLElement>(`[data-month="${target}"]`) : null;
    if (col) el.scrollLeft = initialScrollLeft(col.offsetLeft, el.clientWidth, el.scrollWidth);
    positioned.current = true;
    updateEdges();
  });

  // 窗口缩放后重新判断两端
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(updateEdges);
    ro.observe(el);
    return () => ro.disconnect();
  }, [hasBars]);

  function page(dir: 1 | -1) {
    const el = scroller.current;
    if (!el) return;
    el.scrollBy({
      left: dir * el.clientWidth * 0.75,
      behavior: reducedMotion() ? "auto" : "smooth",
    });
  }

  const picker = basis?.mode === "original" && currencies.length > 1 && (
    <>
      <InfoTip content="未设置展示币种：每次只画一个币种，不同币种不相加" />
      <Segmented
        value={basis.currency}
        onValueChange={onPickCurrency}
        options={currencies.map((c) => ({
          value: c,
          label: c === UNKNOWN_CURRENCY ? "币种未知" : c,
        }))}
        aria-label="图表币种"
        className="max-w-[60vw] overflow-x-auto desk:max-w-none"
      />
    </>
  );

  return (
    <Panel
      title="每月花费"
      icon={ChartColumn}
      className={className}
      actions={
        (picker || desktop) && (
          <>
            {picker}
            {desktop && (
              <>
                <IconButton
                  icon={ChevronLeft}
                  label="更早"
                  disabled={edges.start}
                  onClick={() => page(-1)}
                />
                <IconButton
                  icon={ChevronRight}
                  label="更晚"
                  disabled={edges.end}
                  onClick={() => page(1)}
                />
              </>
            )}
          </>
        )
      }
    >
      <div
        className="grid gap-3"
        onClick={(e) => {
          // 点图表空白处取消选中（列、按钮、切换器之外）
          if (!(e.target as HTMLElement).closest("button, a, [role=radiogroup]")) {
            onSelect(undefined);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape" && selected) onSelect(undefined);
        }}
      >
        {!data || !range ? (
          <>
            <div className="grid gap-1.5">
              <Skeleton className="h-5 w-24" />
              <Skeleton className="h-8 w-40" />
            </div>
            <Skeleton className="h-[150px] desk:h-[190px]" />
          </>
        ) : (
          <>
            <RangeSummary range={range} basis={basis} onClear={() => onSelect(undefined)} />
            {!basis ? (
              <p className="grid h-[120px] place-items-center text-[14px] text-ink-3">
                这 24 个月没有花费
              </p>
            ) : (
              <div
                ref={scroller}
                onScroll={updateEdges}
                className="relative -mx-1 overflow-x-auto overscroll-x-contain [scrollbar-width:none] desk:[scrollbar-width:thin]"
              >
                <div
                  role="list"
                  aria-label="每月花费"
                  className="flex h-[150px] w-max desk:h-[190px]"
                >
                  {bars.map((bar, i) => (
                    <Column
                      key={bar.month}
                      bar={bar}
                      basis={basis}
                      first={i === 0}
                      selected={selected}
                      onSelect={onSelect}
                    />
                  ))}
                </div>
              </div>
            )}
          </>
        )}
        <LedgerGaps />
      </div>
    </Panel>
  );
}

/** 一列：柱子 + 月份标签，整列可点（手机 44px 宽、桌面 56px）。 */
function Column({
  bar,
  basis,
  first,
  selected,
  onSelect,
}: {
  bar: Bar;
  basis: Basis;
  first: boolean;
  selected: string | undefined;
  onSelect: (month: string | undefined) => void;
}) {
  const on = bar.month === selected;
  const dim = selected !== undefined && !on;
  const [year, mm] = bar.month.split("-");
  const january = mm === "01";
  const tip = columnTip(bar, basis);
  const { paidShare, plannedShare } = bar;
  const projectedShare = Math.max(1 - paidShare - plannedShare, 0);
  const segment = (grow: number): CSSProperties => ({ flex: `${grow} 1 0` });
  return (
    <Tip content={tip} side="top">
      <button
        type="button"
        role="listitem"
        data-month={bar.month}
        aria-label={tip}
        aria-pressed={on}
        onClick={() => onSelect(on ? undefined : bar.month)}
        className={cn(
          "group/col relative grid h-full w-11 shrink-0 grid-rows-[minmax(0,1fr)_auto] justify-items-center gap-1.5 rounded-[8px] pt-4 pb-0.5 desk:w-14",
          "transition-colors duration-120 ease-ui hover:bg-sunk focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink",
          january && !first && "rounded-l-none border-l border-dashed border-line",
        )}
      >
        {(january || first) && (
          <span className="num absolute top-0 left-1 text-[11.5px] leading-none text-ink-3">
            {year}
          </span>
        )}
        <span className="flex h-full w-full items-end justify-center">
          {bar.empty ? (
            <span className="h-0 w-[60%] max-w-7 border-t-2 border-dashed border-line" />
          ) : (
            <span
              className={cn(
                "flex w-[60%] max-w-7 flex-col overflow-hidden rounded-t-[4px] rounded-b-[2px] transition-[height,opacity] duration-200 ease-ui",
                dim && "opacity-40",
              )}
              style={{ height: `${Math.max(bar.height * 100, 3)}%` }}
            >
              {plannedShare > 0 && (
                <span
                  className={cn(
                    "transition-colors duration-120 ease-ui",
                    on ? PLANNED_ON : PLANNED,
                  )}
                  style={segment(plannedShare)}
                />
              )}
              {projectedShare > 0 && (
                <span
                  className={cn(
                    "transition-colors duration-120 ease-ui",
                    on ? PROJECTED_ON : PROJECTED,
                  )}
                  style={segment(projectedShare)}
                />
              )}
              {paidShare > 0 && (
                <span
                  className={cn(
                    "transition-colors duration-120 ease-ui",
                    on
                      ? PAID_ON
                      : cn(
                          PAID,
                          "group-hover/col:bg-[color-mix(in_srgb,var(--ink)_72%,var(--card))]",
                        ),
                  )}
                  style={segment(paidShare)}
                />
              )}
            </span>
          )}
        </span>
        <span
          className={cn(
            "text-[11.5px] whitespace-nowrap",
            on || bar.current ? "font-semibold text-ink" : "text-ink-3",
          )}
        >
          {bar.current ? "本月" : `${Number(mm)}月`}
        </span>
      </button>
    </Tip>
  );
}

/** 列的说明：月份 + 已付 / 预计 / 计划；没有花费时写明，不写 0。 */
function columnTip(bar: Bar, basis: Basis): string {
  const label = monthLabel(bar.month);
  if (bar.empty) {
    return basis.mode === "original"
      ? `${label}没有 ${basis.currency === UNKNOWN_CURRENCY ? "币种未知的" : basis.currency} 花费`
      : `${label}没有花费`;
  }
  const parts: string[] = [];
  if (bar.paid && bar.paid.value > 0) parts.push(`已付 ${basisMoney(bar.paid, basis)}`);
  if (bar.projected && bar.projected.value > 0) {
    parts.push(`预计 ${basisMoney(bar.projected, basis)}`);
  }
  if (bar.planned && bar.planned.value > 0) {
    parts.push(`计划 ${basisMoney(bar.planned, basis)}`);
  }
  const partial = bar.total?.partial ? "（缺汇率，只含已换算部分）" : "";
  return `${label} ${parts.join(" · ")}${partial}`;
}

/** 顶部：当前范围 + 合计，下一行已付 / 预计 / 计划（色块兼作图例）。 */
function RangeSummary({
  range,
  basis,
  onClear,
}: {
  range: Range;
  basis: Basis | null;
  onClear: () => void;
}) {
  const b = range.breakdown;
  const total = basis?.mode === "converted" ? amountOf(b.total, basis) : null;
  const missing = basis?.mode === "converted" ? missingRates(b.total) : [];
  return (
    <div className="grid gap-1">
      <div className="flex min-h-8 items-center gap-1.5">
        <span className="inline-flex items-center gap-1.5 rounded-[6px] bg-sunk px-2 py-0.5 text-[13px] font-semibold">
          <CalendarRange aria-hidden className="size-4" />
          {range.label}
        </span>
        {range.month === null ? (
          <InfoTip
            content={`${b.from} 至 ${b.to}：已付 + 预计自动扣费 + 手动续费的计划支出；点柱子只看某个月`}
          />
        ) : (
          <IconButton icon={X} label="取消选中" onClick={onClear} className="desk:size-7" />
        )}
      </div>
      {total ? (
        <span className="num text-[30px] leading-[1.05] font-[650]">
          {basis && basisMoney(total, basis)}
        </span>
      ) : (
        <CurrencyLines totals={b.total.totals} size="md" empty={`${range.label}没有花费`} />
      )}
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[12.5px] text-ink-2">
        <Part label="已付" swatch={PAID} summary={b.paid} basis={basis} />
        <Part label="预计" swatch={PROJECTED} summary={b.projected} basis={basis} />
        <Part label="计划" swatch={PLANNED} summary={b.planned} basis={basis} />
        {missing.length > 0 && (
          <span className="inline-flex items-center gap-1 text-ink-3">
            <CircleAlert aria-hidden className="size-3.5 text-red" />
            未含 {missing.join("、")}（缺汇率）
          </span>
        )}
      </div>
    </div>
  );
}

function Part({
  label,
  swatch,
  summary,
  basis,
}: {
  label: string;
  swatch: string;
  summary: MoneySummary;
  basis: Basis | null;
}) {
  if (summary.totals.length === 0) return null;
  const a = basis?.mode === "converted" ? amountOf(summary, basis) : null;
  // 有换算额写一个数；没有展示币种时每个币种分开写，不相加
  const text =
    a && basis
      ? basisMoney(a, basis)
      : summary.totals
          .map((t) => compactMoney(t.amount, t.currency === UNKNOWN_CURRENCY ? null : t.currency))
          .join(" · ");
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden className={cn("size-2.5 rounded-[3px]", swatch)} />
      {label}
      <span className="num text-[14px] text-ink">{text}</span>
    </span>
  );
}
