import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { cn } from "cn";
import { ChartPie, CircleAlert } from "lucide-react";
import { Panel } from "@/components/ui/panel";
import { Skeleton } from "@/components/ui/skeleton";
import { Tip } from "@/components/ui/tooltip";
import { compactMoney } from "@/lib/format";
import {
  UNKNOWN_CURRENCY,
  amountOf,
  arcsOf,
  basisMoney,
  categorySlices,
  tweenArcs,
  type Arc,
  type Basis,
  type Range,
  type Slice,
} from "./analytics-data";

// 按分类环形图（.ui/components.md「分类环形图」、Subnook §6）：纯 SVG，不引图表库。
// 颜色按分类名固定（categoryColor），切换月份不跳色；切换范围时弧段形变 400ms，
// 中途再切换从当前画面接着过渡；减少动态效果时直接切换；首次出现不播放。

const DURATION = 400;
const R = 43;
const STROKE = 14;
const C = 2 * Math.PI * R;
const GAP = (2.5 / 360) * C;

const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

function sameArcs(a: Arc[], b: Arc[]) {
  return (
    a.length === b.length &&
    a.every((x, i) => {
      const y = b[i];
      return (
        y &&
        x.key === y.key &&
        Math.abs(x.start - y.start) < 1e-6 &&
        Math.abs(x.size - y.size) < 1e-6
      );
    })
  );
}

/** 画面上的弧：目标变化时从当前态过渡过去。 */
function useTweenedArcs(target: Arc[]): Arc[] {
  const [shown, setShown] = useState(target);
  const current = useRef(target);
  const latest = useRef(target);
  latest.current = target;
  // 画过非空的圆环之后才播放过渡；首次加载直接到位
  const seen = useRef(target.length > 0);
  const signature = target
    .map((a) => `${a.key}:${a.start.toFixed(5)}:${a.size.toFixed(5)}`)
    .join("|");
  useEffect(() => {
    const to = latest.current;
    const from = current.current;
    if (sameArcs(from, to)) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce || !seen.current) {
      seen.current = to.length > 0;
      current.current = to;
      setShown(to);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / DURATION);
      const next = p >= 1 ? to : tweenArcs(from, to, easeOutCubic(p));
      current.current = next;
      setShown(next);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [signature]);
  return shown;
}

function percentText(p: number): string {
  return `${Number(p.toFixed(1))}%`;
}

