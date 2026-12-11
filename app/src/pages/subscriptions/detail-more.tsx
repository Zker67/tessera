import { useState } from "react";
import { cn } from "cn";
import {
  Bell,
  BellRing,
  CircleCheck,
  ExternalLink,
  History,
  Layers,
  Lightbulb,
  Link2,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCw,
  Trash2,
  Undo2,
} from "lucide-react";
import { DeleteRecordDialog, RecordDialog } from "@/components/form/record-dialog";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { InfoTip } from "@/components/ui/info-tip";
import { Menu } from "@/components/ui/menu";
import { Faint, Panel } from "@/components/ui/panel";
import { Switch } from "@/components/ui/switch";
import { Tip } from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import { useChannelLabel } from "@/lib/channels";
import { leadLabel, linkFields, reminderRuleFields, useCaseFields } from "@/lib/fields";
import { formatFlexDate, formatInstant } from "@/lib/format";
import { fieldLabel, label } from "@/lib/labels";
import { useOverlay } from "@/lib/overlay";
import { invalidateData, notifyError } from "@/lib/queries";
import { openExternal } from "@/lib/system";
import { notify } from "@/lib/toast";
import type {
  AuditEntry,
  Link,
  ReminderJob,
  ReminderRule,
  SubscriptionDetail,
  UseCase,
} from "@/lib/types";
import { MiniList } from "./detail-overview";

// 「更多」：用途、入口、子服务、本订阅的提醒规则与提醒任务、修改历史。
// 用途和服务级入口属于服务（资料页也能改）；在这里新增的入口只属于这个订阅。

export function MoreSectionView({ detail }: { detail: SubscriptionDetail }) {
  return (
    <div className="grid gap-3 desk:grid-cols-2 desk:items-start">
      <UseCasesPanel detail={detail} />
      <LinksPanel detail={detail} />
      <ChildrenPanel detail={detail} />
      <RulesPanel detail={detail} />
      <JobsPanel detail={detail} />
      <HistoryPanel entries={detail.history} />
    </div>
  );
}

function UseCasesPanel({ detail }: { detail: SubscriptionDetail }) {
  const sub = detail.subscription;
  const [editing, setEditing] = useState<UseCase | "new" | null>(null);
  const [deleting, setDeleting] = useState<UseCase | null>(null);
  return (
    <Panel
      title="用途"
      icon={Lightbulb}
      count={detail.use_cases.length}
      actions={<IconButton icon={Plus} label="添加用途" onClick={() => setEditing("new")} />}
    >
      {detail.use_cases.length === 0 ? (
        <Faint>没有记录用途</Faint>
      ) : (
        <ul className="grid gap-1">
          {detail.use_cases.map((u) => (
            <li key={u.id} className="group flex items-start gap-2 rounded-[10px] py-1.5">
              <div className="min-w-0 flex-1">
                <p className="text-[14.5px] font-medium desk:text-[14px]">{u.title}</p>
                {u.description && (
                  <p className="text-[13px] text-ink-2 select-text">{u.description}</p>
                )}
                {u.limitations && (
                  <p className="text-[13px] text-ink-3 select-text">限制：{u.limitations}</p>
                )}
              </div>
              <RowMenu onEdit={() => setEditing(u)} onDelete={() => setDeleting(u)} />
            </li>
          ))}
        </ul>
      )}
      <RecordDialog
        open={editing !== null}
        onOpenChange={(next) => !next && setEditing(null)}
        type="use_cases"
        title={editing === "new" ? `添加用途：${sub.service.name}` : "编辑用途"}
        icon={Lightbulb}
        fields={useCaseFields}
        record={editing === "new" ? null : editing}
        hidden={{ service_id: sub.service.id }}
      />
      <DeleteRecordDialog
        open={deleting !== null}
        onOpenChange={(next) => !next && setDeleting(null)}
        type="use_cases"
        record={deleting}
        name={deleting?.title ?? ""}
        consequence="这条用途属于服务，删除后同一服务的其他订阅也看不到它。"
      />
    </Panel>
  );
}

