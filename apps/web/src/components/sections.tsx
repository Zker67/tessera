import { useState } from "react";
import { PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { DateText, EmptyState, EnumBadge, ExternalLink, Pill } from "@/components/common";
import { DeleteRecordDialog, RecordDialog, useDialogState } from "@/components/record-dialog";
import type { Option } from "@/components/record-form";
import { api } from "@/lib/api";
import { linkFields, reminderRuleFields, useCaseFields } from "@/lib/fields";
import { fieldLabel, label } from "@/lib/labels";
import { formatInstant } from "@/lib/format";
import { useWrite } from "@/lib/queries";
import type { AuditEntry, Link, ReminderRule, Row, UseCase } from "@/lib/types";

// 详情页里可复用的列表：入口、用途场景、提醒规则、变更历史

export function RowActions({
  onEdit,
  onDelete,
  name,
}: {
  onEdit?: () => void;
  onDelete?: () => void;
  name: string;
}) {
  return (
    <div className="flex shrink-0 items-center gap-1">
      {onEdit && (
        <Button variant="ghost" size="icon-sm" onClick={onEdit} aria-label={`编辑 ${name}`}>
          <PencilIcon />
        </Button>
      )}
      {onDelete && (
        <Button variant="ghost" size="icon-sm" onClick={onDelete} aria-label={`删除 ${name}`}>
          <Trash2Icon />
        </Button>
      )}
    </div>
  );
}

export function AddButton({ onClick, children }: { onClick: () => void; children: string }) {
  return (
    <Button size="sm" variant="outline" onClick={onClick}>
      <PlusIcon />
      {children}
    </Button>
  );
}

function useDelete<T extends Row>() {
  const [target, setTarget] = useState<T | null>(null);
  return {
    target,
    open: target !== null,
    ask: (r: T) => setTarget(r),
    setOpen: (o: boolean) => !o && setTarget(null),
  };
}

export function LinksList({
  links,
  serviceId,
  subscriptionId,
  subscriptionOptions,
}: {
  links: Link[];
  serviceId: string;
  // 在订阅详情里新建的入口默认只属于该订阅
  subscriptionId?: string;
  subscriptionOptions?: Option[];
}) {
  const dialog = useDialogState<Link>();
  const del = useDelete<Link>();
  return (
    <div className="flex flex-col gap-3">
      <div className="flex justify-end">
        <AddButton onClick={dialog.openCreate}>添加入口</AddButton>
      </div>
      {links.length === 0 ? (
        <EmptyState
          title="还没有入口"
          description="记录功能入口、账单管理、取消续费页面等链接或操作说明"
        />
      ) : (
        <ul className="divide-y">
          {links.map((l) => (
            <li key={l.id} className="flex items-start justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-medium">{l.label}</span>
                  <EnumBadge group="link_kind" value={l.kind} />
                  {l.scope && <Pill>{l.scope === "service" ? "服务通用" : "本订阅"}</Pill>}
                </div>
                {l.url && (
                  <p className="text-sm">
                    <ExternalLink href={l.url}>{l.url}</ExternalLink>
                  </p>
                )}
                {l.instructions && (
                  <p className="text-xs whitespace-pre-wrap text-muted-foreground">
                    {l.instructions}
                  </p>
                )}
              </div>
              <RowActions
                name={l.label}
                onEdit={() => dialog.openEdit(l)}
                onDelete={() => del.ask(l)}
              />
            </li>
          ))}
        </ul>
      )}
      <RecordDialog
        open={dialog.open}
        onOpenChange={dialog.setOpen}
        type="links"
        title={dialog.record ? "编辑入口" : "添加入口"}
        fields={linkFields(subscriptionOptions)}
        record={dialog.record}
        defaults={{ service_id: serviceId, subscription_id: subscriptionId, kind: "feature" }}
        hiddenDefaults={{
          service_id: serviceId,
          ...(subscriptionId && !subscriptionOptions ? { subscription_id: subscriptionId } : {}),
        }}
      />
      <DeleteRecordDialog
        open={del.open}
        onOpenChange={del.setOpen}
        type="links"
        record={del.target}
        name={del.target?.label ?? ""}
      />
    </div>
  );
}

export function UseCasesList({ useCases, serviceId }: { useCases: UseCase[]; serviceId: string }) {
  const dialog = useDialogState<UseCase>();
  const del = useDelete<UseCase>();
  return (
    <div className="flex flex-col gap-3">
      <div className="flex justify-end">
        <AddButton onClick={dialog.openCreate}>添加用途</AddButton>
      </div>
      {useCases.length === 0 ? (
        <EmptyState title="还没有用途场景" description="写下“用它做什么”，以后按用途检索时能找到" />
      ) : (
        <ul className="divide-y">
          {useCases.map((u) => (
            <li key={u.id} className="flex items-start justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <p className="text-sm font-medium">{u.title}</p>
                {u.description && (
                  <p className="text-sm whitespace-pre-wrap text-muted-foreground">
                    {u.description}
                  </p>
                )}
                {u.limitations && <p className="text-xs text-status-warn">限制：{u.limitations}</p>}
              </div>
              <RowActions
                name={u.title}
                onEdit={() => dialog.openEdit(u)}
                onDelete={() => del.ask(u)}
              />
            </li>
          ))}
        </ul>
      )}
      <RecordDialog
        open={dialog.open}
        onOpenChange={dialog.setOpen}
        type="use_cases"
        title={dialog.record ? "编辑用途" : "添加用途"}
        description="用途属于服务，同一服务的所有订阅共用"
        fields={useCaseFields}
        record={dialog.record}
        hiddenDefaults={{ service_id: serviceId }}
      />
      <DeleteRecordDialog
        open={del.open}
        onOpenChange={del.setOpen}
        type="use_cases"
        record={del.target}
        name={del.target?.title ?? ""}
      />
    </div>
  );
}

export function ReminderRulesList({
  rules,
  subscriptionId,
  subscriptionOptions,
  titleOf,
}: {
  rules: ReminderRule[];
  subscriptionId?: string;
  subscriptionOptions?: Option[];
  titleOf?: (rule: ReminderRule) => string;
}) {
  const dialog = useDialogState<ReminderRule>();
  const del = useDelete<ReminderRule>();
  const toggle = useWrite(
    (r: ReminderRule) => api.update("reminder_rules", r.id, r.version, { enabled: !r.enabled }),
    {
      success: (res) => (res.record?.enabled ? "已启用" : "已停用"),
    },
  );
  return (
    <div className="flex flex-col gap-3">
      <div className="flex justify-end">
        <AddButton onClick={dialog.openCreate}>添加规则</AddButton>
      </div>
      {rules.length === 0 ? (
        <EmptyState
          title="没有提醒规则"
          description={subscriptionId ? "全局规则仍然适用于这条订阅" : undefined}
        />
      ) : (
        <ul className="divide-y">
          {rules.map((r) => {
            const text = `${label("reminder_event", r.event_type)}前 ${r.lead_days} 天`;
            return (
              <li key={r.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-sm font-medium">
                    {r.lead_days === 0 ? `${label("reminder_event", r.event_type)}当天` : text}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {label("reminder_channel", r.channel)} ·{" "}
                    {titleOf ? titleOf(r) : r.subscription_id ? "本订阅" : "全局"}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Switch
                      checked={r.enabled}
                      disabled={toggle.isPending}
                      onCheckedChange={() => toggle.mutate(r)}
                      aria-label={`${text}：${r.enabled ? "已启用" : "已停用"}`}
                    />
                    {r.enabled ? "启用" : "停用"}
                  </label>
                  <RowActions
                    name={text}
                    onEdit={() => dialog.openEdit(r)}
                    onDelete={() => del.ask(r)}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <RecordDialog
        open={dialog.open}
        onOpenChange={dialog.setOpen}
        type="reminder_rules"
        title={dialog.record ? "编辑提醒规则" : "添加提醒规则"}
        fields={reminderRuleFields(subscriptionOptions)}
        record={dialog.record}
        defaults={{ event_type: "expiry", lead_days: 3, channel: "in_app", enabled: true }}
        hiddenDefaults={subscriptionId ? { subscription_id: subscriptionId } : undefined}
      />
      <DeleteRecordDialog
        open={del.open}
        onOpenChange={del.setOpen}
        type="reminder_rules"
        record={del.target}
        name="这条规则"
      />
    </div>
  );
}

function shortValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "空";
  if (Array.isArray(value)) return value.length === 0 ? "空" : value.join("、");
  if (typeof value === "boolean") return value ? "是" : "否";
  const text =
    typeof value === "string" || typeof value === "number" ? String(value) : JSON.stringify(value);
  return text.length > 60 ? `${text.slice(0, 60)}…` : text;
}

export function AuditList({ entries }: { entries: AuditEntry[] }) {
  if (entries.length === 0) return <EmptyState title="没有变更记录" />;
  return (
    <ol className="flex flex-col gap-3">
      {entries.map((e) => {
        const changes =
          e.action === "update" && e.changes && typeof e.changes === "object"
            ? Object.entries(e.changes as Record<string, unknown>).filter(
                ([, v]) => Array.isArray(v) && v.length === 2,
              )
            : [];
        return (
          <li key={e.id} className="relative border-l-2 border-border pl-4">
            <span
              aria-hidden
              className="absolute top-1.5 -left-[5px] size-2 rounded-[2px] bg-tile-slate"
            />
            <p className="text-sm">
              <span className="font-medium">{label("audit_action", e.action)}</span>
              <span className="text-muted-foreground">
                {" "}
                · {label("entity_type", e.entity_type)} · 来自{label("channel", e.channel)}
              </span>
            </p>
            <p className="text-xs text-muted-foreground tabular">{formatInstant(e.at)}</p>
            {changes.length > 0 && (
              <ul className="mt-1 flex flex-col gap-0.5 text-xs">
                {changes.map(([field, pair]) => {
                  const [before, after] = pair as [unknown, unknown];
                  return (
                    <li key={field} className="break-words">
                      <span className="text-muted-foreground">{fieldLabel(field)}：</span>
                      {shortValue(before)} → {shortValue(after)}
                    </li>
                  );
                })}
              </ul>
            )}
          </li>
        );
      })}
    </ol>
  );
}

export function DateRange({ start, end }: { start: string | null; end: string | null }) {
  if (!start && !end) return <span className="text-muted-foreground">未记录</span>;
  return (
    <span>
      <DateText value={start} empty="开始未知" /> — <DateText value={end} empty="结束未知" />
    </span>
  );
}
