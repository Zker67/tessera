import { type MouseEvent, useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Ban, Bell, Check, CircleAlert, CircleCheck, RotateCw } from "lucide-react";
import { ConfirmPaymentDialog, SkipChargeDialog } from "@/components/charge/charge-dialogs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Tip } from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import { useChannelLabel } from "@/lib/channels";
import {
  acknowledgeAll,
  canConfirmAtOnce,
  chargeAmountText,
  chargeNote,
  chargePlan,
  confirmPayment,
  unacknowledgeAll,
  useSubscriptionDetail,
} from "@/lib/charge";
import { costLook } from "@/lib/cost";
import { compactMoney, localDate } from "@/lib/format";
import { label } from "@/lib/labels";
import { motionTokens } from "@/lib/motion";
import { invalidateData, notifyError } from "@/lib/queries";
import { isPaymentEvent } from "@/lib/renewal";
import { useTicketFlight } from "@/lib/ticket-flight";
import { notify } from "@/lib/toast";
import type { SubscriptionView } from "@/lib/types";
import { EventTicket } from "./event-ticket";
import type { ReminderRow } from "./reminder-rows";

// 未处理提醒（.ui/layouts.md 近期页、Subnook §6.2）：
// - 金额和说明都用服务端给的这一次扣费（row.charge，按优惠期取价）：不用付钱的一次（抵扣、免费，lib/cost.ts）
//   写「抵扣」「免费」和来源，只给「已处理」；服务端确认会自动记账的（auto_record），扣费前给「这期没扣」和「已处理」，
//   扣费后票面写「已自动记账，没扣可在详情删掉」。
// - 扣费（其他订阅）：「这期没扣」（次要）和「已付款」（主要，更宽）。金额、币种、扣费日、下一个扣费日
//   都已知时，点「已付款」直接记账；有任何一项未知就打开确认面板补全。
// - 到期、截止、额度失效：「已处理」。发送失败的提醒给「重试」，失败原因在 tooltip 里。
// - 处理完先在票根上打孔（fast），再收起这一行（base）；数据刷新得比动画快时，这一行先留着播完。

/** 处理中的行：先留在列表里，打完孔再收起。 */
interface Held {
  row: ReminderRow;
  index: number;
  phase: "busy" | "punch";
}

export interface ReminderListProps {
  rows: ReminderRow[] | undefined;
  subs: Map<string, SubscriptionView>;
}

export function ReminderList({ rows, subs }: ReminderListProps) {
  const reduced = useReducedMotion();
  const [held, setHeld] = useState<Map<string, Held>>(new Map());
  const [gone, setGone] = useState<Set<string>>(new Set());
  const latestRows = useRef(rows);

  // 数据里已经没有的行，不必再记着「已收起」
  useEffect(() => {
    latestRows.current = rows;
    if (!rows) return;
    setGone((prev) => {
      const keys = new Set(rows.map((r) => r.key));
      const next = new Set([...prev].filter((k) => keys.has(k)));
      return next.size === prev.size ? prev : next;
    });
  }, [rows]);

  if (!rows) {
    return (
      <div className="grid gap-2.5" aria-busy>
        <Skeleton className="h-[132px] rounded-[14px]" />
        <Skeleton className="h-[132px] rounded-[14px]" />
      </div>
    );
  }

  const visible = rows.filter((r) => !gone.has(r.key));
  for (const h of held.values()) {
    if (!visible.some((r) => r.key === h.row.key)) {
      visible.splice(Math.min(h.index, visible.length), 0, h.row);
    }
  }

  const settle = {
    hold(row: ReminderRow) {
      setHeld((prev) =>
        new Map(prev).set(row.key, { row, index: visible.indexOf(row), phase: "busy" }),
      );
    },
    release(key: string) {
      setHeld((prev) => {
        if (!prev.has(key)) return prev;
        const next = new Map(prev);
        next.delete(key);
        return next;
      });
    },
    punch(key: string) {
      setHeld((prev) => {
        const h = prev.get(key);
        if (!h) return prev;
        return new Map(prev).set(key, { ...h, phase: "punch" });
      });
      setTimeout(
        () => {
          // 数据已经刷新、这一行已经不在了就不用记：否则撤销「已处理」后它回来也会被藏住
          if (latestRows.current?.some((r) => r.key === key)) {
            setGone((prev) => new Set(prev).add(key));
          }
          settle.release(key);
        },
        reduced ? 0 : 160,
      );
    },
  };

  if (visible.length === 0) {
    return <EmptyState icon={CircleCheck} text="提醒都处理完了" className="py-6" />;
  }

  return (
    <ul className="grid">
      <AnimatePresence initial={false}>
        {visible.map((row) => (
          <motion.li
            key={row.key}
            layout="position"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={motionTokens.base}
            className="overflow-hidden"
          >
            <div className="px-0.5 pt-0.5 pb-2.5">
              <ReminderItem
                row={row}
                sub={row.subscriptionId ? subs.get(row.subscriptionId) : undefined}
                punched={held.get(row.key)?.phase === "punch"}
                settle={settle}
              />
            </div>
          </motion.li>
        ))}
      </AnimatePresence>
    </ul>
  );
}

