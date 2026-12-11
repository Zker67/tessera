import { useQuery } from "@tanstack/react-query";
import { api, newRequestId } from "./api";
import { compactMoney, localDate } from "./format";
import { isPaymentEvent } from "./renewal";
import { invalidateData, isConflict, keys, notifyConflict, notifyError } from "./queries";
import { notify } from "./toast";
import type {
  ChargeQuote,
  RenewalMode,
  ReminderJob,
  SubscriptionDetail,
  SubscriptionView,
  WriteResult,
} from "./types";

// 确认一次扣费（近期页的「已付款」「这期没扣」，详情头部的「已付款」）和关闭续费。
// 手动确认：会自动记账的订阅（auto_charge）由服务端在扣费日后记账，不走这里；其他订阅只有用户点了才记。
// 手动续费（renewal_mode = manual）的付款日提醒是 manual_renewal，和预计扣费（charge）一样走这里确认。
// 金额、币种、扣费日任何一项未知时，打开确认面板让用户补全。
// 现在要发多个请求（记付款、改下次扣费日、处理提醒），每一步失败都说清是哪一步没完成；
// 服务端提供原子的确认付款端点后（候选 SV2）改成一次请求。撤销靠 version（Subnook C6、SD5）。

/** 一次扣费的已知信息；金额用服务端给的下次扣费金额 next_charge（按优惠期取价，界面不自己挑价格）。 */
export interface ChargePlan {
  amount: string | null;
  currency: string | null;
  /** 这次扣费日（next_charge_at 的日历日） */
  chargeDate: string | null;
  /** cycle_preview 推出的下一个扣费日 */
  nextDate: string | null;
  /** 覆盖期结束：下一个扣费日的前一天 */
  coverageEnd: string | null;
}

export function dayBefore(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const prev = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, (d ?? 1) - 1));
  return prev.toISOString().slice(0, 10);
}

export function chargePlan(
  sub: Pick<SubscriptionView, "next_charge_at" | "next_charge">,
  preview: SubscriptionDetail["cycle_preview"] | null | undefined,
): ChargePlan {
  const nextDate = preview?.dates[0] ?? null;
  return {
    amount: sub.next_charge?.amount ?? null,
    currency: sub.next_charge?.currency ?? null,
    chargeDate: localDate(sub.next_charge_at),
    nextDate,
    coverageEnd: nextDate ? dayBefore(nextDate) : null,
  };
}

/** 票面上一次扣费的金额：优惠期内免费写「免费」，金额未知时为 null。 */
export function chargeAmountText(quote: ChargeQuote | null | undefined): string | null {
  if (!quote) return null;
  if (quote.free) return "免费";
  return quote.amount ? compactMoney(quote.amount, quote.currency) : null;
}

/** 免费那一次的说明：权益包写「<来源> 抵扣」（例如 Lenny's Product Pass），其他写「优惠期内免费」。 */
export function freeChargeNote(
  sub: Pick<SubscriptionView, "source_type" | "source_name"> | undefined,
): string {
  return sub?.source_type === "bundle_pass" && sub.source_name
    ? `${sub.source_name} 抵扣，不用付`
    : "优惠期内免费，不用付";
}

/**
 * 扣费票面的说明（会自动记账的扣费、免费的扣费）：
 * 免费写抵扣说明；服务端确认会自动记账时，扣费日前写「到期自动记账」，过了写「已自动记账，没扣可在详情删掉」；
 * 其他（不自动记账，例如价格未知）没有说明，由用户点「已付款」确认。
 */
export function chargeNote(
  quote: ChargeQuote | null | undefined,
  sub: Pick<SubscriptionView, "source_type" | "source_name"> | undefined,
  pending: boolean,
): string | null {
  if (!quote) return null;
  if (quote.free) return freeChargeNote(sub);
  if (!quote.auto_record) return null;
  return pending ? "到期自动记账" : "已自动记账，没扣可在详情删掉";
}

/** 金额、币种、扣费日、下一个扣费日都已知：卡片上点「已付款」就直接记账。 */
export function canConfirmAtOnce(plan: ChargePlan): boolean {
  return Boolean(plan.amount && plan.currency && plan.chargeDate && plan.nextDate);
}

/** 订阅详情（含 cycle_preview）；近期页和确认面板都用它推下一个扣费日。 */
export function useSubscriptionDetail(id: string | null | undefined) {
  return useQuery<SubscriptionDetail>({
    queryKey: keys.subscription(id ?? ""),
    queryFn: () => api.subscription(id!),
    enabled: Boolean(id),
  });
}

/** 某次扣费对应的、还没处理的站内提醒（已发送或发送失败）。 */
export function pendingChargeJobs(jobs: ReminderJob[], chargeDate: string | null): ReminderJob[] {
  return jobs.filter(
    (j) =>
      isPaymentEvent(j.event_type) &&
      j.channel === "in_app" &&
      !j.acknowledged_at &&
      (j.status === "sent" || j.status === "failed") &&
      (chargeDate === null || localDate(j.event_at) === chargeDate),
  );
}

export interface ConfirmInput {
  sub: { id: string; version: number; title: string; next_charge_at: string | null };
  amount: string;
  currency: string | null;
  paidAt: string | null;
  coverageStart: string | null;
  coverageEnd: string | null;
  /** 新的下次扣费日；null 表示不改 */
  nextDate: string | null;
  /** 要一起标记已处理的提醒 */
  jobIds: string[];
  notes?: string | null;
  /** 同一次确认重试时用同一个，避免重复记账 */
  requestId?: string;
}

