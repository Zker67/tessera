import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { cn } from "cn";
import { ChevronDown, ListOrdered } from "lucide-react";
import { ServiceIcon } from "@/components/service-icon/service-icon";
import { Panel } from "@/components/ui/panel";
import { Skeleton } from "@/components/ui/skeleton";
import { Tip } from "@/components/ui/tooltip";
import { approxText, compactMoney } from "@/lib/format";
import type { AnalyticsSubscription } from "@/lib/types";
import { UNKNOWN_CURRENCY, categoryColor, type Range } from "./analytics-data";

// 花费排行（.ui/components.md「花费排行」）：当前范围（某个月或未来一年）里每个订阅的花费，
// 服务端已按换算金额从大到小排好。默认前 10 名，可展开全部；点一行打开订阅详情。
// 原币金额照写，换算额写「≈ CN¥xx」（原币就是展示币种时不重复）；缺汇率的写明不估算，不画占比条。

const TOP = 10;

export function SpendingRanking({ range, className }: { range: Range | null; className?: string }) {
  const navigate = useNavigate();
  const [all, setAll] = useState(false);
  const items = range?.breakdown.by_subscription ?? [];
  const shown = all ? items : items.slice(0, TOP);
  const open = (id: string) => void navigate({ to: "/subscriptions/$id", params: { id } });

  return (
    <Panel
      title="花费排行"
      icon={ListOrdered}
      count={range ? items.length : undefined}
      className={className}
      tag={
        range && (
          <span className="ml-1 rounded-[6px] bg-sunk px-1.5 text-[13px] whitespace-nowrap text-ink-2">
            {range.label}
          </span>
        )
      }
    >
      {!range ? (
        <div className="grid gap-2">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-12" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <p className="py-2 text-[14px] text-ink-3">{range.label}没有花费</p>
      ) : (
        <div className="grid gap-1">
          <ol className="grid">
            {shown.map((item, i) => (
              <RankRow key={item.subscription_id} rank={i + 1} item={item} onOpen={open} />
            ))}
          </ol>
          {items.length > TOP && (
            <button
              type="button"
              aria-expanded={all}
              onClick={() => setAll(!all)}
              className="-ml-1.5 inline-flex h-9 w-fit items-center gap-1.5 rounded-[8px] px-1.5 text-[13px] text-ink-2 transition-colors duration-120 ease-ui hover:bg-sunk hover:text-ink desk:h-7"
            >
              {all ? "收起" : `展开全部 ${items.length}`}
              <ChevronDown
                aria-hidden
                className={cn(
                  "size-4 transition-transform duration-200 ease-ui",
                  all && "rotate-180",
                )}
              />
            </button>
          )}
        </div>
      )}
    </Panel>
  );
}

function RankRow({
  rank,
  item,
  onOpen,
}: {
  rank: number;
  item: AnalyticsSubscription;
  onOpen: (id: string) => void;
}) {
  const single = item.totals.length === 1 ? item.totals[0] : undefined;
  const original = item.totals
    .map((t) => compactMoney(t.amount, t.currency === UNKNOWN_CURRENCY ? null : t.currency))
    .join(" · ");
  const c = item.converted;
  const missing = c?.missing === true || (c !== null && c.amount === null);
  const approx = c && !missing ? approxText(c, single?.currency) : null;
  // 还没付的部分：自动续费是「预计」，只有手动续费的是「计划」
  const future = item.projected || item.planned ? (item.projected ? "预计" : "计划") : null;
  const tag = future ? (item.paid ? `含${future}` : future) : null;
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(item.subscription_id)}
        className="grid w-full grid-cols-[18px_28px_minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-1 rounded-[10px] px-1.5 py-2 text-left transition-colors duration-120 ease-ui hover:bg-sunk"
      >
        <span className="num text-center text-[14px] text-ink-3">{rank}</span>
        <ServiceIcon
          name={item.title}
          iconKey={item.icon_key}
          brandColor={item.brand_color}
          size="sm"
        />
        <span className="grid min-w-0 gap-0.5">
          <span className="truncate text-[14.5px] desk:text-[14px]">{item.title}</span>
          <span className="flex min-w-0 items-center gap-1.5 text-[12px] text-ink-3">
            <span className="truncate">{item.category_name ?? "未分类"}</span>
            {tag && (
              <Tip
                content={
                  tag === "预计" ? "按自动续费推算，还没付" : "已付一部分，其余按自动续费推算"
                }
                side="top"
              >
                <span className="shrink-0 rounded-full bg-sunk px-1.5 text-[11.5px] leading-[18px] text-ink-2">
                  {tag}
                </span>
              </Tip>
            )}
            {item.percent !== null && (
              <span className="num shrink-0 text-[13px]">{Number(item.percent.toFixed(1))}%</span>
            )}
          </span>
        </span>
        <span className="grid justify-items-end gap-0.5 text-right">
          <span className="num text-[16px] whitespace-nowrap">{original}</span>
          {missing ? (
            <Tip content="缺汇率，这一项不计入换算合计和占比" side="top">
              <span className="text-[12px] whitespace-nowrap text-ink-3">缺汇率，不估算</span>
            </Tip>
          ) : (
            approx && <span className="num text-[13px] whitespace-nowrap text-ink-3">{approx}</span>
          )}
        </span>
        {item.percent !== null && !missing && (
          <span className="col-start-3 col-end-5 h-[3px] overflow-hidden rounded-full bg-sunk">
            <span
              data-cat={categoryColor(item.category_name)}
              className="block h-full rounded-full bg-(--tc) transition-[width] duration-200 ease-ui"
              style={{ width: `${Math.max(item.percent, 1)}%` }}
            />
          </span>
        )}
      </button>
    </li>
  );
}
