import type { ComponentProps } from "react";
import { cn } from "cn";
import {
  BadgePercent,
  Banknote,
  CalendarDays,
  Infinity as InfinityIcon,
  Layers,
  RefreshCw,
} from "lucide-react";
import { ServiceIcon } from "@/components/service-icon/service-icon";
import { Skeleton } from "@/components/ui/skeleton";
import type { TicketMeter, TicketModel } from "./ticket";

// 票根 TicketCard（.ui/components.md「票根」）：左侧票面 + 右侧票根，交界处上下两个半圆缺口和打孔虚线。
// 形状、语气（3 天内 / 试用 / 已到期）、选中、悬停、按压都在 index.css 的 .ticket 里；这里只摆内容。
// 订阅列表、近期页、详情头部共用；数据先用 toTicket() 整理成 TicketModel。

export interface TicketCardProps extends Omit<ComponentProps<"button">, "children"> {
  ticket: TicketModel;
  /** 积分制订阅的余额；undefined 表示不显示，null 表示没有可显示的权益 */
  meter?: TicketMeter | null;
  /** 余额还在加载：先占一条余额条的位置 */
  meterLoading?: boolean;
  selected?: boolean;
}

/** 可点的票根（列表里）。 */
export function TicketCard({
  ticket,
  meter,
  meterLoading,
  selected,
  className,
  type = "button",
  ...props
}: TicketCardProps) {
  return (
    <button
      type={type}
      className={cn("ticket", className)}
      data-cat={ticket.cat}
      data-tone={ticket.tone === "normal" ? undefined : ticket.tone}
      data-selected={selected || undefined}
      aria-current={selected || undefined}
      {...props}
    >
      <TicketBody ticket={ticket} meter={meter} meterLoading={meterLoading} />
    </button>
  );
}

/** 不可点的票根（详情头部等）：没有悬停和按压效果。 */
export function TicketView({
  ticket,
  meter,
  meterLoading,
  className,
}: Pick<TicketCardProps, "ticket" | "meter" | "meterLoading" | "className">) {
  return (
    <div
      className={cn("ticket", className)}
      data-static
      data-cat={ticket.cat}
      data-tone={ticket.tone === "normal" ? undefined : ticket.tone}
    >
      <TicketBody ticket={ticket} meter={meter} meterLoading={meterLoading} />
    </div>
  );
}

function TicketBody({
  ticket: t,
  meter,
  meterLoading,
}: Pick<TicketCardProps, "ticket" | "meter" | "meterLoading">) {
  return (
    <>
      <span className="t-main">
        <span className="t-top">
          {t.iconKey || t.brandColor ? (
            <ServiceIcon
              name={t.name}
              iconKey={t.iconKey}
              brandColor={t.brandColor}
              muted={t.tone === "muted"}
              className="t-mark"
            />
          ) : (
            <span className="t-mark" aria-hidden>
              {t.initial}
            </span>
          )}
          <span className="t-title">
            <span className="t-name">{t.name}</span>
            {t.plan && <span className="t-plan">{t.plan}</span>}
          </span>
        </span>
        <span className="t-info">
          {t.event && (
            <span className="t-chip">
              <CalendarDays aria-hidden />
              {t.event.label}
              <span className="num">{t.event.date}</span>
            </span>
          )}
          <span className="t-chip">
            <Banknote aria-hidden />
            <span className="num">{t.price}</span>
            {t.regular && <s className="num t-approx">{t.regular}</s>}
            {t.approx && <span className="num t-approx">{t.approx}</span>}
          </span>
          {t.promo && (
            <span className="t-chip">
              <BadgePercent aria-hidden />
              {t.promo}
            </span>
          )}
          {t.pass && (
            <span className="t-chip">
              <Layers aria-hidden />
              Pass
            </span>
          )}
        </span>
        {meterLoading ? (
          <Skeleton className="h-[18px] w-full rounded-[5px]" />
        ) : (
          meter && <MeterLine meter={meter} />
        )}
      </span>
      <span className="t-stub">
        {t.stub.kind === "days" && (
          <>
            <span className="t-days">{t.stub.days === 0 ? "今" : t.stub.days}</span>
            <span className="t-unit">天</span>
            <span className="t-ev">{t.stub.event}</span>
          </>
        )}
        {t.stub.kind === "unknown" && (
          <>
            <span className="t-days">?</span>
            <span className="t-ev">日期未知</span>
          </>
        )}
        {t.stub.kind === "ended" && (
          <>
            <span className="t-days">—</span>
            <span className="t-ev">{t.stub.date ? `已结束 ${t.stub.date}` : "已结束"}</span>
          </>
        )}
      </span>
      {t.stamp && (
        <span className="stamp" data-kind={t.stamp.kind === "ended" ? "expired" : undefined}>
          {t.stamp.text}
        </span>
      )}
    </>
  );
}

/** 余额一行（.ui/components.md「余额表达」）：有发放量画余额条；未知画虚线空条；不限量写字配无穷图标。 */
function MeterLine({ meter }: { meter: TicketMeter }) {
  if (meter.kind === "unlimited") {
    return (
      <span className="t-meter">
        <InfinityIcon aria-hidden className="size-4" />
        不限量
      </span>
    );
  }
  const stale = meter.stale && (
    <span className="inline-flex items-center gap-1 text-[11.5px] text-ink-3">
      <RefreshCw aria-hidden className="size-3" />
      待更新
    </span>
  );
  if (meter.kind === "unknown") {
    return (
      <span className="t-meter">
        <span className="t-track" data-unknown />
        <span>余额未知</span>
        {stale}
      </span>
    );
  }
  return (
    <span className="t-meter">
      {meter.ratio !== null && (
        <span className="t-track">
          <span
            className="t-fill"
            data-over={meter.over || undefined}
            style={{ width: `${meter.ratio * 100}%` }}
          />
        </span>
      )}
      <span>
        <span className="num">{meter.value}</span>
        {meter.unit && ` ${meter.unit}`}
      </span>
      {stale}
    </span>
  );
}

/** 票根列表首次加载时的占位：和真实票根同高。 */
export function TicketSkeleton() {
  return (
    <div
      aria-hidden
      className="grid grid-cols-[minmax(0,1fr)_84px] overflow-hidden rounded-[14px] bg-card"
    >
      <div className="flex flex-col gap-2 px-4 py-3.5 desk:px-3.5 desk:py-3">
        <div className="flex items-center gap-2.5">
          <Skeleton className="size-[34px] rounded-[9px]" />
          <div className="flex flex-1 flex-col gap-1.5">
            <Skeleton className="h-4 w-2/5" />
            <Skeleton className="h-3 w-1/4" />
          </div>
        </div>
        <Skeleton className="h-[18px] w-3/5" />
      </div>
      <div className="grid place-items-center border-l-2 border-dashed border-line">
        <Skeleton className="h-9 w-9" />
      </div>
    </div>
  );
}
