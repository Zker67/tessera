import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  BellRing,
  CircleAlert,
  CircleArrowUp,
  Clock,
  Copy,
  DatabaseBackup,
  Download,
  ExternalLink,
  KeyRound,
  LoaderCircle,
  LogOut,
  Monitor,
  Moon,
  Pencil,
  Plug,
  Plus,
  RefreshCw,
  Save,
  Server,
  ShieldOff,
  Smartphone,
  Sun,
  Ticket,
  Trash2,
} from "lucide-react";
import { Updates, type Theme, type UpdateCheck } from "@/mygo";
import { DeleteRecordDialog, RecordDialog } from "@/components/form/record-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { ListRow } from "@/components/ui/list-row";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { api, ApiError, useReachable } from "@/lib/api";
import { callErrorMessage, useConnection, useSignOut } from "@/lib/connection";
import { setShowNoCharge, useShowNoCharge } from "@/lib/cost";
import { currencyOptions } from "@/lib/currencies";
import { reminderRuleFields } from "@/lib/fields";
import { splitIssues } from "@/lib/form";
import { label } from "@/lib/labels";
import { isAndroid } from "@/lib/platform";
import {
  errorMessage,
  invalidateData,
  keys,
  notifyError,
  queryClient,
  useRecords,
  useSettings,
} from "@/lib/queries";
import { copyText, exportData } from "@/lib/system";
import { THEMES, useSetTheme, useTheme } from "@/lib/theme";
import { notify } from "@/lib/toast";
import {
  checkForUpdates,
  installUpdate,
  UPDATE_CHECKS,
  UPDATE_INTERVALS,
  updateStatusText,
  useUpdates,
} from "@/lib/updates";
import type { AppDevice, ReminderRule, Settings, TokenInfo } from "@/lib/types";
import {
  backupRecordText,
  backupStatusText,
  dateTimeText,
  DEFAULT_LEAD,
  reminderTimeOptions,
  ruleTitle,
  useBackups,
} from "./settings-data";
import { ChannelsGroup } from "./channels";
import { Group, LoadFailed, RowsSkeleton } from "./group";
import { mcpEndpoint } from "./mcp-snippets";
import { TokenCreateDialog } from "./token-dialog";

// 设置的各个分组。每一行：图标块 + 标题 + 第二行只写状态 + 右侧操作（components/ui/list-row.tsx）。
// 桌面按页签分开，手机「我的」点进去是同样的内容。

const PLATFORM_ICONS: Record<string, typeof Monitor> = {
  windows: Monitor,
  android: Smartphone,
  other: Monitor,
};

// ---------- 连接与本机设备 ----------

export function useDevices() {
  return useQuery<AppDevice[]>({ queryKey: keys.devices, queryFn: api.appDevices });
}

/** 退出登录：Go 吊销本机令牌并删除，然后回到首次使用。服务器连不上时也会退出，只是令牌没吊销。 */
export function useSignOutFlow() {
  const navigate = useNavigate();
  const signOut = useSignOut();
  return async function doSignOut() {
    try {
      const result = await signOut.mutateAsync();
      if (!result.revoked) notify.info("已退出登录；服务器连不上，这台设备的令牌没有吊销");
      void navigate({ to: "/setup", replace: true });
    } catch (err) {
      notify.error(callErrorMessage(err));
      throw err;
    }
  };
}

/** 「退出登录」行和它的确认框。 */
export function SignOutRow({ status }: { status?: string }) {
  const doSignOut = useSignOutFlow();
  const [open, setOpen] = useState(false);
  return (
    <>
      <ListRow icon={LogOut} title="退出登录" status={status} onClick={() => setOpen(true)} />
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="退出登录？"
        consequence="这台设备的访问令牌会被吊销，再次使用要重新输入访问密码。服务器上的数据不受影响。"
        confirmLabel="退出登录"
        confirmIcon={LogOut}
        onConfirm={doSignOut}
      />
    </>
  );
}

