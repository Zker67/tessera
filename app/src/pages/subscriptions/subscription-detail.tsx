import { useMemo } from "react";
import { getRouteApi, useNavigate, useRouter } from "@tanstack/react-router";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowLeft,
  CloudOff,
  Coins,
  Layers,
  NotebookText,
  Pencil,
  Receipt,
  RotateCw,
} from "lucide-react";
import { ticketMeter, toTicket } from "@/components/ticket/ticket";
import { TicketSkeleton, TicketView } from "@/components/ticket/ticket-card";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import { Segmented } from "@/components/ui/segmented";
import { Skeleton, LoadingLabel } from "@/components/ui/skeleton";
import { Tabs } from "@/components/ui/tabs";
import { ApiError } from "@/lib/api";
import { useSubscriptionDetail } from "@/lib/charge";
import { motionTokens } from "@/lib/motion";
import { useOverlay } from "@/lib/overlay";
import { hasTitleBar, useDesktopLayout } from "@/lib/platform";
import { flightTarget, ticketFlightSeed } from "@/lib/ticket-flight";
import { errorMessage } from "@/lib/queries";
import type { DetailTab } from "@/lib/search-params";
import { DetailActions, DetailBadges, DetailMenu } from "./detail-header";
import { BalancesSection } from "./detail-balances";
import { MoreSectionView } from "./detail-more";
import { OverviewSection } from "./detail-overview";
import { PaymentsSection } from "./detail-payments";
import { SubscriptionForm } from "./subscription-form";

// 订阅详情（.ui/layouts.md）：票根样式的头部（服务、套餐、徽标、下一个事件、剩余天数）+ 常用操作一排
// + 分段：概况 / 权益与余额 / 付款 / 更多（用途、入口、子服务、提醒、历史）。
// 桌面在订阅页右栏，分段是页签；手机是盖住底部导航的二级页面，左上角返回（与系统返回键相同），分段是分段控件。
// 选中的分段写在地址 ?tab= 里（替换历史）；编辑是 ?overlay=edit 的弹层。
// 手机上从票根点进来时，票根飞到头部（lib/ticket-flight.ts）；数据还没到时先用点中的那条订阅画头部票根。

const route = getRouteApi("/app/subscriptions/$id");

const TABS: { value: DetailTab; label: string; icon: typeof Coins }[] = [
  { value: "overview", label: "概况", icon: NotebookText },
  { value: "balances", label: "权益与余额", icon: Coins },
  { value: "payments", label: "付款", icon: Receipt },
  { value: "more", label: "更多", icon: Layers },
];

