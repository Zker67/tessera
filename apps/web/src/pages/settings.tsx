import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  CheckIcon,
  CopyIcon,
  DatabaseBackupIcon,
  DownloadIcon,
  KeyRoundIcon,
  LogOutIcon,
  PlusIcon,
} from "lucide-react";
import { CopyButton, CopyButtonIcon } from "@animate-ui/react/primitives/buttons/copy";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingBlock,
  PageHeader,
  Pill,
  Section,
} from "@/components/common";
import { DeleteRecordDialog, RecordDialog, useDialogState } from "@/components/record-dialog";
import { AddButton, RowActions } from "@/components/sections";
import { logout } from "@/components/app-shell";
import { api, ApiError } from "@/lib/api";
import { exchangeRateFields } from "@/lib/fields";
import { label } from "@/lib/labels";
import { formatInstant, todayIso } from "@/lib/format";
import { errorMessage, keys, useRecords, useSettings, useWrite } from "@/lib/queries";
import type { ExchangeRate, Settings, TokenInfo } from "@/lib/types";

export function SettingsPage() {
  const navigate = useNavigate();
  return (
    <>
      <PageHeader
        title="设置"
        actions={
          <Button
            variant="outline"
            onClick={async () => {
              await logout();
              await navigate({ to: "/login" });
            }}
          >
            <LogOutIcon />
            退出登录
          </Button>
        }
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <General />
        <DataSection />
        <Rates />
        <Tokens />
        <McpHelp />
      </div>
    </>
  );
}

function General() {
  const settings = useSettings();
  return (
    <Section title="常规" description="时区用于换算没有时区的日期；展示币种用于费用摘要的折算">
      {settings.isPending ? (
        <LoadingBlock rows={3} />
      ) : settings.isError ? (
        <ErrorState error={settings.error} onRetry={() => settings.refetch()} />
      ) : (
        <GeneralForm key={JSON.stringify(settings.data)} settings={settings.data} />
      )}
    </Section>
  );
}

