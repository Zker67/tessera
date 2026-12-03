import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { cn } from "cn";
import { Banknote, ChevronDown, TrendingUp } from "lucide-react";
import { ConversionNote, CurrencyLines, moneyWithCode } from "@/components/money/money";
import { Panel } from "@/components/ui/panel";
import { Skeleton } from "@/components/ui/skeleton";
import { InfoTip } from "@/components/ui/info-tip";
import type { PaymentBrief, SpendingSummary } from "@/lib/types";
import { noteFor, useThisMonth } from "./spending-queries";

// 本月实付和未来 30 天预计（近期页和花费页共用）：两格分开显示，每个币种一行，不相加；
// 换算合计只作附注。待核对和没有日期的付款不计入实付，单独列出来，点开看是哪几笔。

export function SpendSummary({ className }: { className?: string }) {
  const month = useThisMonth();
  const data = month.data;
  return (
    <Panel className={className}>
      <div className="grid grid-cols-2 gap-x-3.5">
        <div className="grid min-w-0 content-start gap-1">
          <p className="flex items-center gap-1.5 text-[12.5px] text-ink-2">
            <Banknote aria-hidden className="size-4" />
            本月实付
            <InfoTip content={data?.actual.description ?? "已确认付款按付款日期计入，退款抵减"} />
          </p>
          {data ? (
            <>
              <CurrencyLines totals={data.actual.totals} size="lg" empty="本月还没有付款记录" />
              <ConversionNote converted={noteFor(data.actual.totals, data.actual.converted)} />
            </>
          ) : (
            <Skeleton className="h-8 w-28" />
          )}
        </div>
        <div className="grid min-w-0 content-start gap-1 border-l border-line pl-3.5">
          <p className="flex items-center gap-1.5 text-[12.5px] text-ink-2">
            <TrendingUp aria-hidden className="size-4" />
            未来 30 天预计
            <InfoTip content={data?.forecast.description ?? "预计自动续费扣费，不是已付款"} />
          </p>
          {data ? (
            <>
              <CurrencyLines
                totals={data.forecast.totals}
                size="md"
                empty="没有可预计的扣费"
                className="text-ink-2"
              />
              <ConversionNote converted={noteFor(data.forecast.totals, data.forecast.converted)} />
            </>
          ) : (
            <Skeleton className="h-6 w-24" />
          )}
        </div>
      </div>
      {data && <UncountedPayments actual={data.actual} />}
    </Panel>
  );
}

/** 不计入实付的付款：待核对、缺少付款日期。默认收起，只露出数量。 */
function UncountedPayments({ actual }: { actual: SpendingSummary["actual"] }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const groups = [
    { key: "pending", title: "待核对", items: actual.pending_payments },
    { key: "undated", title: "缺少付款日期", items: actual.undated_payments },
  ].filter((g) => g.items.length > 0);
  if (groups.length === 0) return null;
  const count = groups.reduce((n, g) => n + g.items.length, 0);
  return (
    <div className="mt-3 border-t border-line pt-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="-ml-1.5 inline-flex h-9 items-center gap-1.5 rounded-[8px] px-1.5 text-[13px] text-ink-2 hover:bg-sunk hover:text-ink desk:h-7"
      >
        未计入
        <span className="num text-[15px] text-ink">{count}</span>
        <ChevronDown
          aria-hidden
          className={cn("size-4 transition-transform duration-200 ease-ui", open && "rotate-180")}
        />
      </button>
      {open && (
        <div className="grid gap-2 pt-1">
          {groups.map((g) => (
            <div key={g.key} className="grid gap-0.5">
              <p className="text-[12px] text-ink-3">{g.title}</p>
              {g.items.map((p: PaymentBrief) => (
                <button
                  key={p.payment_id}
                  type="button"
                  onClick={() =>
                    void navigate({
                      to: "/subscriptions/$id",
                      params: { id: p.subscription_id },
                      search: { tab: "payments" },
                    })
                  }
                  className="flex min-h-10 items-center gap-3 rounded-[8px] px-1.5 text-left text-[13.5px] hover:bg-sunk desk:min-h-8"
                >
                  <span className="min-w-0 flex-1 truncate">{p.title}</span>
                  <span className="num text-[15px] whitespace-nowrap">
                    {moneyWithCode(p.amount, p.currency)}
                  </span>
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
