import { useCallback, type ReactNode } from "react";
import { getRouteApi, useNavigate, useRouter } from "@tanstack/react-router";
import { cn } from "cn";
import {
  Archive,
  ArrowLeft,
  CloudOff,
  FilterX,
  Plus,
  RotateCw,
  X,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import { SearchInput } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { useDesktopLayout } from "@/lib/platform";
import { errorMessage } from "@/lib/queries";
import type { LibraryTab } from "@/lib/search-params";

// 资料页共用的骨架：一行工具条（左边数量、中间搜索、右边「包含已归档」和新建）、
// 桌面的表格 + 可关闭的详情栏、手机的列表行和全屏详情。

const route = getRouteApi("/app/library");

/** 资料页的地址状态：页签、搜索词、选中的对象。页内切换都用 replace，不新增历史。 */
export function useLibraryState() {
  const search = route.useSearch();
  const navigate = useNavigate();
  const router = useRouter();
  const desktop = useDesktopLayout();
  const tab: LibraryTab = search.tab ?? "services";

  const setTab = useCallback(
    (next: LibraryTab) => void navigate({ to: "/library", search: { tab: next }, replace: true }),
    [navigate],
  );
  const setQ = useCallback(
    (q: string) =>
      void navigate({
        to: "/library",
        search: { tab: search.tab, id: search.id, q: q || undefined },
        replace: true,
      }),
    [navigate, search.tab, search.id],
  );
  // 手机上打开详情是一个新页面（返回键回到列表）；桌面上只是换选中项
  const select = useCallback(
    (id: string) =>
      void navigate({
        to: "/library",
        search: { tab: search.tab, q: search.q, id },
        replace: desktop,
      }),
    [navigate, desktop, search.tab, search.q],
  );
  const close = useCallback(() => {
    const state = router.history.location.state as { __TSR_index?: number };
    if (!desktop && (state.__TSR_index ?? 0) > 0) {
      router.history.back();
      return;
    }
    void navigate({
      to: "/library",
      search: { tab: search.tab, q: search.q },
      replace: true,
    });
  }, [router, navigate, desktop, search.tab, search.q]);

  return { tab, q: search.q ?? "", id: search.id, desktop, setTab, setQ, select, close };
}

export type LibraryState = ReturnType<typeof useLibraryState>;

export function Toolbar({
  count,
  unit,
  q,
  onQ,
  placeholder,
  archived,
  onArchived,
  createLabel,
  onCreate,
}: {
  count: number | undefined;
  unit: string;
  q: string;
  onQ: (q: string) => void;
  placeholder: string;
  archived?: boolean;
  onArchived?: (value: boolean) => void;
  createLabel: string;
  onCreate: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 desk:flex-nowrap">
      <span className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-sunk px-3 text-[13px] text-ink-2">
        <span className="num text-[16px] text-ink">{count ?? "—"}</span>
        {unit}
      </span>
      <search className="order-last w-full min-w-0 desk:order-none desk:flex-1">
        <SearchInput
          value={q}
          onValueChange={onQ}
          placeholder={placeholder}
          frameClassName="desk:max-w-[420px] desk:mx-auto"
        />
      </search>
      <span className="flex-1 desk:hidden" />
      {onArchived && (
        <label className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-[8px] px-2 text-[14px] text-ink-2 hover:bg-sunk desk:text-[13px]">
          <Archive aria-hidden className="size-4" />
          包含已归档
          <Switch
            aria-label="包含已归档"
            checked={archived ?? false}
            onCheckedChange={onArchived}
          />
        </label>
      )}
      <Button variant="primary" size="sm" icon={Plus} onClick={onCreate}>
        {createLabel}
      </Button>
    </div>
  );
}

/** 搜索没有结果：表格正中放「清除筛选」和「新建「q」」（搜不到时直接新建）。 */
export function NoMatch({
  q,
  onClear,
  onCreate,
  createLabel,
}: {
  q: string;
  onClear: () => void;
  onCreate?: () => void;
  createLabel?: string;
}) {
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-10 text-center text-ink-2">
      <p className="text-[15px] desk:text-[14px]">没有找到「{q}」</p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button icon={FilterX} onClick={onClear}>
          清除筛选
        </Button>
        {onCreate && (
          <Button variant="primary" icon={Plus} onClick={onCreate}>
            {createLabel ?? `新建「${q}」`}
          </Button>
        )}
      </div>
    </div>
  );
}

/** 一个页签的主体：桌面是表格栏 + 详情栏（选中时才出现），手机是列表或全屏详情。 */
export function MasterDetail({
  state,
  toolbar,
  list,
  detail,
  loading,
}: {
  state: LibraryState;
  toolbar: ReactNode;
  list: ReactNode;
  /** 选中对象的详情；没有选中或这一页签没有详情时为 null */
  detail: ReactNode | null;
  loading: boolean;
}) {
  if (!state.desktop) {
    if (detail) return <div className="grid gap-3">{detail}</div>;
    return (
      <div className="grid gap-3">
        {toolbar}
        {loading ? <ListSkeleton /> : list}
      </div>
    );
  }
  return (
    <div className={cn("grid min-h-0 flex-1", detail && "grid-cols-[minmax(0,1fr)_400px]")}>
      <div className="flex min-h-0 flex-col">
        <div className="shrink-0 border-b border-line px-5 py-3">{toolbar}</div>
        <div className="min-h-0 flex-1 overflow-y-auto">{loading ? <TableSkeleton /> : list}</div>
      </div>
      {detail && (
        <aside aria-label="详情" className="min-h-0 overflow-y-auto border-l border-line bg-bg">
          {detail}
        </aside>
      )}
    </div>
  );
}

