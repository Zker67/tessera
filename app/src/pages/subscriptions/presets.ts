import { compactMoney } from "@/lib/format";
import { looseMatch } from "@/lib/search";
import type { Preset, PresetCatalog, Service } from "@/lib/types";

// 服务预设（GET /api/presets，来自 Subnook 的预设表 + Tessera 增量，见 THIRD_PARTY_NOTICES.md）：
// 只是新建时的模板，保存后的服务、订阅和预设没有联动。这里只做展示与预填，不做金额运算。

/** 预设的参考价与周期，例如「$20/月」；没有参考价时写周期或「价格自填」。 */
export function presetPriceText(p: Preset): string {
  const cycle =
    p.billing_cycle === "monthly"
      ? "/月"
      : p.billing_cycle === "yearly"
        ? "/年"
        : p.billing_cycle === "custom" && p.billing_cycle_months
          ? `/${p.billing_cycle_months} 个月`
          : p.cycle_note
            ? ` ${p.cycle_note}`
            : "";
  if (p.price === null) return cycle ? `价格自填${cycle.startsWith("/") ? "" : cycle}` : "价格自填";
  return compactMoney(p.price, p.currency) + cycle;
}

/** 搜索：名称、别名、分类名、key 宽松匹配。 */
export function filterPresets(catalog: PresetCatalog, q: string, category: string): Preset[] {
  const query = q.trim();
  return catalog.presets.filter(
    (p) =>
      (category === "all" || p.category === category) &&
      (!query || looseMatch([p.name, p.key, p.category_label, ...p.aliases], query)),
  );
}

/** 已有服务里与预设对应的那个：先按 preset_key，再按名称（不区分大小写和空白）。 */
export function serviceForPreset(services: Service[], p: Preset): Service | undefined {
  const byKey = services.find((s) => s.preset_key === p.key);
  if (byKey) return byKey;
  const norm = (s: string) => s.replace(/\s+/g, "").toLowerCase();
  return services.find((s) => norm(s.name) === norm(p.name));
}

/** 预设对应的订阅表单预填。价格、币种、周期照抄参考值；自动续费按默认付款方式（手动付款为未知）。 */
export function presetDefaults(p: Preset): Record<string, string> {
  const d: Record<string, string> = {
    usage_status: "active",
    auto_renew: p.auto_renew,
  };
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
