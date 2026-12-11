import { useId, useState } from "react";
import { cn } from "cn";
import { Check, CircleAlert, LoaderCircle, Pencil, Plus, Send, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { ListRow } from "@/components/ui/list-row";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api, ApiError } from "@/lib/api";
import {
  CHANNEL_FIELDS,
  CHANNEL_ICONS,
  CHANNEL_TYPE_LABELS,
  CHANNEL_TYPES,
  parseHeaders,
  useChannels,
} from "@/lib/channels";
import { LABELS, label } from "@/lib/labels";
import { errorMessage, invalidateData, notifyError } from "@/lib/queries";
import { notify } from "@/lib/toast";
import type { ChannelType, NotificationChannel } from "@/lib/types";
import { Group, LoadFailed, RowsSkeleton } from "./group";
import { dateTimeText } from "./settings-data";

// 通知渠道（SV18）：Telegram、企业微信群机器人、飞书应用机器人、通用 Webhook。
// 每个渠道选要接收的提醒事件；提醒规则决定提前几天，到时间后站内和每个启用的渠道各发一条。

const EVENT_TYPES = Object.keys(LABELS.reminder_event ?? {});

function eventsText(events: string[]): string {
  if (events.length === 0) return "不接收提醒";
  if (events.length === EVENT_TYPES.length) return "全部提醒";
  if (events.length <= 2) return events.map((e) => label("reminder_event", e)).join("、");
  return `${events.length} 类提醒`;
}

/** 最近一次发送的结果：失败比成功新时显示失败原因。 */
function lastResult(ch: NotificationChannel) {
  const failedLater = ch.last_error_at && (!ch.last_sent_at || ch.last_error_at > ch.last_sent_at);
  if (failedLater) return <span className="text-red">发送失败：{ch.last_error ?? "原因未知"}</span>;
  if (ch.last_sent_at) return `最近发送 ${dateTimeText(ch.last_sent_at)}`;
  return null;
}

export function ChannelsGroup() {
  const channels = useChannels();
  const [editing, setEditing] = useState<{ channel: NotificationChannel | null } | null>(null);
  const [deleting, setDeleting] = useState<NotificationChannel | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const list = [...(channels.data ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at));

  async function toggle(ch: NotificationChannel, enabled: boolean) {
    setBusy(ch.id);
    try {
      await api.updateChannel(ch.id, { enabled });
    } catch (error) {
      notifyError(error, enabled ? "没有启用" : "没有停用");
    } finally {
      await invalidateData();
      setBusy(null);
    }
  }

  async function test(ch: NotificationChannel) {
    setBusy(ch.id);
    try {
      const res = await api.testChannel(ch.id);
      if (res.ok) notify.success(`已发送测试消息到「${ch.name}」`);
      else notify.error(`测试失败：${res.error ?? "原因未知"}`);
    } catch (error) {
      notifyError(error, "测试失败");
    } finally {
      await invalidateData();
      setBusy(null);
    }
  }

  async function remove(ch: NotificationChannel) {
    try {
      await api.deleteChannel(ch.id);
      await invalidateData();
      notify.success("已删除");
    } catch (error) {
      notifyError(error, "没有删除");
      throw error;
    }
  }

  const add = (
    <Button size="sm" variant="ghost" icon={Plus} onClick={() => setEditing({ channel: null })}>
      添加渠道
    </Button>
  );

  return (
    <>
      <Group title="通知渠道" actions={list.length > 0 ? add : undefined}>
        {channels.isPending ? (
          <RowsSkeleton />
        ) : channels.isError && !channels.data ? (
          <LoadFailed error={channels.error} onRetry={() => void channels.refetch()} />
        ) : list.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-4 py-8 text-center text-[14px] text-ink-2">
            提醒只在站内显示
            <Button variant="primary" icon={Plus} onClick={() => setEditing({ channel: null })}>
              添加渠道
            </Button>
          </div>
        ) : (
          list.map((ch) => {
            const result = lastResult(ch);
            return (
              <ListRow
                key={ch.id}
                icon={CHANNEL_ICONS[ch.type]}
                title={ch.name}
                className={ch.enabled ? undefined : "opacity-60"}
                status={
                  <span className="block truncate">
                    {CHANNEL_TYPE_LABELS[ch.type]} · {eventsText(ch.events)}
                    {result && <> · {result}</>}
                  </span>
                }
                trailing={
                  <span className="flex items-center gap-0.5">
                    {busy === ch.id && (
                      <LoaderCircle aria-hidden className="mr-1 size-4 animate-spin text-ink-3" />
                    )}
                    <Switch
                      aria-label={`${ch.enabled ? "停用" : "启用"}「${ch.name}」`}
                      checked={ch.enabled}
                      disabled={busy === ch.id}
                      onCheckedChange={(v) => void toggle(ch, v)}
                    />
                    <IconButton
                      icon={Send}
                      label="发送测试消息"
                      disabled={busy === ch.id}
                      onClick={() => void test(ch)}
                    />
                    <IconButton
                      icon={Pencil}
                      label="编辑渠道"
                      onClick={() => setEditing({ channel: ch })}
                    />
                    <IconButton icon={Trash2} label="删除渠道" onClick={() => setDeleting(ch)} />
                  </span>
                }
              />
            );
          })
        )}
      </Group>
      <ChannelDialog
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
        channel={editing?.channel ?? null}
      />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`删除「${deleting?.name ?? ""}」？`}
        consequence="这个渠道还没发出的提醒会取消；站内提醒不受影响。"
        confirmLabel="删除"
        confirmIcon={Trash2}
        onConfirm={() => (deleting ? remove(deleting) : undefined)}
      />
    </>
  );
}

