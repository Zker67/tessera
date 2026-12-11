import { useSyncExternalStore } from "react";
import { isCallError } from "mygo-runtime";
import { API } from "@/mygo";
import { inMyGo } from "./platform";
import { normalizePresetCatalog } from "./preset-catalog";
import type {
  AppDevice,
  AuditEntry,
  BackupHistory,
  BackupRecord,
  BalanceView,
  BillingCalendar,
  ChannelTestResult,
  CyclePreviewResult,
  PresetCatalog,
  RatesSyncStatus,
  RenewalMode,
  SpendingAnalytics,
  EntityType,
  Link,
  Meta,
  MetaSchema,
  NotificationChannel,
  Page,
  ReminderJob,
  Row,
  SearchResult,
  Settings,
  SpendingSummary,
  SubscriptionDetail,
  SubscriptionPage,
  TokenInfo,
  Upcoming,
  WriteResult,
} from "./types";

// 请求层：移植自 Node 版 Web 端的 lib/api.ts（提交 bf6b048）。浏览器里的 fetch 换成 Go 的 API.request：
// Go 带上设备令牌转发给服务端，把状态码和原始 JSON 交回来，页面拿不到令牌。
// 错误体与 docs/api.md 一致；请求没发出去（断网、地址错）时 code 为 "network"。

export interface FieldIssue {
  field: string;
  message: string;
}

// 后端统一错误体：{ error: { code, message, retryable, details } }
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryable: boolean;
  readonly details: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    retryable: boolean,
    details: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.retryable = retryable;
    this.details = details;
  }

  get issues(): FieldIssue[] {
    const issues = this.details.issues;
    return Array.isArray(issues) ? (issues as FieldIssue[]) : [];
  }

  get dependents(): { entity_type: string; count: number; ids: string[] }[] {
    const deps = this.details.dependents;
    return Array.isArray(deps)
      ? (deps as { entity_type: string; count: number; ids: string[] }[])
      : [];
  }
}

export type Query = Record<string, string | number | boolean | null | undefined>;

export function withQuery(path: string, query?: Query): string {
  if (!query) return path;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null || v === "") continue;
    params.set(k, String(v));
  }
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

let onUnauthorized: (() => void) | null = null;

// 最近一次请求是否连上了服务器：导航栏的连接状态用它，不另外轮询
let reachable = true;
const reachableListeners = new Set<() => void>();

function setReachable(value: boolean) {
  if (reachable === value) return;
  reachable = value;
  for (const listener of reachableListeners) listener();
}

/** 最近一次请求有没有连上服务器（断网、服务没开时为 false，下一次请求成功后恢复）。 */
export function useReachable(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      reachableListeners.add(onChange);
      return () => reachableListeners.delete(onChange);
    },
    () => reachable,
  );
}

/** 设备令牌失效（401）时调用：Go 已经删掉令牌，页面回到登录。 */
export function setUnauthorizedHandler(handler: () => void) {
  onUnauthorized = handler;
}

interface RequestOptions {
  method?: string;
  query?: Query;
  body?: unknown;
  /** 新建类请求的请求标识（Idempotency-Key） */
  idempotencyKey?: string;
  signal?: AbortSignal;
}

interface ErrorBody {
  error?: {
    code?: string;
    message?: string;
    retryable?: boolean;
    details?: Record<string, unknown>;
  };
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  if (!inMyGo) {
    throw new ApiError(0, "no_runtime", "请在 Tessera 应用里打开", false, {});
  }
  let res: { status: number; body: unknown };
  try {
    res = await API.request.with({ signal: options.signal })({
      method: options.method ?? "GET",
      path: withQuery(path, options.query),
      body: options.body,
      idempotencyKey: options.idempotencyKey,
    });
  } catch (err) {
    if (options.signal?.aborted) throw err;
    setReachable(false);
    const message = isCallError(err) ? err.message : "无法连接服务器，请检查网络或服务是否运行";
    throw new ApiError(0, "network", message, true, {});
  }
  setReachable(true);
  if (res.status >= 400) {
    const err = (res.body as ErrorBody | null)?.error;
    const apiError = new ApiError(
      res.status,
      err?.code ?? "http_error",
      err?.message ?? `请求失败（HTTP ${res.status}）`,
      err?.retryable ?? res.status >= 500,
      err?.details ?? {},
    );
    if (res.status === 401 && !path.startsWith("/api/auth/")) onUnauthorized?.();
    throw apiError;
  }
  return res.body as T;
}

// 每次新建操作生成一个请求标识：网络重试时后端不会重复创建
export function newRequestId(): string {
  return crypto.randomUUID();
}

