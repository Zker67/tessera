import { useEffect, useState } from "react";
import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import { useInfiniteQuery } from "@tanstack/react-query";
import { FilterIcon, PlusIcon, SearchIcon, XIcon } from "lucide-react";
import { cn } from "cn";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Collapsible, CollapsibleContent } from "@/components/ui/collapsible";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  AvailabilityBadge,
  DateText,
  EmptyState,
  EnumBadge,
  ErrorState,
  LoadingBlock,
  MoneyText,
  PageHeader,
  Pill,
} from "@/components/common";
import type { SubscriptionSearch } from "@/router";
import { api } from "@/lib/api";
import { label, options } from "@/lib/labels";
import { keys, useCategories, useServices, useTags } from "@/lib/queries";
import type { SubscriptionView } from "@/lib/types";

const route = getRouteApi("/_app/subscriptions");
const ALL = "__all__";

const SORTS = [
  { value: "title", label: "按标题" },
  { value: "next_event", label: "按下一事件" },
  { value: "updated", label: "最近更新" },
];

function toQuery(search: SubscriptionSearch) {
  const { needs_attention, include_archived, ...rest } = search;
  return {
    ...rest,
    needs_attention: needs_attention === "1" ? true : undefined,
    include_archived: include_archived === "1" ? true : undefined,
  };
}

