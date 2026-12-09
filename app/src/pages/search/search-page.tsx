import { useEffect, useRef, useState, type ReactNode } from "react";
import { getRouteApi, useNavigate, useRouter } from "@tanstack/react-router";
import { ArrowLeft, Boxes, LoaderCircle, Plus, Ticket } from "lucide-react";
import { ServiceMark } from "@/components/service-icon/service-icon";
import { Badge } from "@/components/ui/badge";
import { IconButton } from "@/components/ui/icon-button";
import { SearchInput } from "@/components/ui/input";
import { toTicket } from "@/components/ticket/ticket";
import { todayIso } from "@/lib/format";
import { useDebounced } from "@/lib/hooks";
import { useOverlay } from "@/lib/overlay";
import { serviceHint, useGlobalSearch } from "./search-data";

// 手机的全屏搜索（/search）：输入框自动聚焦，结果分「订阅」「服务」两组，末尾固定「新建订阅「q」」。
// 搜索词写进地址（replace），打开结果后按返回键回到这里，结果还在。回车打开第一条（输入法组字时不触发）。

const route = getRouteApi("/app/search");

export function SearchPage() {
  const search = route.useSearch();
  const navigate = useNavigate();
  const router = useRouter();
  const creating = useOverlay("new");
  const [text, setText] = useState(search.q ?? "");
  const q = useDebounced(text.trim(), 250);
  const result = useGlobalSearch(q, true);
  const inputRef = useRef<HTMLInputElement>(null);
  const today = todayIso();

  useEffect(() => {
    if ((search.q ?? "") === q) return;
    void navigate({ to: "/search", search: { q: q || undefined }, replace: true });
  }, [q, search.q, navigate]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  function back() {
    const state = router.history.location.state as { __TSR_index?: number };
    if ((state.__TSR_index ?? 0) > 0) router.history.back();
    else void navigate({ to: "/subscriptions", replace: true });
  }

  const openSub = (id: string) => void navigate({ to: "/subscriptions/$id", params: { id } });
  const openService = (id: string) =>
    void navigate({ to: "/library", search: { tab: "services", id } });
  const first = result.subscriptions[0]
    ? () => openSub(result.subscriptions[0]!.id)
    : result.services[0]
      ? () => openService(result.services[0]!.service.id)
      : null;
  const empty = result.settled && !result.subscriptions.length && !result.services.length;

  return (
    <div className="grid gap-3">
      <div className="sticky top-0 z-10 -mx-4 flex items-center gap-1 bg-bg pt-1 pr-4 pb-2 pl-2">
        <IconButton icon={ArrowLeft} label="返回" onClick={back} />
        <search className="min-w-0 flex-1">
          <SearchInput
            ref={inputRef}
            value={text}
            onValueChange={setText}
            placeholder="搜索"
            title="按名称、套餐、用途搜索订阅和服务"
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              first?.();
            }}
          />
        </search>
        {result.loading && (
          <LoaderCircle aria-hidden className="mr-2 size-4 shrink-0 animate-spin text-ink-3" />
        )}
      </div>

      {q && (
        <div className="grid gap-4" aria-live="polite">
          {result.subscriptions.length > 0 && (
            <ResultGroup title="订阅" icon={Ticket}>
              {result.subscriptions.map((sub) => {
                const t = toTicket(sub, today);
                return (
                  <ResultRow
                    key={sub.id}
                    mark={
                      <ServiceMark name={t.name} iconKey={t.iconKey} brandColor={t.brandColor} />
                    }
                    title={t.name}
                    detail={t.plan}
                    hint={t.event ? `${t.event.label} ${t.event.date}，${t.price}` : t.price}
                    trailing={
                      t.stamp && (
                        <Badge tone={t.stamp.kind === "review" ? "bad" : "neutral"}>
                          {t.stamp.text}
                        </Badge>
                      )
                    }
                    onClick={() => openSub(sub.id)}
                  />
                );
              })}
            </ResultGroup>
          )}
          {result.services.length > 0 && (
            <ResultGroup title="服务" icon={Boxes}>
              {result.services.map((r) => (
                <ResultRow
                  key={r.service.id}
                  mark={
                    <ServiceMark
                      name={r.service.name}
                      iconKey={r.service.icon_key}
                      brandColor={r.service.brand_color}
                    />
                  }
                  title={r.service.name}
                  detail={r.service.category_name}
                  hint={serviceHint(r)}
                  onClick={() => openService(r.service.id)}
                />
              ))}
            </ResultGroup>
          )}
          {empty && <p className="px-1 text-[15px] text-ink-2">没有找到「{q}」</p>}
          <button
            type="button"
            onClick={() => creating.show(q)}
            className="flex min-h-[56px] items-center gap-3 rounded-[16px] bg-card px-3 text-left font-medium transition-colors duration-120 ease-ui active:bg-sunk"
          >
            <span className="grid size-[34px] place-items-center rounded-[9px] bg-sunk text-ink-2">
              <Plus aria-hidden className="size-[18px]" />
            </span>
            新建订阅「{q}」
          </button>
        </div>
      )}
    </div>
  );
}

function ResultGroup({
  title,
  icon: Icon,
  children,
}: {
  title: string;
  icon: typeof Ticket;
  children: ReactNode;
}) {
  return (
    <section className="grid gap-1.5">
      <h2 className="flex items-center gap-1.5 px-1 text-[13px] font-medium text-ink-3">
        <Icon aria-hidden className="size-4" />
        {title}
      </h2>
      <div className="grid gap-0.5 rounded-[16px] bg-card p-1">{children}</div>
    </section>
  );
}

function ResultRow({
  mark,
  title,
  detail,
  hint,
  trailing,
  onClick,
}: {
  mark: ReactNode;
  title: string;
  detail?: string | null;
  hint?: string;
  trailing?: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-[60px] items-center gap-3 rounded-[12px] px-2.5 py-2 text-left transition-colors duration-120 ease-ui active:bg-sunk"
    >
      {mark}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[15px]">
          {title}
          {detail && <span className="ml-1.5 text-ink-3">{detail}</span>}
        </span>
        {hint && <span className="truncate text-[12.5px] text-ink-3">{hint}</span>}
      </span>
      {trailing}
    </button>
  );
}