function LinksPanel({ detail }: { detail: SubscriptionDetail }) {
  const sub = detail.subscription;
  const [editing, setEditing] = useState<Link | "new" | null>(null);
  const [deleting, setDeleting] = useState<Link | null>(null);
  return (
    <Panel
      title="入口"
      icon={Link2}
      count={detail.links.length}
      actions={<IconButton icon={Plus} label="添加入口" onClick={() => setEditing("new")} />}
    >
      {detail.links.length === 0 ? (
        <Faint>没有记录入口</Faint>
      ) : (
        <ul className="grid gap-1.5">
          {detail.links.map((l) => {
            const readOnly = l.id.startsWith("legacy:");
            let host: string | null = null;
            try {
              host = l.url ? new URL(l.url).host : null;
            } catch {
              host = null;
            }
            return (
              <li key={l.id} className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    l.url
                      ? openExternal(l.url).catch((e: unknown) => notifyError(e, "打不开链接"))
                      : notify.info(l.instructions ?? "没有记录链接")
                  }
                  className="flex min-h-12 min-w-0 flex-1 items-center gap-2.5 rounded-[12px] border border-line px-3 text-left transition-colors duration-120 ease-ui hover:border-ink-3 focus-visible:outline-2 focus-visible:outline-ink"
                >
                  <ExternalLink aria-hidden className="size-4 shrink-0 text-ink-2" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-medium">{l.label}</span>
                    <span className="block truncate text-[12px] text-ink-3">
                      {label("link_kind", l.kind)}
                      {host && ` ${host}`}
                    </span>
                  </span>
                  <Badge className="shrink-0">
                    {l.scope === "subscription" ? "本订阅" : "服务通用"}
                  </Badge>
                </button>
                {readOnly ? (
                  <InfoTip content="来自原台账的订阅地址，改「原台账字段」即可" />
                ) : (
                  <RowMenu onEdit={() => setEditing(l)} onDelete={() => setDeleting(l)} />
                )}
              </li>
            );
          })}
        </ul>
      )}
      <RecordDialog
        open={editing !== null}
        onOpenChange={(next) => !next && setEditing(null)}
        type="links"
        title={editing === "new" ? "添加入口" : "编辑入口"}
        icon={Link2}
        fields={linkFields()}
        record={editing === "new" ? null : editing}
        defaults={{ kind: "feature" }}
        hidden={{ service_id: sub.service.id, subscription_id: sub.id }}
      />
      <DeleteRecordDialog
        open={deleting !== null}
        onOpenChange={(next) => !next && setDeleting(null)}
        type="links"
        record={deleting}
        name={deleting?.label ?? ""}
        consequence={
          deleting?.scope === "service"
            ? "这是服务通用的入口，同一服务的其他订阅也会失去它。"
            : "只删除这个订阅的入口。"
        }
      />
    </Panel>
  );
}

function ChildrenPanel({ detail }: { detail: SubscriptionDetail }) {
  const creating = useOverlay("new");
  return (
    <Panel
      title="子服务"
      icon={Layers}
      count={detail.children.length}
      actions={
        <IconButton
          icon={Plus}
          label="新建子订阅"
          onClick={() => creating.show(`parent:${detail.subscription.id}`)}
        />
      }
    >
      {detail.children.length === 0 ? (
        <Faint>没有子服务</Faint>
      ) : (
        <MiniList
          items={detail.children.map((c) => ({
            id: c.id,
            title: c.title,
            detail: label("parent_dependency", c.parent_dependency),
            trailing: c.end_at ? formatFlexDate(c.end_at) : undefined,
            serviceName: c.service_name,
            iconKey: c.icon_key,
            brandColor: c.brand_color,
          }))}
        />
      )}
    </Panel>
  );
}

