import { useRef, useState } from "react";
import { cn } from "cn";
import { AnimatePresence, motion } from "motion/react";
import { CalendarCheck2, ChevronLeft, ChevronRight, CircleAlert, Ticket } from "lucide-react";
import { ServiceIcon } from "@/components/service-icon/service-icon";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Tip } from "@/components/ui/tooltip";
import { noChargeCountText } from "@/lib/cost";
import { motionTokens } from "@/lib/motion";
import type { BillingCalendar, CalendarEntry, MoneySummary } from "@/lib/types";
import { type CellMarks, cellMarks, summaryBreakdown, summaryView } from "./calendar-data";
import {
  WEEKDAYS,
  dayTitle,
  monthGrid,
  monthOf,
  monthTitle,
  shiftMonth,
  swipeStep,
  type GridCell,
} from "./calendar-dates";

// 月历图标网格（.ui/components.md「月历图标网格」）：
// 顶部一行：本月账单笔数、「含到期等」开关、「今天」；月份卡：「2026 年 12 月」+ ‹ › + 合计 / 已付；
// 7 列（周一到周日）× 6 行。今天的日期数字有细环，选中的格子用 sel 底色 + 描边；
// 格内图标：1 个居中，2–3 个微叠，超过 3 个画前 2 个 + 「+N」；预计扣费半透明加虚线边，已付实色；有已过扣费日的右上角小红点。
// 三个维度分开表达（lib/cost.ts）：容器（实色 / 虚线）是确定性，右下角的票券小角标是不用付钱（抵扣、免费），红点是要处理。
// 顶部笔数只算要付钱的，后面跟「· 3 项抵扣」。
// 手机上左右滑动切月（touch-action: pan-y，竖着滑照常滚动页面）。日期全部来自服务端，这里只排版。

export interface CalendarNav {
  month?: string;
  day?: string;
}

export function CalendarGrid({
  month,
  selected,
  today,
  data,
  events,
  fill = false,
  onNavigate,
  onToday,
  onEvents,
}: {
  month: string;
  selected: string;
  today: string;
  /** 这个月的数据；加载中为 undefined（格子照常排出来，只是没有图标） */
  data: BillingCalendar | undefined;
  events: boolean;
  /** 桌面：月历撑满所在的栏，6 行等分高度 */
  fill?: boolean;
  onNavigate: (next: CalendarNav) => void;
  onToday: () => void;
  onEvents: (on: boolean) => void;
}) {
  const atToday = monthOf(today) === month && selected === today;
  return (
    <div className={cn("grid gap-3", fill && "flex min-h-0 flex-1 flex-col")}>
      <div className="flex min-h-9 items-center gap-2">
        <span className="flex items-baseline gap-1 text-[13px] whitespace-nowrap text-ink-2">
          {data ? (
            <span className="num text-[18px] font-semibold text-ink">{data.bill_count}</span>
          ) : (
            <Skeleton className="h-4 w-5 self-center" />
          )}
          笔账单
          {data && noChargeCountText(data.covered_count, data.free_count) && (
            <Tip content="权益抵扣、免费的期数：照常画在日历上，不计入笔数和合计" side="bottom">
              <span tabIndex={0} className="ml-1 text-ink-3">
                · {noChargeCountText(data.covered_count, data.free_count)}
              </span>
            </Tip>
          )}
        </span>
        <span className="flex-1" />
        <Tip content="叠加到期、取消截止、激活截止等非扣费事件" side="bottom">
          <label className="flex cursor-pointer items-center gap-2 text-[13px] whitespace-nowrap text-ink-2">
            含到期等
            <Switch checked={events} onCheckedChange={onEvents} aria-label="含到期等事件" />
          </label>
        </Tip>
        <Tip content="回到今天" side="bottom">
          <Button size="sm" icon={CalendarCheck2} disabled={atToday} onClick={onToday}>
            今天
          </Button>
        </Tip>
      </div>

      <section
        aria-label={monthTitle(month)}
        className={cn(
          "rounded-[16px] bg-card p-3 desk:p-4",
          fill && "flex min-h-0 flex-1 flex-col",
        )}
      >
        <div className="flex items-center gap-1 pl-1">
          <h2 className="num min-w-0 flex-1 truncate text-[20px] font-semibold desk:text-[19px]">
            {monthTitle(month)}
          </h2>
          <IconButton
            icon={ChevronLeft}
            label="上个月"
            onClick={() => onNavigate({ month: shiftMonth(month, -1) })}
          />
          <IconButton
            icon={ChevronRight}
            label="下个月"
            onClick={() => onNavigate({ month: shiftMonth(month, 1) })}
          />
        </div>
        <div className="flex flex-wrap gap-x-5 gap-y-1 pl-1">
          <SummaryStat label="合计" summary={data?.summary.total} />
          <SummaryStat label="已付" summary={data?.summary.paid} />
          {/* 手动续费的计划支出单独列出（RULE-007），没有时不占位 */}
          {data && data.summary.planned.totals.length > 0 && (
            <SummaryStat label="计划支出" summary={data.summary.planned} />
          )}
        </div>

        <div
          aria-hidden
          className="mt-3 mb-1 grid grid-cols-7 gap-0.5 text-center text-[12px] text-ink-3 desk:gap-1"
        >
          {WEEKDAYS.map((w) => (
            <span key={w}>{w}</span>
          ))}
        </div>
        <MonthCells
          month={month}
          selected={selected}
          today={today}
          days={data?.days}
          fill={fill}
          onNavigate={onNavigate}
        />
      </section>
    </div>
  );
}