/** 记付款 → 改下次扣费日 → 处理提醒。成功后提示里带撤销。失败时抛出已写明步骤的错误。 */
export async function confirmPayment(input: ConfirmInput): Promise<void> {
  const requestId = input.requestId ?? newRequestId();
  let payment: WriteResult;
  try {
    payment = await api.create(
      "payments",
      {
        subscription_id: input.sub.id,
        kind: "payment",
        confirmation: "user_confirmed",
        amount: input.amount,
        currency: input.currency,
        paid_at: input.paidAt,
        coverage_start: input.coverageStart,
        coverage_end: input.coverageEnd,
        ...(input.notes ? { notes: input.notes } : {}),
      },
      requestId,
    );
  } catch (error) {
    notifyError(error, "付款没有记上");
    throw error;
  }

  let subVersion = input.sub.version;
  const previousNext = input.sub.next_charge_at;
  let moved = false;
  if (input.nextDate && input.nextDate !== localDate(previousNext)) {
    try {
      const res = await api.update("subscriptions", input.sub.id, input.sub.version, {
        next_charge_at: input.nextDate,
      });
      subVersion = res.version ?? subVersion;
      moved = true;
    } catch (error) {
      await invalidateData();
      notifyError(error, "付款已记录，但下次扣费日没有改");
      throw error;
    }
  }

  const ackFailed = await acknowledgeAll(input.jobIds);
  await invalidateData();
  if (ackFailed) notify.error("付款已记录，但有提醒没标记为已处理，可以在提醒上再点一次");

  notify.undo(moved ? `已记录付款，下次扣费日改为 ${input.nextDate}` : "已记录付款", async () => {
    try {
      await api.remove("payments", payment.id, payment.version ?? 1, "delete");
      if (moved) {
        await api.update("subscriptions", input.sub.id, subVersion, {
          next_charge_at: previousNext,
        });
      }
      const unackFailed = await unacknowledgeAll(input.jobIds);
      await invalidateData();
      if (unackFailed) notify.error("付款已撤销，但有提醒没回到待处理");
      else
        notify.info(moved ? `已撤销，下次扣费日改回 ${localDate(previousNext)}` : "已撤销付款记录");
    } catch (error) {
      await invalidateData();
      if (isConflict(error)) notifyConflict();
      else notifyError(error, "撤销失败");
    }
  });
}

/** 「这期没扣」：只改下次扣费日，不写付款；对应的提醒一并处理。提示里可以撤销。 */
export async function skipCharge(input: {
  sub: { id: string; version: number; next_charge_at: string | null };
  nextDate: string;
  jobIds: string[];
}): Promise<void> {
  const previous = input.sub.next_charge_at;
  let res: WriteResult;
  try {
    res = await api.update("subscriptions", input.sub.id, input.sub.version, {
      next_charge_at: input.nextDate,
    });
  } catch (error) {
    notifyError(error, "下次扣费日没有改");
    throw error;
  }
  const ackFailed = await acknowledgeAll(input.jobIds);
  await invalidateData();
  if (ackFailed) notify.error("下次扣费日已改，但有提醒没标记为已处理");
  notify.undo(`下次扣费日改为 ${input.nextDate}`, async () => {
    try {
      await api.update("subscriptions", input.sub.id, res.version ?? 0, {
        next_charge_at: previous,
      });
      const unackFailed = await unacknowledgeAll(input.jobIds);
      await invalidateData();
      if (unackFailed) notify.error("下次扣费日已改回，但有提醒没回到待处理");
    } catch (error) {
      await invalidateData();
      notifyError(error, "撤销失败");
    }
  });
}

/** 关闭续费：只修改本系统的记录，不会去服务商那里取消（AGENTS.md 不变量）。提示里可以撤销。 */
export async function turnOffRenewal(sub: {
  id: string;
  version: number;
  renewal_mode: RenewalMode;
}): Promise<void> {
  let res: WriteResult;
  try {
    res = await api.setRenewal(sub.id, { renewal_mode: "none", version: sub.version });
  } catch (error) {
    notifyError(error, "关闭续费没有记录上");
    throw error;
  }
  await invalidateData();
  // 自动续费要去服务商那里自己取消；手动续费本来就是自己付，不付就行
  const message =
    sub.renewal_mode === "manual" ? "已记录不再续费" : "已记录关闭续费，供应商侧需自行取消";
  notify.undo(message, async () => {
    try {
      await api.update("subscriptions", sub.id, res.version ?? 0, {
        renewal_mode: sub.renewal_mode,
      });
      await invalidateData();
    } catch (error) {
      notifyError(error, "撤销失败");
    }
  });
}

/** 标记提醒已处理；返回是否有失败。 */
export async function acknowledgeAll(jobIds: string[]): Promise<boolean> {
  const results = await Promise.allSettled(jobIds.map((id) => api.acknowledgeJob(id)));
  return results.some((r) => r.status === "rejected");
}

/** 撤销「已处理」，提醒回到待处理；返回是否有失败。没处理过的任务不受影响。 */
export async function unacknowledgeAll(jobIds: string[]): Promise<boolean> {
  const results = await Promise.allSettled(jobIds.map((id) => api.unacknowledgeJob(id)));
  return results.some((r) => r.status === "rejected");
}
