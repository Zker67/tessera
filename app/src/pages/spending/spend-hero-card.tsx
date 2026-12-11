import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { cn } from "cn";
import { ChevronRight, CircleAlert, Coins } from "lucide-react";
import { CurrencyLines } from "@/components/money/money";
import { Combobox } from "@/components/ui/combobox";
import { Segmented } from "@/components/ui/segmented";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { currencyOptions } from "@/lib/currencies";
import { plainAmount, regionMoney } from "@/lib/format";
import { invalidateData, notifyError } from "@/lib/queries";
import type { MoneySummary, SpendingOverview } from "@/lib/types";
import { useThisMonth } from "./spending-queries";

// 统一支出总览大卡（首页与花费页共用，.ui/components.md「支出总览卡」）：
// 主金额是今年按展示币种换算的周均 / 月均 / 合计，下面是今年花费构成的占比条和未来 7 天 / 30 天 / 一年。
// 合计和未来窗口都含手动续费的计划支出；展开拆解时单独写出其中的计划支出（RULE-007）。
// 所有数字来自服务端 overview（与花费页、日历同一口径），这里不做任何加总；缺汇率时写明「未含 XXX」。

type Period = "week" | "month" | "year";

const PERIODS: { value: Period; label: string }[] = [
  { value: "week", label: "按周" },
  { value: "month", label: "按月" },
  { value: "year", label: "按年" },
];

const PERIOD_TITLE: Record<Period, string> = {
  week: "今年每周平均",
  month: "今年每月平均",
  year: "今年合计",
};

const WINDOW_LABEL: Record<string, string> = {
  days_7: "未来 7 天",
  days_30: "未来 30 天",
  year: "未来一年",
};

// 没有品牌色的订阅按顺序取分类色，占比条上相邻两段颜色不同
const FALLBACK = [
  "--c-ai",
  "--c-storage",
  "--c-dev",
  "--c-net",
  "--c-design",
  "--c-eff",
  "--c-media",
];

function summaryFor(o: SpendingOverview, period: Period): MoneySummary {
  return period === "week"
    ? o.weekly_average
    : period === "month"
      ? o.monthly_average
      : o.year_total;
}

/** 换算金额：完整时写金额；缺汇率时写已换算部分并标出来。 */
function converted(m: MoneySummary): { text: string | null; missing: string[] } {
  const c = m.converted;
  if (!c) return { text: null, missing: [] };
  const amount = c.amount ?? c.partial_amount;
  return {
    text: amount === null ? null : regionMoney(amount, c.currency),
    missing: c.missing_rates.map((r) => (r === "(未知币种)" ? "币种未知的金额" : r)),
  };
}

const PERIOD_KEY = "tessera.spend-hero.period";

/** 按周 / 按月 / 按年记在本机，切页或重开后保持。 */
function usePersistedPeriod(): [Period, (p: Period) => void] {
  const [period, setPeriod] = useState<Period>(() => {
    try {
      const saved = localStorage.getItem(PERIOD_KEY);
      if (saved === "week" || saved === "month" || saved === "year") return saved;
    } catch {
      // 本机存储不可用时用默认值
    }
    return "month";
  });
  return [
    period,
    (next) => {
      setPeriod(next);
      try {
        localStorage.setItem(PERIOD_KEY, next);
      } catch {
        // 存不下就只在本次有效
      }
    },
  ];
}

/** 展开的内容：主金额或某个窗口的原币拆解，或口径说明。点一下展开、再点收起（触屏没有悬停）。 */
type Expanded = "note" | "main" | "days_7" | "days_30" | "year" | null;

/** 原币拆解：每个币种一行，不相加。 */
function originalText(m: MoneySummary): string {
  return m.totals
    .map(
      (t) =>
        `${plainAmount(t.amount)} ${t.currency === "(未知币种)" ? "（币种未知）" : t.currency}`,
    )
    .join(" · ");
}

