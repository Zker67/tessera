import { useNavigate } from "@tanstack/react-router";
import { cn } from "cn";
import { CircleHelp, Plus } from "lucide-react";
import { Tip } from "@/components/ui/tooltip";
import { compactMoney, plainAmount } from "@/lib/format";
import type { Converted, CurrencyTotal } from "@/lib/types";

// 金额展示：只格式化服务端给的十进制字符串，不做加减；不同币种各占一行，不相加。
// 换算合计只作附注：写汇率日期和来源，缺汇率时列出缺哪些，并能直接去资料页新增汇率。

const sizes = {
  sm: "text-[16px]",
  md: "text-[21px] font-semibold leading-[1.1]",
  lg: "text-[30px] font-[650] leading-[1.05]",
};

/** 一个金额：未知写「未知」，币种未知写明，不显示成 0。 */
export function Money({
  amount,
  currency,
  size = "sm",
  className,
  suffix,
}: {
  amount: string | null | undefined;
  currency: string | null | undefined;
  size?: keyof typeof sizes;
  className?: string;
  /** 金额后的小字，例如「/月」 */
  suffix?: string;
}) {
  if (amount === null || amount === undefined) {
    return <span className={cn("text-ink-3", className)}>未知</span>;
  }
  return (
    <span className={cn("num whitespace-nowrap", sizes[size], className)}>
      {compactMoney(amount, currency)}
      {suffix && (
        <small className="ml-0.5 font-sans text-[12px] font-medium text-ink-3">{suffix}</small>
      )}
    </span>
  );
}

/** 表格、明细里用的精确写法：千分位 + ISO 代码（不用符号，避免 ¥ 混淆人民币和日元）。 */
export function moneyWithCode(amount: string, currency: string | null): string {
  return currency ? `${plainAmount(amount)} ${currency}` : `${plainAmount(amount)}（币种未知）`;
}

/** 按币种分列的合计：每个币种一行。 */
export function CurrencyLines({
  totals,
  size = "lg",
  empty = "还没有",
  className,
}: {
  totals: CurrencyTotal[];
  size?: keyof typeof sizes;
  empty?: string;
  className?: string;
}) {
  if (totals.length === 0) {
    return <p className={cn("py-1 text-[14px] text-ink-3", className)}>{empty}</p>;
  }
  return (
    <ul className={cn("grid gap-0.5", className)}>
      {totals.map((t) => (
        <li key={t.currency}>
          <Money
            amount={t.amount}
            currency={t.currency === "(未知币种)" ? null : t.currency}
            size={size}
          />
        </li>
      ))}
    </ul>
  );
}

/** 换算附注：「折合约 ¥744.31」，tooltip 写汇率日期和来源；缺汇率时列出来并给新增入口。 */
export function ConversionNote({
  converted,
  className,
}: {
  converted: Converted | null | undefined;
  className?: string;
}) {
  const navigate = useNavigate();
  if (!converted) return null;
  const rates = converted.rates_used.filter(
    (r, i, all) => all.findIndex((x) => x.from === r.from && x.to === r.to) === i,
  );
  const detail = (
    <span className="grid gap-0.5">
      {rates.map((r) => (
        <span key={`${r.from}-${r.to}`}>
          {r.inverse
            ? `1 ${r.to} = ${plainAmount(r.rate)} ${r.from}（反向使用）`
            : `1 ${r.from} = ${plainAmount(r.rate)} ${r.to}`}
          ，{r.as_of}，{r.source}
        </span>
      ))}
      <span className="opacity-75">{converted.note}</span>
    </span>
  );
  const shown = converted.amount ?? converted.partial_amount;
  // 新增汇率的预填：第一个缺的币种 → 换算目标（币种未知的金额没法补汇率）
  const addable = converted.missing_rates.find((m) => m !== "(未知币种)");
  return (
    <div className={cn("grid gap-1.5 text-[12.5px] text-ink-3", className)}>
      {shown !== null && (
        <Tip content={detail} side="top">
          <button
            type="button"
            className="inline-flex w-fit items-center gap-1.5 rounded-[6px] text-left hover:text-ink-2 focus-visible:outline-2 focus-visible:outline-ink"
          >
            <CircleHelp aria-hidden className="size-3.5 shrink-0" />
            {converted.amount !== null ? "折合约" : "已换算部分约"}
            <span className="num text-[14px]">{compactMoney(shown, converted.currency)}</span>
          </button>
        </Tip>
      )}
      {converted.missing_rates.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span>缺少汇率</span>
          {converted.missing_rates.map((m) => (
            <span key={m} className="num rounded-[6px] bg-sunk px-1.5 text-[13px] text-ink-2">
              {m === "(未知币种)" ? "币种未知的金额" : `${m} → ${converted.currency}`}
            </span>
          ))}
          {addable && (
            <button
              type="button"
              onClick={() =>
                void navigate({
                  to: "/library",
                  search: {
                    tab: "rates",
                    overlay: "rate",
                    draft: `${addable}-${converted.currency}`,
                  },
                })
              }
              className="inline-flex items-center gap-1 rounded-[6px] font-medium text-ink-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-ink"
            >
              <Plus aria-hidden className="size-3.5" />
              新增汇率
            </button>
          )}
        </div>
      )}
    </div>
  );
}