// ---------- 添加 / 编辑 ----------

function ChannelDialog({
  open,
  onOpenChange,
  channel,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  channel: NotificationChannel | null;
}) {
  // 每次打开重置表单
  const [session, setSession] = useState(0);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setSession((s) => s + 1);
  }
  return <Inner key={session} open={open} onOpenChange={onOpenChange} channel={channel} />;
}

function initialValues(type: ChannelType, channel: NotificationChannel | null) {
  const values: Record<string, string> = {};
  for (const f of CHANNEL_FIELDS[type]) {
    values[f.key] = f.secret ? "" : (channel?.config[f.key] ?? f.defaultValue ?? "");
  }
  return values;
}

function Inner({
  open,
  onOpenChange,
  channel,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  channel: NotificationChannel | null;
}) {
  const formId = useId();
  const editing = channel !== null;
  const [type, setType] = useState<ChannelType>(channel?.type ?? "telegram");
  const [name, setName] = useState(channel?.name ?? "");
  const [values, setValues] = useState(() => initialValues(type, channel));
  const [events, setEvents] = useState<string[]>(channel?.events ?? EVENT_TYPES);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [rest, setRest] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const fields = CHANNEL_FIELDS[type];

  function changeType(next: ChannelType) {
    setType(next);
    setValues(initialValues(next, null));
    setErrors({});
    setRest([]);
  }

  function setValue(key: string, value: string) {
    setValues((v) => ({ ...v, [key]: value }));
    clearError(key);
  }

  function clearError(key: string) {
    setErrors((all) => {
      const next = { ...all };
      delete next[key];
      return next;
    });
  }

  function toggleEvent(event: string) {
    setEvents((list) =>
      list.includes(event)
        ? list.filter((e) => e !== event)
        : EVENT_TYPES.filter((e) => e === event || list.includes(e)),
    );
    clearError("events");
  }

  async function save() {
    const local: Record<string, string> = {};
    const trimmed = name.trim();
    if (!trimmed) local.name = "必填";
    const config: Record<string, unknown> = {};
    for (const f of fields) {
      const raw = values[f.key] ?? "";
      if (f.kind === "headers") {
        if (!raw.trim()) continue; // 修改时留空 = 不改；新建时没有请求头
        const parsed = parseHeaders(raw);
        if (parsed.ok) config[f.key] = parsed.value;
        else local[f.key] = parsed.error;
        continue;
      }
      const v = raw.trim();
      if (f.secret && editing && !v) continue;
      if (!v && f.required) {
        local[f.key] = "必填";
        continue;
      }
      config[f.key] = v;
    }
    if (Object.keys(local).length > 0) {
      setErrors(local);
      return;
    }
    setPending(true);
    setRest([]);
    try {
      const body = { name: trimmed, events, config };
      if (channel) await api.updateChannel(channel.id, body);
      else await api.createChannel({ ...body, type });
      await invalidateData();
      notify.success(editing ? "已保存" : "已添加，可以点「发送测试消息」试一下");
      onOpenChange(false);
    } catch (e) {
      if (e instanceof ApiError && e.issues.length) {
        const byField: Record<string, string> = {};
        const others: string[] = [];
        for (const issue of e.issues) {
          const key = issue.field.replace(/^config\./, "").split(".")[0] ?? "";
          const known = key === "name" || key === "events" || fields.some((f) => f.key === key);
          if (known && !byField[key]) byField[key] = issue.message;
          else others.push(issue.message);
        }
        setErrors(byField);
        setRest(others);
      } else {
        setRest([errorMessage(e)]);
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={(next) => !pending && onOpenChange(next)}
      title={editing ? "编辑通知渠道" : "添加通知渠道"}
      icon={CHANNEL_ICONS[type]}
      footer={
        <>
          <Button variant="secondary" disabled={pending} onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            icon={editing ? Check : Plus}
            pending={pending}
            className="max-desk:flex-1"
          >
            {editing ? "保存" : "添加"}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label="类型" hint={editing ? "类型不能修改" : undefined}>
          {(control) => (
            <Select
              id={control.id}
              aria-describedby={control["aria-describedby"]}
              value={type}
              disabled={editing}
              onValueChange={changeType}
              options={CHANNEL_TYPES.map((t) => ({
                value: t,
                label: CHANNEL_TYPE_LABELS[t],
                icon: CHANNEL_ICONS[t],
              }))}
            />
          )}
        </Field>
        <Field label="名称" required error={errors.name}>
          {(control) => (
            <Input
              {...control}
              value={name}
              maxLength={40}
              placeholder={`例如 我的${CHANNEL_TYPE_LABELS[type]}`}
              invalid={control["aria-invalid"]}
              onChange={(e) => {
                setName(e.target.value);
                clearError("name");
              }}
            />
          )}
        </Field>
        {fields.map((f) => {
          const isSet = editing && channel?.secrets[f.key];
          const placeholder = isSet ? "已设置，留空不改" : f.placeholder;
          return (
            <Field
              key={f.key}
              label={f.label}
              required={f.required && !isSet}
              hint={f.hint}
              error={errors[f.key]}
            >
              {(control) =>
                f.kind === "enum" ? (
                  <Select
                    id={control.id}
                    aria-describedby={control["aria-describedby"]}
                    value={values[f.key] ?? null}
                    invalid={control["aria-invalid"]}
                    onValueChange={(v) => setValue(f.key, v)}
                    options={f.options ?? []}
                  />
                ) : f.kind === "headers" ? (
                  <Textarea
                    {...control}
                    rows={3}
                    spellCheck={false}
                    value={values[f.key] ?? ""}
                    placeholder={placeholder}
                    className="font-mono text-[13px]"
                    onChange={(e) => setValue(f.key, e.target.value)}
                  />
                ) : (
                  <Input
                    {...control}
                    type={f.secret ? "password" : f.kind === "url" ? "url" : "text"}
                    autoComplete="off"
                    spellCheck={false}
                    value={values[f.key] ?? ""}
                    placeholder={placeholder}
                    invalid={control["aria-invalid"]}
                    className="font-mono text-[13px]"
                    onChange={(e) => setValue(f.key, e.target.value)}
                  />
                )
              }
            </Field>
          );
        })}
        <Field label="接收的提醒" error={errors.events} hint="提前几天由提醒规则决定">
          {(control) => (
            <div
              id={control.id}
              role="group"
              aria-describedby={control["aria-describedby"]}
              className="flex flex-wrap gap-1.5"
            >
              {EVENT_TYPES.map((e) => {
                const on = events.includes(e);
                return (
                  <button
                    key={e}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggleEvent(e)}
                    className={cn(
                      "inline-flex h-[38px] items-center gap-1 rounded-full border px-3.5 text-[14px] whitespace-nowrap",
                      "transition-[background-color,border-color,color] duration-120 ease-ui focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink",
                      "desk:h-8 desk:px-3 desk:text-[13px]",
                      on
                        ? "border-ink bg-ink text-on-ink"
                        : "border-line bg-card text-ink-2 hover:text-ink",
                    )}
                  >
                    {on && <Check aria-hidden className="size-3.5" />}
                    {label("reminder_event", e)}
                  </button>
                );
              })}
            </div>
          )}
        </Field>
        {rest.length > 0 && (
          <p role="alert" className="flex items-start gap-2 text-[14px] text-red">
            <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
            {rest.join("；")}
          </p>
        )}
      </form>
    </Modal>
  );
}
