import { useState } from "react";
import { cn } from "cn";
import {
  Box,
  CircleAlert,
  Clock,
  Gauge,
  History,
  Infinity as InfinityIcon,
  MoreHorizontal,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  Repeat2,
  Trash2,
} from "lucide-react";
import { DeleteRecordDialog, RecordDialog } from "@/components/form/record-dialog";
import { MoreSection } from "@/components/form/record-fields";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import { Menu } from "@/components/ui/menu";
import { Panel } from "@/components/ui/panel";
import { Tip } from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import { balanceFields, batchFields, entitlementFields } from "@/lib/fields";
import { daysUntil, formatFlexDate, formatNumber, shortDate, todayIso } from "@/lib/format";
import { label } from "@/lib/labels";
import { notify } from "@/lib/toast";
import type { BalanceView, CreditBatch, Entitlement, SubscriptionDetail } from "@/lib/types";

// 权益与余额（.ui/components.md「余额表达」）：
// 有余额和每期发放量 → 余额条 + 数字（超过发放量变绿并标出）；余额未知 → 写「未知」、虚线空条，不显示 0；
// 明确不限量 → 「不限量」+ 无穷图标；批次即将失效（7 天内）标红写日期；超过设定天数没更新 → 「待更新」。
// 余额只来自观测记录，不推演。

export function BalancesSection({ detail }: { detail: SubscriptionDetail }) {
  const sub = detail.subscription;
  const [creating, setCreating] = useState(false);
  return (
    <div className="grid gap-3">
      {detail.entitlements.length === 0 ? (
        <Panel>
          <EmptyState
            icon={Box}
            text="没有权益记录"
            action={{ label: "添加权益", icon: Plus, onClick: () => setCreating(true) }}
          />
        </Panel>
      ) : (
        <>
          {detail.entitlements.map((b) => (
            <EntitlementCard key={b.entitlement.id} balance={b} detail={detail} />
          ))}
          <Button icon={Plus} variant="ghost" className="w-fit" onClick={() => setCreating(true)}>
            添加权益
          </Button>
        </>
      )}
      <RecordDialog
        open={creating}
        onOpenChange={setCreating}
        type="entitlements"
        title={`添加权益：${sub.title}`}
        icon={Box}
        fields={entitlementFields}
        hidden={{ subscription_id: sub.id }}
      />
    </div>
  );
}

