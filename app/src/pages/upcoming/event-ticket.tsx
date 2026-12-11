import type { CSSProperties, MouseEvent, ReactNode } from "react";
import { cn } from "cn";
import { AnimatePresence, motion } from "motion/react";
import { Banknote, CalendarDays, Coins } from "lucide-react";
import { ServiceMark } from "@/components/service-icon/service-icon";
import { eventShort } from "@/components/ticket/ticket";
import { categoryKey } from "@/lib/category";
import type { CostLook } from "@/lib/cost";
import { daysUntil, shortDate, todayIso } from "@/lib/format";
import { motionTokens } from "@/lib/motion";
import type { SubscriptionView } from "@/lib/types";

// 近期页的票根：一张票对应一个事件（扣费、到期、截止、额度失效），不是订阅的下一个事件，
// 所以不直接用 TicketCard。外形、语气、悬停都沿用 index.css 的 .ticket。
// 票根上写剩余天数（今天写「今」，已过的写「N 天前」），3 天内变红；
// 提醒处理完时票根上打一个圆孔（检票打孔），随后这一行由列表收起。
// 不用付钱的扣费（权益抵扣、免费，lib/cost.ts）：票根不变红（data-tone="no-charge"），金额位写「抵扣」「免费」，
// 后面是删除线的原价。

export interface EventTicketProps {
  sub: SubscriptionView | undefined;
  /** 服务端给的事件标题（订阅找不到时用它） */
  title: string;
  eventType: string;
  /** 事件全称，例如「预计扣费」 */
  label: string;
  date: string | null;
  /** 扣费的原币金额；未知时写「金额未知」 */
  amount?: string | null;
  /** 扣费的费用性质（lib/cost.ts 的 costLook）；不用付钱时换成平静的样式并画出原价 */
  cost?: CostLook;
  /** 额度失效等事件的补充（例如批次名） */
  note?: string | null;
  /** 票面下方的操作按钮 */
  actions?: ReactNode;
  /** 检票打孔 */
  punched?: boolean;
  /** 整张票可点（时间线）；有操作按钮时只有标题可点。event.currentTarget 用来找票根做飞行过渡 */
  onOpen?: (event: MouseEvent<HTMLButtonElement>) => void;
  compact?: boolean;
}

export function EventTicket({
  sub,
  title,
  eventType,
  label,
  date,
  amount,
  cost,
  note,
  actions,
  punched = false,
  onOpen,
  compact = false,
}: EventTicketProps) {
  const today = todayIso();
  const days = daysUntil(date, today);
  const name = sub?.service.name || title;
  const plan = sub ? (sub.plan_name ?? sub.display_name) : null;
  const ended = sub && (sub.usage_status === "expired" || sub.usage_status === "revoked");
  const pending =
    sub && ["trial", "pending_activation", "pending_claim"].includes(sub.usage_status);
  const tone = ended
    ? "muted"
    : pending
      ? "trial"
      : cost?.noCharge
        ? "no-charge"
        : days !== null && days <= 3
          ? "urgent"
          : undefined;

  const body = (
    <>
      <span className={cn("t-main", compact && "!gap-1.5 !py-2.5")}>
        <span className="t-top">
          <ServiceMark
            name={name}
            iconKey={sub?.service.icon_key}
            brandColor={sub?.service.brand_color}
            muted={tone === "muted"}
          />
          <span className="t-title">
            {onOpen && actions ? (
              <button
                type="button"
                onClick={onOpen}
                className="t-name text-left hover:underline focus-visible:outline-2 focus-visible:outline-ink"
              >
                {name}
              </button>
            ) : (
              <span className="t-name">{name}</span>
            )}
            {plan && plan !== name && <span className="t-plan">{plan}</span>}
          </span>
        </span>
        <span className="t-info">
          <span className="t-chip">
            <CalendarDays aria-hidden />
            {label}
            <span className="num">{shortDate(date, today) ?? "日期未知"}</span>
          </span>
          {amount !== undefined && (
            <span className="t-chip">
              <Banknote aria-hidden />
              {amount === null ? "金额未知" : <span className="num">{amount}</span>}
              {cost?.noCharge && cost.regular && (
                <span className="t-regular num" aria-label={`原价 ${cost.regular}`}>
                  {cost.regular}
                </span>
              )}
            </span>
          )}
          {note && (
            <span className="t-chip">
              <Coins aria-hidden />
              {note}
            </span>
          )}
        </span>
        {actions}
      </span>
      <span className="t-stub">
        {days === null ? (
          <>
            <span className="t-days">?</span>
            <span className="t-ev">日期未知</span>
          </>
        ) : (
          <>
            <span className={cn("t-days", compact && "!text-[30px]")}>
              {days === 0 ? "今" : Math.abs(days)}
            </span>
            <span className="t-unit">{days < 0 ? "天前" : "天"}</span>
            <span className="t-ev">{eventShort(eventType)}</span>
          </>
        )}
        <AnimatePresence>
          {punched && (
            <motion.span
              aria-hidden
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              transition={motionTokens.fast}
              className="absolute top-1/2 left-1/2 -mt-[11px] -ml-[11px] size-[22px] rounded-full bg-bg shadow-[inset_0_1px_2px_rgb(0_0_0/0.25)]"
            />
          )}
        </AnimatePresence>
      </span>
    </>
  );

  const common = {
    "data-cat": categoryKey(sub?.service.category_name),
    "data-tone": tone,
    style: compact ? ({ "--stub": "72px" } as CSSProperties) : undefined,
  };
  if (onOpen && !actions) {
    return (
      <button type="button" className="ticket" onClick={onOpen} {...common}>
        {body}
      </button>
    );
  }
  return (
    <div className="ticket" data-static {...common}>
      {body}
    </div>
  );
}
