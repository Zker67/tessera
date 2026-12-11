import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { cn } from "cn";
import {
  Ban,
  CalendarX2,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleHelp,
  Flag,
  HandCoins,
  RefreshCw,
  Ticket,
  Undo2,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { ConfirmPaymentDialog, SkipChargeDialog } from "@/components/charge/charge-dialogs";
import { ServiceIcon } from "@/components/service-icon/service-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import { Skeleton } from "@/components/ui/skeleton";
import { Tip } from "@/components/ui/tooltip";
import { canConfirmAtOnce, chargePlan, confirmPayment, useSubscriptionDetail } from "@/lib/charge";
import { costLook, noChargeCountText } from "@/lib/cost";
import { approxText, compactMoney } from "@/lib/format";
import type { BillingCalendar, CalendarEntry } from "@/lib/types";
import {
  type EntryStatus,
  entryActions,
  entryAmount,
  entryStatus,
  isBill,
  summaryView,
  unpaidEntries,
} from "./calendar-data";
import { dayTitle } from "./calendar-dates";

// 选中日期的明细（.ui/components.md「日明细」）：标题「12 月 5 日 星期六」，没有账单时一行空态；
// 每条：服务图标 + 名称 + 状态胶囊（说明在悬停里）+ 原币金额与「≈ CN¥xx」，点卡片进订阅详情。
// 已过扣费日、待确认、今天的下次扣费 / 付款日可以就地「已付款」「这期没扣」（复用 components/charge 的两个面板）。
// 不用付钱的（抵扣、免费，lib/cost.ts）：胶囊写来源，金额位写「抵扣」「免费」，下面一行删除线原价，没有操作。
// 桌面右栏另有「本月待付」速览，点一行选中那一天。

const STATUS_ICON: Record<EntryStatus["key"], LucideIcon> = {
  auto: RefreshCw,
  auto_paid: CircleCheck,
  paid: CircleCheck,
  pending: CircleDashed,
  manual: HandCoins,
  planned: HandCoins,
  unconfirmed: CircleHelp,
  overdue: CircleAlert,
  refund: Undo2,
  covered: Ticket,
  free: Ticket,
  event: Flag,
};

function entryKey(e: CalendarEntry, i: number): string {
  return e.payment_id ?? `${e.subscription_id}-${e.kind}-${e.event_type ?? ""}-${i}`;
}

export function DayDetail({
  date,
  today,
  entries,
  loading,
}: {
  date: string;
  today: string;
  entries: CalendarEntry[];
  loading: boolean;
}) {
  const bills = entries.filter(isBill).length;
  return (
    <section aria-label={`${dayTitle(date)}的账单`} className="grid content-start gap-2.5">
      <h2 className="flex min-h-8 items-center gap-2 text-[16px] font-[650] desk:text-[15px]">
        <span className="num truncate">{dayTitle(date)}</span>
        {date === today && <Badge className="h-5 px-2 text-[12px]">今天</Badge>}
        <span className="flex-1" />
        {!loading && bills > 0 && (
          <span className="text-[13px] font-normal whitespace-nowrap text-ink-3">
            <span className="num text-[16px]">{bills}</span> 笔
          </span>
        )}
      </h2>
      {loading ? (
        <div className="grid gap-2" aria-busy>
          <Skeleton className="h-[68px] rounded-[14px]" />
          <Skeleton className="h-[68px] rounded-[14px]" />
        </div>
      ) : entries.length === 0 ? (
        <p className="flex items-center gap-2 rounded-[14px] bg-card px-4 py-3.5 text-[14px] text-ink-3">
          <CalendarX2 aria-hidden className="size-[18px] shrink-0" />
          这一天没有账单
        </p>
      ) : (
        <ul className="grid gap-2">
          {entries.map((e, i) => (
            <EntryCard key={entryKey(e, i)} entry={e} today={today} />
          ))}
        </ul>
      )}
    </section>
  );
}

function EntryCard({ entry: e, today }: { entry: CalendarEntry; today: string }) {
  const navigate = useNavigate();
  const status = entryStatus(e);
  const actions = entryActions(e, today);
  const look = costLook(e);
  // 不用付钱的不写换算价（0 元），改写删除线原价
  const approx = look.noCharge ? null : approxText(e.converted, e.currency);
  const missingRate = !look.noCharge && e.amount !== null && e.converted?.missing === true;
  return (
    <li className="overflow-hidden rounded-[14px] bg-card">
      <button
        type="button"
        onClick={() =>
          void navigate({ to: "/subscriptions/$id", params: { id: e.subscription_id } })
        }
        className={cn(
          "flex w-full items-center gap-3 px-3.5 py-3 text-left",
          "transition-[background-color,scale] duration-120 ease-ui hover:bg-sunk active:scale-[0.985] desk:active:scale-100",
          "focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink",
        )}
      >
        <ServiceIcon
          name={e.title}
          iconKey={e.icon_key}
          brandColor={e.brand_color}
          size="sm"
          className={cn(e.kind !== "payment" && e.kind !== "refund" && "opacity-80")}
        />
        <span className="grid min-w-0 flex-1 gap-1">
          <span className="truncate text-[15px] font-[650] desk:text-[14px]">{e.title}</span>
          <span className="flex">
            <Tip content={status.hint} side="top">
              <span className="inline-flex">
                <Badge
                  icon={STATUS_ICON[status.key]}
                  tone={status.tone}
                  className="h-[22px] px-2 text-[12px]"
                >
                  {status.label}
                </Badge>
              </span>
            </Tip>
          </span>
        </span>
        {e.kind !== "event" && (
          <span className="grid shrink-0 justify-items-end gap-0.5 text-right">
            <span
              className={cn(
                "num text-[17px] leading-tight font-semibold whitespace-nowrap",
                e.amount === null && "font-sans text-[13px] font-normal text-ink-3",
              )}
            >
              {entryAmount(e)}
            </span>
            {approx && (
              <span className="num text-[12.5px] whitespace-nowrap text-ink-3">{approx}</span>
            )}
            {look.regular && (
              <span
                aria-label={`原价 ${look.regular}`}
                className="num text-[12.5px] whitespace-nowrap text-ink-3 line-through"
              >
                {look.regular}
              </span>
            )}
            {missingRate && e.converted && (
              <Tip
                content={`缺 ${e.currency ?? "未知币种"} → ${e.converted.currency} 的汇率，不估算`}
                side="top"
              >
                <span className="inline-flex items-center gap-1 text-[12px] text-ink-3">
                  <CircleAlert aria-hidden className="size-3 text-red" />
                  缺汇率
                </span>
              </Tip>
            )}
          </span>
        )}
      </button>
      {actions && <EntryActions entry={e} paid={actions.paid} skip={actions.skip} />}
    </li>
  );
}

/** 行内快捷操作：「已付款」信息齐全且扣费日对得上时一键记账，否则打开确认面板补全；「这期没扣」打开改日期面板。 */
function EntryActions({
  entry,
  paid,
  skip,
}: {
  entry: CalendarEntry;
  paid: boolean;
  skip: boolean;
}) {
  const detail = useSubscriptionDetail(entry.subscription_id);
  const [dialog, setDialog] = useState<"confirm" | "skip" | null>(null);
  const [pending, setPending] = useState(false);
  const sub = detail.data?.subscription;
  const plan = sub ? chargePlan(sub, detail.data?.cycle_preview) : null;
  const oneTap = plan !== null && canConfirmAtOnce(plan) && plan.chargeDate === entry.date;

  async function confirm() {
    if (!sub || !plan || !oneTap) {
      setDialog("confirm");
      return;
    }
    setPending(true);
    try {
      await confirmPayment({
        sub: {
          id: sub.id,
          version: sub.version,
          title: sub.title,
          next_charge_at: sub.next_charge_at,
        },
        amount: plan.amount!,
        currency: plan.currency,
        paidAt: plan.chargeDate,
        coverageStart: plan.chargeDate,
        coverageEnd: plan.coverageEnd,
        nextDate: plan.nextDate,
        jobIds: [],
      });
    } catch {
      // 原因已经提示（哪一步没完成）
    } finally {
      setPending(false);
    }
  }

  const close = (open: boolean) => {
    if (!open) setDialog(null);
  };

  return (
    <div className="flex gap-2 border-t border-dashed border-line px-3.5 py-2.5 desk:justify-end">
      {skip && (
        <Button
          size="sm"
          icon={Ban}
          onClick={() => setDialog("skip")}
          className="flex-1 desk:flex-none"
        >
          {entry.renewal_mode === "manual" ? "这期没付" : "这期没扣"}
        </Button>
      )}
      {paid && (
        <Tip
          content={
            oneTap && plan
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
            onClick={() => void confirm()}
            className="flex-[1.4] desk:min-w-24 desk:flex-none"
          >
            已付款
          </Button>
        </Tip>
      )}
      <ConfirmPaymentDialog
        open={dialog === "confirm"}
        onOpenChange={close}
        subscriptionId={entry.subscription_id}
      />
      <SkipChargeDialog
        open={dialog === "skip"}
        onOpenChange={close}
        subscriptionId={entry.subscription_id}
      />
    </div>
  );
}

/** 桌面右栏：本月还没付的（已过扣费日、待确认、预计扣费），点一行选中那一天。 */
export function MonthUnpaid({
  data,
  selected,
  onPick,
}: {
  data: BillingCalendar | undefined;
  selected: string;
  onPick: (date: string) => void;
}) {
  if (!data) {
    return (
      <Panel title="本月待付" icon={Wallet}>
        <div className="grid gap-2" aria-busy>
          <Skeleton className="h-9" />
          <Skeleton className="h-9" />
          <Skeleton className="h-9" />
        </div>
      </Panel>
    );
  }
  const items = unpaidEntries(data);
  const noCharge = noChargeCountText(data.covered_count, data.free_count);
  const remaining = summaryView(data.summary.remaining);
  const planned = summaryView(data.summary.planned);
  const plannedText =
    planned.kind === "converted"
      ? planned.text
      : planned.kind === "lines"
        ? planned.lines.join(" · ")
        : null;
  const total =
    remaining.kind === "converted"
      ? remaining.text
      : remaining.kind === "lines"
        ? remaining.lines.join(" · ")
        : null;
  return (
    <Panel
      title="本月待付"
      icon={Wallet}
      count={items.length}
      actions={
        total && (
          <Tip
            content={
              remaining.kind !== "none" && remaining.missing.length > 0
                ? `不含未确认的；未含 ${remaining.missing.join("、")}（缺汇率）`
                : `已过扣费日 + 预计扣费 + 计划支出，不含续费方式未知的${plannedText ? `；其中计划支出 ${plannedText}` : ""}`
            }
            side="left"
          >
            <span
              tabIndex={0}
              className="num inline-flex items-center gap-1 text-[16px] font-semibold"
            >
              {total}
              {remaining.kind !== "none" && remaining.missing.length > 0 && (
                <CircleAlert aria-hidden className="size-3.5 text-red" />
              )}
            </span>
          </Tip>
        )
      }
    >
      {noCharge && (
        // 不用付钱的不进待付，只在这里提一句
        <p className="pb-1 text-[13px] text-ink-3">另有 {noCharge}，不用付</p>
      )}
      {items.length === 0 ? (
        <p className="py-1 text-[14px] text-ink-3">本月没有待付</p>
      ) : (
        <ul className="-mx-1.5 grid">
          {items.map((e, i) => (
            <li key={entryKey(e, i)}>
              <button
                type="button"
                onClick={() => onPick(e.date)}
                className={cn(
                  "flex min-h-10 w-full items-center gap-2.5 rounded-[8px] px-1.5 text-left",
                  "transition-colors duration-120 ease-ui hover:bg-sunk",
                  e.date === selected && "bg-sel font-semibold hover:bg-sel",
                )}
              >
                <span className="num w-11 shrink-0 text-[14px] text-ink-3">{e.date.slice(5)}</span>
                <ServiceIcon
                  name={e.title}
                  iconKey={e.icon_key}
                  brandColor={e.brand_color}
                  size="xs"
                />
                <span className="min-w-0 flex-1 truncate text-[13.5px]">{e.title}</span>
                {e.kind === "overdue" && (
                  <Tip content={entryStatus(e).label} side="top">
                    <span
                      aria-label={entryStatus(e).label}
                      className="size-1.5 shrink-0 rounded-full bg-red"
                    />
                  </Tip>
                )}
                <span
                  className={cn(
                    "num shrink-0 text-[14.5px] whitespace-nowrap",
                    e.amount === null && "font-sans text-[12.5px] text-ink-3",
                  )}
                >
                  {entryAmount(e)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
