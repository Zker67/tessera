import { Banknote } from "lucide-react";
import { Panel } from "@/components/ui/panel";
import { Skeleton } from "@/components/ui/skeleton";
import { Tip } from "@/components/ui/tooltip";
import { compactMoney, regionMoney } from "@/lib/format";
import { UNKNOWN_CURRENCY, type Range } from "./analytics-data";

// 按原始币种（.ui/components.md「按原始币种」）：当前范围里每个币种一行，原币合计各写各的，不相加；
// 换算额只作「≈」附注（展示币种本身不重复，缺汇率写明）。

export function CurrencyBreakdown({
  range,
  className,
}: {
  range: Range | null;
  className?: string;
}) {
  const items = range?.breakdown.by_currency ?? [];
  return (
    <Panel
      title="按原始币种"
      icon={Banknote}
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
          <Skeleton className="h-10" />
          <Skeleton className="h-10" />
        </div>
      ) : items.length === 0 ? (
        <p className="py-2 text-[14px] text-ink-3">{range.label}没有花费</p>
      ) : (
        <ul className="grid">
          {items.map((item) => {
            const unknown = item.currency === UNKNOWN_CURRENCY;
            const c = item.converted;
            const same = c !== null && c.currency === item.currency;
            return (
              <li
                key={item.currency}
                className="flex min-h-12 items-center gap-2.5 border-b border-line px-0.5 py-1.5 last:border-b-0"
              >
                <span className="num inline-flex h-6 min-w-12 items-center justify-center rounded-full bg-sunk px-2 text-[14px] font-semibold tracking-wide">
                  {unknown ? "?" : item.currency}
                </span>
                <span className="text-[13px] whitespace-nowrap text-ink-3">
                  {unknown ? "币种未知 · " : ""}
                  {item.count} 个
                </span>
                <span className="flex-1" />
                <span className="grid justify-items-end gap-0.5 text-right">
                  <span className="num text-[16px] whitespace-nowrap">
                    {compactMoney(item.amount, unknown ? null : item.currency)}
                  </span>
                  {c &&
                    !same &&
                    (c.amount !== null && !c.missing ? (
                      <span className="num text-[13px] whitespace-nowrap text-ink-3">
                        ≈ {regionMoney(c.amount, c.currency)}
                      </span>
                    ) : (
                      <Tip
                        content={
                          unknown
                            ? "币种未知，无法换算"
                            : `缺 ${item.currency} → ${c.currency} 的汇率，不估算`
                        }
                        side="top"
                      >
                        <span tabIndex={0} className="text-[12px] whitespace-nowrap text-ink-3">
                          {unknown ? "无法换算" : "缺汇率"}
                        </span>
                      </Tip>
                    ))}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
