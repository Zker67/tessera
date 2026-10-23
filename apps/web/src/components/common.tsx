import type { ReactNode } from "react";
import { cn } from "cn";
import { AlertCircleIcon, ArrowLeftIcon, InboxIcon, RotateCwIcon } from "lucide-react";
import { Fade } from "@animate-ui/react/primitives/effects/fade";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { label } from "@/lib/labels";
import { datePrecisionNote, formatFlexDate, formatMoney } from "@/lib/format";
import { errorMessage } from "@/lib/queries";
import { ApiError } from "@/lib/api";

export type Tone = "ok" | "warn" | "info" | "off" | "danger" | "neutral";

const TONE_CLASS: Record<Tone, string> = {
  ok: "bg-status-ok-bg text-status-ok",
  warn: "bg-status-warn-bg text-status-warn",
  info: "bg-status-info-bg text-status-info",
  off: "bg-status-off-bg text-status-off",
  danger: "bg-destructive/10 text-destructive",
  neutral: "bg-secondary text-secondary-foreground",
};

// 状态徽标：颜色只做辅助，文字始终说明状态
export function Pill({
  tone = "neutral",
  children,
  className,
}: {
  tone?: Tone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center gap-1 rounded-full px-2 text-xs font-medium whitespace-nowrap",
        TONE_CLASS[tone],
        className,
      )}
    >
      <span aria-hidden className="size-1.5 rounded-[2px] bg-current opacity-80" />
      {children}
    </span>
  );
}

const AVAILABILITY_TONE: Record<string, Tone> = {
  available: "ok",
  unavailable: "danger",
  pending: "info",
  needs_review: "warn",
  unknown: "off",
};

export function AvailabilityBadge({ value }: { value: string }) {
  return <Pill tone={AVAILABILITY_TONE[value] ?? "off"}>{label("availability", value)}</Pill>;
}

const ENUM_TONE: Record<string, Record<string, Tone>> = {
  usage_status: {
    active: "ok",
    trial: "info",
    pending_claim: "info",
    pending_activation: "info",
    paused: "warn",
    expired: "off",
    revoked: "danger",
    unknown: "off",
  },
  auto_renew: { on: "warn", off: "neutral", not_applicable: "neutral", unknown: "off" },
  job_status: { pending: "info", sent: "ok", failed: "danger", cancelled: "off" },
  payment_confirmation: { pending: "warn" },
  sync_status: { failed: "danger", success: "ok" },
};

export function EnumBadge({ group, value }: { group: string; value: string | null | undefined }) {
  const tone = (value && ENUM_TONE[group]?.[value]) || (value === "unknown" ? "off" : "neutral");
  return <Pill tone={tone}>{label(group, value)}</Pill>;
}

export function DateText({
  value,
  empty = "未记录",
}: {
  value: string | null | undefined;
  empty?: string;
}) {
  if (!value) return <span className="text-muted-foreground">{empty}</span>;
  const note = datePrecisionNote(value);
  return (
    <span className="tabular">
      {formatFlexDate(value)}
      {note && <span className="ml-1 text-xs text-muted-foreground">（{note}）</span>}
    </span>
  );
}

export function MoneyText({
  amount,
  currency,
  className,
}: {
  amount: string | null | undefined;
  currency: string | null | undefined;
  className?: string;
}) {
  if (amount === null || amount === undefined) {
    return <span className={cn("text-muted-foreground", className)}>未知</span>;
  }
  return <span className={cn("tabular", className)}>{formatMoney(amount, currency)}</span>;
}

export function PageHeader({
  title,
  description,
  actions,
  back,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  back?: ReactNode;
}) {
  return (
    <header className="mb-6 flex flex-col gap-3">
      {back}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-balance">{title}</h1>
          {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}

export const backLinkClass =
  "inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground";

export function BackIcon() {
  return <ArrowLeftIcon className="size-4" aria-hidden />;
}

export function Section({
  title,
  description,
  action,
  children,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Fade inView inViewOnce>
      <Card className={className}>
        <CardHeader>
          <CardTitle>{title}</CardTitle>
          {description && <CardDescription>{description}</CardDescription>}
          {action && <CardAction>{action}</CardAction>}
        </CardHeader>
        <CardContent>{children}</CardContent>
      </Card>
    </Fade>
  );
}

export function Field({
  label: text,
  children,
  className,
}: {
  label: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-0.5", className)}>
      <dt className="text-xs text-muted-foreground">{text}</dt>
      <dd className="text-sm break-words">{children}</dd>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed px-4 py-8 text-center">
      <InboxIcon className="size-5 text-muted-foreground" aria-hidden />
      <p className="text-sm font-medium">{title}</p>
      {description && <p className="max-w-sm text-sm text-muted-foreground">{description}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const notFound = error instanceof ApiError && error.status === 404;
  return (
    <div
      role="alert"
      className="flex flex-col items-center gap-2 rounded-lg border border-destructive/30 px-4 py-8 text-center"
    >
      <AlertCircleIcon className="size-5 text-destructive" aria-hidden />
      <p className="text-sm font-medium">{notFound ? "找不到这条记录" : "加载失败"}</p>
      <p className="max-w-md text-sm text-muted-foreground">{errorMessage(error)}</p>
      {onRetry && !notFound && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          <RotateCwIcon />
          重试
        </Button>
      )}
    </div>
  );
}

export function LoadingBlock({ rows = 3 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-2" aria-busy="true" aria-label="加载中">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "确认",
  destructive,
  pending,
  onConfirm,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  destructive?: boolean;
  pending?: boolean;
  onConfirm: () => void;
  children?: ReactNode;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {description && <AlertDialogDescription>{description}</AlertDialogDescription>}
        </AlertDialogHeader>
        {children}
        <AlertDialogFooter>
          <AlertDialogCancel>取消</AlertDialogCancel>
          <Button
            variant={destructive ? "destructive" : "default"}
            disabled={pending}
            onClick={onConfirm}
          >
            {pending ? "处理中…" : confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      className="break-all text-primary underline underline-offset-4"
    >
      {children}
    </a>
  );
}

export { buttonVariants };
