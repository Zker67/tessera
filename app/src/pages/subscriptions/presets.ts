import { compactMoney } from "@/lib/format";
import { looseMatch } from "@/lib/search";
import type { Preset, PresetCatalog, PresetPlan, Service } from "@/lib/types";

// 服务预设（GET /api/presets，来自 Subnook 的预设表 + Tessera 增量，见 THIRD_PARTY_NOTICES.md）：
// 预设代表「服务」，多个订阅层级挂在 plans[] 下；只是新建时的模板，保存后的服务、订阅和预设没有联动。
// 这里只做展示与预填，不做金额运算。

type PriceShape = Pick<
  Preset,
  "price" | "currency" | "billing_cycle" | "billing_cycle_months" | "cycle_note"
>;

function cycleSuffix(p: Pick<PriceShape, "billing_cycle" | "billing_cycle_months" | "cycle_note">) {
  if (p.billing_cycle === "monthly") return "/月";
  if (p.billing_cycle === "yearly") return "/年";
  if (p.billing_cycle === "custom" && p.billing_cycle_months)
    return `/${p.billing_cycle_months} 个月`;
  if (p.cycle_note) return ` ${p.cycle_note}`;
  return "";
}

/** 单个层级（或单档预设）的参考价与周期，例如「$20/月」；没有参考价时写「价格自填」。 */
export function planPriceText(p: PriceShape): string {
  const cycle = cycleSuffix(p);
  if (p.price === null) return cycle ? `价格自填${cycle.startsWith("/") ? "" : cycle}` : "价格自填";
  return compactMoney(p.price, p.currency) + cycle;
}

/** 预设卡片副标题的参考价文本：单档直接显示参考价，多档显示价格区间、起价或层级数。 */
export function presetPriceText(p: Preset): string {
  const [only] = p.plans;
  if (!only) return planPriceText(p);
  if (p.plans.length === 1) return planPriceText(only);

  const priced = p.plans
    .map((pl) => ({ plan: pl, num: pl.price === null ? Number.NaN : Number(pl.price) }))
    .filter((x) => Number.isFinite(x.num));

  const [firstItem, ...rest] = priced;
  if (!firstItem) return `${p.plans.length} 个层级`;

  const first = firstItem.plan;
  const sameUnit =
    priced.length === p.plans.length &&
    priced.every(
      (x) =>
        x.plan.currency === first.currency &&
        x.plan.billing_cycle === first.billing_cycle &&
        x.plan.billing_cycle_months === first.billing_cycle_months,
    );

  let min = firstItem;
  let max = firstItem;
  for (const item of rest) {
    if (item.num < min.num) min = item;
    if (item.num > max.num) max = item;
  }

  if (sameUnit && min.num < max.num) {
    return `${compactMoney(min.plan.price!, min.plan.currency)}–${compactMoney(max.plan.price!, max.plan.currency)}${cycleSuffix(min.plan)}`;
  }
  const base = planPriceText(min.plan);
  return min.num < max.num ? `${base}起 · ${p.plans.length} 档` : `${base} · ${p.plans.length} 档`;
}

/** 搜索：服务名、层级名、别名、分类名、key 宽松匹配。 */
export function filterPresets(catalog: PresetCatalog, q: string, category: string): Preset[] {
  const query = q.trim();
  return catalog.presets.filter(
    (p) =>
      (category === "all" || p.category === category) &&
      (!query ||
        looseMatch(
          [p.name, p.key, p.category_label, ...p.aliases, ...p.plans.map((pl) => pl.name)],
          query,
        )),
  );
}

const normName = (s: string) => s.replace(/\s+/g, "").toLowerCase();

/** 已有服务里与预设对应的那个：先按 preset_key，再按名称（不区分大小写和空白）。 */
export function serviceForPreset(services: Service[], p: Preset): Service | undefined {
  const byKey = services.find((s) => s.preset_key === p.key);
  if (byKey) return byKey;
  return services.find((s) => normName(s.name) === normName(p.name));
}

/** 根据已有服务反查对应预设：先按 preset_key，再按服务名。 */
export function presetForService(
  catalog: PresetCatalog | undefined,
  service: Pick<Service, "name" | "preset_key"> | undefined,
): Preset | null {
  if (!catalog || !service) return null;
  if (service.preset_key) {
    const byKey = catalog.presets.find((p) => p.key === service.preset_key);
    if (byKey) return byKey;
  }
  return catalog.presets.find((p) => normName(p.name) === normName(service.name)) ?? null;
}

/** 选中某个订阅层级时要写入表单的字段。 */
export function planDefaults(plan: PresetPlan) {
  return {
    plan_name: plan.name,
    current_price_amount: plan.price ?? "",
    current_price_currency: plan.currency,
    billing_cycle: plan.billing_cycle === "unknown" ? "" : plan.billing_cycle,
    billing_cycle_months:
      plan.billing_cycle === "custom" && plan.billing_cycle_months !== null
        ? String(plan.billing_cycle_months)
        : "",
    credit_based: plan.credit_based ? "yes" : "",
  };
}

/** 预设对应的订阅表单预填。有 plans 时默认取指定层级（缺省为首档）并填套餐名。 */
export function presetDefaults(p: Preset, plan?: PresetPlan): Record<string, string> {
  const target = plan ?? p.plans[0];
  const d: Record<string, string> = {
    usage_status: "active",
    renewal_mode: p.renewal_mode,
  };
  if (target) {
    const filled = planDefaults(target);
    d.plan_name = filled.plan_name;
    if (filled.current_price_amount) d.current_price_amount = filled.current_price_amount;
    d.current_price_currency = filled.current_price_currency;
    if (filled.billing_cycle) d.billing_cycle = filled.billing_cycle;
    if (filled.billing_cycle_months) d.billing_cycle_months = filled.billing_cycle_months;
    if (filled.credit_based) d.credit_based = filled.credit_based;
    return d;
  }
  if (p.price !== null) {
    d.current_price_amount = p.price;
    d.current_price_currency = p.currency;
  } else {
    d.current_price_currency = p.currency;
  }
  if (p.billing_cycle !== "unknown") d.billing_cycle = p.billing_cycle;
  if (p.billing_cycle_months !== null) d.billing_cycle_months = String(p.billing_cycle_months);
  if (p.credit_based) d.credit_based = "yes";
  return d;
}

/** 预设新建服务时一起写入的字段：预设标识、图标、品牌色、官网。 */
export function presetServiceFields(p: Preset): Record<string, string> {
  const d: Record<string, string> = {
    name: p.name,
    preset_key: p.key,
    brand_color: p.brand_color,
  };
  if (p.has_icon) d.icon_key = p.key;
  if (p.website_url) d.website_url = p.website_url;
  return d;
}

export const PRESET_DRAFT = "preset:";