/** 详情栏的标题行：名字 + 操作按钮紧跟在后；桌面右上角关闭，手机左边返回。 */
export function DetailHeader({
  title,
  leading,
  badges,
  actions,
  onClose,
}: {
  title: string;
  leading?: ReactNode;
  badges?: ReactNode;
  actions?: ReactNode;
  onClose: () => void;
}) {
  const desktop = useDesktopLayout();
  return (
    <div className="grid gap-3">
      <div className="flex items-start gap-2">
        {!desktop && (
          <IconButton icon={ArrowLeft} label="返回" onClick={onClose} className="-ml-2" />
        )}
        <div className="flex min-w-0 flex-1 items-center gap-2 pt-1.5 desk:pt-0.5">
          {leading}
          <h2 className="min-w-0 truncate text-[20px] font-bold desk:text-[19px]">{title}</h2>
          {badges}
        </div>
        {desktop && <IconButton icon={X} label="关闭详情" onClick={onClose} />}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

/** 详情里的一个小节：图标 + 标题 + 数量，右侧「新建」。 */
export function DetailSection({
  icon: Icon,
  title,
  count,
  onAdd,
  addLabel = "新建",
  children,
}: {
  icon: LucideIcon;
  title: string;
  count?: number;
  onAdd?: () => void;
  addLabel?: string;
  children: ReactNode;
}) {
  return (
    <section className="grid gap-1.5 rounded-[16px] bg-card p-3">
      <div className="flex min-h-8 items-center gap-2 px-1">
        <Icon aria-hidden className="size-[18px] text-ink-2" />
        <h3 className="text-[14.5px] font-[650]">{title}</h3>
        {count !== undefined && <span className="num text-[16px] text-ink-3">{count}</span>}
        <span className="flex-1" />
        {onAdd && (
          <Button variant="ghost" size="sm" icon={Plus} onClick={onAdd}>
            {addLabel}
          </Button>
        )}
      </div>
      {children}
    </section>
  );
}

/** 详情小节里的一行：内容 + 行尾操作（固定在右侧，一直显示）。 */
export function ItemRow({
  icon: Icon,
  leading,
  title,
  sub,
  trailing,
  onClick,
  muted,
}: {
  icon?: LucideIcon;
  leading?: ReactNode;
  title: ReactNode;
  sub?: ReactNode;
  trailing?: ReactNode;
  onClick?: () => void;
  muted?: boolean;
}) {
  const body = (
    <>
      {leading ??
        (Icon && (
          <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-sunk text-ink-2">
            <Icon aria-hidden className="size-[18px]" />
          </span>
        ))}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[15px] desk:text-[14px]">{title}</span>
        {sub && <span className="truncate text-[12.5px] text-ink-3">{sub}</span>}
      </span>
    </>
  );
  return (
    <div
      className={cn(
        "flex min-h-[52px] items-center gap-2 rounded-[12px] pr-1",
        muted && "opacity-60",
      )}
    >
      {onClick ? (
        <button
          type="button"
          onClick={onClick}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-[12px] px-2 py-1.5 text-left transition-colors duration-120 ease-ui hover:bg-sunk focus-visible:outline-2 focus-visible:outline-ink"
        >
          {body}
        </button>
      ) : (
        <div className="flex min-w-0 flex-1 items-center gap-3 px-2 py-1.5">{body}</div>
      )}
      {trailing && <div className="flex shrink-0 items-center gap-0.5">{trailing}</div>}
    </div>
  );
}

/** 手机列表：圆角卡片里的一组行。 */
export function MobileList({ children }: { children: ReactNode }) {
  return <div className="grid gap-0.5 rounded-[16px] bg-card p-1">{children}</div>;
}

export function EmptyTab({
  icon,
  text,
  action,
  onAction,
}: {
  icon: LucideIcon;
  text: string;
  action: string;
  onAction: () => void;
}) {
  return (
    <EmptyState
      icon={icon}
      text={text}
      className="py-16"
      action={{ label: action, icon: Plus, onClick: onAction }}
    />
  );
}

function TableSkeleton() {
  return (
    <div className="grid" aria-busy>
      <div className="h-10 border-b border-line bg-sunk" />
      {Array.from({ length: 8 }, (_, i) => (
        <div
          key={i}
          className="flex h-[45px] items-center gap-4 border-b border-line bg-card px-3.5"
        >
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-4 w-24" />
          <span className="flex-1" />
          <Skeleton className="h-4 w-10" />
        </div>
      ))}
    </div>
  );
}

function ListSkeleton() {
  return (
    <div className="grid gap-0.5 rounded-[16px] bg-card p-1" aria-busy>
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="flex h-[60px] items-center gap-3 px-3">
          <Skeleton className="size-9 rounded-[10px]" />
          <div className="grid flex-1 gap-1.5">
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-3 w-24" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** 表格里的数字列（数量）：0 也显示，淡色。 */
/** 计数；value 为 undefined 表示没加载到（显示「—」，不当成 0）。 */
export function CountCell({ value, icon: Icon }: { value: number | undefined; icon?: LucideIcon }) {
  return (
    <span
      className={cn("inline-flex items-center gap-1", (value ?? 0) === 0 && "text-ink-3")}
      title={value === undefined ? "没有加载到" : undefined}
    >
      {Icon && <Icon aria-hidden className="size-3.5 text-ink-3" />}
      <span className="num text-[16px]">{value ?? "—"}</span>
    </span>
  );
}

/** 列表没加载到（服务器连不上等）：说明原因并给重试，不显示成「还没有……」。 */
export function LoadError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <EmptyState
      icon={CloudOff}
      text={errorMessage(error)}
      className="py-16"
      action={{ label: "重试", icon: RotateCw, variant: "secondary", onClick: onRetry }}
    />
  );
}
