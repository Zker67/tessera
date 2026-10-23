import { useState } from "react";
import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertTriangleIcon,
  ArchiveIcon,
  ArchiveRestoreIcon,
  GaugeIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PlusIcon,
  RefreshCwIcon,
  RotateCwIcon,
  Trash2Icon,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  AvailabilityBadge,
  BackIcon,
  backLinkClass,
  ConfirmDialog,
  DateText,
  EmptyState,
  EnumBadge,
  ErrorState,
  Field,
  LoadingBlock,
  MoneyText,
  PageHeader,
  Pill,
  Section,
} from "@/components/common";
import { DeleteRecordDialog, RecordDialog, useDialogState } from "@/components/record-dialog";
import { RecordForm, type FieldSpec } from "@/components/record-form";
import {
  AddButton,
  AuditList,
  DateRange,
  LinksList,
  ReminderRulesList,
  RowActions,
  UseCasesList,
} from "@/components/sections";
import { api, ApiError } from "@/lib/api";
import { balanceFields, batchFields, entitlementFields, paymentFields } from "@/lib/fields";
import { label } from "@/lib/labels";
import { formatInstant, formatNumber, textOr, todayIso } from "@/lib/format";
import { errorMessage, invalidateData, keys, useWrite } from "@/lib/queries";
import type {
  BalanceView,
  CreditBatch,
  Entitlement,
  Payment,
  Row,
  SubscriptionDetail,
} from "@/lib/types";

const route = getRouteApi("/_app/subscriptions/$id");

export function SubscriptionDetailPage() {
  const { id } = route.useParams();
  const detail = useQuery({ queryKey: keys.subscription(id), queryFn: () => api.subscription(id) });

  if (detail.isPending) return <LoadingBlock rows={8} />;
  if (detail.isError) return <ErrorState error={detail.error} onRetry={() => detail.refetch()} />;
  return <Detail data={detail.data} />;
}

