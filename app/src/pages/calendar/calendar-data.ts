import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { costLook } from "@/lib/cost";
import { plainAmount, regionMoney } from "@/lib/format";
import { keys } from "@/lib/queries";
import type { BillingCalendar, CalendarEntry, MoneySummary } from "@/lib/types";
import { shiftMonth } from "./calendar-dates";

// 账单日历的数据：查询（GET /api/calendar）和把服务端条目整理成格子标记、状态胶囊、摘要的纯函数（见 calendar-data.test.ts）。
// 金额只格式化服务端给的十进制字符串，不做加减；不同币种不相加；价格未知写「价格未知」，不写 0。
// 费用性质（抵扣、免费）的文字和样式统一取 lib/cost.ts：不用付钱的照常画，但不算账单、不进待付、没有操作按钮。

function fetchCalendar(month: string, events: boolean) {
  return api.calendar({ month, events: events ? "all" : undefined });
}

/** 一个月的账单日历；切「含到期等」时保留旧内容，切月时不拿上个月的图标冒充。左右相邻月份预取，滑动切月更快。 */
export function useBillingCalendar(month: string, events: boolean) {
  const queryClient = useQueryClient();
  const query = useQuery<BillingCalendar>({
    queryKey: keys.calendar(month, events),
    queryFn: () => fetchCalendar(month, events),
    placeholderData: (prev, prevQuery) => (prevQuery?.queryKey[1] === month ? prev : undefined),
  });
  const loaded = query.isSuccess;
  useEffect(() => {
    if (!loaded) return;
    for (const m of [shiftMonth(month, -1), shiftMonth(month, 1)]) {
      void queryClient.prefetchQuery({
        queryKey: keys.calendar(m, events),
        queryFn: () => fetchCalendar(m, events),
      });
    }
  }, [loaded, month, events, queryClient]);
  return query;
}

// ---------- 格子上的图标 ----------

export interface CellIcon {
  entry: CalendarEntry;
  /** 预计 / 未确认 / 已过扣费日 / 事件：图标半透明 + 虚线边；已记付款、退款是实色 */
  planned: boolean;
  /** 不用付钱（抵扣、免费）：图标右下角加一个小角标 */
  noCharge: boolean;
}

export interface CellMarks {
  /** 要画出来的图标（最多 3 个；超过 3 个时只画前 2 个） */
  icons: CellIcon[];
  /** 「+N」：没画出来的个数 */
  extra: number;
  /** 有扣费日已过、还没记付款的（小红点） */
  overdue: boolean;
  /** 账单笔数（不含到期等事件，也不含抵扣、免费） */
  bills: number;
}

/** 设置里关掉「显示抵扣和免费」时，从这个月的数据里滤掉不用付钱的条目（只影响显示，合计本来就不含它们）。 */
export function visibleCalendar(cal: BillingCalendar, showNoCharge: boolean): BillingCalendar {
  if (showNoCharge) return cal;
  const days = cal.days
    .map((d) => ({ ...d, entries: d.entries.filter((e) => !costLook(e).noCharge) }))
    .filter((d) => d.entries.length > 0);
  return { ...cal, days };
}

const PAID_KINDS = new Set(["payment", "refund"]);

/** 算作账单的条目：扣费和付款里要付钱的（不含事件，也不含抵扣、免费）。 */
export function isBill(e: CalendarEntry): boolean {
  return e.kind !== "event" && !costLook(e).noCharge;
}

/** 一天的格子标记：同一订阅只画一个图标（服务端已把 overdue 排在最前），1–3 个全画，更多时画前 2 个 + 「+N」。 */
export function cellMarks(entries: readonly CalendarEntry[]): CellMarks {
  const seen = new Set<string>();
  const unique: CalendarEntry[] = [];
  for (const e of entries) {
    if (seen.has(e.subscription_id)) continue;
    seen.add(e.subscription_id);
    unique.push(e);
  }
  const shown = unique.length > 3 ? unique.slice(0, 2) : unique;
  return {
    icons: shown.map((entry) => ({
      entry,
      planned: !PAID_KINDS.has(entry.kind),
      noCharge: costLook(entry).noCharge,
    })),
    extra: unique.length - shown.length,
    overdue: entries.some((e) => e.kind === "overdue"),
    bills: entries.filter(isBill).length,
  };
}

// ---------- 明细里的状态胶囊 ----------

export type StatusTone = "neutral" | "ok" | "warn" | "bad";

export interface EntryStatus {
  key:
    | "auto"
    | "auto_paid"
    | "paid"
    | "pending"
    | "manual"
    | "planned"
    | "unconfirmed"
    | "overdue"
    | "refund"
    | "covered"
    | "free"
    | "event";
  label: string;
  tone: StatusTone;
  /** 悬停说明 */
  hint: string;
}

/**
 * 一条账单的状态：自动扣款 / 手动付款 / 计划支出（手动续费）/ 已自动记账 / 已付款 / 待核对 / 待确认 /
 * 已过扣费日（手动续费写已过付款日）/ 退款 / 事件名。
 * 不用付钱的付款和预计扣费写费用性质：「Lenny's Product Pass 抵扣」「免费」（lib/cost.ts）；
 * 已过扣费日、待确认仍按原样提示（还有事要处理）。
 */
