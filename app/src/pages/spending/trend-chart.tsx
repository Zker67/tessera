import { useRef, useState, type PointerEvent } from "react";
import { cn } from "cn";
import { Banknote, CalendarRange, ChartColumn, ChevronLeft, ChevronRight, X } from "lucide-react";
import { ConversionNote, CurrencyLines } from "@/components/money/money";
import { IconButton } from "@/components/ui/icon-button";
import { Panel } from "@/components/ui/panel";
import { Skeleton } from "@/components/ui/skeleton";
import { Tip } from "@/components/ui/tooltip";
import { compactMoney } from "@/lib/format";
import type { SpendingSummary } from "@/lib/types";
import { currentMonth, monthLabel, noteFor, useMonthActual, useTrend } from "./spending-queries";

// 近 6 个月实付（.ui/layouts.md、Subnook SP1/SP6/SP10）：每个币种一张柱状图，不同币种不叠加。
// 点柱子选中这个月，下方显示这个月各币种的实付；再点一次或点图表空白处取消（选中的月份写在地址 ?month=）。
// 没有付款记录的月份不画柱子，只留一条虚线底，tooltip 写明「没有付款记录」，不当成 0 画。
// 手机上不横向滚动：左右滑动或点 ‹ › 整屏切换到更早 / 更近的 6 个月。柱高只按比例画，不做金额运算。

export interface TrendPanelProps {
  selected: string | undefined;
  onSelect: (month: string | undefined) => void;
  className?: string;
}

/** 窗口里出现过的币种，按第一次出现的顺序。 */
export function trendCurrencies(byMonth: SpendingSummary["actual"]["by_month"]): string[] {
  const seen: string[] = [];
  for (const m of byMonth) {
    for (const t of m.totals) if (!seen.includes(t.currency)) seen.push(t.currency);
  }
  return seen;
}

export function TrendPanel({ selected, onSelect, className }: TrendPanelProps) {
  const [page, setPage] = useState(0);
  const trend = useTrend(page);
  const months = trend.months;
  const byMonth = trend.data?.actual.by_month ?? [];
  const currencies = trendCurrencies(byMonth);
  const swipe = useRef<{ x: number; y: number } | null>(null);

  function onPointerDown(e: PointerEvent) {
    if (e.pointerType === "mouse") return;
    swipe.current = { x: e.clientX, y: e.clientY };
  }
  function onPointerUp(e: PointerEvent) {
    const start = swipe.current;
    swipe.current = null;
    if (!start) return;
    const dx = e.clientX - start.x;
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(e.clientY - start.y)) return;
    // 向右滑看更早的月份，向左滑回到更近的月份
    setPage((p) => (dx > 0 ? p + 1 : Math.max(0, p - 1)));
  }

  return (
    <Panel
      title="近 6 个月实付"
      icon={ChartColumn}
      className={className}
      tag={
        <span className="num ml-1 rounded-[6px] bg-sunk px-1.5 text-[13px] whitespace-nowrap text-ink-2">
          {months[0]} 至 {months[5]}
        </span>
      }
      actions={
        <>
          <IconButton
            icon={ChevronLeft}
            label="更早的 6 个月"
            onClick={() => setPage((p) => p + 1)}
          />
          <IconButton
            icon={ChevronRight}
            label="更近的 6 个月"
            disabled={page === 0}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
          />
        </>
      }
    >
      <div
        className="grid gap-4 touch-pan-y"
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={() => (swipe.current = null)}
        onClick={(e) => {
          if (e.target === e.currentTarget) onSelect(undefined);
        }}
      >
        {!trend.data ? (
          <Skeleton className="h-[150px] desk:h-[200px]" />
        ) : currencies.length === 0 ? (
          <p className="grid h-[120px] place-items-center text-[14px] text-ink-3">
            这 6 个月没有付款记录
          </p>
        ) : (
          <div
            className={cn("grid gap-4", currencies.length > 1 && "desk:grid-cols-2")}
            onClick={(e) => {
              if (e.target === e.currentTarget) onSelect(undefined);
            }}
          >
            {currencies.map((c) => (
              <CurrencyBars
                key={c}
                currency={c}
                months={months}
                byMonth={byMonth}
                selected={selected}
                onSelect={onSelect}
              />
            ))}
          </div>
        )}
        {selected && <SelectedMonth month={selected} onClear={() => onSelect(undefined)} />}
      </div>
    </Panel>
  );
}

