import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  Activity,
  Archive,
  ArchiveRestore,
  CircleCheck,
  CircleX,
  ExternalLink,
  Gauge,
  HandCoins,
  Layers,
  MoreHorizontal,
  Repeat,
  RepeatOff,
  Receipt,
  ShieldAlert,
  ShieldCheck,
  ShieldQuestion,
  Trash2,
  Waypoints,
  type LucideIcon,
} from "lucide-react";
import { ConfirmPaymentDialog } from "@/components/charge/charge-dialogs";
import { DeleteRecordDialog } from "@/components/form/record-dialog";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Menu, type MenuEntry } from "@/components/ui/menu";
import { Modal } from "@/components/ui/modal";
import { Tip } from "@/components/ui/tooltip";
import { pendingChargeJobs, turnOffRenewal } from "@/lib/charge";
import { localDate } from "@/lib/format";
import { label } from "@/lib/labels";
import { useOverlay } from "@/lib/overlay";
import { archiveRecord, restoreRecord } from "@/lib/records";
import { renews } from "@/lib/renewal";
import { notifyError } from "@/lib/queries";
import { openExternal } from "@/lib/system";
import type { Link, RenewalMode, SubscriptionDetail, SubscriptionView } from "@/lib/types";
import { BalanceDialog } from "./detail-balances";

// 详情头部：徽标（可用性、使用状态、续费方式、所属 Pass、已归档）、常用操作一排、「更多」菜单。
// 常用操作（.ui/components.md）：功能入口、管理 / 账单、取消入口、关闭续费，另加「已付款」（Subnook SD7）。
// 没有对应入口时置灰，tooltip 写「未记录」。关闭续费只改本系统记录，提示里可以撤销。

const AVAILABILITY: Record<string, { tone: BadgeTone; icon: LucideIcon }> = {
  available: { tone: "ok", icon: ShieldCheck },
  unavailable: { tone: "bad", icon: ShieldAlert },
  needs_review: { tone: "warn", icon: ShieldAlert },
  pending: { tone: "neutral", icon: ShieldQuestion },
  unknown: { tone: "neutral", icon: ShieldQuestion },
};

/** 续费方式徽标：自动续费是循环，手动续费是自己付钱，不再续费划掉循环；不知道时提示核对。 */
const RENEW_BADGE: Record<RenewalMode, { tone: BadgeTone; icon: LucideIcon }> = {
  auto: { tone: "neutral", icon: Repeat },
  manual: { tone: "neutral", icon: HandCoins },
  none: { tone: "neutral", icon: RepeatOff },
  not_applicable: { tone: "neutral", icon: RepeatOff },
  unknown: { tone: "warn", icon: Repeat },
};

export function DetailBadges({ sub }: { sub: SubscriptionView }) {
  const avail = AVAILABILITY[sub.availability] ?? AVAILABILITY.unknown!;
  return (
    <>
      <Tip content={sub.availability_basis || label("availability", sub.availability)}>
        <span
          tabIndex={0}
          className="rounded-full focus-visible:outline-2 focus-visible:outline-ink"
        >
          <Badge tone={avail.tone} icon={avail.icon}>
            {label("availability", sub.availability)}
          </Badge>
        </span>
      </Tip>
      <Badge icon={Activity}>{label("usage_status", sub.usage_status)}</Badge>
      <Badge
        icon={(RENEW_BADGE[sub.renewal_mode] ?? RENEW_BADGE.unknown).icon}
        tone={(RENEW_BADGE[sub.renewal_mode] ?? RENEW_BADGE.unknown).tone}
      >
        {label("renewal_mode", sub.renewal_mode)}
      </Badge>
      {sub.parent && (
        <Badge icon={Layers}>
          <span className="max-w-48 truncate">{sub.parent.title}</span>
        </Badge>
      )}
      {sub.archived_at && <Badge icon={Archive}>已归档</Badge>}
    </>
  );
}

/** 某类入口：订阅级入口已经覆盖了服务级同类入口（服务端合并好的）。功能入口没有时退回原订阅地址。 */
function linkOf(links: Link[], kinds: string[]): Link | null {
  for (const kind of kinds) {
    const found = links.find((l) => l.kind === kind);
    if (found) return found;
  }
  return null;
}

