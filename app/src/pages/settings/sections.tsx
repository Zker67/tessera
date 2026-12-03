import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  Bell,
  BellRing,
  Copy,
  DatabaseBackup,
  Download,
  KeyRound,
  LoaderCircle,
  LogOut,
  Monitor,
  Moon,
  Pencil,
  Plug,
  Plus,
  RotateCw,
  Save,
  Server,
  ShieldOff,
  Smartphone,
  Sun,
  Trash2,
} from "lucide-react";
import type { Theme } from "@/mygo";
import { DeleteRecordDialog, RecordDialog } from "@/components/form/record-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { IconButton } from "@/components/ui/icon-button";
import { InfoTip } from "@/components/ui/info-tip";
import { Input } from "@/components/ui/input";
import { ListRow } from "@/components/ui/list-row";
import { Segmented } from "@/components/ui/segmented";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { api, ApiError, useReachable } from "@/lib/api";
import { callErrorMessage, useConnection, useSignOut } from "@/lib/connection";
import { currencyOptions } from "@/lib/currencies";
import { reminderRuleFields } from "@/lib/fields";
import { splitIssues } from "@/lib/form";
import { label } from "@/lib/labels";
import {
  errorMessage,
  invalidateData,
  keys,
  notifyError,
  useRecords,
  useSettings,
} from "@/lib/queries";
import { copyText, exportData } from "@/lib/system";
import { THEMES, useSetTheme, useTheme } from "@/lib/theme";
import { notify } from "@/lib/toast";
import type { AppDevice, ReminderRule, Settings, TokenInfo } from "@/lib/types";
import {
  backupStatusText,
  dateTimeText,
  DEFAULT_LEAD,
  ruleTitle,
  useBackupStatus,
  writeBackupStatus,
} from "./settings-data";
import { TokenCreateDialog } from "./token-dialog";

// 设置的各个分组。每一行：图标块 + 标题 + 第二行只写状态 + 右侧操作（components/ui/list-row.tsx）。
// 桌面按页签分开，手机「我的」点进去是同样的内容。

/** 一组设置行：卡片底，组标题在上方。 */
export function Group({
  title,
  actions,
  children,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="grid gap-1.5">
      <div className="flex min-h-8 items-center gap-2 px-1">
        <h2 className="text-[13px] font-medium text-ink-3">{title}</h2>
        <span className="flex-1" />
        {actions}
      </div>
      <div className="grid rounded-[16px] bg-card p-1">{children}</div>
    </section>
  );
}

function RowsSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div aria-busy className="grid">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex min-h-[60px] items-center gap-3 px-3 desk:min-h-[52px]">
          <Skeleton className="size-9 rounded-[10px]" />
          <div className="grid flex-1 gap-1.5">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-3 w-24" />
          </div>
        </div>
      ))}
    </div>
  );
}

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
    .sort(
      (a, b) =>
        a.event_type.localeCompare(b.event_type) ||
        a.lead_days - b.lead_days ||
        a.channel.localeCompare(b.channel),
    );
  return { ...rules, global };
}

/** 列表没加载到：说明原因并给重试，不显示成「还没有……」。 */
function LoadFailed({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-8 text-center text-[14px] text-ink-2">
      {errorMessage(error)}
      <Button icon={RotateCw} onClick={onRetry}>
        重试
      </Button>
    </div>
  );
}

/** tip=false：放在整行可点的 ListRow 里时不带说明按钮（按钮不能嵌套）。 */
export function NtfyStatus({
  settings,
  tip = true,
}: {
  settings: Settings | undefined;
  tip?: boolean;
}) {
  if (!settings) return <Skeleton className="h-6 w-16" />;
  return (
    <span className="flex items-center gap-1">
      {settings.ntfy_configured ? (
        <Badge tone="ok">已配置</Badge>
      ) : (
        <Badge tone="warn">未配置</Badge>
      )}
      {tip && (
        <InfoTip content="在服务器环境变量 NTFY_URL 中配置；界面里不能修改" label="ntfy 的说明" />
      )}
    </span>
  );
}

export function RemindersSection() {
  const settings = useSettings();
  const rules = useGlobalRules();
  const [editing, setEditing] = useState<{ record: ReminderRule | null } | null>(null);
  const [deleting, setDeleting] = useState<ReminderRule | null>(null);
  const [toggling, setToggling] = useState<string | null>(null);
  const ntfy = settings.data?.ntfy_configured;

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
      <Group title="通知渠道">
        <ListRow
          icon={Bell}
          title="ntfy 通知"
          status={ntfy === undefined ? undefined : ntfy ? "已配置" : "未配置"}
          trailing={<NtfyStatus settings={settings.data} />}
        />
      </Group>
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
              status={
                <span className="inline-flex items-center gap-1.5">
                  {label("reminder_channel", r.channel)}
                  {r.channel === "ntfy" && ntfy === false && (
                    <span className="text-red">ntfy 未配置，会发送失败</span>
                  )}
                </span>
              }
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
          channel: "in_app",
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
  const tokens = useTokens();
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<TokenInfo | null>(null);
  const endpoint = connection.data?.serverUrl ? `${connection.data.serverUrl}/mcp` : "";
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
      <TokenCreateDialog open={creating} onOpenChange={setCreating} onCopy={copy} />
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
    const patch: Partial<Omit<Settings, "ntfy_configured">> = {};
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
  const backup = useBackupStatus();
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
    const at = new Date().toISOString();
    try {
      await api.backup();
      writeBackupStatus({ at, ok: true });
      notify.success("已在服务器上完成在线备份");
    } catch (error) {
      writeBackupStatus({ at, ok: false, error: errorMessage(error) });
      notifyError(error, "在线备份失败");
    } finally {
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
            <span className={backup && !backup.ok ? "text-red" : undefined}>
              {backupStatusText(backup)}
            </span>
          }
          onClick={busy ? undefined : () => void doBackup()}
          trailing={busy === "backup" ? spinner : undefined}
        />
      </Group>
    </div>
  );
}