function RulesPanel({ detail }: { detail: SubscriptionDetail }) {
  const sub = detail.subscription;
  const [editing, setEditing] = useState<ReminderRule | "new" | null>(null);
  const [deleting, setDeleting] = useState<ReminderRule | null>(null);
  const [toggling, setToggling] = useState<string | null>(null);

  async function toggle(rule: ReminderRule, enabled: boolean) {
    setToggling(rule.id);
    try {
      await api.update("reminder_rules", rule.id, rule.version, { enabled });
      await invalidateData();
    } catch (error) {
      notifyError(error);
    } finally {
      setToggling(null);
    }
  }

  return (
    <Panel
      title="提醒规则"
      icon={Bell}
      count={detail.reminder_rules.length}
      tag={<InfoTip content="这里只列本订阅的规则；设置里的全局规则同样适用" />}
      actions={<IconButton icon={Plus} label="添加提醒规则" onClick={() => setEditing("new")} />}
    >
      {detail.reminder_rules.length === 0 ? (
        <Faint>只用全局规则</Faint>
      ) : (
        <ul className="grid">
          {detail.reminder_rules.map((r) => (
            <li
              key={r.id}
              className="flex min-h-12 items-center gap-2.5 border-b border-line last:border-b-0"
            >
              <span className="min-w-0 flex-1 text-[14.5px] desk:text-[14px]">
                {label("reminder_event", r.event_type)}
                <span className="ml-1.5 text-ink-2">提前 {leadLabel(r.lead_days)}</span>
              </span>
              <Switch
                aria-label={`${r.enabled ? "停用" : "启用"}这条规则`}
                checked={r.enabled}
                disabled={toggling === r.id}
                onCheckedChange={(on) => void toggle(r, on)}
              />
              <RowMenu onEdit={() => setEditing(r)} onDelete={() => setDeleting(r)} />
            </li>
          ))}
        </ul>
      )}
      <RecordDialog
        open={editing !== null}
        onOpenChange={(next) => !next && setEditing(null)}
        type="reminder_rules"
        title={editing === "new" ? "添加提醒规则" : "编辑提醒规则"}
        icon={Bell}
        size="sm"
        fields={reminderRuleFields()}
        record={editing === "new" ? null : editing}
        defaults={{ event_type: "charge", lead_days: 3, enabled: true }}
        hidden={{ subscription_id: sub.id }}
      />
      <DeleteRecordDialog
        open={deleting !== null}
        onOpenChange={(next) => !next && setDeleting(null)}
        type="reminder_rules"
        record={deleting}
        name={
          deleting
            ? `${label("reminder_event", deleting.event_type)}提前 ${leadLabel(deleting.lead_days)}`
            : ""
        }
        consequence="还没发出的提醒任务会一起取消。"
      />
    </Panel>
  );
}

const JOB_TONE: Record<string, BadgeTone> = {
  pending: "neutral",
  sent: "ok",
  failed: "bad",
  cancelled: "neutral",
};

