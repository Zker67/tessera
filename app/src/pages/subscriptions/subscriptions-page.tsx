import { type MouseEvent, useEffect, useMemo, useRef, useState } from "react";
import { getRouteApi, Outlet, useNavigate, useParams } from "@tanstack/react-router";
import { cn } from "cn";
import { AnimatePresence, motion } from "motion/react";
import {
  Archive,
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  CloudOff,
  FilterX,
  Plus,
  RotateCw,
  SlidersHorizontal,
  Ticket,
} from "lucide-react";
import { TicketCard, TicketSkeleton } from "@/components/ticket/ticket-card";
import { toTicket } from "@/components/ticket/ticket";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Chips } from "@/components/ui/chips";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import { SearchInput } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { LoadingLabel } from "@/components/ui/skeleton";
import { todayIso } from "@/lib/format";
import { useDebounced } from "@/lib/hooks";
import { motionTokens } from "@/lib/motion";
import { useOverlay } from "@/lib/overlay";
import { useDesktopLayout } from "@/lib/platform";
import { useTicketFlight } from "@/lib/ticket-flight";
import { errorMessage } from "@/lib/queries";
import {
  DEFAULT_DIR,
  listSearchOf,
  type SortKey,
  type SubscriptionsSearch,
} from "@/lib/search-params";
import {
  dirLabel,
  SORT_OPTIONS,
  STATUS_FILTERS,
  useSubscriptionPages,
  useTicketMeter,
  type StatusFilter,
} from "@/lib/subscriptions";
import type { SubscriptionView } from "@/lib/types";
import { activeFilterCount, FilterPanel, filtersOf } from "./list-filters";

// 订阅页（.ui/layouts.md）：搜索框 + 状态筛选胶囊 + 排序（依据 + 方向）+ 更多筛选 + 票根列表。
// 默认按下一个事件的剩余天数排，已到期、已归档排最后。列表每次取 50 张，滚到末尾附近接着取；
// 状态胶囊的数量用服务端的 status_counts。搜索、筛选、排序都写在地址里（替换历史，不新增），
// 从详情返回时原样恢复。桌面：列表一栏 + 详情一栏，各自滚动，选中的票描边并滚到可见位置；
// 手机：整页滚动，点票进入详情（/subscriptions/$id）。列表末尾保留一行「新建订阅」。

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
            <ListToolbar list={list} />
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
      <ListToolbar list={list} />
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
  const sort: SortKey = search.sort ?? "next_event";
  const dir = search.dir ?? DEFAULT_DIR[sort];

  // 外部改了地址里的搜索词（例如从搜索跳转过来）时，输入框跟着变
  const lastUrlQ = useRef(search.q ?? "");
  useEffect(() => {
    if ((search.q ?? "") !== lastUrlQ.current) {
      lastUrlQ.current = search.q ?? "";
      setText(search.q ?? "");
    }
  }, [search.q]);

  // 停止输入后把搜索词写进地址（替换当前历史，不新增）
  useEffect(() => {
    if ((search.q ?? "") === q) return;
    lastUrlQ.current = q;
    void navigate({ to: ".", search: (prev) => ({ ...prev, q: q || undefined }), replace: true });
  }, [q, search.q, navigate]);

  const update = (patch: Partial<SubscriptionsSearch>) =>
    void navigate({ to: ".", search: (prev) => ({ ...prev, ...patch }), replace: true });

  const query = useSubscriptionPages(q, filtersOf(search), status, { sort, dir });
  // 已取到的各页按服务端给的顺序接起来；状态数量每页都有，取第一页的
  const visible = useMemo(() => query.data?.pages.flatMap((p) => p.items) ?? [], [query.data]);
  const statusCounts = query.data?.pages[0]?.status_counts;
  const today = todayIso();
  const extra = activeFilterCount(search);

  return {
    search,
    text,
    setText,
    q,
    status,
    sort,
    dir,
    extra,
    update,
    setStatus: (next: StatusFilter) => update({ status: next === "all" ? undefined : next }),
    setSort: (next: SortKey) =>
      update({ sort: next === "next_event" ? undefined : next, dir: undefined }),
    toggleDir: () => {
      const next = dir === "asc" ? "desc" : "asc";
      update({ dir: next === DEFAULT_DIR[sort] ? undefined : next });
    },
    clear: () => {
      setText("");
      lastUrlQ.current = "";
      void navigate({
        to: ".",
        search: (prev) => ({
          ...listSearchOf({}),
          sort: (prev as SubscriptionsSearch).sort,
          dir: (prev as SubscriptionsSearch).dir,
        }),
        replace: true,
      });
    },
    filtered: Boolean(q) || status !== "all" || extra > 0,
    query,
    visible,
    /** 不按状态筛选时的数量；还没取到时为 undefined */
    total: statusCounts?.all,
    today,
    counts: Object.fromEntries(
      STATUS_FILTERS.map((f) => [f.value, statusCounts ? f.count(statusCounts) : undefined]),
    ) as Record<StatusFilter, number | undefined>,
    create: () => creating.show(text.trim() || undefined),
  };
}