export function ConnectionSection() {
  const connection = useConnection();
  const reachable = useReachable();
  const devices = useDevices();
  const doSignOut = useSignOutFlow();
  const [revoking, setRevoking] = useState<AppDevice | null>(null);
  const state = connection.data;
  const host = state?.serverUrl.replace(/^https?:\/\//, "") ?? "";
  const currentId = state?.device?.id;

  async function revoke(device: AppDevice) {
    if (device.id === currentId) return doSignOut();
    try {
      await api.revokeDevice(device.id);
    } catch (error) {
      notifyError(error, "吊销失败");
      throw error;
    }
    await invalidateData();
    notify.success(`已吊销「${device.name}」，它需要重新登录`);
  }

  const list = [...(devices.data ?? [])].sort(
    (a, b) =>
      Number(Boolean(a.revoked_at)) - Number(Boolean(b.revoked_at)) ||
      Number(b.id === currentId) - Number(a.id === currentId) ||
      (b.last_used_at ?? b.created_at).localeCompare(a.last_used_at ?? a.created_at),
  );

  return (
    <div className="grid gap-5">
      <Group title="服务器">
        <ListRow
          icon={Server}
          title="服务器"
          status={host}
          trailing={reachable ? <Badge tone="ok">已连接</Badge> : <Badge tone="bad">连不上</Badge>}
        />
      </Group>
      <Group
        title={`本机设备${devices.data ? ` ${list.filter((d) => !d.revoked_at).length}` : ""}`}
      >
        {devices.isPending ? (
          <RowsSkeleton rows={2} />
        ) : devices.isError ? (
          <p className="px-3 py-3 text-[14px] text-red">{errorMessage(devices.error)}</p>
        ) : (
          list.map((d) => (
            <ListRow
              key={d.id}
              icon={PLATFORM_ICONS[d.platform] ?? Monitor}
              title={d.name}
              className={d.revoked_at ? "opacity-60" : undefined}
              status={
                d.revoked_at
                  ? `已吊销 ${dateTimeText(d.revoked_at)}`
                  : d.last_used_at
                    ? `最近使用 ${dateTimeText(d.last_used_at)}`
                    : "从未使用"
              }
              trailing={
                <span className="flex items-center gap-1.5">
                  {d.id === currentId && <Badge tone="ok">本机</Badge>}
                  {d.revoked_at ? (
                    <Badge>已吊销</Badge>
                  ) : (
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={ShieldOff}
                      onClick={() => setRevoking(d)}
                    >
                      吊销
                    </Button>
                  )}
                </span>
              }
            />
          ))
        )}
      </Group>
      <Group title="账号">
        <SignOutRow />
      </Group>
      <ConfirmDialog
        open={revoking !== null}
        onOpenChange={(open) => !open && setRevoking(null)}
        title={revoking?.id === currentId ? "吊销这台设备？" : `吊销「${revoking?.name ?? ""}」？`}
        consequence={
          revoking?.id === currentId
            ? "这台设备会退出登录，需要重新输入访问密码。服务器上的数据不受影响。"
            : "该设备需要重新登录才能继续使用，不能撤销。"
        }
        confirmLabel="吊销"
        confirmIcon={ShieldOff}
        onConfirm={() => (revoking ? revoke(revoking) : undefined)}
      />
    </div>
  );
}

// ---------- 提醒 ----------

export function useGlobalRules() {
  const rules = useRecords<ReminderRule>("reminder_rules");
  const global = (rules.data ?? [])
    .filter((r) => r.subscription_id === null)
    .sort((a, b) => a.event_type.localeCompare(b.event_type) || a.lead_days - b.lead_days);
  return { ...rules, global };
}

/** 提醒时间：只写了日期的提醒在这个时间发出；改了之后服务端重排还没发出的提醒。 */
function ReminderTimeGroup() {
  const settings = useSettings();
  const [saving, setSaving] = useState(false);
  const current = settings.data?.reminder_time;

  async function change(value: string) {
    if (value === current) return;
    setSaving(true);
    try {
      await api.updateSettings({ reminder_time: value });
      await invalidateData();
      notify.success(`提醒时间改为 ${value}，还没发出的提醒已按新时间重排`);
    } catch (error) {
      notifyError(error, "提醒时间没有保存");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Group title="发送时间">
      <ListRow
        icon={Clock}
        title="提醒时间"
        status="只写了日期的提醒在这个时间发出"
        trailing={
          current === undefined ? (
            <Skeleton className="h-8 w-24" />
          ) : (
            <span className="flex items-center gap-1.5">
              {saving && <LoaderCircle aria-hidden className="size-4 animate-spin text-ink-3" />}
              <Select
                size="compact"
                aria-label="提醒时间"
                value={current}
                disabled={saving}
                onValueChange={(v) => void change(v)}
                options={reminderTimeOptions(current)}
                className="num w-24"
              />
            </span>
          )
        }
      />
    </Group>
  );
}

export function RemindersSection() {
  const rules = useGlobalRules();
  const [editing, setEditing] = useState<{ record: ReminderRule | null } | null>(null);
  const [deleting, setDeleting] = useState<ReminderRule | null>(null);
  const [toggling, setToggling] = useState<string | null>(null);

  async function toggle(rule: ReminderRule, enabled: boolean) {
    setToggling(rule.id);
    try {
      await api.update("reminder_rules", rule.id, rule.version, { enabled });
      await invalidateData();
    } catch (error) {
      await invalidateData();
      notifyError(error, enabled ? "没有启用" : "没有停用");
    } finally {
      setToggling(null);
    }
  }

  return (
    <div className="grid gap-5">
      <ReminderTimeGroup />
      <ChannelsGroup />
      <Group
        title="全局提醒规则"
        actions={
          <Button
            size="sm"
            variant="ghost"
            icon={Plus}
            onClick={() => setEditing({ record: null })}
          >
            新建规则
          </Button>
        }
      >
        {rules.isPending ? (
          <RowsSkeleton />
        ) : rules.isError && !rules.data ? (
          <LoadFailed error={rules.error} onRetry={() => void rules.refetch()} />
        ) : rules.global.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-4 py-8 text-center text-[14px] text-ink-2">
            还没有全局提醒规则
            <Button variant="primary" icon={Plus} onClick={() => setEditing({ record: null })}>
              新建规则
            </Button>
          </div>
        ) : (
          rules.global.map((r) => (
            <ListRow
              key={r.id}
              icon={BellRing}
              title={ruleTitle(r)}
              className={r.enabled ? undefined : "opacity-60"}
              trailing={
                <span className="flex items-center gap-0.5">
                  {toggling === r.id && (
                    <LoaderCircle aria-hidden className="mr-1 size-4 animate-spin text-ink-3" />
                  )}
                  <Switch
                    aria-label={`${r.enabled ? "停用" : "启用"}「${ruleTitle(r)}」`}
                    checked={r.enabled}
                    disabled={toggling === r.id}
                    onCheckedChange={(v) => void toggle(r, v)}
                  />
                  <IconButton
                    icon={Pencil}
                    label="编辑规则"
                    onClick={() => setEditing({ record: r })}
                  />
                  <IconButton icon={Trash2} label="删除规则" onClick={() => setDeleting(r)} />
                </span>
              }
            />
          ))
        )}
      </Group>
      <RecordDialog
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
        type="reminder_rules"
        title={editing?.record ? "编辑提醒规则" : "新建全局提醒规则"}
        icon={BellRing}
        fields={reminderRuleFields()}
        record={editing?.record ?? null}
        defaults={{
          event_type: "charge",
          lead_days: DEFAULT_LEAD.charge,
          enabled: true,
        }}
      />
      <DeleteRecordDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        type="reminder_rules"
        record={deleting}
        name={deleting ? ruleTitle(deleting) : ""}
        consequence="按这条规则还没发出的提醒会取消，已经发出的不受影响。"
      />
    </div>
  );
}

// ---------- MCP 令牌 ----------

export function useTokens() {
  return useQuery<TokenInfo[]>({ queryKey: keys.tokens, queryFn: api.tokens });
}

export function TokensSection() {
  const connection = useConnection();
  const settings = useSettings();
  const tokens = useTokens();
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<TokenInfo | null>(null);
  // 服务端配置了对外地址（TESSERA_PUBLIC_URL）时用它，否则用这台设备连接的地址（SV17）
  const endpoint = mcpEndpoint(settings.data?.public_url, connection.data?.serverUrl);
  const list = [...(tokens.data ?? [])].sort(
    (a, b) =>
      Number(Boolean(a.revoked_at)) - Number(Boolean(b.revoked_at)) ||
      b.created_at.localeCompare(a.created_at),
  );

  async function copy(text: string): Promise<boolean> {
    try {
      await copyText(text);
      notify.success("已复制");
      return true;
    } catch (error) {
      notify.error(`复制失败：${callErrorMessage(error)}`);
      return false;
    }
  }

  async function revoke(token: TokenInfo) {
    try {
      await api.revokeToken(token.id);
    } catch (error) {
      notifyError(error, "吊销失败");
      throw error;
    }
    await invalidateData();
    notify.success(`已吊销「${token.name}」`);
  }

  return (
    <div className="grid gap-5">
      <Group title="连接地址">
        <ListRow
          icon={Plug}
          title="MCP 地址"
          status={<span className="select-text">{endpoint || "未设置服务地址"}</span>}
          trailing={
            endpoint ? (
              <IconButton icon={Copy} label="复制 MCP 地址" onClick={() => void copy(endpoint)} />
            ) : undefined
          }
        />
      </Group>
      <Group
        title="访问令牌"
        actions={
          <Button size="sm" variant="ghost" icon={Plus} onClick={() => setCreating(true)}>
            新建令牌
          </Button>
        }
      >
        {tokens.isPending ? (
          <RowsSkeleton rows={2} />
        ) : tokens.isError && !tokens.data ? (
          <LoadFailed error={tokens.error} onRetry={() => void tokens.refetch()} />
        ) : list.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-4 py-8 text-center text-[14px] text-ink-2">
            还没有 MCP 令牌
            <Button variant="primary" icon={Plus} onClick={() => setCreating(true)}>
              新建令牌
            </Button>
          </div>
        ) : (
          list.map((t) => (
            <ListRow
              key={t.id}
              icon={KeyRound}
              title={t.name}
              className={t.revoked_at ? "opacity-60" : undefined}
              status={
                t.revoked_at
                  ? `已吊销 ${dateTimeText(t.revoked_at)}`
                  : t.last_used_at
                    ? `最近使用 ${dateTimeText(t.last_used_at)}`
                    : `从未使用，创建于 ${dateTimeText(t.created_at)}`
              }
              trailing={
                <span className="flex items-center gap-1.5">
                  <Badge tone={t.scope === "write" ? "warn" : "neutral"}>
                    {label("token_scope", t.scope)}
                  </Badge>
                  {t.revoked_at ? (
                    <Badge>已吊销</Badge>
                  ) : (
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={ShieldOff}
                      onClick={() => setRevoking(t)}
                    >
                      吊销
                    </Button>
                  )}
                </span>
              }
            />
          ))
        )}
      </Group>
      <TokenCreateDialog
        open={creating}
        onOpenChange={setCreating}
        onCopy={copy}
        endpoint={endpoint}
      />
      <ConfirmDialog
        open={revoking !== null}
        onOpenChange={(open) => !open && setRevoking(null)}
        title={`吊销「${revoking?.name ?? ""}」？`}
        consequence="吊销后使用这个令牌的 MCP 客户端立即无法访问，不能撤销。"
        confirmLabel="吊销"
        confirmIcon={ShieldOff}
        onConfirm={() => (revoking ? revoke(revoking) : undefined)}
      />
    </div>
  );
}

