import { useSyncExternalStore } from "react";
import { compactMoney } from "./format";
import type { CostDetail } from "./types";

// 费用性质的统一表达（服务端 internal/core/charge_quote.go 的 cost，.ui/components.md「费用性质」）。
// 一条扣费或付款在界面上分三个维度表达，各管各的：
//   - 确定性（已发生 / 推算）→ 容器：实色实线 / 半透明虚线，由各组件按 kind 决定；
//   - 费用性质（要付钱 / 抵扣 / 免费 / 价格未知）→ 样式：金额位的字、原价删除线、胶囊、图标角标，全部从这里取；
//   - 要不要处理（已过期、可一键记账）→ 标记：红点和操作按钮；不用付钱的永远没有操作按钮。
// 日历、近期票面、订阅详情都用 costLook，不各自判断 cost。

export interface CostLook {
  /** 不用付钱（抵扣、免费）：不计入合计和笔数，没有「已付款」「这期没扣」 */
  noCharge: boolean;
  /** 金额位的短字：「抵扣」「免费」；要付钱或价格未知时为 null（照常写金额） */
  amountText: string | null;
  /** 原价（画删除线），例如「$37」；不知道时为 null */
  regular: string | null;
  /** 状态胶囊：「Lenny's Product Pass 抵扣」「权益抵扣」「免费」；要付钱时为 null */
  label: string | null;
  /** 一句话说明（票面备注、悬停） */
  note: string | null;
}

const PAID: CostLook = {
  noCharge: false,
  amountText: null,
  regular: null,
  label: null,
  note: null,
};

export function costLook(d: Partial<CostDetail> | null | undefined): CostLook {
  if (!d || (d.cost !== "covered" && d.cost !== "free")) return PAID;
  const regular = d.regular_amount
    ? compactMoney(d.regular_amount, d.regular_currency ?? null)
    : null;
  if (d.cost === "covered") {
    const label = d.covered_by ? `${d.covered_by} 抵扣` : "权益抵扣";
    return { noCharge: true, amountText: "抵扣", regular, label, note: `${label}，不用付` };
  }
  return { noCharge: true, amountText: "免费", regular, label: "免费", note: "这一期免费，不用付" };
}

/** 本月不用付钱的条目数，例如「3 项抵扣 · 1 项免费」；都没有时为 null。 */
export function noChargeCountText(covered: number, free: number): string | null {
  const parts = [covered > 0 && `${covered} 项抵扣`, free > 0 && `${free} 项免费`].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : null;
}

// ---------- 显示偏好：要不要显示不用付钱的条目（本机，默认显示） ----------

const SHOW_KEY = "tessera.show-no-charge";
const listeners = new Set<() => void>();

function readShow(): boolean {
  try {
    return localStorage.getItem(SHOW_KEY) !== "0";
  } catch {
    // 本机存储不可用时用默认值
    return true;
  }
}

/** 设置是否显示抵扣、免费的条目（日历、近期页）；记在本机，切页或重开后保持。 */
export function setShowNoCharge(show: boolean): void {
  try {
    localStorage.setItem(SHOW_KEY, show ? "1" : "0");
  } catch {
    // 存不下就只在本次有效
  }
  memory = show;
  for (const l of listeners) l();
}

let memory: boolean | null = null;

function snapshot(): boolean {
  if (memory === null) memory = readShow();
  return memory;
}

/** 日历、近期页是否显示抵扣、免费的条目（只影响显示，合计本来就不含它们）。 */
export function useShowNoCharge(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    snapshot,
    () => true,
  );
}