export function SubscriptionDetailPage() {
  const { id } = route.useParams();
  const search = route.useSearch();
  const tab: DetailTab = search.tab ?? "overview";
  const desktop = useDesktopLayout();
  const router = useRouter();
  const navigate = useNavigate();
  const editing = useOverlay("edit");
  const detail = useSubscriptionDetail(id);
  const data = detail.data;
  const sub = data?.subscription;
  const ticket = useMemo(() => (sub ? toTicket(sub) : null), [sub]);
  const meter = useMemo(
    () => (sub?.credit_based === "yes" && data ? ticketMeter(data.entitlements) : undefined),
    [sub, data],
  );
  const seed = desktop ? null : ticketFlightSeed(id);
  const seedTicket = useMemo(() => (seed ? toTicket(seed) : null), [seed]);

  function back() {
    if (router.history.canGoBack()) router.history.back();
    else void router.navigate({ to: "/subscriptions" });
  }

  const setTab = (next: DetailTab) =>
    void navigate({
      to: ".",
      search: (prev) => ({ ...prev, tab: next === "overview" ? undefined : next }),
      replace: true,
    });

  const counts: Partial<Record<DetailTab, number>> = data
    ? { balances: data.entitlements.length, payments: data.payments.length }
    : {};

  const notFound = detail.error instanceof ApiError && detail.error.status === 404;

  return (
    <div
      className={desktop ? "mx-auto grid max-w-[860px] gap-4 px-7 pt-5 pb-10" : "grid gap-4 pb-4"}
    >
      {!desktop && (
        <div
          className="sticky z-10 -mx-4 -mt-3 flex items-center gap-1 bg-bg/92 px-2 py-1.5 backdrop-blur"
          style={{ top: hasTitleBar ? "var(--titlebar-h)" : 0 }}
        >
          <IconButton icon={ArrowLeft} label="返回" onClick={back} />
          <h2 className="min-w-0 flex-1 truncate text-[17px] font-semibold">
            {ticket?.name ?? ""}
          </h2>
          {sub && data && (
            <>
              <IconButton icon={Pencil} label="编辑" onClick={() => editing.show()} />
              <DetailMenu detail={data} />
            </>
          )}
        </div>
      )}
      {detail.isPending ? (
        <div className="grid gap-4">
          <LoadingLabel />
          <div style={flightTarget(desktop)}>
            {seedTicket ? (
              <TicketView ticket={seedTicket} meterLoading={seed?.credit_based === "yes"} />
            ) : (
              <TicketSkeleton />
            )}
          </div>
          <Skeleton className="h-12 w-full rounded-[14px]" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-64 w-full rounded-[16px]" />
        </div>
      ) : detail.isError && !data ? (
        <EmptyState
          icon={CloudOff}
          text={notFound ? "这个订阅已经不存在" : errorMessage(detail.error)}
          action={
            notFound
              ? {
                  label: "回到列表",
                  variant: "secondary",
                  onClick: () => void navigate({ to: "/subscriptions", replace: true }),
                }
              : {
                  label: "重试",
                  icon: RotateCw,
                  variant: "secondary",
                  onClick: () => void detail.refetch(),
                }
          }
          className={desktop ? "h-[60vh]" : "pt-16"}
        />
      ) : (
        sub &&
        data &&
        ticket && (
          <motion.div
            key={id}
            initial={desktop ? { opacity: 0, y: 8 } : false}
            animate={{ opacity: 1, y: 0 }}
            transition={motionTokens.base}
            className="grid gap-4"
          >
            <div className="relative" style={flightTarget(desktop)}>
              <TicketView ticket={ticket} meter={meter} />
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <DetailBadges sub={sub} />
              {desktop && (
                <span className="ml-auto flex items-center gap-1">
                  <Button size="sm" icon={Pencil} onClick={() => editing.show()}>
                    编辑
                  </Button>
                  <DetailMenu detail={data} />
                </span>
              )}
            </div>
            <DetailActions detail={data} />
            {desktop ? (
              <Tabs
                aria-label="订阅详情分段"
                idPrefix={`sub-${id}`}
                value={tab}
                onValueChange={setTab}
                options={TABS.map((t) => ({ ...t, count: counts[t.value] }))}
              />
            ) : (
              <Segmented
                aria-label="订阅详情分段"
                value={tab}
                onValueChange={setTab}
                options={TABS.map(({ value, label }) => ({
                  value,
                  label: value === "balances" ? "余额" : label,
                }))}
              />
            )}
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={tab}
                role="tabpanel"
                id={`sub-${id}-${tab}`}
                aria-labelledby={desktop ? `sub-${id}-tab-${tab}` : undefined}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ ...motionTokens.fast }}
              >
                {tab === "overview" && <OverviewSection detail={data} />}
                {tab === "balances" && <BalancesSection detail={data} />}
                {tab === "payments" && <PaymentsSection detail={data} />}
                {tab === "more" && <MoreSectionView detail={data} />}
              </motion.div>
            </AnimatePresence>
          </motion.div>
        )
      )}
      {sub && data && (
        <SubscriptionForm
          open={editing.open}
          onOpenChange={editing.setOpen}
          record={sub}
          cyclePreview={data.cycle_preview}
        />
      )}
    </div>
  );
}