export function CategoryDonut({
  range,
  basis,
  desktop,
  className,
}: {
  range: Range | null;
  basis: Basis | null;
  desktop: boolean;
  className?: string;
}) {
  const navigate = useNavigate();
  const cats = range?.breakdown.by_category;
  const slices = useMemo(() => (cats && basis ? categorySlices(cats, basis) : []), [cats, basis]);
  const arcs = useTweenedArcs(useMemo(() => arcsOf(slices), [slices]));
  const sum = slices.reduce((n, s) => n + Math.max(s.amount?.value ?? 0, 0), 0);
  const total = range && basis ? amountOf(range.breakdown.total, basis) : null;

  return (
    <Panel
      title="按分类"
      icon={ChartPie}
      className={className}
      tag={
        range && (
          <span className="ml-1 rounded-[6px] bg-sunk px-1.5 text-[13px] whitespace-nowrap text-ink-2">
            {range.label}
          </span>
        )
      }
    >
      {!range ? (
        <div className="grid justify-items-center gap-4 desk:grid-cols-[auto_minmax(0,1fr)] desk:items-center">
          <Skeleton className="size-[176px] rounded-full desk:size-[188px]" />
          <div className="grid w-full gap-2">
            <Skeleton className="h-8" />
            <Skeleton className="h-8" />
            <Skeleton className="h-8" />
          </div>
        </div>
      ) : (
        <div
          className={cn(
            "grid gap-4",
            desktop ? "grid-cols-[auto_minmax(0,1fr)] items-center" : "justify-items-center",
          )}
        >
          <div className="relative size-[176px] desk:size-[188px]">
            <svg viewBox="0 0 100 100" className="size-full" aria-hidden>
              <circle cx="50" cy="50" r={R} fill="none" stroke="var(--sunk)" strokeWidth={STROKE} />
              {arcs.map((a) => {
                const gap = arcs.length > 1 ? GAP : 0;
                const len = Math.max(a.size * C - gap, 0.2);
                return (
                  <circle
                    key={a.key}
                    cx="50"
                    cy="50"
                    r={R}
                    fill="none"
                    stroke={`var(--c-${a.color})`}
                    strokeWidth={STROKE}
                    strokeDasharray={`${len} ${C}`}
                    strokeDashoffset={-(a.start * C + gap / 2)}
                    transform="rotate(-90 50 50)"
                  />
                );
              })}
            </svg>
            <div className="absolute inset-0 grid place-content-center justify-items-center gap-0.5 text-center">
              <span className="text-[12px] text-ink-3">
                {range.breakdown.by_category.length} 个分类
              </span>
              {total && basis ? (
                <span className="num max-w-[120px] truncate text-[20px] leading-none font-semibold">
                  {basisMoney(total, basis)}
                </span>
              ) : (
                <span className="text-[13px] text-ink-3">—</span>
              )}
            </div>
          </div>
          {slices.length === 0 ? (
            <p className="py-2 text-[14px] text-ink-3">{range.label}没有花费</p>
          ) : (
            <ul className="grid w-full">
              {slices.map((s) => (
                <LegendRow
                  key={s.key}
                  slice={s}
                  basis={basis}
                  share={
                    basis?.mode === "original" && s.amount && sum > 0
                      ? (Math.max(s.amount.value, 0) / sum) * 100
                      : s.category.percent
                  }
                  onOpen={
                    s.category.category_id
                      ? () =>
                          void navigate({
                            to: "/subscriptions",
                            search: { category: s.category.category_id ?? undefined },
                          })
                      : undefined
                  }
                />
              ))}
            </ul>
          )}
        </div>
      )}
    </Panel>
  );
}

function LegendRow({
  slice,
  basis,
  share,
  onOpen,
}: {
  slice: Slice;
  basis: Basis | null;
  share: number | null;
  onOpen?: () => void;
}) {
  const c = slice.category;
  // 这个口径下没有金额：原币模式下写它的其他币种（不相加）
  const other = c.totals
    .map((t) => compactMoney(t.amount, t.currency === UNKNOWN_CURRENCY ? null : t.currency))
    .join(" · ");
  const content = (
    <>
      <span aria-hidden className="seal" data-cat={slice.color} />
      <span className="min-w-0 truncate text-[14px] desk:text-[13.5px]">{c.name}</span>
      <span className="text-[12.5px] whitespace-nowrap text-ink-3">{c.count} 个</span>
      <span className="flex-1" />
      {share !== null && (
        <span className="num text-[14px] whitespace-nowrap text-ink-2">{percentText(share)}</span>
      )}
      <span className="num min-w-[4.5em] text-right text-[15px] whitespace-nowrap">
        {slice.amount && basis ? (
          basisMoney(slice.amount, basis)
        ) : (
          <span className="text-ink-3">{other}</span>
        )}
      </span>
      {slice.amount?.partial && (
        <Tip content="含缺汇率的订阅，只算已换算部分" side="top">
          <span tabIndex={0} className="inline-grid rounded-[4px]">
            <CircleAlert aria-hidden className="size-3.5 text-red" />
          </span>
        </Tip>
      )}
    </>
  );
  const row = "flex min-h-11 w-full items-center gap-2 rounded-[8px] px-1.5 desk:min-h-9";
  return (
    <li>
      {onOpen ? (
        <Tip content="查看这个分类的订阅" side="top">
          <button
            type="button"
            onClick={onOpen}
            className={cn(row, "text-left transition-colors duration-120 ease-ui hover:bg-sunk")}
          >
            {content}
          </button>
        </Tip>
      ) : (
        <div className={row}>{content}</div>
      )}
    </li>
  );
}