interface Settle {
  hold: (row: ReminderRow) => void;
  release: (key: string) => void;
  punch: (key: string) => void;
}

function ReminderItem({
  row,
  sub,
  punched,
  settle,
}: {
  row: ReminderRow;
  sub: SubscriptionView | undefined;
  punched: boolean;
  settle: Settle;
}) {
  const navigate = useNavigate();
  const fly = useTicketFlight();
  const open = row.subscriptionId
    ? (event: MouseEvent<HTMLButtonElement>) =>
        void navigate({
          to: "/subscriptions/$id",
          params: { id: row.subscriptionId! },
          viewTransition: fly(event.currentTarget, sub),
        })
    : undefined;
  const isCharge = isPaymentEvent(row.eventType) && Boolean(sub);
  // 扣费日已经改过（例如在详情里确认过）：这条提醒只剩「已处理」
  const current = isCharge && sub ? localDate(sub.next_charge_at) === row.date : false;
  // 这一次扣费的金额：提醒或事件带的为准；没带时（例如旧数据）用订阅的下次扣费
  const quote = row.charge ?? (current ? sub?.next_charge : null);
  const cost = costLook(quote);
  const amount = isPaymentEvent(row.eventType) ? chargeAmountText(quote) : undefined;
  const auto = isCharge && Boolean(quote ? quote.auto_record : sub?.auto_charge);
  const note =
    row.eventType === "credit_expiry"
      ? creditNote(row.title, sub)
      : isCharge
        ? chargeNote(quote, current)
        : null;

  return (
    <EventTicket
      sub={sub}
      title={row.title}
      eventType={row.eventType}
      label={label("reminder_event", row.eventType)}
      date={row.date}
      amount={amount}
      cost={isPaymentEvent(row.eventType) ? cost : undefined}
      note={note}
      punched={punched}
      onOpen={open}
      actions={
        <span className="grid gap-2 pt-1">
          {row.failed.length > 0 && (
            <span className="flex items-center gap-2">
              <FailedTag row={row} />
            </span>
          )}
          {isCharge && current && !cost.noCharge ? (
            <span className="flex gap-2 desk:justify-end">
              {auto ? (
                <AutoChargeActions row={row} sub={sub!} settle={settle} />
              ) : (
                <ChargeActions row={row} sub={sub!} settle={settle} />
              )}
            </span>
          ) : (
            row.ackJobIds.length > 0 && (
              <span className="flex justify-end">
                <AckButton row={row} settle={settle} />
              </span>
            )
          )}
        </span>
      }
    />
  );
}

/** 额度失效提醒的标题带批次名（例如「生成积分（1200 积分）」），票面上单独写出来。 */
function creditNote(title: string, sub: SubscriptionView | undefined): string | null {
  const prefix = sub?.title;
  if (prefix && title.startsWith(prefix)) {
    const rest = title.slice(prefix.length).replace(/^[\s·]+/, "");
    return rest || null;
  }
  return null;
}