export function DetailActions({ detail }: { detail: SubscriptionDetail }) {
  const sub = detail.subscription;
  const [info, setInfo] = useState<Link | null>(null);
  const [paying, setPaying] = useState(false);
  const [renewalPending, setRenewalPending] = useState(false);
  const jobs = pendingChargeJobs(detail.reminder_jobs, localDate(sub.next_charge_at));

  function open(link: Link | null) {
    if (!link) return;
    if (link.url) {
      openExternal(link.url).catch((error: unknown) => notifyError(error, "打不开链接"));
    } else {
      setInfo(link);
    }
  }

  const feature = linkOf(detail.links, ["feature", "legacy"]);
  const manage = linkOf(detail.links, ["manage"]);
  const cancel = linkOf(detail.links, ["cancel"]);

  return (
    <>
      <div className="grid grid-cols-5 gap-2 desk:flex desk:flex-wrap">
        <Action icon={ExternalLink} label="功能入口" link={feature} onClick={() => open(feature)} />
        <Action icon={Receipt} label="管理账单" link={manage} onClick={() => open(manage)} />
        <Action icon={CircleX} label="取消入口" link={cancel} onClick={() => open(cancel)} />
        <Action
          icon={RepeatOff}
          label="关闭续费"
          tone="danger"
          disabledTip={
            renews(sub.renewal_mode)
              ? undefined
              : `${label("renewal_mode", sub.renewal_mode)}，不需要关闭`
          }
          pending={renewalPending}
          onClick={() => {
            setRenewalPending(true);
            turnOffRenewal(sub)
              .catch(() => undefined)
              .finally(() => setRenewalPending(false));
          }}
        />
        <Action icon={CircleCheck} label="已付款" tone="primary" onClick={() => setPaying(true)} />
      </div>
      <ConfirmPaymentDialog
        open={paying}
        onOpenChange={setPaying}
        subscriptionId={sub.id}
        jobIds={jobs.map((j) => j.id)}
      />
      <Modal
        open={info !== null}
        onOpenChange={(next) => !next && setInfo(null)}
        title={info?.label ?? ""}
        icon={Waypoints}
        size="sm"
        footer={<Button onClick={() => setInfo(null)}>关闭</Button>}
      >
        <p className="text-[15px] leading-relaxed whitespace-pre-wrap select-text [overflow-wrap:anywhere] desk:text-[14px]">
          {info?.instructions ?? "没有记录链接和操作说明"}
        </p>
      </Modal>
    </>
  );
}

function Action({
  icon: Icon,
  label: text,
  link,
  onClick,
  tone,
  disabledTip,
  pending,
}: {
  icon: LucideIcon;
  label: string;
  /** 入口类操作：没有记录时置灰 */
  link?: Link | null;
  onClick: () => void;
  tone?: "danger" | "primary";
  disabledTip?: string;
  pending?: boolean;
}) {
  const missing = link === null;
  const disabled = missing || Boolean(disabledTip) || pending;
  const tip = missing
    ? "未记录"
    : (disabledTip ?? (link ? (link.url ?? link.instructions ?? text) : null));
  const button = (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-busy={pending || undefined}
      className={
        "flex min-h-[70px] w-full flex-col items-center justify-center gap-1.5 rounded-[14px] bg-card px-1 text-[12.5px] transition-[background-color,scale,opacity] duration-120 ease-ui " +
        "hover:bg-sel active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-ink " +
        "desk:min-h-11 desk:w-auto desk:flex-row desk:gap-2 desk:border desk:border-line desk:px-3.5 desk:text-[13.5px] " +
        (tone === "danger"
          ? "text-red "
          : tone === "primary"
            ? "font-semibold text-ink "
            : "text-ink ")
      }
    >
      <Icon aria-hidden className="size-[22px] desk:size-4" />
      <span className="whitespace-nowrap">{text}</span>
    </button>
  );
  if (!tip) return button;
  // 置灰的按钮收不到指针事件，tooltip 挂在外层
  return (
    <Tip content={tip} side="top">
      <span
        tabIndex={disabled ? 0 : -1}
        className="block rounded-[14px] focus-visible:outline-2 focus-visible:outline-ink desk:inline-block"
      >
        {button}
      </span>
    </Tip>
  );
}

export function DetailMenu({ detail }: { detail: SubscriptionDetail }) {
  const sub = detail.subscription;
  const navigate = useNavigate();
  const creating = useOverlay("new");
  const [balance, setBalance] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const archive = () =>
    archiveRecord("subscriptions", sub, sub.title).catch((error: unknown) =>
      notifyError(error, "归档失败"),
    );

  const items: MenuEntry[] = [
    {
      label: "记录余额",
      icon: Gauge,
      disabled: detail.entitlements.length === 0,
      onSelect: () => setBalance(true),
    },
    { label: "新建子订阅", icon: Layers, onSelect: () => creating.show(`parent:${sub.id}`) },
    sub.archived_at
      ? {
          label: "恢复",
          icon: ArchiveRestore,
          onSelect: () =>
            void restoreRecord("subscriptions", sub, sub.title).catch((error: unknown) =>
              notifyError(error, "恢复失败"),
            ),
        }
      : { label: "归档", icon: Archive, onSelect: () => void archive() },
    "separator",
    { label: "删除", icon: Trash2, tone: "danger", onSelect: () => setDeleting(true) },
  ];

  return (
    <>
      <Menu trigger={<IconButton icon={MoreHorizontal} label="更多操作" />} items={items} />
      <BalanceDialog open={balance} onOpenChange={setBalance} detail={detail} />
      <DeleteRecordDialog
        open={deleting}
        onOpenChange={setDeleting}
        type="subscriptions"
        record={sub}
        name={sub.title}
        consequence="它的权益、余额、付款记录、专属入口和提醒规则会一起删除，不能撤销。"
        onArchive={sub.archived_at ? undefined : archive}
        onDeleted={() => void navigate({ to: "/subscriptions", replace: true })}
      />
    </>
  );
}