function EntitlementCard({
  balance,
  detail,
}: {
  balance: BalanceView;
  detail: SubscriptionDetail;
}) {
  const e = balance.entitlement;
  const [recording, setRecording] = useState(false);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [addingBatch, setAddingBatch] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);

  return (
    <Panel
      title={e.name}
      icon={Package}
      tag={
        <span className="flex flex-wrap gap-1">
          <Badge>{label("entitlement_kind", e.kind)}</Badge>
          {balance.stale && (
            <Tip content={balance.stale_reason ?? "很久没有更新"}>
              <span tabIndex={0}>
                <Badge tone="warn" icon={RefreshCw}>
                  待更新
                </Badge>
              </span>
            </Tip>
          )}
          {e.sync_status === "failed" && (
            <Tip content={e.sync_error ?? "同步失败"}>
              <span tabIndex={0}>
                <Badge tone="bad" icon={CircleAlert}>
                  同步失败
                </Badge>
              </span>
            </Tip>
          )}
        </span>
      }
      actions={
        <>
          <Button size="sm" variant="ghost" icon={Gauge} onClick={() => setRecording(true)}>
            记录余额
          </Button>
          <IconButton icon={Pencil} label="编辑权益" onClick={() => setEditing(true)} />
          <Menu
            trigger={<IconButton icon={MoreHorizontal} label="更多操作" />}
            items={[
              { label: "添加额度批次", icon: Plus, onSelect: () => setAddingBatch(true) },
              "separator",
              {
                label: "删除权益",
                icon: Trash2,
                tone: "danger",
                onSelect: () => setDeleting(true),
              },
            ]}
          />
        </>
      }
    >
      <BalanceValue balance={balance} />
      <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-ink-2">
        <span className="inline-flex items-center gap-1">
          <Clock aria-hidden className="size-3.5" />
          {balance.latest?.observed_at ? (
            <>
              <span className="num text-[14px]">{formatFlexDate(balance.latest.observed_at)}</span>
              {label("value_kind", balance.latest.value_kind)}
            </>
          ) : (
            "未观测"
          )}
        </span>
        {e.refresh_method !== "not_applicable" && (
          <span className="inline-flex items-center gap-1">
            <RefreshCw aria-hidden className="size-3.5" />
            {label("refresh_method", e.refresh_method)}
            {e.next_refresh_at && (
              <span className="num text-[14px]">{shortDate(e.next_refresh_at)}</span>
            )}
          </span>
        )}
        <span className="inline-flex items-center gap-1">
          <Repeat2 aria-hidden className="size-3.5" />
          {label("rollover", e.rollover)}
        </span>
      </div>
      {balance.latest && (
        <p className="mt-1.5 text-[13px] text-ink-3 select-text">{balance.latest.statement}</p>
      )}
      <Batches balance={balance} />
      {balance.history.length > 1 && (
        <div className="mt-2">
          <MoreSection
            open={historyOpen}
            onOpenChange={setHistoryOpen}
            label={`余额记录 ${balance.history.length} 条`}
          >
            <ul className="grid gap-1 pt-1">
              {balance.history.map((h) => (
                <li key={h.id} className="flex items-center gap-3 text-[13.5px]">
                  <History aria-hidden className="size-3.5 text-ink-3" />
                  <span className="num w-24 text-[15px]">{formatFlexDate(h.observed_at)}</span>
                  <span className="num text-[15px]">{formatNumber(h.value, e.unit)}</span>
                  <span className="text-ink-3">{label("value_kind", h.value_kind)}</span>
                  {h.source_note && (
                    <span className="min-w-0 truncate text-ink-3">{h.source_note}</span>
                  )}
                </li>
              ))}
            </ul>
          </MoreSection>
        </div>
      )}
      <BalanceDialog
        open={recording}
        onOpenChange={setRecording}
        detail={detail}
        entitlementId={e.id}
      />
      <RecordDialog
        open={editing}
        onOpenChange={setEditing}
        type="entitlements"
        title={`编辑权益：${e.name}`}
        icon={Pencil}
        fields={entitlementFields}
        record={e}
      />
      <RecordDialog
        open={addingBatch}
        onOpenChange={setAddingBatch}
        type="credit_batches"
        title={`添加额度批次：${e.name}`}
        icon={Plus}
        fields={batchFields}
        hidden={{ entitlement_id: e.id }}
        defaults={{ observed_at: todayIso() }}
      />
      <DeleteRecordDialog
        open={deleting}
        onOpenChange={setDeleting}
        type="entitlements"
        record={e}
        name={e.name}
        consequence="它的余额记录和额度批次会一起删除，不能撤销。"
      />
    </Panel>
  );
}

function BalanceValue({ balance }: { balance: BalanceView }) {
  const e: Entitlement = balance.entitlement;
  if (e.kind === "unlimited") {
    return (
      <p className="flex items-center gap-2 text-[16px] font-semibold">
        <InfinityIcon aria-hidden className="size-5" />
        不限量
      </p>
    );
  }
  const value = balance.latest?.value ?? null;
  if (value === null) {
    return (
      <div className="grid gap-2">
        <span className="flex items-center gap-2">
          <Badge tone="warn">余额未知</Badge>
          {e.grant_amount !== null && (
            <span className="text-[12.5px] text-ink-2">
              每期 <span className="num text-[15px]">{formatNumber(e.grant_amount, e.unit)}</span>
            </span>
          )}
        </span>
        <span className="t-track h-2" data-unknown />
      </div>
    );
  }
  const grant = e.grant_amount;
  const ratio = grant && grant > 0 ? Math.min(value / grant, 1) : null;
  const over = grant !== null && grant > 0 && value > grant;
  return (
    <div className="grid gap-2">
      <p className="flex flex-wrap items-baseline gap-1.5">
        <span className="num text-[26px] font-[650] leading-none">{formatNumber(value)}</span>
        {grant !== null && (
          <span className="text-[12.5px] text-ink-2">
            / <span className="num text-[15px]">{formatNumber(grant, e.unit)}</span>
          </span>
        )}
        {grant === null && e.unit && <span className="text-[13px] text-ink-2">{e.unit}</span>}
        {over && (
          <Badge tone="ok" className="ml-1">
            超过每期发放量
          </Badge>
        )}
      </p>
      {ratio !== null && (
        <span className="t-track h-2">
          <span
            className="t-fill"
            data-over={over || undefined}
            style={{ width: `${ratio * 100}%` }}
          />
        </span>
      )}
    </div>
  );
}