function JobsPanel({ detail }: { detail: SubscriptionDetail }) {
  const channelName = useChannelLabel();
  const [busy, setBusy] = useState<string | null>(null);
  async function run(job: ReminderJob, action: "retry" | "ack" | "unack") {
    setBusy(job.id);
    try {
      if (action === "retry") {
        await api.retryJob(job.id);
        await invalidateData();
        notify.success("已重新排队");
      } else if (action === "ack") {
        await api.acknowledgeJob(job.id);
        await invalidateData();
        notify.undo("已标记为已处理", () => run(job, "unack"));
      } else {
        await api.unacknowledgeJob(job.id);
        await invalidateData();
        notify.info("已取消，提醒回到待处理");
      }
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(null);
    }
  }
  const jobs = detail.reminder_jobs;
  return (
    <Panel title="提醒任务" icon={BellRing} count={jobs.length}>
      {jobs.length === 0 ? (
        <Faint>没有提醒任务</Faint>
      ) : (
        <ul className="grid">
          {jobs.map((j) => (
            <li
              key={j.id}
              className="flex min-h-12 items-center gap-2.5 border-b border-line py-1.5 last:border-b-0"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px]">
                  {label("reminder_event", j.event_type)}
                  <span className="num ml-1.5 text-[15px] text-ink-2">
                    {formatFlexDate(j.event_at)}
                  </span>
                </span>
                <span className="block text-[12px] text-ink-3">
                  {channelName(j.channel)} 计划{" "}
                  <span className="num text-[13px]">{formatInstant(j.fire_at)}</span>
                </span>
              </span>
              {j.status === "failed" && j.last_error ? (
                <Tip content={j.last_error}>
                  <span tabIndex={0}>
                    <Badge tone="bad">{label("job_status", j.status)}</Badge>
                  </span>
                </Tip>
              ) : (
                <Badge tone={JOB_TONE[j.status]}>
                  {j.acknowledged_at ? "已处理" : label("job_status", j.status)}
                </Badge>
              )}
              {j.status === "failed" && (
                <Button
                  size="sm"
                  variant="ghost"
                  icon={RotateCw}
                  pending={busy === j.id}
                  onClick={() => void run(j, "retry")}
                >
                  重试
                </Button>
              )}
              {j.status === "sent" && j.channel === "in_app" && !j.acknowledged_at && (
                <Button
                  size="sm"
                  variant="ghost"
                  icon={CircleCheck}
                  pending={busy === j.id}
                  onClick={() => void run(j, "ack")}
                >
                  已处理
                </Button>
              )}
              {j.status === "sent" && j.channel === "in_app" && j.acknowledged_at && (
                <Button
                  size="sm"
                  variant="ghost"
                  icon={Undo2}
                  pending={busy === j.id}
                  onClick={() => void run(j, "unack")}
                >
                  取消已处理
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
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

function HistoryPanel({ entries }: { entries: AuditEntry[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? entries : entries.slice(0, 8);
  return (
    <Panel title="修改历史" icon={History} count={entries.length} className="desk:col-span-2">
      {entries.length === 0 ? (
        <Faint>没有修改记录</Faint>
      ) : (
        <ol className="grid gap-3">
          {shown.map((e) => {
            const changes =
              e.action === "update" && e.changes && typeof e.changes === "object"
                ? Object.entries(e.changes as Record<string, unknown>).filter(
                    ([, v]) => Array.isArray(v) && v.length === 2,
                  )
                : [];
            return (
              <li key={e.id} className="relative border-l-2 border-line pl-3.5">
                <p className="flex flex-wrap items-center gap-x-2 text-[14px]">
                  <span className="font-medium">{label("audit_action", e.action)}</span>
                  <span className="text-ink-2">{label("entity_type", e.entity_type)}</span>
                  <Badge className="h-5 text-[11.5px]">{label("channel", e.channel)}</Badge>
                  <span className="num ml-auto text-[14px] text-ink-3">{formatInstant(e.at)}</span>
                </p>
                {changes.length > 0 && (
                  <ul className="mt-1 grid gap-0.5 text-[12.5px]">
                    {changes.map(([field, pair]) => {
                      const [before, after] = pair as [unknown, unknown];
                      return (
                        <li key={field} className="break-words select-text">
                          <span className="text-ink-3">{fieldLabel(field)}</span>{" "}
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
      )}
      {entries.length > 8 && (
        <Button
          size="sm"
          variant="ghost"
          className={cn("mt-2 -ml-2")}
          onClick={() => setAll((v) => !v)}
        >
          {all ? "收起" : `显示全部 ${entries.length} 条`}
        </Button>
      )}
    </Panel>
  );
}

function RowMenu({ onEdit, onDelete }: { onEdit: () => void; onDelete: () => void }) {
  return (
    <Menu
      trigger={<IconButton icon={MoreHorizontal} label="更多操作" className="shrink-0" />}
      items={[
        { label: "编辑", icon: Pencil, onSelect: onEdit },
        "separator",
        { label: "删除", icon: Trash2, tone: "danger", onSelect: onDelete },
      ]}
    />
  );
}
