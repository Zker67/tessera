import { QueryClient, useMutation, useQuery, type QueryKey } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, ApiError } from "./api";
import type { Account, Category, EntityType, Meta, Row, Service, Settings, Tag } from "./types";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: true,
      retry: (count, error) => error instanceof ApiError && error.retryable && count < 2,
    },
    mutations: { retry: false },
  },
});

export const keys = {
  session: ["session"] as const,
  meta: ["meta"] as const,
  records: (type: EntityType, filters?: Record<string, string | boolean | undefined>) =>
    ["records", type, filters ?? {}] as const,
  record: (type: EntityType, id: string) => ["record", type, id] as const,
  subscriptions: (query: Record<string, unknown>) => ["subscriptions", query] as const,
  subscription: (id: string) => ["subscription", id] as const,
  upcoming: ["upcoming"] as const,
  spending: ["spending"] as const,
  jobs: (query: Record<string, unknown>) => ["reminder-jobs", query] as const,
  settings: ["settings"] as const,
  tokens: ["tokens"] as const,
  audit: (query: Record<string, unknown>) => ["audit", query] as const,
};

// 通用列表最多 100 条一页；管理页需要完整列表时按游标取完
export async function listAll<T = Row>(
  type: EntityType,
  filters: Record<string, string | boolean | undefined> = {},
): Promise<T[]> {
  const items: T[] = [];
  let cursor: string | null = null;
  do {
    const page: { items: T[]; next_cursor: string | null } = await api.list<T>(type, {
      ...filters,
      limit: 100,
      cursor,
    });
    items.push(...page.items);
    cursor = page.next_cursor;
  } while (cursor);
  return items;
}

export function useRecords<T = Row>(
  type: EntityType,
  filters: Record<string, string | boolean | undefined> = {},
  enabled = true,
) {
  return useQuery({
    queryKey: keys.records(type, filters),
    queryFn: () => listAll<T>(type, filters),
    enabled,
  });
}

export const useServices = (includeArchived = false) =>
  useRecords<Service>("services", includeArchived ? { include_archived: true } : {});
export const useCategories = () => useRecords<Category>("categories");
export const useTags = () => useRecords<Tag>("tags");
export const useAccounts = (serviceId?: string, includeArchived = false) =>
  useRecords<Account>(
    "accounts",
    { service_id: serviceId, include_archived: includeArchived || undefined },
    serviceId !== "",
  );

export const useMeta = () =>
  useQuery<Meta>({ queryKey: keys.meta, queryFn: api.meta, staleTime: Infinity });

export const useSettings = () =>
  useQuery<Settings>({ queryKey: keys.settings, queryFn: api.settings });

// 任何写操作成功后刷新所有业务数据：数据量小，比逐个推算受影响的查询更可靠
export function invalidateData() {
  return queryClient.invalidateQueries({
    predicate: (q) => {
      const head = (q.queryKey as QueryKey)[0];
      return head !== "session" && head !== "meta";
    },
  });
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    const issues = error.issues;
    if (issues.length > 0 && error.code === "validation_failed") {
      return `${error.message}：${issues.map((i) => i.message).join("；")}`;
    }
    return error.message;
  }
  return error instanceof Error ? error.message : String(error);
}

interface WriteOptions<TResult> {
  success?: string | ((result: TResult) => string);
  onSuccess?: (result: TResult) => void;
  // 返回 true 表示调用方已处理错误，不再弹出通用提示
  onError?: (error: unknown) => boolean | void;
}

export function useWrite<TArgs, TResult>(
  fn: (args: TArgs) => Promise<TResult>,
  options: WriteOptions<TResult> = {},
) {
  return useMutation({
    mutationFn: fn,
    onSuccess: async (result) => {
      await invalidateData();
      if (options.success) {
        toast.success(
          typeof options.success === "function" ? options.success(result) : options.success,
        );
      }
      options.onSuccess?.(result);
    },
    onError: (error) => {
      if (options.onError?.(error)) return;
      toast.error(errorMessage(error));
    },
  });
}