function GeneralForm({ settings }: { settings: Settings }) {
  const [timeZone, setTimeZone] = useState(settings.time_zone);
  const [currency, setCurrency] = useState(settings.display_currency ?? "");
  const [staleDays, setStaleDays] = useState(String(settings.balance_stale_days));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const zones = useMemo(() => {
    try {
      return Intl.supportedValuesOf("timeZone");
    } catch {
      return [];
    }
  }, []);
  const save = useWrite(
    (patch: Parameters<typeof api.updateSettings>[0]) => api.updateSettings(patch),
    {
      success: "设置已保存",
      onError: (e) => {
        if (e instanceof ApiError && e.issues.length > 0) {
          setErrors(Object.fromEntries(e.issues.map((i) => [i.field, i.message])));
          return true;
        }
      },
    },
  );

  function submit(event: FormEvent) {
    event.preventDefault();
    const next: Record<string, string> = {};
    const days = Number(staleDays);
    if (!/^\d+$/.test(staleDays.trim()) || days < 1 || days > 3650)
      next.balance_stale_days = "应为 1–3650 的整数";
    const cur = currency.trim().toUpperCase();
    if (cur && !/^[A-Z]{3}$/.test(cur))
      next.display_currency = "应为三位币种代码，例如 CNY；留空表示不折算";
    if (!timeZone.trim()) next.time_zone = "必填";
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    save.mutate({
      time_zone: timeZone.trim(),
      display_currency: cur || null,
      balance_stale_days: days,
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <SettingField
        id="time_zone"
        label="时区"
        error={errors.time_zone}
        hint="IANA 名称，例如 Asia/Shanghai"
      >
        <Input
          id="time_zone"
          list="tz-list"
          value={timeZone}
          onChange={(e) => setTimeZone(e.target.value)}
          aria-invalid={!!errors.time_zone}
          autoComplete="off"
        />
        <datalist id="tz-list">
          {zones.map((z) => (
            <option key={z} value={z} />
          ))}
        </datalist>
      </SettingField>
      <SettingField
        id="display_currency"
        label="展示币种"
        error={errors.display_currency}
        hint="留空则只按原币分别汇总"
      >
        <Input
          id="display_currency"
          value={currency}
          onChange={(e) => setCurrency(e.target.value)}
          placeholder="CNY"
          aria-invalid={!!errors.display_currency}
          autoComplete="off"
        />
      </SettingField>
      <SettingField
        id="stale_days"
        label="余额过期天数"
        error={errors.balance_stale_days}
        hint="超过这么多天没更新的余额会提示核对"
      >
        <Input
          id="stale_days"
          inputMode="numeric"
          value={staleDays}
          onChange={(e) => setStaleDays(e.target.value)}
          aria-invalid={!!errors.balance_stale_days}
        />
      </SettingField>
      <div className="flex justify-end">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? "保存中…" : "保存"}
        </Button>
      </div>
    </form>
  );
}

function SettingField({
  id,
  label: text,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{text}</Label>
      {children}
      {error ? (
        <p className="text-xs text-destructive">{error}</p>
      ) : (
        hint && <p className="text-xs text-muted-foreground">{hint}</p>
      )}
    </div>
  );
}

function DataSection() {
  const settings = useSettings();
  const [backup, setBackup] = useState<{ file: string; note: string } | null>(null);
  const run = useWrite(() => api.backup(), { success: "备份完成", onSuccess: setBackup });
  return (
    <Section title="数据与通知" description="导出和备份都包含全部业务数据">
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-2">
          <a href="/api/export" download className={buttonVariants({ variant: "outline" })}>
            <DownloadIcon />
            导出 JSON
          </a>
          <Button variant="outline" disabled={run.isPending} onClick={() => run.mutate(undefined)}>
            <DatabaseBackupIcon />
            {run.isPending ? "备份中…" : "在服务器上备份数据库"}
          </Button>
        </div>
        {backup && (
          <div className="rounded-lg bg-muted/60 p-3 text-sm">
            <p className="font-mono text-xs break-all">{backup.file}</p>
            <p className="mt-1 text-xs text-muted-foreground">{backup.note}</p>
          </div>
        )}
        <div className="flex items-center justify-between gap-3 border-t pt-4">
          <div>
            <p className="text-sm font-medium">ntfy 推送</p>
            <p className="text-xs text-muted-foreground">
              在服务器环境变量 NTFY_URL 中配置；界面里不能修改
            </p>
          </div>
          {settings.data ? (
            <Pill tone={settings.data.ntfy_configured ? "ok" : "off"}>
              {settings.data.ntfy_configured ? "已配置" : "未配置"}
            </Pill>
          ) : (
            <Pill tone="off">未知</Pill>
          )}
        </div>
      </div>
    </Section>
  );
}

function Rates() {
  const rates = useRecords<ExchangeRate>("exchange_rates");
  const dialog = useDialogState<ExchangeRate>();
  const [toDelete, setToDelete] = useState<ExchangeRate | null>(null);
  const sorted = [...(rates.data ?? [])].sort((a, b) => b.as_of.localeCompare(a.as_of));
  return (
    <Section
      title="汇率"
      description="费用折算使用每对币种最新日期的汇率；没有汇率时不折算"
      action={<AddButton onClick={dialog.openCreate}>添加汇率</AddButton>}
    >
      {rates.isPending ? (
        <LoadingBlock rows={2} />
      ) : rates.isError ? (
        <ErrorState error={rates.error} onRetry={() => rates.refetch()} />
      ) : sorted.length === 0 ? (
        <EmptyState title="还没有汇率" description="不同币种的费用会分别列出，不会自动相加" />
      ) : (
        <ul className="divide-y">
          {sorted.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3 py-2.5">
              <div>
                <p className="text-sm font-medium tabular">
                  1 {r.base_currency} = {r.rate} {r.quote_currency}
                </p>
                <p className="text-xs text-muted-foreground">
                  {r.as_of} · {r.source}
                </p>
              </div>
              <RowActions
                name={`${r.base_currency}/${r.quote_currency}`}
                onEdit={() => dialog.openEdit(r)}
                onDelete={() => setToDelete(r)}
              />
            </li>
          ))}
        </ul>
      )}
      <RecordDialog
        open={dialog.open}
        onOpenChange={dialog.setOpen}
        type="exchange_rates"
        title={dialog.record ? "编辑汇率" : "添加汇率"}
        fields={exchangeRateFields}
        record={dialog.record}
        defaults={{ as_of: todayIso() }}
      />
      <DeleteRecordDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        type="exchange_rates"
        record={toDelete}
        name={toDelete ? `${toDelete.base_currency}/${toDelete.quote_currency}` : ""}
      />
    </Section>
  );
}

