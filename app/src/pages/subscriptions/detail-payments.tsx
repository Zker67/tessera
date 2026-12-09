import { useState } from "react";
import { cn } from "cn";
import {
  ChevronDown,
  MoreHorizontal,
  Pencil,
  Plus,
  Receipt,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  Undo2,
} from "lucide-react";
import { DeleteRecordDialog, RecordDialog } from "@/components/form/record-dialog";
import { moneyWithCode } from "@/components/money/money";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import { Menu } from "@/components/ui/menu";
import { Panel } from "@/components/ui/panel";
import { Tip } from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import { paymentFields } from "@/lib/fields";
import { formatFlexDate, todayIso } from "@/lib/format";
import { label } from "@/lib/labels";
import { invalidateData, notifyError } from "@/lib/queries";
import { notify } from "@/lib/toast";
import type { Payment, SubscriptionDetail } from "@/lib/types";

// 付款：默认显示最近 3 条，「展开全部」后整页滚动（手机不做内部滚动）。每条写金额、币种、付款日、覆盖期，
// 以及确认性质和类型两个胶囊；待核对的付款不计入实付，用中性色。
// 更正用「退款」「调整」新增关联记录（refund_of_payment_id），不靠删除隐藏；删除放在「更多」里，确认一次。
// 自动记账（confirmation = auto）只带一个淡色「自动」标记；改过就变成本人确认，删掉的那一期不再补回。
// 自动记录的金额和当前价格对不上时，标题栏出现「按当前价格重算」（价格填错后整体改正用）。

const PREVIEW = 3;

type Draft =
  | { mode: "new" }
  | { mode: "refund" | "adjustment"; of: Payment }
  | { mode: "edit"; payment: Payment };

export function PaymentsSection({ detail }: { detail: SubscriptionDetail }) {
  const sub = detail.subscription;
  const [expanded, setExpanded] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [deleting, setDeleting] = useState<Payment | null>(null);
  const payments = detail.payments;
  const shown = expanded ? payments : payments.slice(0, PREVIEW);
  const [repricing, setRepricing] = useState(false);
  // 与服务端相同：当前价格（金额和币种都有）优先，否则用续费价格
  const price =
    sub.current_price_amount && sub.current_price_currency
      ? { amount: sub.current_price_amount, currency: sub.current_price_currency }
      : sub.renewal_price_amount && sub.renewal_price_currency
        ? { amount: sub.renewal_price_amount, currency: sub.renewal_price_currency }
        : null;
  const stale =
    price !== null &&
    payments.some(
      (p) =>
        p.confirmation === "auto" && (p.amount !== price.amount || p.currency !== price.currency),
    );

  async function reprice() {
    if (!price) return;
    setRepricing(true);
    try {
      const res = await api.repriceAutoPayments(sub.id);
      await invalidateData();
      notify.success(
        `已按 ${moneyWithCode(price.amount, price.currency)} 改正 ${res.updated} 条自动记账`,
      );
    } catch (error) {
      notifyError(error, "没有重算成功");
    } finally {
      setRepricing(false);
    }
  }
  const refundOptions = payments
    .filter((p) => p.kind === "payment")
    .map((p) => ({
      value: p.id,
      label: moneyWithCode(p.amount, p.currency),
      detail: p.paid_at ? formatFlexDate(p.paid_at) : "日期未知",
    }));

  const defaults: Record<string, unknown> =
    draft?.mode === "refund" || draft?.mode === "adjustment"
      ? {
          kind: draft.mode,
          confirmation: "user_confirmed",
          amount: draft.mode === "refund" ? draft.of.amount : "",
          currency: draft.of.currency,
          paid_at: todayIso(),
          refund_of_payment_id: draft.of.id,
        }
      : {
          kind: "payment",
          confirmation: "user_confirmed",
          paid_at: todayIso(),
          amount: sub.current_price_amount ?? "",
          currency: sub.current_price_currency,
        };

  return (
    <Panel
      title="付款"
      icon={Receipt}
      count={payments.length}
      actions={
        <>
          {stale && (
            <Tip
              content="把没改过的自动记账都改成当前价格；真实涨价时不要用，会改写历史"
              side="top"
            >
              <Button
                size="sm"
                variant="ghost"
                icon={RefreshCw}
                pending={repricing}
                onClick={() => void reprice()}
              >
                按当前价格重算
              </Button>
            </Tip>
          )}
          <Button size="sm" variant="ghost" icon={Plus} onClick={() => setDraft({ mode: "new" })}>
            记录付款
          </Button>
        </>
      }
    >
      {payments.length === 0 ? (
        <EmptyState
          icon={Receipt}
          text="还没有付款记录"
          action={{ label: "记录付款", icon: Plus, onClick: () => setDraft({ mode: "new" }) }}
        />
      ) : (
        <ul className="grid">
          {shown.map((p) => (
            <PaymentRow
              key={p.id}
              payment={p}
              onRefund={() => setDraft({ mode: "refund", of: p })}
              onAdjust={() => setDraft({ mode: "adjustment", of: p })}
              onEdit={() => setDraft({ mode: "edit", payment: p })}
              onDelete={() => setDeleting(p)}
            />
          ))}
        </ul>
      )}
      {payments.length > PREVIEW && (
        <Button
          size="sm"
          variant="ghost"
          icon={ChevronDown}
          onClick={() => setExpanded((v) => !v)}
          className={cn("mt-2 -ml-2", expanded && "[&>svg]:rotate-180")}
        >
          {expanded ? "收起" : `展开全部 ${payments.length} 条`}
        </Button>
      )}
      <RecordDialog
        open={draft !== null}
        onOpenChange={(next) => !next && setDraft(null)}
        type="payments"
        title={
          draft?.mode === "refund"
            ? "记录退款"
            : draft?.mode === "adjustment"
              ? "记录调整"
              : draft?.mode === "edit"
                ? "编辑付款记录"
                : `记录付款：${sub.title}`
        }
        icon={draft?.mode === "edit" ? Pencil : Receipt}
        fields={paymentFields(refundOptions)}
        record={draft?.mode === "edit" ? draft.payment : null}
        defaults={defaults}
        hidden={{ subscription_id: sub.id }}
      />
      <DeleteRecordDialog
        open={deleting !== null}
        onOpenChange={(next) => !next && setDeleting(null)}
        type="payments"
        record={deleting}
        name={deleting ? moneyWithCode(deleting.amount, deleting.currency) : ""}
        consequence={
          deleting?.confirmation === "auto"
            ? `这一期按没扣处理：实付减少 ${moneyWithCode(deleting.amount, deleting.currency)}，之后不再自动补记。金额不对可以直接编辑。`
            : deleting && deleting.confirmation !== "pending"
              ? `删除后实付减少 ${moneyWithCode(deleting.amount, deleting.currency)}，操作历史保留。更正金额建议用退款或调整。`
              : "删除后这条待核对的记录不再显示，操作历史保留。"
        }
      />
    </Panel>
  );
}