// ---------- 偏好 ----------

const THEME_ICONS: Record<Theme, typeof Sun> = { system: Monitor, light: Sun, dark: Moon };

export function ThemeControl() {
  const theme = useTheme();
  const setTheme = useSetTheme();
  return (
    <Segmented
      aria-label="外观"
      value={theme.data ?? "system"}
      onValueChange={(value) =>
        setTheme.mutate(value, { onError: (err) => notify.error(callErrorMessage(err)) })
      }
      options={THEMES.map((t) => ({ ...t, icon: THEME_ICONS[t.value] }))}
    />
  );
}

/** 日历、近期页要不要显示权益抵扣、免费的扣费（本机设置，只影响显示，合计本来就不含它们）。 */
export function NoChargeRow() {
  const show = useShowNoCharge();
  return (
    <ListRow
      icon={Ticket}
      title="显示抵扣和免费"
      status="日历和近期里权益抵扣、免费的期数"
      trailing={
        <Switch aria-label="显示抵扣和免费" checked={show} onCheckedChange={setShowNoCharge} />
      }
    />
  );
}

function timeZones(current: string | undefined): { value: string; label: string }[] {
  let zones: string[] = [];
  try {
    zones = Intl.supportedValuesOf("timeZone");
  } catch {
    zones = [];
  }
  if (current && !zones.includes(current)) zones = [current, ...zones];
  return zones.map((z) => ({ value: z, label: z }));
}

