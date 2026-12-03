import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useSubscriptionSearch } from "@/lib/subscriptions";
import type { SearchResult, SubscriptionView } from "@/lib/types";

// 全局搜索的数据（桌面 Ctrl+K 浮层和手机全屏搜索共用）：
// 订阅走 /api/subscriptions?q=（服务端匹配名称、套餐、账号、用途等），服务走 /api/search/services
// （按用途找服务，包括已经不可用的）。匹配都在服务端，客户端只分组展示。

export interface GlobalSearch {
  subscriptions: SubscriptionView[];
  services: SearchResult[];
  loading: boolean;
  /** 两边都返回了结果（没在加载中） */
  settled: boolean;
}

export function useGlobalSearch(q: string, enabled: boolean): GlobalSearch {
  const query = q.trim();
  const subs = useSubscriptionSearch(query, enabled);
  const services = useQuery({
    queryKey: ["search-services", query],
    queryFn: () =>
      api.searchServices({ q: query, available_only: false, limit: 6 }).then((p) => p.items),
    enabled: enabled && query !== "",
    placeholderData: keepPreviousData,
  });
  const active = enabled && query !== "";
  return {
    subscriptions: active ? (subs.data ?? []) : [],
    services: active ? (services.data ?? []) : [],
    loading: active && (subs.isFetching || services.isFetching),
    settled: active && !subs.isPending && !services.isPending,
  };
}

/** 服务结果的第二行：命中的用途，没有时写标签。 */
export function serviceHint(r: SearchResult): string | undefined {
  if (r.matched_use_cases.length)
    return `用途：${r.matched_use_cases.map((u) => u.title).join("、")}`;
  if (r.service.tags.length) return r.service.tags.join("、");
  return r.service.description ?? undefined;
}