function PaymentRow({
  payment: p,
  onRefund,
  onAdjust,
  onEdit,
  onDelete,
}: {
  payment: Payment;
  onRefund: () => void;
  onAdjust: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const pending = p.confirmation === "pending";
  const auto = p.confirmation === "auto";
  const negative = p.kind === "refund";
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 border-b border-line py-3 last:border-b-0">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className={cn("num text-[19px] font-[650]", pending && "text-ink-2")}>
          {negative && "−"}
          {moneyWithCode(p.amount, p.currency)}
        </span>
        <span className="num text-[16px] text-ink-2">
          {p.paid_at ? formatFlexDate(p.paid_at) : "付款日期未知"}
        </span>
      </div>
      <div className="flex items-center gap-1">
        {p.kind === "payment" && (
          <>
            <Button size="sm" variant="ghost" icon={Undo2} onClick={onRefund}>
              退款
            </Button>
            <Button size="sm" variant="ghost" icon={SlidersHorizontal} onClick={onAdjust}>
              调整
            </Button>
          </>
        )}
        <Menu
          trigger={<IconButton icon={MoreHorizontal} label="更多操作" />}
          items={[
            { label: "编辑", icon: Pencil, onSelect: onEdit },
            "separator",
            { label: "删除", icon: Trash2, tone: "danger", onSelect: onDelete },
          ]}
        />
      </div>
      <div className="col-span-2 flex flex-wrap items-center gap-1.5 text-[12.5px] text-ink-2">
        <Badge tone={pending || auto ? "neutral" : "ok"}>
          {label("payment_confirmation", p.confirmation)}
        </Badge>
        <Badge>{label("payment_kind", p.kind)}</Badge>
        {pending && <span className="text-ink-3">不计入实付</span>}
        {(p.coverage_start || p.coverage_end) && (
          <span>
            覆盖{" "}
            <span className="num text-[14px]">
              {p.coverage_start ? formatFlexDate(p.coverage_start) : "未知"}
            </span>{" "}
            至{" "}
            <span className="num text-[14px]">
              {p.coverage_end ? formatFlexDate(p.coverage_end) : "未知"}
            </span>
          </span>
        )}
        {p.notes && <span className="min-w-0 truncate text-ink-3">{p.notes}</span>}
      </div>
    </li>
  );
}