/** 月度摘要的一项：有展示币种时显示换算金额（悬停看原币拆解），缺汇率时带红色提示；没有展示币种时按币种分列。 */
function SummaryStat({ label, summary }: { label: string; summary: MoneySummary | undefined }) {
  if (!summary) {
    return (
      <span className="flex items-center gap-1.5">
        <span className="text-[12.5px] text-ink-3">{label}</span>
        <Skeleton className="h-5 w-20" />
      </span>
    );
  }
  const view = summaryView(summary);
  if (view.kind === "none") {
    return (
      <span className="flex items-baseline gap-1.5">
        <span className="text-[12.5px] text-ink-3">{label}</span>
        <Tip content="没有已知金额" side="bottom">
          <span tabIndex={0} className="num text-[18px] text-ink-3">
            —
          </span>
        </Tip>
      </span>
    );
  }
  const tip = (
    <span className="grid gap-0.5">
      {summaryBreakdown(summary).map((line) => (
        <span key={line} className="num">
          {line}
        </span>
      ))}
      {view.missing.length > 0 && <span>未含 {view.missing.join("、")}（缺汇率）</span>}
    </span>
  );
  return (
    <span className="flex min-w-0 items-baseline gap-1.5">
      <span className="text-[12.5px] whitespace-nowrap text-ink-3">{label}</span>
      <Tip content={tip} side="bottom">
        <button
          type="button"
          className="inline-flex flex-wrap items-center gap-x-2 rounded-[6px] text-left focus-visible:outline-2 focus-visible:outline-ink"
        >
          {view.kind === "converted" ? (
            <span className="num text-[18px] font-semibold">{view.text}</span>
          ) : (
            view.lines.map((line) => (
              <span key={line} className="num text-[18px] font-semibold">
                {line}
              </span>
            ))
          )}
          {view.missing.length > 0 && (
            <CircleAlert aria-label="缺汇率" className="size-3.5 shrink-0 text-red" />
          )}
        </button>
      </Tip>
    </span>
  );
}

const slide = {
  enter: (dir: number) => ({ x: dir * 28, opacity: 0 }),
  center: { x: 0, opacity: 1 },
  exit: (dir: number) => ({ x: dir * -28, opacity: 0 }),
};