export function SubscriptionsPage() {
  const search = route.useSearch();
  const navigate = useNavigate({ from: "/subscriptions" });
  const [text, setText] = useState(search.q ?? "");
  const filterKeys = [
    "availability",
    "usage_status",
    "auto_renew",
    "source_type",
    "credit_based",
    "category_id",
    "tag",
    "service_id",
    "needs_attention",
    "include_archived",
  ] as const;
  const activeFilters = filterKeys.filter((k) => search[k]).length;
  const [showFilters, setShowFilters] = useState(activeFilters > 0);

  const setSearch = (patch: Partial<SubscriptionSearch>) =>
    navigate({ search: (prev) => ({ ...prev, ...patch }), replace: true });

  // 输入停顿后再写入 URL，避免每个字符都发请求
  useEffect(() => {
    const value = text.trim() || undefined;
    if (value === search.q) return;
    const timer = setTimeout(() => setSearch({ q: value }), 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  const query = toQuery(search);
  const list = useInfiniteQuery({
    queryKey: keys.subscriptions(query),
    queryFn: ({ pageParam }) => api.subscriptions({ ...query, cursor: pageParam, limit: 50 }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const total = list.data?.pages[0]?.total;

  return (
    <>
      <PageHeader
        title="订阅"
        description="所有订阅、权益包、赠送和试用"
        actions={
          <Link to="/subscriptions/new" className={buttonVariants()}>
            <PlusIcon />
            新建订阅
          </Link>
        }
      />

      <div className="mb-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-0 flex-1 basis-60">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="搜索服务、套餐、账号、用途…"
              aria-label="搜索订阅"
              className="pl-8"
            />
          </div>
          <Button
            variant={showFilters ? "secondary" : "outline"}
            onClick={() => setShowFilters((v) => !v)}
            aria-expanded={showFilters}
          >
            <FilterIcon />
            筛选
            {activeFilters > 0 && (
              <span className="rounded-full bg-primary px-1.5 text-[11px] text-primary-foreground">
                {activeFilters}
              </span>
            )}
          </Button>
          <FilterSelect
            label="排序"
            value={search.sort ?? "title"}
            items={SORTS}
            onChange={(v) => setSearch({ sort: v === "title" ? undefined : v })}
            hideAll
          />
        </div>
        <Collapsible open={showFilters} onOpenChange={setShowFilters}>
          <CollapsibleContent>
            <Filters search={search} setSearch={setSearch} />
          </CollapsibleContent>
        </Collapsible>
      </div>

      <p className="mb-2 text-sm text-muted-foreground" aria-live="polite">
        {total === undefined
          ? "加载中…"
          : `共 ${total} 条${items.length < total ? `，已显示 ${items.length} 条` : ""}`}
      </p>

      {list.isPending ? (
        <LoadingBlock rows={6} />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => list.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          title={activeFilters > 0 || search.q ? "没有符合条件的订阅" : "还没有订阅"}
          description={
            activeFilters > 0 || search.q ? "试试放宽筛选条件" : "先新建一条，只需要选择服务"
          }
        />
      ) : (
        <>
          <DesktopTable items={items} />
          <MobileCards items={items} />
          {list.hasNextPage && (
            <div className="mt-4 flex justify-center">
              <Button
                variant="outline"
                onClick={() => list.fetchNextPage()}
                disabled={list.isFetchingNextPage}
              >
                {list.isFetchingNextPage
                  ? "加载中…"
                  : `加载更多（还有 ${(total ?? 0) - items.length} 条）`}
              </Button>
            </div>
          )}
        </>
      )}
    </>
  );
}

function Filters({
  search,
  setSearch,
}: {
  search: SubscriptionSearch;
  setSearch: (patch: Partial<SubscriptionSearch>) => void;
}) {
  const services = useServices();
  const categories = useCategories();
  const tags = useTags();
  const enumFilter = (key: keyof SubscriptionSearch, group: string, text: string) => (
    <FilterSelect
      label={text}
      value={search[key]}
      items={options(group)}
      onChange={(v) => setSearch({ [key]: v })}
    />
  );
  return (
    <div className="grid gap-3 rounded-lg border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4">
      {enumFilter("availability", "availability", "可用性")}
      {enumFilter("usage_status", "usage_status", "使用状态")}
      {enumFilter("auto_renew", "auto_renew", "自动续费")}
      {enumFilter("source_type", "source_type", "获得方式")}
      {enumFilter("credit_based", "credit_based", "积分制")}
      <FilterSelect
        label="服务"
        value={search.service_id}
        items={(services.data ?? []).map((s) => ({ value: s.id, label: s.name }))}
        onChange={(v) => setSearch({ service_id: v })}
      />
      <FilterSelect
        label="分类"
        value={search.category_id}
        items={(categories.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
        onChange={(v) => setSearch({ category_id: v })}
      />
      <FilterSelect
        label="标签"
        value={search.tag}
        items={(tags.data ?? []).map((t) => ({ value: t.name, label: t.name }))}
        onChange={(v) => setSearch({ tag: v })}
      />
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 sm:col-span-2 lg:col-span-4">
        <label className="flex items-center gap-2 text-sm">
          <Checkbox
            checked={search.needs_attention === "1"}
            onCheckedChange={(c) => setSearch({ needs_attention: c ? "1" : undefined })}
          />
          只看需要核对的
        </label>
        <label className="flex items-center gap-2 text-sm">
          <Checkbox
            checked={search.include_archived === "1"}
            onCheckedChange={(c) => setSearch({ include_archived: c ? "1" : undefined })}
          />
          包含已归档
        </label>
        <Button
          variant="ghost"
          size="sm"
          className="ml-auto"
          onClick={() =>
            setSearch({
              availability: undefined,
              usage_status: undefined,
              auto_renew: undefined,
              source_type: undefined,
              credit_based: undefined,
              service_id: undefined,
              category_id: undefined,
              tag: undefined,
              needs_attention: undefined,
              include_archived: undefined,
            })
          }
        >
          <XIcon />
          清除筛选
        </Button>
      </div>
    </div>
  );
}

function FilterSelect({
  label: text,
  value,
  items,
  onChange,
  hideAll,
}: {
  label: string;
  value: string | undefined;
  items: { value: string; label: string }[];
  onChange: (value: string | undefined) => void;
  hideAll?: boolean;
}) {
  const all = hideAll ? items : [{ value: ALL, label: `全部` }, ...items];
  const id = `filter-${text}`;
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", hideAll && "flex-row items-center gap-2")}>
      <Label htmlFor={id} className={cn("text-xs text-muted-foreground", hideAll && "sr-only")}>
        {text}
      </Label>
      <Select
        items={all}
        value={value ?? ALL}
        onValueChange={(v) => onChange(v === ALL || v === null ? undefined : String(v))}
      >
        <SelectTrigger id={id} className={hideAll ? "w-36" : "w-full"}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {all.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function NextEvent({ s }: { s: SubscriptionView }) {
  if (!s.next_event) return <span className="text-muted-foreground">无已知事件</span>;
  return (
    <span className="flex flex-col">
      <span className="text-xs text-muted-foreground">{s.next_event.label}</span>
      <DateText value={s.next_event.at} />
    </span>
  );
}

function Monthly({ s }: { s: SubscriptionView }) {
  const m = s.monthly_equivalent;
  if (m.basis === "included_in_parent")
    return <span className="text-muted-foreground">由权益包承担</span>;
  if (m.amount === null)
    return <span className="text-muted-foreground">{label("monthly_basis", m.basis)}</span>;
  return <MoneyText amount={m.amount} currency={m.currency} />;
}

function DesktopTable({ items }: { items: SubscriptionView[] }) {
  return (
    <div className="hidden overflow-hidden rounded-xl border bg-card md:block">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="pl-4">订阅</TableHead>
            <TableHead>可用性</TableHead>
            <TableHead>使用状态</TableHead>
            <TableHead>自动续费</TableHead>
            <TableHead>下一事件</TableHead>
            <TableHead className="pr-4 text-right">月均</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((s) => (
            <TableRow key={s.id} className={cn(s.archived_at && "opacity-60")}>
              <TableCell className="max-w-72 pl-4">
                <Link
                  to="/subscriptions/$id"
                  params={{ id: s.id }}
                  className="block truncate font-medium hover:underline"
                >
                  {s.title}
                </Link>
                <span className="block truncate text-xs text-muted-foreground">
                  {s.account?.alias ?? "未关联账号"}
                  {s.parent && ` · 来自 ${s.parent.title}`}
                  {s.archived_at && " · 已归档"}
                </span>
              </TableCell>
              <TableCell>
                <span className="flex flex-col items-start gap-1">
                  <AvailabilityBadge value={s.availability} />
                  {s.attention.length > 0 && (
                    <span className="text-xs text-status-warn">{s.attention.length} 项待核对</span>
                  )}
                </span>
              </TableCell>
              <TableCell>
                <EnumBadge group="usage_status" value={s.usage_status} />
              </TableCell>
              <TableCell>
                <EnumBadge group="auto_renew" value={s.auto_renew} />
              </TableCell>
              <TableCell>
                <NextEvent s={s} />
              </TableCell>
              <TableCell className="pr-4 text-right">
                <Monthly s={s} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function MobileCards({ items }: { items: SubscriptionView[] }) {
  return (
    <ul className="flex flex-col gap-2 md:hidden">
      {items.map((s) => (
        <li key={s.id}>
          <Link
            to="/subscriptions/$id"
            params={{ id: s.id }}
            className={cn(
              "block rounded-xl border bg-card p-4 active:bg-muted",
              s.archived_at && "opacity-60",
            )}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate font-medium">{s.title}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {s.account?.alias ?? "未关联账号"}
                  {s.archived_at && " · 已归档"}
                </p>
              </div>
              <AvailabilityBadge value={s.availability} />
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              <EnumBadge group="usage_status" value={s.usage_status} />
              <EnumBadge group="auto_renew" value={s.auto_renew} />
              {s.attention.length > 0 && <Pill tone="warn">{s.attention.length} 项待核对</Pill>}
            </div>
            <div className="mt-3 flex items-end justify-between gap-2 text-sm">
              <NextEvent s={s} />
              <Monthly s={s} />
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}