/** 原币拆解；planned 有金额时另起一行写「其中计划支出」（手动续费，自己付）。 */
function Breakdown({
  title,
  m,
  planned,
}: {
  title: string;
  m: MoneySummary;
  planned?: MoneySummary;
}) {
  const plannedText =
    planned && planned.totals.length > 0
      ? (converted(planned).text ?? originalText(planned))
      : null;
  return (
    <div className="grid gap-1 rounded-[12px] bg-sunk px-3 py-2.5 text-[13px]">
      <span className="text-[12px] text-ink-3">{title} · 原币</span>
      {m.totals.length === 0 ? (
        <span className="text-ink-3">没有花费</span>
      ) : (
        <ul className="flex flex-wrap gap-x-4 gap-y-0.5">
          {m.totals.map((t) => (
            <li key={t.currency} className="num text-[15px]">
              {plainAmount(t.amount)} {t.currency === "(未知币种)" ? "（币种未知）" : t.currency}
            </li>
          ))}
        </ul>
      )}
      {plannedText && (
        <span className="text-[12.5px] text-ink-2">
          其中计划支出（手动续费）<span className="num text-[14px] text-ink">{plannedText}</span>
        </span>
      )}
    </div>
  );
}

export function SpendHeroCard({
  variant = "home",
  className,
}: {
  /** home 在底栏多一个「详细统计」入口 */
  variant?: "home" | "spending";
  className?: string;
}) {
  const navigate = useNavigate();
  const query = useThisMonth();
  const overview = query.data?.overview ?? null;
  const [period, setPeriod] = usePersistedPeriod();
  const [expanded, setExpanded] = useState<Expanded>(null);
  const toggle = (key: Exclude<Expanded, null>) => setExpanded((cur) => (cur === key ? null : key));
  const [saving, setSaving] = useState(false);

  async function changeCurrency(next: string) {
    setSaving(true);
    try {
      await api.updateSettings({ display_currency: next || null });
      await invalidateData();
    } catch (error) {
      notifyError(error, "切换展示币种失败");
    } finally {
      setSaving(false);
    }
  }

  if (!overview) {
    return (
      <section className={cn("grid gap-3 rounded-[16px] bg-card p-4", className)}>
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-2.5 w-full" />
        <Skeleton className="h-12 w-full" />
      </section>
    );
  }

  const main = summaryFor(overview, period);
  const shown = converted(main);
  const display = overview.display_currency;
  const items = overview.items.filter((i) => (i.percent ?? 0) > 0);
  const top = items.slice(0, 5);
  const restPercent = items.slice(5).reduce((n, i) => n + (i.percent ?? 0), 0);

  return (
    <section
      className={cn("hero-card grid gap-3.5 rounded-[16px] bg-card p-4 desk:p-5", className)}
      aria-label="支出总览"
    >
      {/* 顶行：口径 + 展示币种 */}
      <div className="flex items-center gap-2">
        <p className="flex min-w-0 flex-1 items-center gap-1.5 text-[13px] text-ink-2">
          <Coins aria-hidden className="size-4 shrink-0" />
          <span className="truncate">{PERIOD_TITLE[period]}</span>
          <button
            type="button"
            aria-label="口径说明"
            aria-expanded={expanded === "note"}
            onClick={() => toggle("note")}
            className="inline-grid size-7 place-items-center rounded-full text-ink-3 hover:text-ink-2 focus-visible:outline-2 focus-visible:outline-ink"
          >
            <CircleAlert aria-hidden className="size-3.5" />
          </button>
        </p>
        <Combobox
          value={display ?? ""}
          onValueChange={(v) => void changeCurrency(v)}
          options={currencyOptions(display)}
          clearable
          clearLabel="不换算"
          placeholder="不换算"
          disabled={saving}
          aria-label="展示币种"
          className="h-8 w-auto min-w-[96px] shrink-0 text-[13px]"
        />
      </div>

      {expanded === "note" && (
        <p className="rounded-[12px] bg-sunk px-3 py-2.5 text-[12.5px] leading-relaxed text-ink-2">
          {overview.description}
        </p>
      )}

      {/* 主金额：点一下看原币拆解 */}
      <div className="grid gap-1">
        {display && shown.text ? (
          <button
            type="button"
            aria-expanded={expanded === "main"}
            aria-label={`${PERIOD_TITLE[period]} ${shown.text}，查看原币拆解`}
            onClick={() => toggle("main")}
            className="w-fit text-left focus-visible:outline-2 focus-visible:outline-ink"
          >
            <span className="num text-[38px] leading-none font-[650] tracking-tight desk:text-[42px]">
              {shown.text}
            </span>
          </button>
        ) : (
          <CurrencyLines totals={main.totals} size="lg" empty="今年还没有花费" />
        )}
        {shown.missing.length > 0 && (
          <p className="flex flex-wrap items-center gap-1.5 text-[12.5px] text-ink-3">
            <CircleAlert aria-hidden className="size-3.5 text-red" />
            未含 {shown.missing.join("、")}（缺汇率）
          </p>
        )}
        {expanded === "main" && (
          <Breakdown
            title={PERIOD_TITLE[period]}
            m={main}
            planned={period === "year" ? overview.year_planned : undefined}
          />
        )}
      </div>

      {/* 今年花费构成：占比条 + 前三名 */}
      {top.length > 0 && (
        <div className="grid gap-2">
          <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-sunk" aria-hidden>
            {top.map((item, i) => (
              <span
                key={item.subscription_id}
                className="h-full border-r-2 border-card last:border-r-0"
                style={{
                  width: `${item.percent}%`,
                  background: item.brand_color ?? `var(${FALLBACK[i % FALLBACK.length]})`,
                }}
              />
            ))}
            {restPercent > 0 && (
              <span className="h-full bg-line" style={{ width: `${restPercent}%` }} />
            )}
          </div>
          <ul className="flex flex-wrap gap-x-3.5 gap-y-1 text-[12.5px] text-ink-2">
            {top.slice(0, 3).map((item, i) => (
              <li key={item.subscription_id} className="flex min-w-0 items-center gap-1.5">
                <span
                  aria-hidden
                  className="size-2 shrink-0 rounded-full"
                  style={{
                    background: item.brand_color ?? `var(${FALLBACK[i % FALLBACK.length]})`,
                  }}
                />
                <span className="max-w-[9em] truncate">{item.title}</span>
                <span className="num text-ink-3">{item.percent}%</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* 未来 7 天 / 30 天 / 一年 */}
      <div className="grid grid-cols-3 gap-2">
        {overview.upcoming.map((w) => {
          const c = converted(w);
          return (
            <button
              key={w.key}
              type="button"
              aria-expanded={expanded === w.key}
              onClick={() => toggle(w.key)}
              className={cn(
                "grid min-w-0 gap-0.5 rounded-[12px] bg-sunk px-3 py-2.5 text-left focus-visible:outline-2 focus-visible:outline-ink",
                expanded === w.key && "bg-sel",
              )}
            >
              <span className="text-[12px] text-ink-3">
                {WINDOW_LABEL[w.key] ?? `${w.days} 天`}
              </span>
              <span className="num truncate text-[18px] font-semibold">
                {display ? (c.text ?? "—") : `${w.count} 笔`}
              </span>
              {c.missing.length > 0 && (
                <span className="truncate text-[11.5px] text-ink-3">
                  未含 {c.missing.join("、")}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {(expanded === "days_7" || expanded === "days_30" || expanded === "year") && (
        <Breakdown
          title={WINDOW_LABEL[expanded] ?? ""}
          m={overview.upcoming.find((w) => w.key === expanded) ?? { totals: [], converted: null }}
          planned={overview.upcoming.find((w) => w.key === expanded)?.planned}
        />
      )}

      {/* 底栏：周 / 月 / 年 + 汇率日期 + 详细统计 */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Segmented
          value={period}
          onValueChange={setPeriod}
          options={PERIODS}
          aria-label="平均口径"
          className="shrink-0"
        />
        <span className="ml-auto text-[12px] text-ink-3">
          {overview.rates_as_of ? `汇率 ${overview.rates_as_of.slice(5).replace("-", "月")}日` : ""}
        </span>
        {variant === "home" && (
          <button
            type="button"
            onClick={() => void navigate({ to: "/spending" })}
            className="inline-flex h-8 items-center gap-0.5 rounded-[8px] px-1.5 text-[13px] text-ink-2 hover:bg-sunk hover:text-ink focus-visible:outline-2 focus-visible:outline-ink"
          >
            详细统计
            <ChevronRight aria-hidden className="size-4" />
          </button>
        )}
      </div>
    </section>
  );
}