function FailedTag({ row }: { row: ReminderRow }) {
  const [pending, setPending] = useState(false);
  const channelName = useChannelLabel();
  const errors = row.failed.map((j) => `${channelName(j.channel)}：${j.last_error ?? "原因未知"}`);
  async function retry() {
    setPending(true);
    try {
      await Promise.all(row.failed.map((j) => api.retryJob(j.id)));
      await invalidateData();
      notify.success("已重新排队");
    } catch (error) {
      await invalidateData();
      notifyError(error, "重试失败");
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <Tip content={errors.join("；")} side="top">
        <span
          tabIndex={0}
          className="rounded-full focus-visible:outline-2 focus-visible:outline-ink"
        >
          <Badge tone="bad" icon={CircleAlert}>
            发送失败
          </Badge>
        </span>
      </Tip>
      <Button
        size="sm"
        variant="ghost"
        icon={RotateCw}
        pending={pending}
        onClick={() => void retry()}
      >
        重试
      </Button>
    </>
  );
}

function AckButton({ row, settle }: { row: ReminderRow; settle: Settle }) {
  const [pending, setPending] = useState(false);
  async function ack() {
    setPending(true);
    settle.hold(row);
    const failed = await acknowledgeAll(row.ackJobIds);
    setPending(false);
    if (failed) {
      settle.release(row.key);
      await invalidateData();
      notify.error("没有标记成功，请重试");
      return;
    }
    settle.punch(row.key);
    await invalidateData();
    const jobIds = row.ackJobIds;
    notify.undo("已标记为已处理", async () => {
      const undoFailed = await unacknowledgeAll(jobIds);
      await invalidateData();
      if (undoFailed) notify.error("撤销失败，请重试");
      else notify.info("已撤销，提醒回到待处理");
    });
  }
  return (
    <Button size="sm" icon={Check} pending={pending} onClick={() => void ack()}>
      已处理
    </Button>
  );
}

function ChargeActions({
  row,
  sub,
  settle,
}: {
  row: ReminderRow;
  sub: SubscriptionView;
  settle: Settle;
}) {
  const detail = useSubscriptionDetail(sub.id);
  const [dialog, setDialog] = useState<"confirm" | "skip" | null>(null);
  const [pending, setPending] = useState(false);
  const done = useRef(false);
  const plan = chargePlan(sub, detail.data?.cycle_preview);

  async function paid() {
    if (!detail.data || !canConfirmAtOnce(plan)) {
      openDialog("confirm");
      return;
    }
    setPending(true);
    settle.hold(row);
    try {
      await confirmPayment({
        sub: {
          id: sub.id,
          version: detail.data.subscription.version,
          title: sub.title,
          next_charge_at: detail.data.subscription.next_charge_at,
        },
        amount: plan.amount!,
        currency: plan.currency,
        paidAt: plan.chargeDate,
        coverageStart: plan.chargeDate,
        coverageEnd: plan.coverageEnd,
        nextDate: plan.nextDate,
        jobIds: row.ackJobIds,
      });
      settle.punch(row.key);
    } catch {
      // 原因已经提示（哪一步没完成）
      settle.release(row.key);
    } finally {
      setPending(false);
    }
  }

  function openDialog(which: "confirm" | "skip") {
    done.current = false;
    settle.hold(row);
    setDialog(which);
  }
  function onDialogChange(open: boolean) {
    if (open) return;
    setDialog(null);
    // 面板先关、后通知完成：等一拍再决定是收起这一行还是放回去
    setTimeout(() => {
      if (!done.current) settle.release(row.key);
    }, 0);
  }
  function onDone() {
    done.current = true;
    settle.punch(row.key);
  }

  const oneTap = detail.data !== undefined && canConfirmAtOnce(plan);
  return (
    <>
      <Button
        size="sm"
        icon={Ban}
        onClick={() => openDialog("skip")}
        className="flex-1 desk:flex-none"
      >
        {sub.renewal_mode === "manual" ? "这期没付" : "这期没扣"}
      </Button>
      <Tip
        content={
          oneTap
            ? `记一笔 ${compactMoney(plan.amount, plan.currency)}，下次扣费日改为 ${plan.nextDate}`
            : "金额、币种或下次扣费日未知，先补全再记录"
        }
        side="top"
      >
        <Button
          size="sm"
          variant="primary"
          icon={CircleCheck}
          pending={pending}
          onClick={() => void paid()}
          className="flex-[1.4] desk:min-w-28 desk:flex-none"
        >
          已付款
        </Button>
      </Tip>
      <ConfirmPaymentDialog
        open={dialog === "confirm"}
        onOpenChange={onDialogChange}
        subscriptionId={sub.id}
        jobIds={row.ackJobIds}
        onDone={onDone}
      />
      <SkipChargeDialog
        open={dialog === "skip"}
        onOpenChange={onDialogChange}
        subscriptionId={sub.id}
        jobIds={row.ackJobIds}
        onDone={onDone}
      />
    </>
  );
}

/** 会自动记账的扣费提醒：扣费前可以说「这期没扣」，否则标记已处理，到期由服务端记账。 */
function AutoChargeActions({
  row,
  sub,
  settle,
}: {
  row: ReminderRow;
  sub: SubscriptionView;
  settle: Settle;
}) {
  const [skipping, setSkipping] = useState(false);
  const done = useRef(false);

  function onDialogChange(open: boolean) {
    if (open) return;
    setSkipping(false);
    setTimeout(() => {
      if (!done.current) settle.release(row.key);
    }, 0);
  }

  return (
    <>
      <Button
        size="sm"
        icon={Ban}
        onClick={() => {
          done.current = false;
          settle.hold(row);
          setSkipping(true);
        }}
        className="flex-1 desk:flex-none"
      >
        这期没扣
      </Button>
      {row.ackJobIds.length > 0 && <AckButton row={row} settle={settle} />}
      <SkipChargeDialog
        open={skipping}
        onOpenChange={onDialogChange}
        subscriptionId={sub.id}
        jobIds={row.ackJobIds}
        onDone={() => {
          done.current = true;
          settle.punch(row.key);
        }}
      />
    </>
  );
}

/** 提醒区的标题行。 */
export function RemindersHeading({ count }: { count: number | undefined }) {
  return (
    <h2 className="flex items-center gap-2 text-[15px] font-[650] desk:text-[14.5px]">
      <Bell aria-hidden className="size-[18px] text-ink-2" />
      待处理
      {count !== undefined && (
        <span className="num text-[16px] font-medium text-ink-3">{count}</span>
      )}
    </h2>
  );
}
