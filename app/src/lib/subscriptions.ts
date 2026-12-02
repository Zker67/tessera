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
import { ticketMeter } from "@/components/ticket/ticket";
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
    match: (s) => s.availability === "needs_review",
  },
];

export function isStatusFilter(value: unknown): value is StatusFilter {
  return STATUS_FILTERS.some((f) => f.value === value);
}

async function fetchAll(q: string, signal: AbortSignal): Promise<SubscriptionView[]> {
  const items: SubscriptionView[] = [];
  let cursor: string | null = null;
  do {
    const page = await api.subscriptions({ q: q || undefined, limit: 100, cursor }, signal);
    items.push(...page.items);
    cursor = page.next_cursor;
  } while (cursor);
  return items;
}

/** 匹配搜索词的全部订阅（不含已归档）。换搜索词时保留上一次的结果，避免列表闪空。 */
export function useSubscriptionList(q: string) {
  const query = q.trim();
  return useQuery<SubscriptionView[]>({
    queryKey: keys.subscriptions({ q: query }),
    queryFn: ({ signal }) => fetchAll(query, signal),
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