/** 6 × 7 的日期格；切月时整块往滑动方向淡出淡入。 */
function MonthCells({
  month,
  selected,
  today,
  days,
  fill,
  onNavigate,
}: {
  month: string;
  selected: string;
  today: string;
  days: BillingCalendar["days"] | undefined;
  fill: boolean;
  onNavigate: (next: CalendarNav) => void;
}) {
  // 切月方向：往后切从右边进，往前切从左边进
  const [shown, setShown] = useState({ month, dir: 0 });
  if (shown.month !== month) setShown({ month, dir: month > shown.month ? 1 : -1 });

  const byDate = new Map((days ?? []).map((d) => [d.date, d.entries] as const));
  const weeks = monthGrid(month);

  // 触屏滑动：只认 touch，水平位移够大才切月；滑过之后吞掉这次点击，免得顺手选中格子
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const swiped = useRef(false);

  return (
    <div
      className={cn("@container grid touch-pan-y overflow-x-clip", fill && "min-h-0 flex-1")}
      onPointerDown={(e) => {
        if (e.pointerType !== "touch") return;
        start.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
        swiped.current = false;
      }}
      onPointerUp={(e) => {
        const s = start.current;
        start.current = null;
        if (!s || s.id !== e.pointerId) return;
        const step = swipeStep(e.clientX - s.x, e.clientY - s.y);
        if (step !== 0) {
          swiped.current = true;
          onNavigate({ month: shiftMonth(month, step) });
        }
      }}
      onPointerCancel={() => {
        start.current = null;
      }}
      onClickCapture={(e) => {
        if (!swiped.current) return;
        swiped.current = false;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <AnimatePresence initial={false} mode="wait" custom={shown.dir}>
        <motion.div
          key={month}
          custom={shown.dir}
          variants={slide}
          initial="enter"
          animate="center"
          exit="exit"
          transition={motionTokens.fast}
          role="group"
          aria-label={`${monthTitle(month)}的日期`}
          className={cn(
            "grid grid-cols-7 gap-0.5 desk:gap-1",
            fill ? "grid-rows-[repeat(6,minmax(0,1fr))]" : "auto-rows-[minmax(58px,auto)]",
          )}
        >
          {weeks.flat().map((cell) => (
            <DayCell
              key={cell.date}
              cell={cell}
              entries={cell.inMonth ? byDate.get(cell.date) : undefined}
              selected={cell.date === selected}
              isToday={cell.date === today}
              past={cell.date < today}
              onSelect={() =>
                onNavigate(
                  cell.inMonth ? { day: cell.date } : { month: monthOf(cell.date), day: cell.date },
                )
              }
            />
          ))}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

function DayCell({
  cell,
  entries,
  selected,
  isToday,
  past,
  onSelect,
}: {
  cell: GridCell;
  entries: CalendarEntry[] | undefined;
  selected: boolean;
  isToday: boolean;
  past: boolean;
  onSelect: () => void;
}) {
  const marks = entries ? cellMarks(entries) : null;
  const label = [
    dayTitle(cell.date),
    isToday ? "今天" : null,
    marks && marks.bills > 0 ? `${marks.bills} 笔账单` : null,
    marks && marks.icons.some((i) => i.noCharge) ? "有抵扣或免费" : null,
    marks && marks.overdue ? "有已过扣费日" : null,
  ]
    .filter(Boolean)
    .join("，");
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-label={label}
      aria-pressed={selected}
      aria-current={isToday ? "date" : undefined}
      className={cn(
        "relative flex min-w-0 flex-col items-center gap-1 rounded-[10px] px-0.5 pt-1.5 pb-1.5",
        "transition-[background-color,box-shadow,scale] duration-120 ease-ui active:scale-[0.96]",
        "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink",
        selected
          ? "bg-sel shadow-[inset_0_0_0_1.5px_color-mix(in_srgb,var(--ink)_70%,transparent)] [--cell:var(--sel)]"
          : "[--cell:var(--card)] hover:bg-sunk hover:[--cell:var(--sunk)]",
        !cell.inMonth && "opacity-40",
      )}
    >
      <span
        className={cn(
          "num grid size-[26px] shrink-0 place-items-center rounded-full text-[15px] leading-none",
          isToday && "font-semibold text-ink ring-1 ring-ink",
          selected && "font-bold",
          past && !isToday && !selected && "text-ink-3",
        )}
      >
        {cell.day}
      </span>
      {marks && marks.icons.length > 0 && <CellIcons marks={marks} />}
      {marks?.overdue && (
        <span aria-hidden className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-red" />
      )}
    </button>
  );
}

/**
 * 格内图标：1 个居中（大一号），2–3 个微叠，更多时前 2 个 + 「+N」。格子宽时（月历宽 ≥ 512）图标放大、不叠。
 * 叠放的实色图标用格子底色（--cell）的描边隔开；.svc-icon 自带 box-shadow，所以这里用 outline 而不是 ring。
 */
function CellIcons({ marks }: { marks: CellMarks }) {
  const single = marks.icons.length === 1 && marks.extra === 0;
  return (
    <span className="flex min-h-0 flex-1 items-center justify-center">
      {marks.icons.map(({ entry, planned, noCharge }, i) => (
        <span
          key={entry.subscription_id}
          className={cn("relative inline-flex shrink-0", i > 0 && "-ml-1 @lg:ml-0.5")}
        >
          <ServiceIcon
            name={entry.title}
            iconKey={entry.icon_key}
            brandColor={entry.brand_color}
            size="xs"
            className={cn(
              single
                ? "size-5 rounded-[6px] text-[10px] @lg:size-6 @lg:rounded-[7px] @lg:text-[11px]"
                : "size-4 rounded-[4px] text-[9px] @lg:size-5 @lg:rounded-[5px] @lg:text-[10px]",
              planned
                ? "opacity-55 outline-1 outline-offset-1 outline-ink-3 outline-dashed"
                : "outline-[1.5px] outline-[color:var(--cell)]",
            )}
          />
          {noCharge && (
            // 不用付钱（抵扣、免费）：右下角一个票券小角标，不透明，和虚线的「推算」互不干扰
            <span
              aria-hidden
              className="absolute -right-1 -bottom-1 grid size-2.5 place-items-center rounded-full bg-[var(--cell)] text-ink-2 @lg:size-3"
            >
              <Ticket className="size-2 @lg:size-2.5" strokeWidth={2.5} />
            </span>
          )}
        </span>
      ))}
      {marks.extra > 0 && (
        <span className="num ml-0.5 text-[11px] leading-none font-semibold text-ink-2 @lg:text-[12px]">
          +{marks.extra}
        </span>
      )}
    </span>
  );
}
