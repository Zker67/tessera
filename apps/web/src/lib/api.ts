import type {
  AuditEntry,
  BalanceView,
  EntityType,
  Meta,
  Page,
  ReminderJob,
  Row,
  SearchResult,
  Settings,
  SpendingSummary,
  SubscriptionDetail,
  SubscriptionView,
  TokenInfo,
  Upcoming,
  WriteResult,
} from "./types";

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

type Query = Record<string, string | number | boolean | null | undefined>;

function withQuery(path: string, query?: Query): string {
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

export function setUnauthorizedHandler(handler: () => void) {
  onUnauthorized = handler;
}

interface RequestOptions {
  method?: string;
  query?: Query;
  body?: unknown;
  headers?: Record<string, string>;
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json", ...options.headers };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  let res: Response;
  try {
    res = await fetch(withQuery(path, options.query), {
      method: options.method ?? "GET",
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      credentials: "same-origin",
    });
  } catch {
    throw new ApiError(0, "network", "无法连接服务器，请检查网络或服务是否运行", true, {});
  }
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const err = (
      data as {
        error?: {
          code?: string;
          message?: string;
          retryable?: boolean;
          details?: Record<string, unknown>;
        };
      } | null
    )?.error;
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
  return data as T;
}

// 每次新建操作生成一个请求标识：网络重试时后端不会重复创建
export function newRequestId(): string {
  return crypto.randomUUID();
}

export const api = {
  session: () => request<{ authenticated: boolean }>("/api/auth/session"),
  login: (password: string) =>
    request<{ authenticated: boolean }>("/api/auth/login", { method: "POST", body: { password } }),
  logout: () => request<{ authenticated: boolean }>("/api/auth/logout", { method: "POST" }),

  meta: () => request<Meta>("/api/meta"),

  list: <T = Row>(type: EntityType, query?: Query) =>
    request<Page<T>>(`/api/records/${type}`, { query }),
  get: <T = Row>(type: EntityType, id: string) => request<T>(`/api/records/${type}/${id}`),
  create: (type: EntityType, data: Record<string, unknown>, requestId = newRequestId()) =>
    request<WriteResult>(`/api/records/${type}`, {
      method: "POST",
      body: data,
      headers: { "Idempotency-Key": requestId },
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

  subscriptions: (query?: Query) =>
    request<Page<SubscriptionView>>("/api/subscriptions", { query }),
  subscription: (id: string) => request<SubscriptionDetail>(`/api/subscriptions/${id}`),
  setRenewal: (
    id: string,
    body: { auto_renew: string; version: number; checked_at?: string; note?: string },
  ) =>
    request<WriteResult & { vendor_action_performed: false }>(`/api/subscriptions/${id}/renewal`, {
      method: "POST",
      body,
      headers: { "Idempotency-Key": newRequestId() },
    }),
  searchServices: (query?: Query) =>
    request<Page<SearchResult> & { filters_applied: { available_only: boolean } }>(
      "/api/search/services",
      { query },
    ),
  upcoming: (days = 30) => request<Upcoming>("/api/upcoming", { query: { days } }),
  spending: (query?: Query) => request<SpendingSummary>("/api/spending", { query }),
  balances: (query: Query) => request<BalanceView[]>("/api/balances", { query }),
  recordBalance: (body: {
    entitlement_id: string;
    value: number | null;
    value_kind?: string;
    observed_at: string | null;
    source_note?: string | null;
  }) =>
    request<WriteResult & { is_latest: boolean }>("/api/balances", {
      method: "POST",
      body,
      headers: { "Idempotency-Key": newRequestId() },
    }),

  reminderJobs: (query?: Query) => request<Page<ReminderJob>>("/api/reminder-jobs", { query }),
  retryJob: (id: string) =>
    request<ReminderJob>(`/api/reminder-jobs/${id}/retry`, { method: "POST" }),
  acknowledgeJob: (id: string) =>
    request<ReminderJob>(`/api/reminder-jobs/${id}/acknowledge`, { method: "POST" }),

  settings: () => request<Settings>("/api/settings"),
  updateSettings: (patch: Partial<Omit<Settings, "ntfy_configured">>) =>
    request<Settings>("/api/settings", { method: "PATCH", body: patch }),
  tokens: () => request<TokenInfo[]>("/api/tokens"),
  createToken: (name: string, scope: "read" | "write") =>
    request<TokenInfo & { token: string }>("/api/tokens", {
      method: "POST",
      body: { name, scope },
    }),
  revokeToken: (id: string) => request<TokenInfo>(`/api/tokens/${id}/revoke`, { method: "POST" }),
  audit: (query: Query) => request<AuditEntry[]>("/api/audit", { query }),
  backup: () => request<{ file: string; note: string }>("/api/backup", { method: "POST" }),
};
