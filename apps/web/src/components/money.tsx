import { MoneyText } from "@/components/common";
import type { Converted, CurrencyTotal } from "@/lib/types";

// 按原币分别列出合计；不同币种不相加
export function CurrencyTotals({
  totals,
  empty = "暂无可计入的金额",
}: {
  totals: CurrencyTotal[];
  empty?: string;
}) {
  if (totals.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="flex flex-col gap-1">
      {totals.map((t) => (
        <li key={t.currency} className="flex items-baseline justify-between gap-3">
          <span className="text-xs text-muted-foreground">
            {t.currency === "(未知币种)" ? "币种未知" : t.currency}
          </span>
          <MoneyText amount={t.amount} currency={t.currency} className="text-lg font-semibold" />
        </li>
      ))}
    </ul>
  );
}

// 换算结果：注明使用的汇率、日期和来源；缺汇率时只给部分合计
export function ConvertedNote({ converted }: { converted: Converted | null }) {
  if (!converted) return null;
  return (
    <div className="mt-3 rounded-lg bg-muted/60 p-3 text-sm">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-xs text-muted-foreground">折合 {converted.currency}</span>
        {converted.amount !== null ? (
          <MoneyText
            amount={converted.amount}
            currency={converted.currency}
            className="font-medium"
          />
        ) : (
          <span className="text-right">
            <span className="text-xs text-muted-foreground">无法完整换算</span>
            {converted.partial_amount !== null && (
              <span className="block">
                已换算部分{" "}
                <MoneyText amount={converted.partial_amount} currency={converted.currency} />
              </span>
            )}
          </span>
        )}
      </div>
      {converted.missing_rates.length > 0 && (
        <p className="mt-1 text-xs text-status-warn">
          缺少汇率：{converted.missing_rates.join("、")}
        </p>
      )}
      {converted.rates_used.length > 0 && (
        <ul className="mt-1 flex flex-col gap-0.5 text-xs text-muted-foreground">
          {uniqueRates(converted).map((r) => (
            <li key={`${r.from}-${r.to}`} className="tabular">
              {r.inverse
                ? `1 ${r.to} = ${r.rate} ${r.from}（反向使用）`
                : `1 ${r.from} = ${r.rate} ${r.to}`}{" "}
              · {r.as_of} · {r.source}
            </li>
          ))}
        </ul>
      )}
      {converted.note && <p className="mt-1 text-xs text-muted-foreground">{converted.note}</p>}
    </div>
  );
}

function uniqueRates(converted: Converted) {
  const seen = new Map<string, Converted["rates_used"][number]>();
  for (const r of converted.rates_used) seen.set(`${r.from}-${r.to}`, r);
  return [...seen.values()];
}
