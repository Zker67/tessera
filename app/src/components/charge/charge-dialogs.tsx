import { useId, useRef, useState } from "react";
import { Ban, CalendarCheck, CircleCheck, RepeatOff } from "lucide-react";
import { MoreSection } from "@/components/form/record-fields";
import { Button } from "@/components/ui/button";
import { CurrencyPicker } from "@/components/ui/currency-picker";
import { DateInput } from "@/components/ui/date-picker";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Skeleton } from "@/components/ui/skeleton";
import { newRequestId } from "@/lib/api";
import {
  chargePlan,
  confirmPayment,
  dayBefore,
  skipCharge,
  turnOffRenewal,
  useSubscriptionDetail,
} from "@/lib/charge";
import { localDate, todayIso } from "@/lib/format";
import { isFlexDate, normalizeDecimal } from "@/lib/form";
import { renews } from "@/lib/renewal";

// 确认扣费的两个面板（近期页、订阅详情共用）：
// - 确认付款：金额、币种、付款日、下次扣费日（cycle_preview 的建议日期可以点选）、覆盖期；
//   一键确认缺信息时打开它，预填已知的部分，由用户补全。
// - 这期没扣（手动续费叫「这期没付」）：选新的下次扣费日（只改 next_charge_at，不记付款）；面板里也能直接关闭续费。
// 29–31 日扣费的订阅按 cycle_preview 推进会逐月漂移（候选 SV3），所以面板里总是显示新日期，用户能看到并修改。

function suggestions(dates: string[] | undefined) {
  return (dates ?? []).map((d) => ({ value: d, label: d }));
}

export interface ChargeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  subscriptionId: string | null;
  /** 一起标记已处理的提醒 */
  jobIds?: string[];
  /** 成功后（例如近期页收起这一行） */
  onDone?: () => void;
}

export function ConfirmPaymentDialog(props: ChargeDialogProps) {
  const [session, setSession] = useState(0);
  const [wasOpen, setWasOpen] = useState(props.open);
  if (props.open !== wasOpen) {
    setWasOpen(props.open);
    if (props.open) setSession((s) => s + 1);
  }
  return <ConfirmPaymentInner key={session} {...props} />;
}

function ConfirmPaymentInner({
  open,
  onOpenChange,
  subscriptionId,
  jobIds = [],
  onDone,
}: ChargeDialogProps) {
  const formId = useId();
  const detail = useSubscriptionDetail(open ? subscriptionId : null);
  const sub = detail.data?.subscription;
  const plan = sub ? chargePlan(sub, detail.data?.cycle_preview) : null;
  const [values, setValues] = useState<Record<string, string> | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const [more, setMore] = useState(false);
  const requestId = useRef(newRequestId());

  if (plan && values === null) {
    setValues({
      amount: plan.amount ?? "",
      currency: plan.currency ?? "",
      paidAt: plan.chargeDate ?? todayIso(),
      nextDate: plan.nextDate ?? "",
      coverageStart: plan.chargeDate ?? "",
      coverageEnd: plan.coverageEnd ?? "",
    });
  }
  const v = values ?? {};
  const set = (name: string, value: string) => {
    setValues((prev) => {
      const next = { ...prev, [name]: value };
      // 改下次扣费日时，覆盖期结束跟着变成它的前一天（只在用户没单独改过覆盖期时）
      if (
        name === "nextDate" &&
        prev &&
        prev.coverageEnd === (prev.nextDate ? dayBefore(prev.nextDate) : "")
      ) {
        next.coverageEnd = isFlexDate(value) ? dayBefore(value.slice(0, 10)) : "";
      }
      return next;
    });
    setErrors(({ [name]: _fixed, ...rest }) => rest);
  };

  async function submit() {
    if (!sub) return;
    const found: Record<string, string> = {};
    const amount = normalizeDecimal(v.amount ?? "");
    if (!v.amount?.trim()) found.amount = "填写这次实际付的金额";
    else if (amount === null) found.amount = "应为十进制数字，最多 6 位小数，例如 12.5";
    for (const key of ["paidAt", "nextDate", "coverageStart", "coverageEnd"]) {
      const value = v[key]?.trim();
      if (value && !isFlexDate(value)) found[key] = "日期写成 YYYY-MM-DD";
    }
    if (Object.keys(found).length) {
      setErrors(found);
      if (found.coverageStart || found.coverageEnd) setMore(true);
      const first = ["amount", "paidAt", "nextDate", "coverageStart", "coverageEnd"].find(
        (k) => found[k],
      );
      requestAnimationFrame(() => document.getElementById(`${formId}-${first}`)?.focus());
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
        amount: amount!,
        currency: v.currency || null,
        paidAt: v.paidAt?.trim() || null,
        coverageStart: v.coverageStart?.trim() || null,
        coverageEnd: v.coverageEnd?.trim() || null,
        nextDate: v.nextDate?.trim() || null,
        jobIds,
        requestId: requestId.current,
      });
      onOpenChange(false);
      onDone?.();
    } catch {
      // 原因已经提示；面板保持打开，输入保留
    } finally {
      setPending(false);
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={(next) => !pending && onOpenChange(next)}
      title={sub ? `确认付款：${sub.title}` : "确认付款"}
      icon={CircleCheck}
      size="sm"
      footer={
        <>
          <Button variant="secondary" disabled={pending} onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            icon={CircleCheck}
            pending={pending}
            disabled={!sub}
            className="max-desk:flex-1"
          >
            记录付款
          </Button>
        </>
      }
    >
      {!sub ? (
        <div className="grid gap-4" aria-busy>
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
        </div>
      ) : (
        <form
          id={formId}
          noValidate
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
            <Field id={`${formId}-amount`} label="金额" required error={errors.amount}>
              {(control) => (
                <Input
                  {...control}
                  value={v.amount ?? ""}
                  inputMode="decimal"
                  placeholder="未知"
                  invalid={control["aria-invalid"]}
                  className="num text-[19px] desk:text-[17px]"
                  onChange={(e) => set("amount", e.target.value)}
                />
              )}
            </Field>
            <Field label="币种" className="w-40">
              {(control) => (
                <CurrencyPicker
                  {...control}
                  value={v.currency ?? ""}
                  onValueChange={(c) => set("currency", c)}
                />
              )}
            </Field>
          </div>
          <Field id={`${formId}-paidAt`} label="付款日期" error={errors.paidAt}>
            {(control) => (
              <DateInput
                {...control}
                value={v.paidAt ?? ""}
                onValueChange={(d) => set("paidAt", d)}
              />
            )}
          </Field>
          <Field
            id={`${formId}-nextDate`}
            label="下次扣费日"
            hint="按计费周期推算的日期仅供参考；清空就不改下次扣费日"
            error={errors.nextDate}
          >
            {(control) => (
              <DateInput
                {...control}
                value={v.nextDate ?? ""}
                placeholder="不改"
                suggestions={suggestions(detail.data?.cycle_preview?.dates)}
                onValueChange={(d) => set("nextDate", d)}
              />
            )}
          </Field>
          <MoreSection open={more} onOpenChange={setMore} label="覆盖期">
            <div className="grid gap-4 pt-1 desk:grid-cols-2 desk:gap-x-3.5">
              <Field id={`${formId}-coverageStart`} label="覆盖开始" error={errors.coverageStart}>
                {(control) => (
                  <DateInput
                    {...control}
                    value={v.coverageStart ?? ""}
                    onValueChange={(d) => set("coverageStart", d)}
                  />
                )}
              </Field>
              <Field id={`${formId}-coverageEnd`} label="覆盖结束" error={errors.coverageEnd}>
                {(control) => (
                  <DateInput
                    {...control}
                    value={v.coverageEnd ?? ""}
                    onValueChange={(d) => set("coverageEnd", d)}
                  />
                )}
              </Field>
            </div>
          </MoreSection>
        </form>
      )}
    </Modal>
  );
}