function Batches({ balance }: { balance: BalanceView }) {
  const [editing, setEditing] = useState<CreditBatch | null>(null);
  const [deleting, setDeleting] = useState<CreditBatch | null>(null);
  const e = balance.entitlement;
  if (balance.batches.length === 0) return null;
  const today = todayIso();
  return (
    <div className="mt-3 grid gap-1.5">
      <p className="flex items-center gap-1.5 text-[12.5px] text-ink-2">
        <Package aria-hidden className="size-3.5" />
        额度批次
        <span className="text-ink-3">{label("batch_coverage", balance.batch_coverage)}</span>
      </p>
      {balance.batches.map((b) => {
        const days = daysUntil(b.expires_at, today);
        const soon = days !== null && days >= 0 && days <= 7;
        return (
          <div
            key={b.id}
            className={cn(
              "flex items-center gap-2.5 rounded-[10px] bg-sunk py-1.5 pr-1.5 pl-3 text-[13.5px]",
              soon && "bg-red/12 text-red",
            )}
          >
            <span className="min-w-0 flex-1 truncate">{b.label ?? "未命名批次"}</span>
            <span className="num text-[16px]">{formatNumber(b.remaining_amount, e.unit)}</span>
            <span className="num w-[92px] text-right text-[15px]">
              {b.expires_at
                ? soon
                  ? `${days} 天后失效`
                  : formatFlexDate(b.expires_at)
                : "失效日未知"}
            </span>
            <IconButton
              icon={Pencil}
              label="编辑批次"
              onClick={() => setEditing(b)}
              className="size-9 desk:size-7"
            />
            <IconButton
              icon={Trash2}
              label="删除批次"
              onClick={() => setDeleting(b)}
              className="size-9 desk:size-7"
            />
          </div>
        );
      })}
      <RecordDialog
        open={editing !== null}
        onOpenChange={(next) => !next && setEditing(null)}
        type="credit_batches"
        title="编辑额度批次"
        icon={Pencil}
        fields={batchFields}
        record={editing}
      />
      <DeleteRecordDialog
        open={deleting !== null}
        onOpenChange={(next) => !next && setDeleting(null)}
        type="credit_batches"
        record={deleting}
        name={deleting?.label ?? "未命名批次"}
        consequence="只删除这条批次明细，余额记录不变。"
      />
    </div>
  );
}

/** 记录余额（POST /api/balances）：留空数值表示看过但不知道具体余额，不会记成 0。 */
export function BalanceDialog({
  open,
  onOpenChange,
  detail,
  entitlementId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  detail: SubscriptionDetail;
  entitlementId?: string;
}) {
  const list = detail.entitlements.map((b) => b.entitlement);
  const preset = entitlementId ?? (list.length === 1 ? list[0]!.id : undefined);
  const fields = balanceFields(list.map((e) => ({ value: e.id, label: e.name })));
  return (
    <RecordDialog
      open={open}
      onOpenChange={onOpenChange}
      type="balance_observations"
      title={`记录余额：${detail.subscription.title}`}
      icon={Gauge}
      size="sm"
      fields={fields}
      defaults={{ entitlement_id: preset, value_kind: "user_recorded", observed_at: todayIso() }}
      submit={async (data, ctx) => {
        const res = await api.recordBalance(
          {
            entitlement_id: typeof data.entitlement_id === "string" ? data.entitlement_id : "",
            value: (data.value as number | null | undefined) ?? null,
            value_kind: data.value_kind as string | undefined,
            observed_at: (data.observed_at as string | null | undefined) ?? null,
            source_note: (data.source_note as string | null | undefined) ?? null,
          },
          ctx.requestId,
        );
        if (!res.is_latest) notify.info("已记录；它比现有的最新记录更早，不会替换当前余额");
        return res;
      }}
    />
  );
}