export const api = {
  session: () =>
    request<{ authenticated: boolean; via: "app" | "cookie" | null; device_id?: string }>(
      "/api/auth/session",
    ),

  meta: () => request<Meta>("/api/meta"),

  list: <T = Row>(type: EntityType, query?: Query) =>
    request<Page<T>>(`/api/records/${type}`, { query }),
  get: <T = Row>(type: EntityType, id: string) => request<T>(`/api/records/${type}/${id}`),
  create: (type: EntityType, data: Record<string, unknown>, requestId = newRequestId()) =>
    request<WriteResult>(`/api/records/${type}`, {
      method: "POST",
      body: data,
      idempotencyKey: requestId,
    }),
  update: (type: EntityType, id: string, version: number, data: Record<string, unknown>) =>
    request<WriteResult>(`/api/records/${type}/${id}`, {
      method: "PATCH",
      body: { version, data },
    }),
  remove: (
    type: EntityType,
    id: string,
    version: number,
    mode?: "archive" | "restore" | "delete",
  ) =>
    request<WriteResult>(`/api/records/${type}/${id}`, {
      method: "DELETE",
      query: { version, mode },
    }),

  subscriptions: (query?: Query, signal?: AbortSignal) =>
    request<SubscriptionPage>("/api/subscriptions", { query, signal }),
  subscription: (id: string) => request<SubscriptionDetail>(`/api/subscriptions/${id}`),
  repriceAutoPayments: (id: string) =>
    request<{ subscription_id: string; updated: number; note: string }>(
      `/api/subscriptions/${id}/auto-payments/reprice`,
      { method: "POST" },
    ),
  setRenewal: (
    id: string,
    body: { renewal_mode: RenewalMode; version: number; checked_at?: string; note?: string },
  ) =>
    request<WriteResult & { vendor_action_performed: false }>(`/api/subscriptions/${id}/renewal`, {
      method: "POST",
      body,
      idempotencyKey: newRequestId(),
    }),
  searchServices: (query?: Query) =>
    request<Page<SearchResult> & { filters_applied: { available_only: boolean } }>(
      "/api/search/services",
      { query },
    ),
  upcoming: (days = 30) => request<Upcoming>("/api/upcoming", { query: { days } }),
  spending: (query?: Query) => request<SpendingSummary>("/api/spending", { query }),
  spendingAnalytics: (query?: Query) =>
    request<SpendingAnalytics>("/api/spending/analytics", { query }),
  /** 账单日历：month 为 YYYY-MM；events = "all" 时叠加到期等非扣费事件 */
  calendar: (query: { month: string; events?: "all" }) =>
    request<BillingCalendar>("/api/calendar", { query }),
  presets: async () => normalizePresetCatalog(await request<PresetCatalog>("/api/presets")),
  ratesStatus: () => request<RatesSyncStatus>("/api/exchange-rates/status"),
  refreshRates: () =>
    request<{
      result: { updated: number; as_of: string; source: string };
      status: RatesSyncStatus;
    }>("/api/exchange-rates/refresh", { method: "POST" }),
  cyclePreview: (body: {
    billing_cycle: string;
    billing_cycle_months?: number | null;
    cycle_anchor?: string | null;
    base_date: string;
    start_at?: string | null;
    count?: number;
  }) => request<CyclePreviewResult>("/api/cycle-preview", { method: "POST", body }),
  balances: (query: Query) => request<BalanceView[]>("/api/balances", { query }),
  recordBalance: (
    body: {
      entitlement_id: string;
      value: number | null;
      value_kind?: string;
      observed_at: string | null;
      source_note?: string | null;
    },
    requestId = newRequestId(),
  ) =>
    request<WriteResult & { is_latest: boolean }>("/api/balances", {
      method: "POST",
      body,
      idempotencyKey: requestId,
    }),

  reminderJobs: (query?: Query) => request<Page<ReminderJob>>("/api/reminder-jobs", { query }),
  retryJob: (id: string) =>
    request<ReminderJob>(`/api/reminder-jobs/${id}/retry`, { method: "POST" }),
  acknowledgeJob: (id: string) =>
    request<ReminderJob>(`/api/reminder-jobs/${id}/acknowledge`, { method: "POST" }),
  unacknowledgeJob: (id: string) =>
    request<ReminderJob>(`/api/reminder-jobs/${id}/unacknowledge`, { method: "POST" }),

  settings: () => request<Settings>("/api/settings"),
  updateSettings: (patch: Partial<Settings>) =>
    request<Settings>("/api/settings", { method: "PATCH", body: patch }),
  channels: () => request<NotificationChannel[]>("/api/notification-channels"),
  createChannel: (body: Record<string, unknown>) =>
    request<NotificationChannel>("/api/notification-channels", { method: "POST", body }),
  updateChannel: (id: string, body: Record<string, unknown>) =>
    request<NotificationChannel>(`/api/notification-channels/${id}`, { method: "PATCH", body }),
  deleteChannel: (id: string) =>
    request<{ deleted: boolean }>(`/api/notification-channels/${id}`, { method: "DELETE" }),
  testChannel: (id: string) =>
    request<ChannelTestResult>(`/api/notification-channels/${id}/test`, { method: "POST" }),
  tokens: () => request<TokenInfo[]>("/api/tokens"),
  createToken: (name: string, scope: "read" | "write") =>
    request<TokenInfo & { token: string }>("/api/tokens", {
      method: "POST",
      body: { name, scope },
    }),
  revokeToken: (id: string) => request<TokenInfo>(`/api/tokens/${id}/revoke`, { method: "POST" }),
  appDevices: () => request<AppDevice[]>("/api/app-devices"),
  revokeDevice: (id: string) =>
    request<AppDevice>(`/api/app-devices/${id}/revoke`, { method: "POST" }),
  audit: (query: Query) => request<AuditEntry[]>("/api/audit", { query }),
  /** 入口视图：订阅级入口覆盖服务级同类入口 */
  links: (query: { service_id?: string; subscription_id?: string }) =>
    request<Link[]>("/api/links", { query }),
  metaSchema: (type: EntityType) => request<MetaSchema>(`/api/meta/${type}`),
  backup: () =>
    request<{ file: string; record: BackupRecord; note: string }>("/api/backup", {
      method: "POST",
    }),
  backups: (limit?: number) => request<BackupHistory>("/api/backups", { query: { limit } }),
};