export function SkipChargeDialog(props: ChargeDialogProps) {
  const [session, setSession] = useState(0);
  const [wasOpen, setWasOpen] = useState(props.open);
  if (props.open !== wasOpen) {
    setWasOpen(props.open);
    if (props.open) setSession((s) => s + 1);
  }
  return <SkipChargeInner key={session} {...props} />;
}

function SkipChargeInner({
  open,
  onOpenChange,
  subscriptionId,
  jobIds = [],
  onDone,
}: ChargeDialogProps) {
  const formId = useId();
  const detail = useSubscriptionDetail(open ? subscriptionId : null);
  const sub = detail.data?.subscription;
  const dates = detail.data?.cycle_preview?.dates ?? [];
  const [date, setDate] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<"skip" | "off" | null>(null);
  const value = date ?? dates[0] ?? "";
  const manual = sub?.renewal_mode === "manual";
  const skipTitle = manual ? "这期没付" : "这期没扣";

  async function submit() {
    if (!sub) return;
    const next = value.trim();
    if (!next || !isFlexDate(next)) {
      setError(next ? "日期写成 YYYY-MM-DD" : "选一个新的下次扣费日");
      document.getElementById(`${formId}-date`)?.focus();
      return;
    }
    setPending("skip");
    try {
      await skipCharge({ sub, nextDate: next, jobIds });
      onOpenChange(false);
      onDone?.();
    } catch {
      // 已提示
    } finally {
      setPending(null);
    }
  }

  async function renewalOff() {
    if (!sub) return;
    setPending("off");
    try {
      await turnOffRenewal(sub);
      onOpenChange(false);
      onDone?.();
    } catch {
      // 已提示
    } finally {
      setPending(null);
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={(next) => !pending && onOpenChange(next)}
      title={sub ? `${skipTitle}：${sub.title}` : skipTitle}
      icon={Ban}
      size="sm"
      footer={
        <>
          {renews(sub?.renewal_mode) && (
            <Button
              variant="ghost"
              icon={RepeatOff}
              pending={pending === "off"}
              disabled={pending !== null}
              onClick={() => void renewalOff()}
              className="mr-auto -ml-2 text-red hover:text-red"
            >
              {manual ? "不再续费" : "关闭续费"}
            </Button>
          )}
          <Button
            variant="secondary"
            disabled={pending !== null}
            onClick={() => onOpenChange(false)}
          >
            取消
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            icon={CalendarCheck}
            pending={pending === "skip"}
            disabled={!sub || pending !== null}
          >
            改下次扣费日
          </Button>
        </>
      }
    >
      {!sub ? (
        <Skeleton className="h-24" />
      ) : (
        <form
          id={formId}
          noValidate
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <p className="text-[14px] text-ink-2">
            原定{" "}
            <span className="num text-[16px] text-ink">
              {localDate(sub.next_charge_at) ?? "未知"}
            </span>
            ，不记付款，只改下次扣费日。
          </p>
          <Field id={`${formId}-date`} label="新的下次扣费日" required error={error}>
            {(control) => (
              <DateInput
                {...control}
                value={value}
                suggestions={suggestions(dates)}
                onValueChange={(d) => {
                  setDate(d);
                  setError(null);
                }}
              />
            )}
          </Field>
        </form>
      )}
    </Modal>
  );
}
