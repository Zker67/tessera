import { useEffect, useMemo, useState } from "react";
import { getRouteApi, Outlet, useNavigate, useParams } from "@tanstack/react-router";
import { AnimatePresence, motion } from "motion/react";
import { CloudOff, FilterX, Plus, RotateCw, Ticket } from "lucide-react";
import { TicketCard, TicketSkeleton } from "@/components/ticket/ticket-card";
import { sortTickets, toTicket } from "@/components/ticket/ticket";
import { Chips } from "@/components/ui/chips";
import { EmptyState } from "@/components/ui/empty-state";
import { SearchInput } from "@/components/ui/input";
import { LoadingLabel } from "@/components/ui/skeleton";
import { todayIso } from "@/lib/format";
import { useDebounced } from "@/lib/hooks";
import { motionTokens } from "@/lib/motion";
import { useOverlay } from "@/lib/overlay";
import { useDesktopLayout } from "@/lib/platform";
import { errorMessage } from "@/lib/queries";
import {
  STATUS_FILTERS,
  useSubscriptionList,
  useTicketMeter,
  type StatusFilter,
} from "@/lib/subscriptions";
import type { SubscriptionView } from "@/lib/types";

// 订阅页（.ui/layouts.md）：搜索框 + 状态筛选胶囊 + 票根列表，按下一个事件的剩余天数排，已到期排最后。
// 桌面：列表一栏 + 详情一栏，各自滚动，选中的票描边；手机：整页滚动，点票进入详情（/subscriptions/$id）。
// 搜索词和筛选写在地址里，从详情返回时原样恢复。

const route = getRouteApi("/app/subscriptions");

export function SubscriptionsPage() {
  const desktop = useDesktopLayout();
  const params = useParams({ strict: false }) as { id?: string };
  const list = useListState();

  if (desktop) {
    return (
      <div className="grid h-full min-h-0 grid-cols-[clamp(300px,40%,420px)_minmax(0,1fr)]">
        <section aria-label="订阅列表" className="flex min-h-0 flex-col border-r border-line">
          <div className="grid gap-2.5 border-b border-line px-4 pt-3.5 pb-3">
            <ListFilters list={list} />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-3 pb-6">
            <TicketList list={list} selectedId={params.id} />
          </div>
        </section>
        <section aria-label="订阅详情" className="min-h-0 overflow-y-auto">
          <Outlet />
        </section>
      </div>
    );
  }

  // 手机：详情是盖住列表的二级页面
  if (params.id) return <Outlet />;
  return (
    <div className="grid gap-3">
      <ListFilters list={list} />
      <TicketList list={list} />
    </div>
  );
}

/** 桌面右栏没有选中订阅时。 */
export function SubscriptionEmpty() {
  const desktop = useDesktopLayout();
  if (!desktop) return null;
  return <EmptyState icon={Ticket} text="选择一个订阅" className="h-full" />;
}

type ListState = ReturnType<typeof useListState>;

function useListState() {
  const search = route.useSearch();
  const navigate = useNavigate();
  const creating = useOverlay("new");
  const [text, setText] = useState(search.q ?? "");
  const q = useDebounced(text.trim(), 250);
  const status: StatusFilter = search.status ?? "all";

  // 停止输入后把搜索词写进地址（替换当前历史，不新增）
  useEffect(() => {
    if ((search.q ?? "") === q) return;
    void navigate({ to: ".", search: (prev) => ({ ...prev, q: q || undefined }), replace: true });
  }, [q, search.q, navigate]);

  const query = useSubscriptionList(q);
  const all = useMemo(() => query.data ?? [], [query.data]);
  const today = todayIso();
  const match = (STATUS_FILTERS.find((f) => f.value === status) ?? STATUS_FILTERS[0]!).match;
  const visible = useMemo(() => sortTickets(all.filter(match), today), [all, match, today]);

  return {
    text,
    setText,
    q,
    status,
    setStatus: (next: StatusFilter) =>
      void navigate({
        to: ".",
        search: (prev) => ({ ...prev, status: next === "all" ? undefined : next }),
        replace: true,
      }),
    clear: () => {
      setText("");
      void navigate({
        to: ".",
        search: (prev) => ({ ...prev, q: undefined, status: undefined }),
        replace: true,
      });
    },
    query,
    all,
    visible,
    today,
    counts: Object.fromEntries(
      STATUS_FILTERS.map((f) => [f.value, all.filter(f.match).length]),
    ) as Record<StatusFilter, number>,
    create: () => creating.show(text.trim() || undefined),
  };
}

function ListFilters({ list }: { list: ListState }) {
  return (
    <>
      <SearchInput value={list.text} onValueChange={list.setText} />
      <Chips
        aria-label="按状态筛选"
        value={list.status}
        onValueChange={list.setStatus}
        options={STATUS_FILTERS.map((f) => ({
          value: f.value,
          label: f.label,
          icon: f.icon,
          count: list.query.data ? list.counts[f.value] : undefined,
        }))}
      />
    </>
  );
}

function TicketList({ list, selectedId }: { list: ListState; selectedId?: string }) {
  const navigate = useNavigate();
  const { query, visible } = list;

  if (query.isPending) {
    return (
      <div className="grid gap-3">
        <LoadingLabel />
        {[0, 1, 2, 3, 4].map((i) => (
          <TicketSkeleton key={i} />
        ))}
      </div>
    );
  }
  if (query.isError && !query.data) {
    return (
      <EmptyState
        icon={CloudOff}
        text={errorMessage(query.error)}
        action={{
          label: "重试",
          icon: RotateCw,
          variant: "secondary",
          onClick: () => void query.refetch(),
        }}
      />
    );
  }
  if (list.all.length === 0 && !list.q) {
    return (
      <EmptyState
        icon={Ticket}
        text="还没有订阅"
        action={{ label: "新建订阅", icon: Plus, onClick: list.create }}
      />
    );
  }
  if (visible.length === 0) {
    return (
      <EmptyState
        icon={FilterX}
        text="没有符合条件的订阅"
        action={{ label: "清除筛选", icon: FilterX, variant: "secondary", onClick: list.clear }}
      />
    );
  }

  return (
    <ul className="grid gap-3" aria-busy={query.isFetching || undefined}>
      <AnimatePresence initial={false}>
        {visible.map((sub) => (
          <motion.li
            key={sub.id}
            layout="position"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={motionTokens.base}
          >
            <TicketRow
              sub={sub}
              today={list.today}
              selected={sub.id === selectedId}
              onOpen={() =>
                void navigate({
                  to: "/subscriptions/$id",
                  params: { id: sub.id },
                  search: (prev) => ({ ...prev, overlay: undefined, draft: undefined }),
                })
              }
            />
          </motion.li>
        ))}
      </AnimatePresence>
    </ul>
  );
}

function TicketRow({
  sub,
  today,
  selected,
  onOpen,
}: {
  sub: SubscriptionView;
  today: string;
  selected: boolean;
  onOpen: () => void;
}) {
  const ticket = useMemo(() => toTicket(sub, today), [sub, today]);
  const { meter, loading } = useTicketMeter(sub);
  return (
    <TicketCard
      ticket={ticket}
      meter={meter}
      meterLoading={loading}
      selected={selected}
      onClick={onOpen}
    />
  );
}
