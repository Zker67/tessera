import { expect, test } from "vite-plus/test";
import type { Preset, PresetCatalog, Service } from "@/lib/types";
import {
  filterPresets,
  presetDefaults,
  presetPriceText,
  presetServiceFields,
  serviceForPreset,
} from "./presets";

// 数据都是虚构的。
const base: Preset = {
  key: "lumen",
  name: "Lumen Pro",
  category: "ai",
  category_label: "AI 与模型",
  brand_color: "#123456",
  price: "20.00",
  currency: "USD",
  billing_cycle: "monthly",
  billing_cycle_months: null,
  cycle_note: null,
  auto_renew: "on",
  payment_method: "credit_card",
  website_url: "https://lumen.example",
  manage_url: null,
  has_icon: true,
  fallback_icon: "AutoAwesome",
  aliases: ["流明"],
  credit_based: true,
  origin: "tessera",
};
const catalog: PresetCatalog = {
  version: 1,
  upstream: { repo: "", commit: "", license: "" },
  categories: [{ key: "ai", label: "AI 与模型" }],
  presets: [
    base,
    { ...base, key: "cloudy", name: "Cloudy Disk", category: "storage", aliases: [], price: null },
  ],
};

test("参考价与周期：没有参考价时写「价格自填」", () => {
  expect(presetPriceText(base)).toBe("$20/月");
  expect(presetPriceText({ ...base, price: null })).toBe("价格自填");
  expect(presetPriceText({ ...base, billing_cycle: "custom", billing_cycle_months: 3 })).toBe(
    "$20/3 个月",
  );
});

test("搜索匹配名称、别名和分类，分类筛选", () => {
  expect(filterPresets(catalog, "流明", "all").map((p) => p.key)).toEqual(["lumen"]);
  expect(filterPresets(catalog, "", "storage").map((p) => p.key)).toEqual(["cloudy"]);
  expect(filterPresets(catalog, "cloud", "ai")).toEqual([]);
});

test("预填：价格、币种、周期、自动续费、积分制；新服务带图标和品牌色", () => {
  expect(presetDefaults(base)).toEqual({
    usage_status: "active",
    auto_renew: "on",
    current_price_amount: "20.00",
    current_price_currency: "USD",
    billing_cycle: "monthly",
    credit_based: "yes",
  });
  expect(
    presetDefaults({ ...base, price: null, auto_renew: "unknown", credit_based: false }),
  ).toEqual({
    usage_status: "active",
    auto_renew: "unknown",
    current_price_currency: "USD",
    billing_cycle: "monthly",
  });
  expect(presetServiceFields(base)).toEqual({
    name: "Lumen Pro",
    preset_key: "lumen",
    brand_color: "#123456",
    icon_key: "lumen",
    website_url: "https://lumen.example",
  });
});

test("已有服务按预设标识或名称对应", () => {
  const row = {
    version: 1,
    created_at: "",
    updated_at: "",
    category_id: null,
    description: null,
    website_url: null,
    pricing_url: null,
    notes: null,
    archived_at: null,
    tags: [],
    icon_key: null,
    brand_color: null,
  };
  const services: Service[] = [
    { ...row, id: "svc_a", name: "lumen  pro", preset_key: null },
    { ...row, id: "svc_b", name: "另一个", preset_key: "lumen" },
  ];
  expect(serviceForPreset(services, base)?.id).toBe("svc_b");
  expect(serviceForPreset(services.slice(0, 1), base)?.id).toBe("svc_a");
});
