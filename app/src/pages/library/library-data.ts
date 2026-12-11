import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { keys, useRecords } from "@/lib/queries";
import { looseMatch } from "@/lib/search";
import type {
  Account,
  Category,
  ExchangeRate,
  Link,
  Service,
  SubscriptionView,
  UseCase,
  WithUsage,
} from "@/lib/types";

// 资料页的数据：服务、账号、分类、标签、汇率都是个人台账里的小表，一次取完，在本地宽松搜索。
// 数量（账号数、订阅数、服务数）由服务端按外键计数后随记录返回（SV16），不推导任何业务状态。

/** 带使用次数的记录：每条附带 usage_counts（含已归档的引用），不用再取订阅全量来数。 */
export const useCountedRecords = <T>(
  type: "categories" | "tags" | "services" | "accounts",
  includeArchived = false,
) =>
  useRecords<WithUsage<T>>(type, {
    with_counts: true,
    include_archived: includeArchived || undefined,
  });

export const useAllAccounts = (includeArchived: boolean) =>
  useRecords<Account>("accounts", includeArchived ? { include_archived: true } : {});

export const useRates = () => useRecords<ExchangeRate>("exchange_rates");

/** 某个服务下的订阅视图（含已归档），详情栏列出来。 */
export function useServiceSubscriptions(serviceId: string | undefined, by: "service" | "account") {
  const query =
    by === "service"
      ? { service_id: serviceId, include_archived: true, limit: 100 }
      : { account_id: serviceId, include_archived: true, limit: 100 };
  return useQuery<SubscriptionView[]>({
    queryKey: keys.subscriptions(query),
    queryFn: async () => {
      const items: SubscriptionView[] = [];
      let cursor: string | null = null;
      do {
        const page = await api.subscriptions({ ...query, cursor });
        items.push(...page.items);
        cursor = page.next_cursor;
      } while (cursor);
      return items;
    },
    enabled: Boolean(serviceId),
  });
}

export const useServiceLinks = (serviceId: string | undefined) =>
  useRecords<Link>("links", { service_id: serviceId }, Boolean(serviceId));

export const useServiceUseCases = (serviceId: string | undefined) =>
  useRecords<UseCase>("use_cases", { service_id: serviceId }, Boolean(serviceId));

export function filterServices<T extends Service>(
  services: T[],
  q: string,
  categories: Map<string, Category>,
): T[] {
  return services.filter((s) =>
    looseMatch(
      [
        s.name,
        s.category_id ? categories.get(s.category_id)?.name : null,
        ...s.tags,
        s.description,
        s.notes,
      ],
      q,
    ),
  );
}

export function filterAccounts<T extends Account>(
  accounts: T[],
  q: string,
  services: Map<string, Service>,
): T[] {
  return accounts.filter((a) =>
    looseMatch(
      [a.alias, a.identifier_hint, a.workspace_name, services.get(a.service_id)?.name, a.notes],
      q,
    ),
  );
}

/** 汇率按日期从新到旧，同一天按币种排。 */
export function sortRates(rates: ExchangeRate[]): ExchangeRate[] {
  return [...rates].sort(
    (a, b) =>
      b.as_of.localeCompare(a.as_of) ||
      a.base_currency.localeCompare(b.base_currency) ||
      a.quote_currency.localeCompare(b.quote_currency),
  );
}

export function filterRates(rates: ExchangeRate[], q: string): ExchangeRate[] {
  return rates.filter((r) => looseMatch([r.base_currency, r.quote_currency, r.source], q));
}

/** 「USD-CNY」这样的预填（从花费页的「新增汇率」带过来）→ 原币和目标币。 */
export function parseRateDraft(draft: string | undefined): {
  base_currency?: string;
  quote_currency?: string;
} {
  const m = draft ? /^([A-Za-z]{3})-([A-Za-z]{3})$/.exec(draft) : null;
  if (!m) return {};
  return { base_currency: m[1]!.toUpperCase(), quote_currency: m[2]!.toUpperCase() };
}

export function byId<T extends { id: string }>(rows: T[] | undefined): Map<string, T> {
  return new Map((rows ?? []).map((r) => [r.id, r]));
}
