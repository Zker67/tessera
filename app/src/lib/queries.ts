import { QueryClient, useMutation, useQuery, type QueryKey } from "@tanstack/react-query";
import { api, ApiError } from "./api";
import { label } from "./labels";
import { notify } from "./toast";
import type {
  Account,
  PresetCatalog,
  Category,
  EntityType,
  Meta,
  MetaSchema,
  Row,
  Service,
  Settings,
  Tag,
} from "./types";

// 数据层：移植自 Node 版 Web 端的 lib/queries.ts（提交 bf6b048）。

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
  connection: ["connection"] as const,
  theme: ["theme"] as const,
  session: ["session"] as const,
  meta: ["meta"] as const,
  metaSchema: (type: EntityType) => ["meta", type] as const,
  links: (query: Record<string, unknown>) => ["links", query] as const,
  records: (type: EntityType, filters?: Record<string, string | boolean | undefined>) =>
    ["records", type, filters ?? {}] as const,
  record: (type: EntityType, id: string) => ["record", type, id] as const,
  subscriptions: (query: Record<string, unknown>) => ["subscriptions", query] as const,
  // 订阅页的分页列表（结构不同于完整列表，单独一个键；以 subscriptions 开头，写操作后一起刷新）
  subscriptionPages: (query: Record<string, unknown>) => ["subscriptions", "pages", query] as const,
  subscription: (id: string) => ["subscription", id] as const,
  balances: (subscriptionId: string) => ["balances", subscriptionId] as const,
  upcoming: ["upcoming"] as const,
  spending: ["spending"] as const,
  // 以 spending 开头：写操作后随 invalidateData 一起刷新
  spendingAnalytics: ["spending", "analytics"] as const,
  calendar: (month: string, events: boolean) => ["calendar", month, events] as const,
  presets: ["presets"] as const,
  ratesStatus: ["rates-status"] as const,
  jobs: (query: Record<string, unknown>) => ["reminder-jobs", query] as const,
  settings: ["settings"] as const,
  tokens: ["tokens"] as const,
  channels: ["notification-channels"] as const,
  devices: ["app-devices"] as const,
  backups: ["backups"] as const,
  audit: (query: Record<string, unknown>) => ["audit", query] as const,
};

// 不属于业务数据的查询：写操作后不需要刷新（预设目录是随服务端发布的静态数据）
const LOCAL_KEYS = new Set<unknown>(["connection", "theme", "session", "meta", "presets"]);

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

/** 某类记录的新建 / 更新 schema（表单校验用），整个运行期间只取一次。 */
export const useMetaSchema = (type: EntityType) =>
  useQuery<MetaSchema>({
    queryKey: keys.metaSchema(type),
    queryFn: () => api.metaSchema(type),
    staleTime: Infinity,
  });

/** 服务预设目录（约 290 条，随服务端发布），整个运行期间只取一次。 */
export const usePresets = () =>
  useQuery<PresetCatalog>({ queryKey: keys.presets, queryFn: api.presets, staleTime: Infinity });

export const useSettings = () =>
  useQuery<Settings>({ queryKey: keys.settings, queryFn: api.settings });

// 任何写操作成功后刷新所有业务数据：数据量小，比逐个推算受影响的查询更可靠
export function invalidateData() {
  return queryClient.invalidateQueries({
    predicate: (q) => !LOCAL_KEYS.has((q.queryKey as QueryKey)[0]),
  });
}

export function isConflict(error: unknown): boolean {
  return error instanceof ApiError && error.code === "version_conflict";
}

/** 版本冲突：别处（另一台设备、MCP）先改了这条记录。提示后可以一键刷新。 */
export function notifyConflict() {
  notify.action("数据已被修改，刷新后重试", { label: "刷新", onClick: invalidateData }, "error");
}

/** 依赖冲突里的引用说明，例如「订阅 2 条、账号 1 条」。 */
export function dependentsText(error: unknown): string | null {
  if (!(error instanceof ApiError) || error.code !== "dependency_conflict") return null;
  const deps = error.dependents;
  if (deps.length === 0) return null;
  return deps.map((d) => `${label("entity_type", d.entity_type)} ${d.count} 条`).join("、");
}

/** 写操作失败的统一提示：版本冲突给「刷新」，其他写明原因。 */
export function notifyError(error: unknown, prefix?: string) {
  if (isConflict(error)) notifyConflict();
  else notify.error(prefix ? `${prefix}：${errorMessage(error)}` : errorMessage(error));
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
        notify.success(
          typeof options.success === "function" ? options.success(result) : options.success,
        );
      }
      options.onSuccess?.(result);
    },
    onError: (error) => {
      if (options.onError?.(error)) return;
      if (isConflict(error)) notifyConflict();
      else notify.error(errorMessage(error));
    },
  });
}