export function entryStatus(e: CalendarEntry): EntryStatus {
  const look = costLook(e);
  if (look.noCharge && (e.kind === "payment" || e.kind === "scheduled" || e.kind === "planned")) {
    const recorded = e.kind === "payment";
    const regular = look.regular ? `，原价 ${look.regular}` : "";
    return {
      key: e.cost === "covered" ? "covered" : "free",
      label: look.label!,
      tone: "ok",
      hint: recorded
        ? `按周期记的 0 元${regular}；不计入已付和合计`
        : `${look.note}${regular}；不计入待付和合计`,
    };
  }
  switch (e.kind) {
    case "payment":
      if (e.confirmation === "auto") {
        return {
          key: "auto_paid",
          label: "已自动记账",
          tone: "ok",
          hint: "按周期自动记的付款，可以在订阅详情里修改",
        };
      }
      if (e.confirmation === "pending") {
        return {
          key: "pending",
          label: "待核对",
          tone: "warn",
          hint: "记了付款但还没核对，不计入已付",
        };
      }
      return { key: "paid", label: "已付款", tone: "ok", hint: "已记录的付款" };
    case "refund":
      return { key: "refund", label: "退款", tone: "neutral", hint: "退款记录" };
    case "scheduled": {
      const basis = e.projected ? "按周期推算的预计扣费" : "记录的下次扣费日";
      return e.auto_charge
        ? { key: "auto", label: "自动扣款", tone: "neutral", hint: `${basis}；扣费日过后自动记账` }
        : {
            key: "manual",
            label: "手动付款",
            tone: "neutral",
            hint: `${basis}；付了之后点「已付款」记录`,
          };
    }
    case "planned":
      return {
        key: "planned",
        label: "计划支出",
        tone: "neutral",
        hint: `手动续费，${e.projected ? "按周期推算的付款日" : "记录的下次付款日"}；付了之后点「已付款」记录`,
      };
    case "overdue":
      return e.renewal_mode === "manual"
        ? {
            key: "overdue",
            label: "已过付款日",
            tone: "bad",
            hint: "手动续费，付款日已过，还没有付款记录",
          }
        : {
            key: "overdue",
            label: "已过扣费日",
            tone: "bad",
            hint: "自动续费，扣费日已过，还没有付款记录",
          };
    case "unconfirmed":
      return {
        key: "unconfirmed",
        label: "待确认",
        tone: "warn",
        hint: "续费方式未知，不计入合计",
      };
    case "event":
      return { key: "event", label: e.event_label ?? "事件", tone: "neutral", hint: "非扣费事件" };
  }
}

/**
 * 明细里能就地操作的条目：已过扣费日、待确认、今天的下次扣费 / 付款日。会自动记账的只给「这期没扣」。
 * 不用付钱的预计扣费（抵扣、免费）没有操作。
 */
export function entryActions(
  e: CalendarEntry,
  today: string,
): { paid: boolean; skip: boolean } | null {
  const actionable =
    e.kind === "overdue" ||
    e.kind === "unconfirmed" ||
    ((e.kind === "scheduled" || e.kind === "planned") &&
      !e.projected &&
      e.date === today &&
      !costLook(e).noCharge);
  if (!actionable) return null;
  return { paid: !e.auto_charge, skip: true };
}

// ---------- 金额 ----------

/** 原币金额：CN¥145.03、US$20；币种未知写明；价格未知写「价格未知」；抵扣、免费写「抵扣」「免费」。 */
export function entryAmount(
  e: Pick<
    CalendarEntry,
    "amount" | "currency" | "cost" | "covered_by" | "regular_amount" | "regular_currency"
  >,
): string {
  const look = costLook(e);
  if (look.amountText) return look.amountText;
  if (e.amount === null) return "价格未知";
  return e.currency ? regionMoney(e.amount, e.currency) : `${plainAmount(e.amount)}（币种未知）`;
}

export type SummaryView =
  /** 换算到展示币种；缺汇率时是已换算部分，missing 列出缺的币种 */
  | { kind: "converted"; text: string; missing: string[] }
  /** 没有展示币种（或全缺汇率）：每个币种一行，不相加 */
  | { kind: "lines"; lines: string[]; missing: string[] }
  /** 没有已知金额 */
  | { kind: "none" };

function currencyLine(amount: string, currency: string): string {
  return currency === "(未知币种)"
    ? `${plainAmount(amount)}（币种未知）`
    : regionMoney(amount, currency);
}

/** 月度摘要（合计 / 已付 / 待付）怎么显示。 */
export function summaryView(m: MoneySummary): SummaryView {
  if (m.totals.length === 0) return { kind: "none" };
  const c = m.converted;
  const missing = (c?.missing_rates ?? []).map((r) => (r === "(未知币种)" ? "币种未知的金额" : r));
  const amount = c ? (c.amount ?? c.partial_amount) : null;
  if (c && amount !== null)
    return { kind: "converted", text: regionMoney(amount, c.currency), missing };
  return { kind: "lines", lines: m.totals.map((t) => currencyLine(t.amount, t.currency)), missing };
}

/** 摘要的原币拆解（tooltip 里看）：每个币种一行。 */
export function summaryBreakdown(m: MoneySummary): string[] {
  return m.totals.map((t) => currencyLine(t.amount, t.currency));
}

/** 本月还没付的：已过扣费日、待确认、预计扣费、计划支出，按日期排；不用付钱的（抵扣、免费）不算。 */
export function unpaidEntries(cal: BillingCalendar): CalendarEntry[] {
  return cal.days.flatMap((d) =>
    d.entries.filter(
      (e) =>
        (e.kind === "overdue" ||
          e.kind === "unconfirmed" ||
          e.kind === "scheduled" ||
          e.kind === "planned") &&
        !costLook(e).noCharge,
    ),
  );
}