function ListToolbar({ list }: { list: ListState }) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  return (
    <>
      <search>
        <SearchInput
          value={list.text}
          onValueChange={list.setText}
          title="匹配名称、套餐、账号、用途和备注"
        />
      </search>
      <Chips
        aria-label="按状态筛选"
        value={list.status}
        onValueChange={list.setStatus}
        options={STATUS_FILTERS.map((f) => ({
          value: f.value,
          label: f.label,
          icon: f.icon,
          count: list.counts[f.value],
        }))}
      />
      <div className="flex items-center gap-1.5">
        <Select
          size="compact"
          aria-label="排序依据"
          value={list.sort}
          options={SORT_OPTIONS}
          onValueChange={list.setSort}
          className="w-auto min-w-0"
        />
        <IconButton
          icon={list.dir === "asc" ? ArrowUpNarrowWide : ArrowDownWideNarrow}
          label={`顺序：${dirLabel(list.sort, list.dir)}`}
          onClick={list.toggleDir}
        />
        <span className="flex-1" />
        <Button
          size="sm"
          variant={list.extra > 0 ? "primary" : "secondary"}
          icon={SlidersHorizontal}
          aria-expanded={filtersOpen}
          onClick={() => setFiltersOpen(true)}
        >
          筛选
          {list.extra > 0 && <span className="num text-[15px] leading-none">{list.extra}</span>}
        </Button>
      </div>
      <FilterPanel
        open={filtersOpen}
        onOpenChange={setFiltersOpen}
        search={list.search}
        onChange={list.update}
      />
    </>
  );
}

function TicketList({ list, selectedId }: { list: ListState; selectedId?: string }) {
  const navigate = useNavigate();
  const { query, visible } = list;
  const desktop = useDesktopLayout();
  const fly = useTicketFlight();

  // 从搜索、近期等处打开某个订阅时，桌面列表滚到这一项
  useEffect(() => {
    if (!desktop || !selectedId) return;
    const el = document.querySelector(`[data-ticket-id="${CSS.escape(selectedId)}"]`);
    el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [desktop, selectedId, visible.length]);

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
  if (list.total === 0 && !list.filtered) {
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
            data-ticket-id={sub.id}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={motionTokens.base}
            className={cn("relative", sub.archived_at && "opacity-60")}
          >
            <TicketRow
              sub={sub}
              today={list.today}
              selected={sub.id === selectedId}
              onOpen={(event) =>
                void navigate({
                  to: "/subscriptions/$id",
                  params: { id: sub.id },
                  search: (prev) => listSearchOf(prev),
                  // 桌面上切换选中项不新增历史；手机进入二级页要能返回
                  replace: desktop && Boolean(selectedId),
                  // 手机上票根飞到详情头部
                  viewTransition: fly(event.currentTarget, sub),
                })
              }
            />
            {sub.archived_at && (
              <Badge icon={Archive} className="absolute top-2 right-[92px] desk:right-[88px]">
                已归档
              </Badge>
            )}
          </motion.li>
        ))}
        {query.hasNextPage ? (
          <motion.li key="__more" layout="position" transition={motionTokens.base}>
            <LoadMore query={query} />
          </motion.li>
        ) : (
          <motion.li key="__new" layout="position" transition={motionTokens.base}>
            <button
              type="button"
              onClick={list.create}
              className="flex h-14 w-full items-center justify-center gap-2 rounded-[14px] border border-dashed border-line text-[15px] text-ink-2 transition-colors duration-120 ease-ui hover:border-ink-3 hover:text-ink desk:h-12 desk:text-[14px]"
            >
              <Plus aria-hidden className="size-[18px]" />
              新建订阅
            </button>
          </motion.li>
        )}
      </AnimatePresence>
    </ul>
  );
}

/**
 * 列表末尾：滚到附近时接着取下一页（IntersectionObserver，提前 600px），取的时候显示一张骨架票；
 * 取失败时给「重试」，不自动反复请求。
 */
function LoadMore({ query }: { query: ListState["query"] }) {
  const ref = useRef<HTMLDivElement>(null);
  const { fetchNextPage, isFetchingNextPage, isFetchNextPageError } = query;
  useEffect(() => {
    const el = ref.current;
    if (!el || isFetchingNextPage || isFetchNextPageError) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) void fetchNextPage();
      },
      { rootMargin: "600px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [fetchNextPage, isFetchingNextPage, isFetchNextPageError]);

  if (isFetchNextPageError) {
    return (
      <Button
        variant="secondary"
        icon={RotateCw}
        className="w-full"
        onClick={() => void fetchNextPage()}
      >
        没有加载出来，重试
      </Button>
    );
  }
  return (
    <div ref={ref} aria-label="正在加载更多">
      <TicketSkeleton />
    </div>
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
  onOpen: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  const ticket = useMemo(() => toTicket(sub, today), [sub, today]);
  const { meter, loading } = useTicketMeter(sub);
  return (
    <TicketCard
      ticket={ticket}
      meter={meter}
      meterLoading={loading}
      selected={selected}
      aria-current={selected ? "true" : undefined}
      onClick={onOpen}
    />
  );
}
