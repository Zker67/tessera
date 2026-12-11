import { isStatusFilter, type StatusFilter } from "./subscriptions";

// 各页地址里的查询参数（router.tsx 用这里的校验函数）。页内切换（筛选、页签、选中月份）都用
// navigate({ replace: true }) 写进地址：刷新和返回时能恢复，又不新增历史记录（zker67-ui-way「切分类塞进历史」）。

function str(v: unknown): string | undefined {
  return typeof v === "string" && v ? v : undefined;
}

function oneOf<T extends string>(v: unknown, list: readonly T[]): T | undefined {
  return list.includes(v as T) ? (v as T) : undefined;
}

// ---------- 订阅 ----------

export const SORT_KEYS = ["next_event", "title", "updated", "monthly"] as const;
export type SortKey = (typeof SORT_KEYS)[number];
export type SortDir = "asc" | "desc";

/** 每种排序依据的默认方向：下一个事件近到远，名称 A 到 Z，更新时间新到旧，月均高到低（Subnook SL2）。 */
export const DEFAULT_DIR: Record<SortKey, SortDir> = {
  next_event: "asc",
  title: "asc",
  updated: "desc",
  monthly: "desc",
};

export interface SubscriptionsSearch {
  /** 搜索词（服务端匹配名称、套餐、用途等） */
  q?: string;
  /** 状态筛选，默认全部 */
  status?: StatusFilter;
  /** 排序依据，默认下一个事件 */
  sort?: SortKey;
  /** 排序方向；省略时用该依据的默认方向 */
  dir?: SortDir;
  /** 更多筛选：分类 id、标签名、账号 id、服务 id、获得方式、续费状态、是否积分制、可用性 */
  category?: string;
  tag?: string;
  account?: string;
  service?: string;
  source?: string;
  renew?: string;
  credit?: string;
  availability?: string;
  /** 包含已归档 */
  archived?: boolean;
}

export function validateSubscriptionsSearch(s: Record<string, unknown>): SubscriptionsSearch {
  return {
    q: str(s.q),
    status: isStatusFilter(s.status) && s.status !== "all" ? s.status : undefined,
    sort: oneOf(s.sort, SORT_KEYS),
    dir: oneOf(s.dir, ["asc", "desc"] as const),
    category: str(s.category),
    tag: str(s.tag),
    account: str(s.account),
    service: str(s.service),
    source: str(s.source),
    renew: str(s.renew),
    credit: str(s.credit),
    availability: str(s.availability),
    archived: s.archived === true || s.archived === "1" ? true : undefined,
  };
}

/** 从当前地址参数里只取订阅列表的部分（打开某个订阅时保留列表的搜索和筛选）。 */
export function listSearchOf(search: Record<string, unknown>): SubscriptionsSearch {
  return validateSubscriptionsSearch(search);
}

export const DETAIL_TABS = ["overview", "balances", "payments", "more"] as const;
export type DetailTab = (typeof DETAIL_TABS)[number];

export interface SubscriptionDetailSearch {
  /** 详情的分段：概况 / 权益与余额 / 付款 / 更多 */
  tab?: DetailTab;
}

export function validateDetailSearch(s: Record<string, unknown>): SubscriptionDetailSearch {
  return { tab: oneOf(s.tab, DETAIL_TABS) };
}

// ---------- 花费 ----------

export interface SpendingSearch {
  /** 24 个月柱状图上选中的月份 YYYY-MM，再点一次取消；不在 24 个月内时按未选处理 */
  month?: string;
}

export function validateSpendingSearch(s: Record<string, unknown>): SpendingSearch {
  const m = str(s.month);
  return { month: m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : undefined };
}

// ---------- 账单日历 ----------

export interface CalendarSearch {
  /** 看哪个月 YYYY-MM，默认本月 */
  month?: string;
  /** 选中的日期 YYYY-MM-DD，默认今天（不在这个月时取第一个有账单的日子） */
  day?: string;
  /** all：叠加到期、取消截止等非扣费事件 */
  events?: "all";
}

export function validateCalendarSearch(s: Record<string, unknown>): CalendarSearch {
  const m = str(s.month);
  const d = str(s.day);
  return {
    month: m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : undefined,
    day: d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : undefined,
    events: s.events === "all" ? "all" : undefined,
  };
}

// ---------- 资料 ----------

export const LIBRARY_TABS = ["services", "accounts", "categories", "rates"] as const;
export type LibraryTab = (typeof LIBRARY_TABS)[number];

export interface LibrarySearch {
  tab?: LibraryTab;
  q?: string;
  /** 选中的对象（服务、账号等）的 id：桌面显示在右侧详情栏 */
  id?: string;
}

export function validateLibrarySearch(s: Record<string, unknown>): LibrarySearch {
  return { tab: oneOf(s.tab, LIBRARY_TABS), q: str(s.q), id: str(s.id) };
}

// ---------- 设置 / 我的 ----------

export const SETTINGS_SECTIONS = [
  "connection",
  "reminders",
  "tokens",
  "preferences",
  "data",
  "updates",
] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

export interface SettingsSearch {
  section?: SettingsSection;
}

export function validateSettingsSearch(s: Record<string, unknown>): SettingsSearch {
  return { section: oneOf(s.section, SETTINGS_SECTIONS) };
}

// ---------- 搜索（手机全屏） ----------

export interface SearchPageSearch {
  q?: string;
}

export function validateSearchPageSearch(s: Record<string, unknown>): SearchPageSearch {
  return { q: str(s.q) };
}
