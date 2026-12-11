import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  Activity,
  CircleAlert,
  Gift,
  Hourglass,
  Pause,
  Ticket,
  type LucideIcon,
} from "lucide-react";
import { sortTickets, ticketMeter } from "@/components/ticket/ticket";
import { DEFAULT_DIR, type SortDir, type SortKey } from "./search-params";
import { api } from "./api";
import { keys } from "./queries";
import type { SubscriptionView } from "./types";

// 订阅列表的数据：按搜索词从服务端取完整列表（个人台账，数量不大），状态筛选在本地做，
// 这样每个筛选胶囊都能显示数量。排序见 components/ticket/ticket.ts 的 sortTickets。

export type StatusFilter = "all" | "active" | "trial" | "pending" | "expired" | "review";

export const STATUS_FILTERS: {
  value: StatusFilter;
  label: string;
  icon: LucideIcon;
  match: (s: SubscriptionView) => boolean;
}[] = [
  { value: "all", label: "全部", icon: Ticket, match: () => true },
  { value: "active", label: "使用中", icon: Activity, match: (s) => s.usage_status === "active" },
  { value: "trial", label: "试用", icon: Hourglass, match: (s) => s.usage_status === "trial" },
  {
    value: "pending",
    label: "待激活",
    icon: Gift,
    match: (s) => s.usage_status === "pending_activation" || s.usage_status === "pending_claim",
  },
  { value: "expired", label: "已到期", icon: Pause, match: (s) => s.usage_status === "expired" },
  {
    value: "review",
    label: "需核对",
    icon: CircleAlert,
    // 与首页「N 个订阅需核对」同一口径（服务端 needs_attention）：有待核对事项。
    // 可用性为需核对时一定带事项；只看可用性会漏掉「续费开着但不知道下次扣费日」这类
    match: (s) => s.attention.length > 0,
  },
];

export function isStatusFilter(value: unknown): value is StatusFilter {
  return STATUS_FILTERS.some((f) => f.value === value);
}

/** 列表的服务端筛选（GET /api/subscriptions 的参数）；状态筛选在本地做，好给每个胶囊算数量。 */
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
  const clean = Object.fromEntries(
    Object.entries(filters).filter(([, v]) => v !== undefined && v !== "" && v !== false),
  ) as ListFilters;
  return useQuery<SubscriptionView[]>({
    queryKey: keys.subscriptions({ q: query, ...clean }),
    queryFn: ({ signal }) => fetchAll(query, clean, signal),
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
];

/** 排序方向的说明（方向按钮的 tooltip）。 */
export function dirLabel(key: SortKey, dir: SortDir): string {
  if (key === "next_event") return dir === "asc" ? "近 → 远" : "远 → 近";
  if (key === "title") return dir === "asc" ? "A → Z" : "Z → A";
  return dir === "desc" ? "新 → 旧" : "旧 → 新";
}

/**
 * 列表排序（只是展示顺序）：下一个事件按剩余天数，已到期、已归档始终排在最后；
 * 名称按中文排序；最近修改按 updated_at。方向切换只在同一组内反转。
 */
export function sortSubscriptions(
  subs: SubscriptionView[],
  key: SortKey,
  dir: SortDir = DEFAULT_DIR[key],
  today?: string,
): SubscriptionView[] {
  if (key === "next_event") {
    const sorted = sortTickets(subs, today);
    if (dir === "asc") return sorted;
    const group = (s: SubscriptionView) =>
      s.archived_at
        ? 3
        : s.usage_status === "expired" || s.usage_status === "revoked"
          ? 2
          : s.next_event
            ? 0
            : 1;
    return [...sorted].sort((a, b) => group(a) - group(b) || sorted.indexOf(b) - sorted.indexOf(a));
  }
  const cmp =
    key === "title"
      ? (a: SubscriptionView, b: SubscriptionView) => a.title.localeCompare(b.title, "zh-CN")
      : (a: SubscriptionView, b: SubscriptionView) => a.updated_at.localeCompare(b.updated_at);
  const sorted = [...subs].sort(cmp);
  return dir === "asc" ? sorted : sorted.reverse();
}