type PrefValues = { time_zone: string; display_currency: string; balance_stale_days: string };

function prefValues(s: Settings): PrefValues {
  return {
    time_zone: s.time_zone,
    display_currency: s.display_currency ?? "",
    balance_stale_days: String(s.balance_stale_days),
  };
}

export function PreferencesSection() {
  const settings = useSettings();
  return (
    <div className="grid gap-5">
      <Group title="外观">
        <div className="px-3 py-2">
          <ThemeControl />
        </div>
        <NoChargeRow />
      </Group>
      {settings.data ? (
        <PreferencesForm key={settings.data.time_zone} settings={settings.data} />
      ) : (
        <Group title="时区与币种">
          <RowsSkeleton />
        </Group>
      )}
    </div>
  );
}

function PreferencesForm({ settings }: { settings: Settings }) {
  const initial = useMemo(() => prefValues(settings), [settings]);
  const [values, setValues] = useState<PrefValues>(initial);
  const [errors, setErrors] = useState<Partial<Record<keyof PrefValues, string>>>({});
  const [pending, setPending] = useState(false);
  const zones = useMemo(() => timeZones(settings.time_zone), [settings.time_zone]);
  const dirty = (Object.keys(values) as (keyof PrefValues)[]).some((k) => values[k] !== initial[k]);

  function set(name: keyof PrefValues, value: string) {
    setValues((v) => ({ ...v, [name]: value }));
    setErrors(({ [name]: _fixed, ...rest }) => rest);
  }

  async function save() {
    const patch: Partial<Settings> = {};
    if (values.time_zone !== initial.time_zone) {
      if (!values.time_zone) return setErrors({ time_zone: "必填" });
      patch.time_zone = values.time_zone;
    }
    if (values.display_currency !== initial.display_currency) {
      patch.display_currency = values.display_currency || null;
    }
    if (values.balance_stale_days !== initial.balance_stale_days) {
      const n = Number(values.balance_stale_days);
      if (!/^\d+$/.test(values.balance_stale_days) || n < 1 || n > 3650) {
        setErrors({ balance_stale_days: "填 1 到 3650 之间的整数" });
        document.getElementById("pref-stale")?.focus();
        return;
      }
      patch.balance_stale_days = n;
    }
    setPending(true);
    try {
      await api.updateSettings(patch);
      await invalidateData();
      notify.success("设置已保存");
    } catch (error) {
      if (error instanceof ApiError && error.code === "validation_failed") {
        const { byField, rest } = splitIssues(error.issues, Object.keys(values));
        setErrors(byField);
        if (rest.length) notify.error(rest.join("；"));
      } else {
        notifyError(error, "设置没有保存");
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <Group title="时区与币种">
      <form
        noValidate
        className="grid gap-4 px-3 pt-2 pb-3 desk:grid-cols-2 desk:gap-x-3.5"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label="时区" error={errors.time_zone} hint="日期、本月和今年的范围按这个时区算">
          {(control) => (
            <Combobox
              {...control}
              value={values.time_zone}
              options={zones}
              onValueChange={(v) => set("time_zone", v)}
            />
          )}
        </Field>
        <Field
          label="展示币种"
          error={errors.display_currency}
          hint="合计按这个币种附注换算；不选就只按原币分别列出"
        >
          {(control) => (
            <Combobox
              {...control}
              value={values.display_currency}
              options={currencyOptions(values.display_currency)}
              clearable
              clearLabel="不换算"
              placeholder="不换算"
              onValueChange={(v) => set("display_currency", v)}
            />
          )}
        </Field>
        <Field
          id="pref-stale"
          label="余额过期天数"
          error={errors.balance_stale_days}
          hint="余额观测超过这么多天，标为「待更新」"
        >
          {(control) => (
            <Input
              {...control}
              value={values.balance_stale_days}
              inputMode="numeric"
              invalid={control["aria-invalid"]}
              className="num text-[19px] desk:text-[16px]"
              onChange={(e) => set("balance_stale_days", e.target.value)}
            />
          )}
        </Field>
        <div className="flex items-end justify-end gap-2 desk:col-span-2">
          {dirty && (
            <Button disabled={pending} onClick={() => setValues(initial)}>
              取消更改
            </Button>
          )}
          <Button type="submit" variant="primary" icon={Save} pending={pending} disabled={!dirty}>
            保存
          </Button>
        </div>
      </form>
    </Group>
  );
}

// ---------- 数据：导出与在线备份 ----------

export function DataSection() {
  const backups = useBackups();
  const [busy, setBusy] = useState<"export" | "backup" | null>(null);

  async function doExport() {
    setBusy("export");
    try {
      const result = await exportData();
      if (result.saved) notify.success(`已导出 ${result.name}`);
    } catch (error) {
      notify.error(
        `导出失败：${error instanceof ApiError ? errorMessage(error) : callErrorMessage(error)}`,
      );
    } finally {
      setBusy(null);
    }
  }

  async function doBackup() {
    setBusy("backup");
    try {
      await api.backup();
      notify.success("已在服务器上完成在线备份");
    } catch (error) {
      notifyError(error, "在线备份失败");
    } finally {
      // 成功和失败服务端都记了一条，刷新记录
      void queryClient.invalidateQueries({ queryKey: keys.backups });
      setBusy(null);
    }
  }

  const spinner = <LoaderCircle aria-hidden className="size-4 animate-spin text-ink-3" />;

  return (
    <div className="grid gap-5">
      <Group title="导出与备份">
        <ListRow
          icon={Download}
          title="导出 JSON"
          onClick={busy ? undefined : () => void doExport()}
          trailing={busy === "export" ? spinner : undefined}
        />
        <ListRow
          icon={DatabaseBackup}
          title="在线备份"
          status={
            <span className={backups.data?.items[0]?.ok === false ? "text-red" : undefined}>
              {backupStatusText(backups.data)}
            </span>
          }
          onClick={busy ? undefined : () => void doBackup()}
          trailing={busy === "backup" ? spinner : undefined}
        />
      </Group>
      <Group title="最近的备份">
        {backups.isPending ? (
          <RowsSkeleton />
        ) : backups.isError ? (
          <LoadFailed error={backups.error} onRetry={() => void backups.refetch()} />
        ) : backups.data.items.length === 0 ? (
          <p className="px-3 py-2 text-[14px] text-ink-3">还没有备份过</p>
        ) : (
          backups.data.items.map((r) => (
            <ListRow
              key={r.id}
              icon={r.ok ? DatabaseBackup : CircleAlert}
              title={`${dateTimeText(r.created_at)} · ${r.kind === "auto" ? "定时" : "手动"}`}
              status={
                <span className={r.ok ? (r.removed_at ? "text-ink-3" : undefined) : "text-red"}>
                  {backupRecordText(r)}
                </span>
              }
            />
          ))
        )}
      </Group>
    </div>
  );
}

// ---------- 版本与更新 ----------

/** 版本与更新：Windows 正式版能检查、自动更新；手机和开发版本只显示版本，到 GitHub 下载新版本。 */
export function UpdatesSection() {
  const snap = useUpdates();
  const update = snap.update;
  const phase = update?.phase;
  const busy = phase === "checking" || phase === "downloading" || phase === "restarting";
  const [checking, setChecking] = useState(false);
  const schedule = useQuery({
    queryKey: ["update-schedule"],
    queryFn: () => Updates.schedule(),
    enabled: Boolean(update?.enabled),
  });

  async function check() {
    setChecking(true);
    await checkForUpdates();
    setChecking(false);
  }

  async function saveSchedule(check: UpdateCheck, hours: number) {
    try {
      const next = await Updates.setSchedule(check, hours);
      queryClient.setQueryData(["update-schedule"], next);
    } catch (error) {
      notify.error(callErrorMessage(error));
    }
  }

  function openReleases() {
    Updates.openReleases().catch((error: unknown) => notify.error(callErrorMessage(error)));
  }

  return (
    <div className="grid gap-5">
      <Group title="版本">
        <ListRow
          icon={CircleArrowUp}
          title={`Tessera ${update?.version ?? ""}`}
          status={
            snap.checkError ? (
              <span className="text-red">{snap.checkError}</span>
            ) : phase === "failed" ? (
              <span className="text-red">{updateStatusText(snap)}</span>
            ) : (
              updateStatusText(snap)
            )
          }
          trailing={
            !update?.enabled ? undefined : phase === "available" || phase === "failed" ? (
              <Button size="sm" variant="primary" icon={Download} onClick={installUpdate}>
                {phase === "failed" ? "重试" : "去更新"}
              </Button>
            ) : (
              <Button
                size="sm"
                icon={RefreshCw}
                pending={checking}
                disabled={busy}
                onClick={() => void check()}
              >
                检查更新
              </Button>
            )
          }
        />
        {update && !update.enabled && (
          <ListRow
            icon={ExternalLink}
            title="到 GitHub 下载新版本"
            status={
              isAndroid
                ? "手机版不能自己更新：下载新的 APK 覆盖安装，登录和设置都会保留"
                : "这个版本不能自动更新（开发版本，或程序所在的文件夹不能写入）"
            }
            onClick={openReleases}
          />
        )}
      </Group>
      {update?.enabled && schedule.data && (
        <Group title="自动检查">
          <ListRow
            icon={Clock}
            title="什么时候检查新版本"
            status={
              schedule.data.check === "interval"
                ? `启动时，之后每 ${schedule.data.hours} 小时`
                : schedule.data.check === "launch"
                  ? "每次启动后检查一次"
                  : "只在这里手动检查"
            }
            trailing={
              <span className="flex items-center gap-2">
                <Select
                  size="compact"
                  aria-label="自动检查方式"
                  value={schedule.data.check}
                  onValueChange={(v) => void saveSchedule(v, schedule.data.hours)}
                  options={UPDATE_CHECKS}
                  className="w-32"
                />
                {schedule.data.check === "interval" && (
                  <Select
                    size="compact"
                    aria-label="检查间隔"
                    value={String(schedule.data.hours)}
                    onValueChange={(v) => void saveSchedule("interval", Number(v))}
                    options={UPDATE_INTERVALS.map((h) => ({
                      value: String(h),
                      label: `${h} 小时`,
                    }))}
                    className="num w-24"
                  />
                )}
              </span>
            }
          />
        </Group>
      )}
    </div>
  );
}