function CurrencyBars({
  currency,
  months,
  byMonth,
  selected,
  onSelect,
}: {
  currency: string;
  months: string[];
  byMonth: SpendingSummary["actual"]["by_month"];
  selected: string | undefined;
  onSelect: (month: string | undefined) => void;
}) {
  const now = currentMonth();
  const values = months.map((m) => {
    const amount =
      byMonth.find((b) => b.month === m)?.totals.find((t) => t.currency === currency)?.amount ??
      null;
    return { month: m, amount };
  });
  const max = Math.max(0, ...values.map((v) => (v.amount === null ? 0 : Number(v.amount))));
  const code = currency === "(未知币种)" ? null : currency;
  return (
    <figure className="m-0 grid gap-2">
      <figcaption className="flex items-center gap-1.5 text-[13px] text-ink-2">
        <Banknote aria-hidden className="size-4" />
        <span className="num text-[15px]">{code ?? "币种未知"}</span>
      </figcaption>
      <div role="list" className="grid h-[132px] grid-cols-6 gap-2 desk:h-[170px]">
        {values.map((v) => {
          const n = v.amount === null ? 0 : Number(v.amount);
          const ratio = max > 0 ? Math.max(n, 0) / max : 0;
          const on = v.month === selected;
          const dim = selected !== undefined && !on;
          const tip =
            v.amount === null
              ? `${monthLabel(v.month)}没有付款记录`
              : `${monthLabel(v.month)} ${compactMoney(v.amount, code)}`;
          return (
            <Tip key={v.month} content={tip} side="top">
              <button
                type="button"
                role="listitem"
                aria-label={tip}
                aria-pressed={on}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect(on ? undefined : v.month);
                }}
                className="group/bar grid min-w-0 grid-rows-[minmax(0,1fr)_auto] justify-items-center gap-1.5 rounded-[8px] pt-1 focus-visible:outline-2 focus-visible:outline-ink"
              >
                <span className="flex h-full w-full items-end justify-center">
                  {v.amount === null ? (
                    <span className="h-0 w-[70%] max-w-[34px] border-t-2 border-dashed border-line" />
                  ) : (
                    <span
                      className={cn(
                        "w-[70%] max-w-[34px] rounded-t-[4px] rounded-b-[2px] transition-[height,background-color,opacity] duration-200 ease-ui",
                        v.month === now || on
                          ? "bg-ink"
                          : "bg-[color-mix(in_srgb,var(--ink)_24%,var(--card))] group-hover/bar:bg-[color-mix(in_srgb,var(--ink)_55%,var(--card))]",
                        dim && "opacity-35",
                      )}
                      style={{ height: `${Math.max(ratio * 100, 3)}%` }}
                    />
                  )}
                </span>
                <span
                  className={cn(
                    "text-[11.5px] whitespace-nowrap",
                    on ? "font-semibold text-ink" : "text-ink-3",
                  )}
                >
                  {Number(v.month.slice(5))} 月
                </span>
              </button>
            </Tip>
          );
        })}
      </div>
    </figure>
  );
}

/** 选中月份的各币种实付。 */
function SelectedMonth({ month, onClear }: { month: string; onClear: () => void }) {
  const actual = useMonthActual(month);
  const data = actual.data?.actual;
  return (
    <div className="grid gap-1.5 rounded-[12px] bg-sunk px-3.5 py-3">
      <div className="flex items-center gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-[6px] bg-card px-2 py-0.5 text-[13px] font-semibold">
          <CalendarRange aria-hidden className="size-4" />
          {monthLabel(month)}
        </span>
        <span className="flex-1" />
        <IconButton icon={X} label="取消选中" onClick={onClear} />
      </div>
      {data ? (
        <>
          <CurrencyLines totals={data.totals} size="md" empty="这个月没有付款记录" />
          <ConversionNote converted={noteFor(data.totals, data.converted)} />
        </>
      ) : (
        <Skeleton className="h-6 w-28" />
      )}
    </div>
  );
}
