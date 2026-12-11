import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import {
  Activity,
  CircleAlert,
  Gift,
  Hourglass,
  Pause,
  Ticket,
  type LucideIcon,
} from "lucide-react";
import { ticketMeter } from "@/components/ticket/ticket";
import type { SortDir, SortKey } from "./search-params";
import { api, type Query } from "./api";
import { keys } from "./queries";
import type { StatusCounts, SubscriptionView } from "./types";

// 订阅列表的数据。订阅页按页取（useSubscriptionPages）：搜索、筛选、状态、排序都交给服务端，
// 每页带 status_counts，状态胶囊的数量不用取完整列表。花费、近期等要全部订阅的地方用 useSubscriptionList。

export type StatusFilter = "all" | "active" | "trial" | "pending" | "expired" | "review";

export const STATUS_FILTERS: {
  value: StatusFilter;
  label: string;
  icon: LucideIcon;
  /** 这个胶囊对应的服务端筛选 */
  query: Query;
  /** 从 status_counts 读这个胶囊的数量 */
  count: (c: StatusCounts) => number;
}[] = [
  { value: "all", label: "全部", icon: Ticket, query: {}, count: (c) => c.all },
  {
    value: "active",
    label: "使用中",
    icon: Activity,
    query: { usage_status: "active" },
    count: (c) => c.usage_status.active,
  },
  {
    value: "trial",
    label: "试用",
    icon: Hourglass,
    query: { usage_status: "trial" },
    count: (c) => c.usage_status.trial,
  },
  {
    value: "pending",
    label: "待激活",
    icon: Gift,
    query: { usage_status_in: "pending_activation,pending_claim" },
    count: (c) => c.usage_status.pending_activation + c.usage_status.pending_claim,
  },
  {
    value: "expired",
    label: "已到期",
    icon: Pause,
    query: { usage_status: "expired" },
    count: (c) => c.usage_status.expired,
  },
  {
    value: "review",
    label: "需核对",
    icon: CircleAlert,
    // 与首页「N 个订阅需核对」同一口径（服务端 needs_attention）：有待核对事项。
    // 可用性为需核对时一定带事项；只看可用性会漏掉「续费开着但不知道下次扣费日」这类
    query: { needs_attention: true },
    count: (c) => c.needs_attention,
  },
];

export function isStatusFilter(value: unknown): value is StatusFilter {
  return STATUS_FILTERS.some((f) => f.value === value);
}

/** 列表的服务端筛选（GET /api/subscriptions 的参数），不含状态胶囊。 */
export type ListFilters = Partial<
  Record<
    | "category_id"
    | "tag"
    | "account_id"
    | "service_id"
    | "source_type"
    | "renewal_mode"
    | "credit_based"
    | "availability"
    | "include_archived",
    string | boolean | undefined
  >
>;

function cleanFilters(filters: ListFilters): ListFilters {
  return Object.fromEntries(
    Object.entries(filters).filter(([, v]) => v !== undefined && v !== "" && v !== false),
  ) as ListFilters;
}

async function fetchAll(
  q: string,
  filters: ListFilters,
  signal: AbortSignal,
): Promise<SubscriptionView[]> {
  const items: SubscriptionView[] = [];
  let cursor: string | null = null;
  do {
    const page = await api.subscriptions(
      { ...filters, q: q || undefined, limit: 100, cursor },
      signal,
    );
    items.push(...page.items);
    cursor = page.next_cursor;
  } while (cursor);
  return items;
}

/** 匹配搜索词和筛选的全部订阅（默认不含已归档）。换条件时保留上一次的结果，避免列表闪空。 */
export function useSubscriptionList(q: string, filters: ListFilters = {}) {
  const query = q.trim();
  const clean = cleanFilters(filters);
  return useQuery<SubscriptionView[]>({
    queryKey: keys.subscriptions({ q: query, ...clean }),
    queryFn: ({ signal }) => fetchAll(query, clean, signal),
    placeholderData: keepPreviousData,
  });
}

/** 订阅页每次取的条数。 */
export const PAGE_SIZE = 50;

/** 列表顺序：排序依据 + 方向，原样交给服务端。 */
export interface ListOrder {
  sort: SortKey;
  dir: SortDir;
}

/**
 * 订阅页的列表：按页取，fetchNextPage 接着取下一页。搜索、筛选、状态、排序都在服务端，
 * 顺序就是服务端给的顺序。换条件时保留上一次的结果，避免列表闪空。
 */
export function useSubscriptionPages(
  q: string,
  filters: ListFilters,
  status: StatusFilter,
  order: ListOrder,
) {
  const params: Query = {
    ...cleanFilters(filters),
    ...STATUS_FILTERS.find((f) => f.value === status)?.query,
    q: q.trim() || undefined,
    sort: order.sort,
    order: order.dir,
    limit: PAGE_SIZE,
  };
  return useInfiniteQuery({
    queryKey: keys.subscriptionPages(params),
    queryFn: ({ pageParam, signal }) => api.subscriptions({ ...params, cursor: pageParam }, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor,
    placeholderData: keepPreviousData,
  });
}

/** 搜索面板用：最多 8 条。 */
export function useSubscriptionSearch(q: string, enabled: boolean) {
  const query = q.trim();
  return useQuery<SubscriptionView[]>({
    queryKey: keys.subscriptions({ q: query, limit: 8 }),
    queryFn: ({ signal }) =>
      api.subscriptions({ q: query, limit: 8 }, signal).then((page) => page.items),
    enabled: enabled && query !== "",
    placeholderData: keepPreviousData,
  });
}

/** 积分制订阅票面上的余额；非积分制不请求。 */
export function useTicketMeter(sub: SubscriptionView) {
  const creditBased = sub.credit_based === "yes";
  const query = useQuery({
    queryKey: keys.balances(sub.id),
    queryFn: () => api.balances({ subscription_id: sub.id }),
    enabled: creditBased,
  });
  return {
    meter: creditBased && query.data ? ticketMeter(query.data) : undefined,
    loading: creditBased && query.isPending,
  };
}

export const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "next_event", label: "下一个事件" },
  { value: "title", label: "名称" },
  { value: "updated", label: "最近修改" },
  { value: "monthly", label: "月均金额" },
];

/** 排序方向的说明（方向按钮的 tooltip）。 */
export function dirLabel(key: SortKey, dir: SortDir): string {
  if (key === "next_event") return dir === "asc" ? "近 → 远" : "远 → 近";
  if (key === "title") return dir === "asc" ? "A → Z" : "Z → A";
  if (key === "monthly") return dir === "desc" ? "高 → 低" : "低 → 高";
  return dir === "desc" ? "新 → 旧" : "旧 → 新";
}
