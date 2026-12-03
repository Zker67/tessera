import { categoryKey, type CategoryKey } from "@/lib/category";
import { label } from "@/lib/labels";
import type { MonthlyEquivalent, SpendingSummary, SubscriptionView } from "@/lib/types";

// 把服务端的月均口径（GET /api/spending 的 monthly_equivalent）整理成拼图：
// - 每个币种一块，不同币种不拼在一起，也不相加；合计用服务端的 totals。
// - 月均未知的不进拼图，列进「无法折算」；由权益包承担的列进「由权益包承担」。
// - 哪些订阅计入月均由服务端决定（已到期、已归档的服务端已排除），这里不再过滤。

export const UNKNOWN_CURRENCY = "(未知币种)";

type Item = MonthlyEquivalent & { subscription_id: string; title: string };

export interface MosaicTile {
  id: string;
  /** 色块上的名字：服务名 */
  name: string;
  plan: string | null;
  amount: string;
  /** 只用于算面积 */
  weight: number;
  cat: CategoryKey;
  categoryName: string | null;
  /** 按原台账月费用估算：叠斜纹 */
  legacy: boolean;
  basisLabel: string;
  explanation: string;
}

export interface MosaicBlock {
  /** 币种代码；币种未知时是 UNKNOWN_CURRENCY */
  currency: string;
  /** 服务端给的这个币种的月均合计 */
  total: string | null;
  tiles: MosaicTile[];
}

export interface MosaicRest {
  id: string;
  name: string;
  cat: CategoryKey;
  categoryName: string | null;
  explanation: string;
}

export interface MosaicData {
  blocks: MosaicBlock[];
  unknown: MosaicRest[];
  viaParent: MosaicRest[];
}

function describe(item: Item, sub: SubscriptionView | undefined) {
  return {
    name: sub?.service.name || item.title,
    plan: sub?.plan_name ?? null,
    cat: categoryKey(sub?.service.category_name),
    categoryName: sub?.service.category_name ?? null,
  };
}

export function mosaicData(
  monthly: SpendingSummary["monthly_equivalent"],
  subs: Map<string, SubscriptionView>,
): MosaicData {
  const blocks = new Map<string, MosaicBlock>();
  for (const t of monthly.totals) {
    blocks.set(t.currency, { currency: t.currency, total: t.amount, tiles: [] });
  }
  const viaParent: MosaicRest[] = [];
  for (const item of monthly.items) {
    const d = describe(item, subs.get(item.subscription_id));
    if (item.basis === "included_in_parent") {
      viaParent.push({ id: item.subscription_id, ...d, explanation: item.explanation });
      continue;
    }
    if (item.amount === null) continue;
    const weight = Number(item.amount);
    if (!Number.isFinite(weight) || weight <= 0) continue;
    const currency = item.currency ?? UNKNOWN_CURRENCY;
    let block = blocks.get(currency);
    if (!block) {
      block = { currency, total: null, tiles: [] };
      blocks.set(currency, block);
    }
    block.tiles.push({
      id: item.subscription_id,
      name: d.name,
      plan: d.plan,
      amount: item.amount,
      weight,
      cat: d.cat,
      categoryName: d.categoryName,
      legacy: item.basis === "legacy",
      basisLabel: label("monthly_basis", item.basis),
      explanation: item.explanation,
    });
  }
  const unknown = [
    ...monthly.unknown,
    ...monthly.items.filter((i) => i.amount === null && i.basis !== "included_in_parent"),
  ]
    .filter((i, idx, all) => all.findIndex((x) => x.subscription_id === i.subscription_id) === idx)
    .map((i) => ({
      id: i.subscription_id,
      ...describe(i, subs.get(i.subscription_id)),
      explanation: i.explanation,
    }));
  return {
    blocks: [...blocks.values()].filter((b) => b.tiles.length > 0),
    unknown: unknown.map(({ id, name, cat, categoryName, explanation }) => ({
      id,
      name,
      cat,
      categoryName,
      explanation,
    })),
    viaParent: viaParent.map(({ id, name, cat, categoryName, explanation }) => ({
      id,
      name,
      cat,
      categoryName,
      explanation,
    })),
  };
}
