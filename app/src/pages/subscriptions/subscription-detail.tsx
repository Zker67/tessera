import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { getRouteApi, useRouter } from "@tanstack/react-router";
import { ArrowLeft, CloudOff, LayoutList, RotateCw } from "lucide-react";
import { TicketSkeleton, TicketView } from "@/components/ticket/ticket-card";
import { ticketMeter, toTicket } from "@/components/ticket/ticket";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import { LoadingLabel } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { hasTitleBar, useDesktopLayout } from "@/lib/platform";
import { errorMessage, keys } from "@/lib/queries";

// 订阅详情：G4 只放票根样式的头部（真实数据），常用操作和「概况 / 权益与余额 / 付款 / 更多」分段在 G5 做。
// 桌面在订阅页右栏；手机是盖住底部导航的二级页面，左上角返回（与系统返回键效果相同）。

const route = getRouteApi("/app/subscriptions/$id");

export function SubscriptionDetailPage() {
  const { id } = route.useParams();
  const desktop = useDesktopLayout();
  const router = useRouter();
  const detail = useQuery({ queryKey: keys.subscription(id), queryFn: () => api.subscription(id) });
  const ticket = useMemo(
    () => (detail.data ? toTicket(detail.data.subscription) : null),
    [detail.data],
  );
  const meter = useMemo(
    () =>
      detail.data?.subscription.credit_based === "yes"
        ? ticketMeter(detail.data.entitlements)
        : undefined,
    [detail.data],
  );

  function back() {
    if (router.history.canGoBack()) router.history.back();
    else void router.navigate({ to: "/subscriptions" });
  }

  return (
    <div className={desktop ? "mx-auto grid max-w-[680px] gap-5 px-6 py-5" : "grid gap-4"}>
      {!desktop && (
        <div
          className="sticky z-10 -mx-4 -mt-3 flex items-center gap-1 bg-bg/92 px-2 py-1.5 backdrop-blur"
          style={{ top: hasTitleBar ? "var(--titlebar-h)" : 0 }}
        >
          <IconButton icon={ArrowLeft} label="返回" onClick={back} />
          <h2 className="min-w-0 flex-1 truncate text-[17px] font-semibold">
            {ticket?.name ?? ""}
          </h2>
        </div>
      )}
      {detail.isPending ? (
        <>
          <LoadingLabel />
          <TicketSkeleton />
        </>
      ) : detail.isError ? (
        <EmptyState
          icon={CloudOff}
          text={errorMessage(detail.error)}
          action={{
            label: "重试",
            icon: RotateCw,
            variant: "secondary",
            onClick: () => void detail.refetch(),
          }}
        />
      ) : (
        ticket && (
          <>
            <TicketView ticket={ticket} meter={meter} />
            <EmptyState icon={LayoutList} text="概况、权益与余额、付款等分段在 G5 实现" />
          </>
        )
      )}
    </div>
  );
}
