import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { cn } from "cn";
import { ChevronDown } from "lucide-react";
import { moneyWithCode } from "@/components/money/money";
import { Tip } from "@/components/ui/tooltip";
import { shortDate } from "@/lib/format";
import { useThisMonth } from "./spending-queries";

// 台账缺口（24 个月柱状图下方）：图表里没算进去的两类，默认收起，只露出数量。
// 「未计入」：待核对、缺少付款日期的付款，不计入实付；「无法预计」：自动或手动续费但金额或日期未知、
// 续费方式未知的，不计入预计扣费和计划支出。
// 未知不当成 0，所以单列出来，点开看是哪几项、点一项打开订阅。

type Open = "payments" | "forecast" | null;

export function LedgerGaps({ className }: { className?: string }) {
  const navigate = useNavigate();
  const month = useThisMonth();
  const [open, setOpen] = useState<Open>(null);
  const data = month.data;
  if (!data) return null;

  const groups = [
    { key: "pending", title: "待核对", items: data.actual.pending_payments },
    { key: "undated", title: "缺少付款日期", items: data.actual.undated_payments },
  ].filter((g) => g.items.length > 0);
  const uncounted = groups.reduce((n, g) => n + g.items.length, 0);
  const unforecast = [...data.forecast.pending, ...data.planned.pending];
  if (uncounted === 0 && unforecast.length === 0) return null;

  const openSub = (id: string, payments: boolean) =>
    void navigate({
      to: "/subscriptions/$id",
      params: { id },
      search: payments ? { tab: "payments" } : {},
    });

  const toggle = (key: Exclude<Open, null>, label: string, count: number, tip: string) =>
    count > 0 && (
      <Tip content={tip} side="top">
        <button
          type="button"
          aria-expanded={open === key}
          onClick={() => setOpen(open === key ? null : key)}
          className={cn(
            "inline-flex h-9 items-center gap-1.5 rounded-[8px] px-1.5 text-[13px] text-ink-2 transition-colors duration-120 ease-ui hover:bg-sunk hover:text-ink desk:h-7",
            open === key && "bg-sunk text-ink",
          )}
        >
          {label}
          <span className="num text-[15px] text-ink">{count}</span>
          <ChevronDown
            aria-hidden
            className={cn(
              "size-4 transition-transform duration-200 ease-ui",
              open === key && "rotate-180",
            )}
          />
        </button>
      </Tip>
    );

  const row =
    "flex min-h-10 items-center gap-3 rounded-[8px] px-1.5 text-left text-[13.5px] hover:bg-sunk desk:min-h-8";

  return (
    <div className={cn("border-t border-line pt-2", className)}>
      <div className="-ml-1.5 flex flex-wrap items-center gap-1">
        {toggle("payments", "未计入", uncounted, "待核对、缺少付款日期的付款，不计入已付")}
        {toggle(
          "forecast",
          "无法预计",
          unforecast.length,
          "续费但金额或日期未知、续费方式未知的，不计入预计和计划",
        )}
      </div>
      {open === "payments" && (
        <div className="grid gap-2 pt-1">
          {groups.map((g) => (
            <div key={g.key} className="grid gap-0.5">
              <p className="text-[12px] text-ink-3">{g.title}</p>
              {g.items.map((p) => (
                <button
                  key={p.payment_id}
                  type="button"
                  onClick={() => openSub(p.subscription_id, true)}
                  className={row}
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
      {open === "forecast" && (
        <div className="grid gap-0.5 pt-1">
          {unforecast.map((p) => (
            <Tip key={p.subscription_id} content={p.reason} side="top">
              <button
                type="button"
                onClick={() => openSub(p.subscription_id, false)}
                className={cn(row, "text-ink-2 hover:text-ink")}
              >
                <span className="min-w-0 flex-1 truncate">{p.title}</span>
                <span className="num text-[15px] whitespace-nowrap">
                  {p.next_charge_at ? shortDate(p.next_charge_at) : "日期未知"}
                </span>
              </button>
            </Tip>
          ))}
        </div>
      )}
    </div>
  );
}