const SCOPES = [
  { value: "read", label: "只读：只能查询" },
  { value: "write", label: "读写：可以新增和修改" },
];

function Tokens() {
  const tokens = useQuery({ queryKey: keys.tokens, queryFn: api.tokens });
  const [createOpen, setCreateOpen] = useState(false);
  const [revoking, setRevoking] = useState<TokenInfo | null>(null);
  const revoke = useWrite((id: string) => api.revokeToken(id), {
    success: "令牌已吊销",
    onSuccess: () => setRevoking(null),
  });
  return (
    <Section
      title="MCP 访问令牌"
      description="外部 Agent 通过令牌访问 /mcp；明文只在创建时显示一次"
      action={
        <Button size="sm" variant="outline" onClick={() => setCreateOpen(true)}>
          <PlusIcon />
          创建令牌
        </Button>
      }
    >
      {tokens.isPending ? (
        <LoadingBlock rows={2} />
      ) : tokens.isError ? (
        <ErrorState error={tokens.error} onRetry={() => tokens.refetch()} />
      ) : tokens.data.length === 0 ? (
        <EmptyState title="还没有令牌" />
      ) : (
        <ul className="divide-y">
          {tokens.data.map((t) => (
            <li key={t.id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-sm font-medium">
                  <KeyRoundIcon className="size-3.5 text-muted-foreground" aria-hidden />
                  {t.name}
                  <Pill tone={t.scope === "write" ? "warn" : "neutral"}>
                    {label("token_scope", t.scope)}
                  </Pill>
                  {t.revoked_at && <Pill tone="off">已吊销</Pill>}
                </p>
                <p className="text-xs text-muted-foreground">
                  创建于 {formatInstant(t.created_at)} ·{" "}
                  {t.last_used_at ? `最近使用 ${formatInstant(t.last_used_at)}` : "从未使用"}
                </p>
              </div>
              {!t.revoked_at && (
                <Button size="sm" variant="ghost" onClick={() => setRevoking(t)}>
                  吊销
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <CreateTokenDialog open={createOpen} onOpenChange={setCreateOpen} />
      <ConfirmDialog
        open={revoking !== null}
        onOpenChange={(o) => !o && setRevoking(null)}
        title={`吊销令牌“${revoking?.name ?? ""}”？`}
        description="吊销后立即失效，使用它的 Agent 将无法再访问。此操作不可撤销。"
        confirmLabel="吊销"
        destructive
        pending={revoke.isPending}
        onConfirm={() => revoking && revoke.mutate(revoking.id)}
      />
    </Section>
  );
}

function CreateTokenDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const [name, setName] = useState("");
  const [scope, setScope] = useState<"read" | "write">("read");
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<(TokenInfo & { token: string }) | null>(null);
  const create = useWrite(() => api.createToken(name.trim(), scope), {
    onSuccess: setCreated,
    onError: (e) => {
      setError(errorMessage(e));
      return true;
    },
  });

  function close(next: boolean) {
    if (!next) {
      setName("");
      setScope("read");
      setError(null);
      setCreated(null);
    }
    onOpenChange(next);
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{created ? "令牌已创建" : "创建 MCP 令牌"}</DialogTitle>
          <DialogDescription>
            {created
              ? "这是唯一一次显示明文。请现在复制并保存到 Agent 的配置里，关闭后无法再查看。"
              : "按用途命名，例如“Claude Code 笔记本”。"}
          </DialogDescription>
        </DialogHeader>
        {created ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <Input
                readOnly
                value={created.token}
                aria-label="令牌明文"
                className="font-mono text-xs"
                onFocus={(e) => e.target.select()}
              />
              <CopyButton
                content={created.token}
                onCopiedChange={(copied) => copied && toast.success("已复制到剪贴板")}
                className={buttonVariants({ variant: "outline", size: "icon" })}
                aria-label="复制令牌"
              >
                <CopyButtonIcon
                  icon={<CopyIcon className="size-4" />}
                  copiedIcon={<CheckIcon className="size-4" />}
                />
              </CopyButton>
            </div>
            <p className="text-xs text-muted-foreground">
              权限：{label("token_scope", created.scope)}。如果复制按钮不起作用（非 HTTPS
              页面），点击输入框后手动复制。
            </p>
            <DialogFooter>
              <Button onClick={() => close(false)}>我已保存</Button>
            </DialogFooter>
          </div>
        ) : (
          <form
            className="flex flex-col gap-4"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim()) {
                setError("请填写名称");
                return;
              }
              setError(null);
              create.mutate(undefined);
            }}
          >
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="token-name">名称</Label>
              <Input
                id="token-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={80}
                autoComplete="off"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="token-scope">权限</Label>
              <Select
                items={SCOPES}
                value={scope}
                onValueChange={(v) => setScope(v === "write" ? "write" : "read")}
              >
                <SelectTrigger id="token-scope" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SCOPES.map((s) => (
                    <SelectItem key={s.value} value={s.value}>
                      {s.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => close(false)}>
                取消
              </Button>
              <Button type="submit" disabled={create.isPending}>
                {create.isPending ? "创建中…" : "创建"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function CodeBlock({ code, label: text }: { code: string; label: string }) {
  return (
    <div className="relative">
      <pre className="overflow-x-auto rounded-lg bg-foreground/[0.04] p-3 pr-12 font-mono text-xs leading-relaxed">
        {code}
      </pre>
      <CopyButton
        content={code}
        onCopiedChange={(copied) => copied && toast.success("已复制")}
        className={`${buttonVariants({ variant: "ghost", size: "icon-sm" })} absolute top-2 right-2`}
        aria-label={`复制${text}`}
      >
        <CopyButtonIcon
          icon={<CopyIcon className="size-3.5" />}
          copiedIcon={<CheckIcon className="size-3.5" />}
        />
      </CopyButton>
    </div>
  );
}

function McpHelp() {
  const endpoint = `${window.location.origin}/mcp`;
  return (
    <Section
      title="MCP 连接说明"
      description="Streamable HTTP，请求头带 Authorization: Bearer <令牌>"
      className="lg:col-span-2"
    >
      <div className="flex flex-col gap-4 text-sm">
        <div className="flex flex-col gap-1.5">
          <p className="text-xs font-medium text-muted-foreground">端点</p>
          <CodeBlock label="端点" code={endpoint} />
        </div>
        <div className="flex flex-col gap-1.5">
          <p className="text-xs font-medium text-muted-foreground">Claude Code</p>
          <CodeBlock
            label="Claude Code 命令"
            code={`claude mcp add --transport http tessera ${endpoint} \\\n  --header "Authorization: Bearer tsr_xxx"`}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <p className="text-xs font-medium text-muted-foreground">Codex（~/.codex/config.toml）</p>
          <CodeBlock
            label="Codex 配置"
            code={`[mcp_servers.tessera]\nurl = "${endpoint}"\nbearer_token_env_var = "TESSERA_MCP_TOKEN"`}
          />
          <p className="text-xs text-muted-foreground">
            再在启动 Codex 的环境里设置 TESSERA_MCP_TOKEN=tsr_xxx。
          </p>
        </div>
        <p className="text-xs text-muted-foreground">
          把 tsr_xxx 换成上面创建的令牌。claude.ai 网页端需要 OAuth，暂不支持。
        </p>
      </div>
    </Section>
  );
}