function Detail({ data }: { data: SubscriptionDetail }) {
  const s = data.subscription;
  const navigate = useNavigate();
  const [renewalOpen, setRenewalOpen] = useState(false);
  const [balanceFor, setBalanceFor] = useState<string | null | undefined>(undefined);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const archived = !!s.archived_at;

  const archive = useWrite(
    () => api.remove("subscriptions", s.id, s.version, archived ? "restore" : "archive"),
    {
      success: archived ? "已恢复" : "已归档",
      onSuccess: () => setArchiveOpen(false),
    },
  );

  return (
    <>
      <PageHeader
        back={
          <Link to="/subscriptions" className={backLinkClass}>
            <BackIcon />
            订阅列表
          </Link>
        }
        title={s.title}
        description={
          <span className="flex flex-wrap items-center gap-1.5">
            <AvailabilityBadge value={s.availability} />
            <EnumBadge group="usage_status" value={s.usage_status} />
            <EnumBadge group="auto_renew" value={s.auto_renew} />
            {archived && <Pill tone="off">已归档</Pill>}
          </span>
        }
        actions={
          <>
            <Button
              variant="outline"
              onClick={() => setBalanceFor(null)}
              disabled={data.entitlements.length === 0}
            >
              <GaugeIcon />
              记录余额
            </Button>
            <Button variant="outline" onClick={() => setRenewalOpen(true)}>
              <RefreshCwIcon />
              续费状态
            </Button>
            <Link to="/subscriptions/$id/edit" params={{ id: s.id }} className={buttonVariants()}>
              <PencilIcon />
              编辑
            </Link>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={<Button variant="outline" size="icon" aria-label="更多操作" />}
              >
                <MoreHorizontalIcon />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  onClick={() => navigate({ to: "/subscriptions/new", search: { parent: s.id } })}
                >
                  <PlusIcon />
                  新建子订阅
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setArchiveOpen(true)}>
                  {archived ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
                  {archived ? "恢复" : "归档"}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onClick={() => setDeleteOpen(true)}>
                  <Trash2Icon />
                  删除
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />

      {s.attention.length > 0 && (
        <Alert className="mb-4 border-status-warn/30 bg-status-warn-bg/60">
          <AlertTriangleIcon className="text-status-warn" />
          <AlertTitle>需要核对</AlertTitle>
          <AlertDescription>
            <ul className="list-disc pl-4">
              {s.attention.map((a) => (
                <li key={a.code}>{a.message}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}

      <Tabs defaultValue="overview">
        <div className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
          <TabsList>
            <TabsTrigger value="overview">概览</TabsTrigger>
            <TabsTrigger value="entitlements">权益 {data.entitlements.length || ""}</TabsTrigger>
            <TabsTrigger value="payments">付款 {data.payments.length || ""}</TabsTrigger>
            <TabsTrigger value="links">入口与用途</TabsTrigger>
            <TabsTrigger value="children">子订阅 {data.children.length || ""}</TabsTrigger>
            <TabsTrigger value="reminders">提醒</TabsTrigger>
            <TabsTrigger value="history">历史</TabsTrigger>
          </TabsList>
        </div>
        <TabsContent value="overview" className="mt-4">
          <Overview data={data} />
        </TabsContent>
        <TabsContent value="entitlements" className="mt-4">
          <Entitlements data={data} onRecord={(entId) => setBalanceFor(entId)} />
        </TabsContent>
        <TabsContent value="payments" className="mt-4">
          <Payments data={data} />
        </TabsContent>
        <TabsContent value="links" className="mt-4 flex flex-col gap-4">
          <Section title="入口" description="服务通用入口和只属于本订阅的入口">
            <LinksList links={data.links} serviceId={s.service_id} subscriptionId={s.id} />
          </Section>
          <Section title="用途场景" description={`属于服务“${s.service.name}”`}>
            <UseCasesList useCases={data.use_cases} serviceId={s.service_id} />
          </Section>
        </TabsContent>
        <TabsContent value="children" className="mt-4">
          <Children data={data} />
        </TabsContent>
        <TabsContent value="reminders" className="mt-4 flex flex-col gap-4">
          <Section title="本订阅的提醒规则" description="全局规则在“提醒”页面管理">
            <ReminderRulesList rules={data.reminder_rules} subscriptionId={s.id} />
          </Section>
          <Section title="提醒任务">
            <JobsList data={data} />
          </Section>
        </TabsContent>
        <TabsContent value="history" className="mt-4">
          <Section title="变更历史" description="界面、MCP 和系统做过的修改">
            <AuditList entries={data.history} />
          </Section>
        </TabsContent>
      </Tabs>

      <RenewalDialog open={renewalOpen} onOpenChange={setRenewalOpen} data={data} />
      <BalanceDialog
        open={balanceFor !== undefined}
        onOpenChange={(o) => !o && setBalanceFor(undefined)}
        entitlements={data.entitlements.map((e) => e.entitlement)}
        entitlementId={balanceFor ?? null}
      />
      <ConfirmDialog
        open={archiveOpen}
        onOpenChange={setArchiveOpen}
        title={archived ? "恢复这条订阅？" : "归档这条订阅？"}
        description={
          archived
            ? "恢复后会重新出现在列表、提醒和费用统计中。"
            : "归档后不再出现在默认列表，也不再生成提醒；数据保留，可随时恢复。"
        }
        confirmLabel={archived ? "恢复" : "归档"}
        pending={archive.isPending}
        onConfirm={() => archive.mutate(undefined)}
      />
      <DeleteRecordDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        type="subscriptions"
        record={s}
        name={s.title}
        consequence="会一并删除它的权益、余额、付款记录、专属入口和提醒规则，且无法恢复。只是不再使用的话，建议改为归档。"
        onDeleted={() => navigate({ to: "/subscriptions" })}
      />
    </>
  );
}

function Overview({ data }: { data: SubscriptionDetail }) {
  const s = data.subscription;
  const m = s.monthly_equivalent;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Section title="基本信息">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
          <Field label="服务">
            <Link to="/services/$id" params={{ id: s.service_id }} className="hover:underline">
              {s.service.name}
            </Link>
            {s.service.category_name && (
              <span className="text-muted-foreground"> · {s.service.category_name}</span>
            )}
          </Field>
          <Field label="账号">
            {s.account ? (
              `${s.account.alias}${s.account.workspace_name ? ` · ${s.account.workspace_name}` : ""}`
            ) : (
              <span className="text-muted-foreground">未关联</span>
            )}
          </Field>
          <Field label="套餐">{textOr(s.plan_name)}</Field>
          <Field label="获得方式">
            {label("source_type", s.source_type)}
            {s.source_name && ` · ${s.source_name}`}
          </Field>
          <Field label="是否积分制">{label("credit_based", s.credit_based)}</Field>
          <Field label="有效期性质">{label("validity_kind", s.validity_kind)}</Field>
          <Field label="可用性依据" className="col-span-2">
            {s.availability_basis}
          </Field>
          {s.service.tags.length > 0 && (
            <Field label="标签" className="col-span-2">
              <span className="flex flex-wrap gap-1">
                {s.service.tags.map((t) => (
                  <Pill key={t}>{t}</Pill>
                ))}
              </span>
            </Field>
          )}
        </dl>
      </Section>

      <Section title="日期">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
          <Field label="有效期" className="col-span-2">
            <DateRange start={s.start_at} end={s.end_at} />
            {s.validity_kind === "perpetual" && !s.end_at && (
              <span className="text-muted-foreground">（明确长期有效）</span>
            )}
          </Field>
          <Field label="下一次预计扣费">
            <DateText value={s.next_charge_at} />
          </Field>
          <Field label="取消截止">
            <DateText value={s.cancel_deadline} />
          </Field>
          {(s.claim_deadline || s.usage_status === "pending_claim") && (
            <Field label="领取截止">
              <DateText value={s.claim_deadline} />
            </Field>
          )}
          {(s.activation_deadline || s.usage_status === "pending_activation") && (
            <Field label="激活截止">
              <DateText value={s.activation_deadline} />
            </Field>
          )}
          {s.activated_at && (
            <Field label="实际激活">
              <DateText value={s.activated_at} />
            </Field>
          )}
          <Field label="续费核对时间">
            <DateText value={s.auto_renew_checked_at} empty="未核对" />
          </Field>
        </dl>
        {data.cycle_preview && (
          <div className="mt-4 rounded-lg bg-muted/60 p-3 text-xs">
            <p className="font-medium">
              之后的扣费日（{label("cycle_anchor", data.cycle_preview.anchor)}）
            </p>
            <p className="mt-1 tabular">{data.cycle_preview.dates.join("、")}</p>
            <p className="mt-1 text-muted-foreground">{data.cycle_preview.note}</p>
          </div>
        )}
      </Section>

      <Section title="计费">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
          <Field label="计费周期">
            {label("billing_cycle", s.billing_cycle)}
            {s.billing_cycle === "custom" &&
              s.billing_cycle_months &&
              `（${s.billing_cycle_months} 个月）`}
          </Field>
          <Field label="月均成本">
            {m.amount !== null ? (
              <MoneyText amount={m.amount} currency={m.currency} />
            ) : (
              <span className="text-muted-foreground">{label("monthly_basis", m.basis)}</span>
            )}
            <span className="block text-xs text-muted-foreground">{m.explanation}</span>
          </Field>
          <Field label="当前价格">
            <MoneyText amount={s.current_price_amount} currency={s.current_price_currency} />
          </Field>
          <Field label="预计续费价格">
            <MoneyText amount={s.renewal_price_amount} currency={s.renewal_price_currency} />
          </Field>
          <Field label="参考标价">
            <MoneyText amount={s.list_price_amount} currency={s.list_price_currency} />
          </Field>
        </dl>
      </Section>

      <Section title="来源与备注">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
          {s.parent && (
            <Field label="所属权益包" className="col-span-2">
              <Link
                to="/subscriptions/$id"
                params={{ id: s.parent.id }}
                className="hover:underline"
              >
                {s.parent.title}
              </Link>
              <span className="text-muted-foreground">
                {" "}
                · {label("parent_dependency", s.parent_dependency)}
              </span>
            </Field>
          )}
          <Field label="状态依据" className="col-span-2">
            {textOr(s.status_basis)}
          </Field>
          <Field label="规则来源" className="col-span-2">
            <span className="whitespace-pre-wrap">{textOr(s.rule_source)}</span>
            {s.rule_checked_at && (
              <span className="block text-xs text-muted-foreground">
                核对于 <DateText value={s.rule_checked_at} />
              </span>
            )}
          </Field>
          <Field label="备注" className="col-span-2">
            <span className="whitespace-pre-wrap">{textOr(s.notes)}</span>
          </Field>
          {(s.legacy_status || s.legacy_monthly_fee || s.legacy_actual_fee) && (
            <Field label="原台账" className="col-span-2">
              <span className="text-xs text-muted-foreground">
                {[
                  s.legacy_status && `状态：${s.legacy_status}`,
                  s.legacy_monthly_fee && `月费用：${s.legacy_monthly_fee}`,
                  s.legacy_actual_fee && `真实费用：${s.legacy_actual_fee}`,
                  s.legacy_currency && `币种：${s.legacy_currency}`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </Field>
          )}
        </dl>
      </Section>
    </div>
  );
}

function Entitlements({
  data,
  onRecord,
}: {
  data: SubscriptionDetail;
  onRecord: (entitlementId: string) => void;
}) {
  const dialog = useDialogState<Entitlement>();
  const [toDelete, setToDelete] = useState<Entitlement | null>(null);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-end">
        <AddButton onClick={dialog.openCreate}>添加权益</AddButton>
      </div>
      {data.entitlements.length === 0 ? (
        <EmptyState title="还没有权益" description="例如每月额度、积分余额、存储容量或某项功能" />
      ) : (
        data.entitlements.map((b) => (
          <EntitlementCard
            key={b.entitlement.id}
            view={b}
            onRecord={() => onRecord(b.entitlement.id)}
            onEdit={() => dialog.openEdit(b.entitlement)}
            onDelete={() => setToDelete(b.entitlement)}
          />
        ))
      )}
      <RecordDialog
        open={dialog.open}
        onOpenChange={dialog.setOpen}
        type="entitlements"
        title={dialog.record ? "编辑权益" : "添加权益"}
        fields={entitlementFields}
        record={dialog.record}
        hiddenDefaults={{ subscription_id: data.subscription.id }}
        wide
      />
      <DeleteRecordDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        type="entitlements"
        record={toDelete}
        name={toDelete?.name ?? ""}
        consequence="会一并删除它的余额记录和额度批次，且无法恢复。"
      />
    </div>
  );
}

function EntitlementCard({
  view,
  onRecord,
  onEdit,
  onDelete,
}: {
  view: BalanceView;
  onRecord: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const e = view.entitlement;
  const batchDialog = useDialogState<CreditBatch>();
  const [batchDelete, setBatchDelete] = useState<CreditBatch | null>(null);
  return (
    <Section
      title={
        <span className="flex flex-wrap items-center gap-1.5">
          {e.name}
          <EnumBadge group="entitlement_kind" value={e.kind} />
          {view.stale && <Pill tone="warn">余额待更新</Pill>}
          {e.sync_status === "failed" && <Pill tone="danger">同步失败</Pill>}
        </span>
      }
      action={
        <div className="flex items-center gap-1">
          <Button size="sm" variant="outline" onClick={onRecord}>
            <GaugeIcon />
            记录余额
          </Button>
          <RowActions name={e.name} onEdit={onEdit} onDelete={onDelete} />
        </div>
      }
    >
      <div className="grid gap-4 md:grid-cols-[1.2fr_1fr]">
        <div>
          <p className="text-xs text-muted-foreground">最新余额</p>
          <p className="mt-0.5 text-base font-medium">
            {view.latest ? view.latest.statement : "从未记录"}
          </p>
          {view.stale_reason && <p className="text-xs text-status-warn">{view.stale_reason}</p>}
          {view.history.length > 1 && (
            <details className="mt-2 text-xs">
              <summary className="cursor-pointer text-muted-foreground">
                历史记录（{view.observation_count} 条）
              </summary>
              <ul className="mt-1 flex flex-col gap-0.5">
                {view.history.map((h) => (
                  <li key={h.id} className="tabular">
                    <DateText value={h.observed_at} /> · {formatNumber(h.value, e.unit)} ·{" "}
                    {label("value_kind", h.value_kind)}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
          <Field label="每期发放 / 容量">{formatNumber(e.grant_amount, e.unit)}</Field>
          <Field label="刷新方式">{label("refresh_method", e.refresh_method)}</Field>
          <Field label="下一次刷新">
            <DateText value={e.next_refresh_at} />
          </Field>
          <Field label="滚存">
            {label("rollover", e.rollover)}
            {e.rollover === "supported" &&
              ` · ${label("rollover_term_kind", e.rollover_term_kind)}`}
          </Field>
        </dl>
      </div>
      {(e.validity_condition || e.deduction_order || e.rollover_notes) && (
        <div className="mt-3 flex flex-col gap-1 text-xs text-muted-foreground">
          {e.validity_condition && <p>生效条件：{e.validity_condition}</p>}
          {e.deduction_order && <p>扣减顺序：{e.deduction_order}</p>}
          {e.rollover_notes && <p>滚存说明：{e.rollover_notes}</p>}
        </div>
      )}

      <div className="mt-4 border-t pt-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="text-xs font-medium">
            额度批次{" "}
            <span className="font-normal text-muted-foreground">
              · {label("batch_coverage", view.batch_coverage)}
            </span>
          </p>
          <Button size="xs" variant="ghost" onClick={batchDialog.openCreate}>
            <PlusIcon />
            添加批次
          </Button>
        </div>
        {view.known_expiring.length > 0 && (
          <p className="mb-2 text-xs text-status-warn">
            即将失效：
            {view.known_expiring
              .map((k) => `${formatNumber(k.amount, e.unit)}（${k.expires_at.slice(0, 10)}）`)
              .join("、")}
          </p>
        )}
        {view.batches.length === 0 ? (
          <p className="text-xs text-muted-foreground">没有批次明细</p>
        ) : (
          <ul className="divide-y text-sm">
            {view.batches.map((b) => (
              <li key={b.id} className="flex items-center justify-between gap-2 py-1.5">
                <span className="min-w-0">
                  {b.label ?? "未命名批次"} · 剩余 {formatNumber(b.remaining_amount, e.unit)}
                  <span className="block text-xs text-muted-foreground">
                    失效 <DateText value={b.expires_at} empty="未知" />
                  </span>
                </span>
                <RowActions
                  name={b.label ?? "批次"}
                  onEdit={() => batchDialog.openEdit(b)}
                  onDelete={() => setBatchDelete(b)}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
      <RecordDialog
        open={batchDialog.open}
        onOpenChange={batchDialog.setOpen}
        type="credit_batches"
        title={batchDialog.record ? "编辑额度批次" : "添加额度批次"}
        fields={batchFields}
        record={batchDialog.record}
        defaults={{ observed_at: todayIso() }}
        hiddenDefaults={{ entitlement_id: e.id }}
      />
      <DeleteRecordDialog
        open={batchDelete !== null}
        onOpenChange={(o) => !o && setBatchDelete(null)}
        type="credit_batches"
        record={batchDelete}
        name={batchDelete?.label ?? "批次"}
      />
    </Section>
  );
}

function Payments({ data }: { data: SubscriptionDetail }) {
  const dialog = useDialogState<Payment>();
  const [toDelete, setToDelete] = useState<Payment | null>(null);
  const refundOptions = data.payments
    .filter((p) => p.kind === "payment")
    .map((p) => ({
      value: p.id,
      label: `${p.paid_at?.slice(0, 10) ?? "日期未知"} · ${p.amount} ${p.currency ?? ""}`,
    }));
  return (
    <Section
      title="付款记录"
      description="已确认的付款计入实际支出；待核对的不计入"
      action={<AddButton onClick={dialog.openCreate}>记录付款</AddButton>}
    >
      {data.payments.length === 0 ? (
        <EmptyState title="还没有付款记录" />
      ) : (
        <div className="-mx-4 overflow-x-auto sm:mx-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>日期</TableHead>
                <TableHead>类型</TableHead>
                <TableHead className="text-right">金额</TableHead>
                <TableHead>确认</TableHead>
                <TableHead>覆盖期</TableHead>
                <TableHead className="sr-only">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.payments.map((p) => (
                <TableRow key={p.id}>
                  <TableCell>
                    <DateText value={p.paid_at} />
                  </TableCell>
                  <TableCell>{label("payment_kind", p.kind)}</TableCell>
                  <TableCell className="text-right">
                    <MoneyText amount={p.amount} currency={p.currency} />
                  </TableCell>
                  <TableCell>
                    <EnumBadge group="payment_confirmation" value={p.confirmation} />
                  </TableCell>
                  <TableCell>
                    <DateRange start={p.coverage_start} end={p.coverage_end} />
                  </TableCell>
                  <TableCell>
                    <RowActions
                      name="这笔付款"
                      onEdit={() => dialog.openEdit(p)}
                      onDelete={() => setToDelete(p)}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <RecordDialog
        open={dialog.open}
        onOpenChange={dialog.setOpen}
        type="payments"
        title={dialog.record ? "编辑付款" : "记录付款"}
        fields={paymentFields(refundOptions)}
        record={dialog.record}
        defaults={{
          kind: "payment",
          confirmation: "user_confirmed",
          paid_at: todayIso(),
          currency: data.subscription.current_price_currency,
          amount: data.subscription.current_price_amount,
        }}
        hiddenDefaults={{ subscription_id: data.subscription.id }}
        wide
      />
      <DeleteRecordDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        type="payments"
        record={toDelete}
        name={toDelete ? `${toDelete.amount} ${toDelete.currency ?? ""}` : ""}
      />
    </Section>
  );
}

function Children({ data }: { data: SubscriptionDetail }) {
  const s = data.subscription;
  return (
    <Section
      title="子订阅"
      description="通过本订阅（例如权益包 / Pass）获得的其他订阅"
      action={
        <Link
          to="/subscriptions/new"
          search={{ parent: s.id }}
          className={buttonVariants({ size: "sm", variant: "outline" })}
        >
          <PlusIcon />
          新建子订阅
        </Link>
      }
    >
      {data.children.length === 0 ? (
        <EmptyState title="没有子订阅" />
      ) : (
        <ul className="divide-y">
          {data.children.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <Link
                  to="/subscriptions/$id"
                  params={{ id: c.id }}
                  className="block truncate text-sm font-medium hover:underline"
                >
                  {c.title}
                </Link>
                <p className="text-xs text-muted-foreground">
                  {label("parent_dependency", c.parent_dependency)} · 结束{" "}
                  <DateText value={c.end_at} empty="未知" />
                </p>
              </div>
              <AvailabilityBadge value={c.availability} />
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function JobsList({ data }: { data: SubscriptionDetail }) {
  const retry = useWrite((id: string) => api.retryJob(id), { success: "已重新排队" });
  if (data.reminder_jobs.length === 0) return <EmptyState title="还没有生成提醒任务" />;
  return (
    <ul className="divide-y">
      {data.reminder_jobs.map((j) => (
        <li
          key={j.id}
          className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="min-w-0">
            <p className="text-sm">
              {label("reminder_event", j.event_type)} · {label("reminder_channel", j.channel)}
            </p>
            <p className="text-xs text-muted-foreground">
              事件 <DateText value={j.event_at} /> · 计划发送 {formatInstant(j.fire_at)}
            </p>
            {j.last_error && <p className="text-xs text-destructive">{j.last_error}</p>}
          </div>
          <div className="flex items-center gap-2">
            <EnumBadge group="job_status" value={j.status} />
            {j.status === "failed" && (
              <Button
                size="xs"
                variant="outline"
                disabled={retry.isPending}
                onClick={() => retry.mutate(j.id)}
              >
                <RotateCwIcon />
                重试
              </Button>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

const RENEWAL_FIELDS: FieldSpec[] = [
  { name: "auto_renew", kind: "enum", required: true, label: "自动续费状态" },
  { name: "checked_at", kind: "date", label: "核对时间", hint: "你在服务商那里看到这个状态的时间" },
  { name: "note", kind: "textarea", label: "说明", hint: "例如“已在官网关闭自动续费”" },
];

function RenewalDialog({
  open,
  onOpenChange,
  data,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  data: SubscriptionDetail;
}) {
  const s = data.subscription;
  const [fresh, setFresh] = useState<Row | null>(null);
  const cancelLink = data.links.find((l) => l.kind === "cancel" || l.kind === "manage");
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) setFresh(null);
        onOpenChange(o);
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>更新续费状态</DialogTitle>
          <DialogDescription>
            只更新本系统记录，没有向服务商取消。真正关闭续费需要你在服务商那里操作。
          </DialogDescription>
        </DialogHeader>
        {cancelLink?.url && (
          <p className="text-sm">
            服务商入口：
            <a
              href={cancelLink.url}
              target="_blank"
              rel="noreferrer noopener"
              className="text-primary underline underline-offset-4"
            >
              {cancelLink.label}
            </a>
          </p>
        )}
        {open && (
          <RecordForm
            key={fresh ? String(fresh.version) : "initial"}
            fields={RENEWAL_FIELDS}
            record={null}
            defaults={{ auto_renew: s.auto_renew, checked_at: todayIso() }}
            submitLabel="保存记录"
            onCancel={() => onOpenChange(false)}
            onReload={async () => {
              await invalidateData();
              setFresh(await api.get("subscriptions", s.id));
            }}
            onSubmit={async (values) => {
              const version = fresh ? fresh.version : s.version;
              await api.setRenewal(s.id, {
                auto_renew: (values.auto_renew as string | undefined) ?? s.auto_renew,
                version,
                checked_at: values.checked_at as string | undefined,
                note: values.note as string | undefined,
              });
              await invalidateData();
              toast.success("已更新本系统记录", { description: "没有向服务商发出任何取消操作" });
              onOpenChange(false);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function BalanceDialog({
  open,
  onOpenChange,
  entitlements,
  entitlementId,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  entitlements: Entitlement[];
  entitlementId: string | null;
}) {
  const fields: FieldSpec[] = [
    {
      name: "entitlement_id",
      kind: "ref",
      label: "权益",
      required: true,
      options: entitlements.map((e) => ({ value: e.id, label: e.name })),
      wide: true,
    },
    ...balanceFields,
  ];
  const initial = entitlementId ?? (entitlements.length === 1 ? entitlements[0]!.id : "");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>记录余额</DialogTitle>
          <DialogDescription>留空数值表示“看过但不知道具体余额”，不会被当作 0。</DialogDescription>
        </DialogHeader>
        {open && (
          <RecordForm
            key={initial}
            fields={fields}
            record={null}
            defaults={{
              entitlement_id: initial,
              value_kind: "user_recorded",
              observed_at: todayIso(),
            }}
            submitLabel="保存"
            onCancel={() => onOpenChange(false)}
            onSubmit={async (values) => {
              try {
                const result = await api.recordBalance({
                  entitlement_id: String(values.entitlement_id),
                  value: (values.value as number | undefined) ?? null,
                  value_kind: values.value_kind as string | undefined,
                  observed_at: (values.observed_at as string | undefined) ?? null,
                  source_note: (values.source_note as string | undefined) ?? null,
                });
                await invalidateData();
                toast.success(
                  result.is_latest
                    ? "已记录余额"
                    : "已记录（比现有最新记录更早，不会替换当前余额）",
                );
                onOpenChange(false);
              } catch (error) {
                if (error instanceof ApiError) throw error;
                toast.error(errorMessage(error));
              }
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
