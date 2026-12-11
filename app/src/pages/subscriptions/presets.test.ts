import { expect, test } from "vite-plus/test";
import type { Preset, PresetCatalog, PresetPlan, Service } from "@/lib/types";
import {
  filterPresets,
  planDefaults,
  planPriceText,
  presetDefaults,
  presetForService,
  presetPriceText,
  presetServiceFields,
  serviceForPreset,
} from "./presets";

// 数据都是虚构的。
const planPro: PresetPlan = {
  key: "pro",
  name: "Pro",
  price: "20.00",
  currency: "USD",
  billing_cycle: "monthly",
  billing_cycle_months: null,
  cycle_note: null,
  credit_based: true,
};

const planMax: PresetPlan = {
  key: "max",
  name: "Max 5x",
  price: "100.00",
  currency: "USD",
  billing_cycle: "monthly",
  billing_cycle_months: null,
  cycle_note: null,
  credit_based: false,
};

const base: Preset = {
  key: "lumen",
  name: "Lumen",
  category: "ai",
  category_label: "AI 与模型",
  brand_color: "#123456",
  price: "20.00",
  currency: "USD",
  billing_cycle: "monthly",
  billing_cycle_months: null,
  cycle_note: null,
  renewal_mode: "auto",
  payment_method: "credit_card",
  website_url: "https://lumen.example",
  manage_url: null,
  has_icon: true,
  fallback_icon: "AutoAwesome",
  aliases: ["流明"],
  credit_based: true,
  plans: [],
  origin: "tessera",
};

const multi: Preset = {
  ...base,
  plans: [planPro, planMax],
};

const catalog: PresetCatalog = {
  version: 1,
  upstream: { repo: "", commit: "", license: "" },
  categories: [{ key: "ai", label: "AI 与模型" }],
  presets: [
    multi,
    {
      ...base,
      key: "cloudy",
      name: "Cloudy Disk",
      category: "storage",
      aliases: [],
      price: null,
      plans: [],
    },
  ],
};

test("参考价与周期：单档与多层级展示区间、起价或层级数", () => {
  expect(presetPriceText(base)).toBe("$20/月");
  expect(presetPriceText({ ...base, price: null })).toBe("价格自填");
  expect(presetPriceText({ ...base, billing_cycle: "custom", billing_cycle_months: 3 })).toBe(
    "$20/3 个月",
  );
  expect(presetPriceText(multi)).toBe("$20–$100/月");
  expect(
    presetPriceText({
      ...base,
      plans: [
        { ...planPro, price: "9.99", billing_cycle: "monthly" },
        { ...planMax, price: "69.99", billing_cycle: "yearly" },
      ],
    }),
  ).toBe("$9.99/月起 · 2 档");
  expect(
    presetPriceText({
      ...base,
      plans: [
        { ...planPro, price: null },
        { ...planMax, price: null },
      ],
    }),
  ).toBe("2 个层级");
  expect(planPriceText(planMax)).toBe("$100/月");
});

test("搜索匹配服务名、层级名、别名和分类，分类筛选", () => {
  expect(filterPresets(catalog, "流明", "all").map((p) => p.key)).toEqual(["lumen"]);
  expect(filterPresets(catalog, "Max 5x", "all").map((p) => p.key)).toEqual(["lumen"]);
  expect(filterPresets(catalog, "", "storage").map((p) => p.key)).toEqual(["cloudy"]);
  expect(filterPresets(catalog, "cloud", "ai")).toEqual([]);
});

test("预填：单档沿用顶层，多层级默认首档且支持切换层级", () => {
  expect(presetDefaults(base)).toEqual({
    usage_status: "active",
    renewal_mode: "auto",
    current_price_amount: "20.00",
    current_price_currency: "USD",
    billing_cycle: "monthly",
    credit_based: "yes",
  });
  expect(presetDefaults(multi)).toEqual({
    usage_status: "active",
    renewal_mode: "auto",
    plan_name: "Pro",
    current_price_amount: "20.00",
    current_price_currency: "USD",
    billing_cycle: "monthly",
    credit_based: "yes",
  });
  expect(presetDefaults(multi, planMax)).toEqual({
    usage_status: "active",
    renewal_mode: "auto",
    plan_name: "Max 5x",
    current_price_amount: "100.00",
    current_price_currency: "USD",
    billing_cycle: "monthly",
  });
  expect(planDefaults(planMax)).toEqual({
    plan_name: "Max 5x",
    current_price_amount: "100.00",
    current_price_currency: "USD",
    billing_cycle: "monthly",
    billing_cycle_months: "",
    credit_based: "",
  });
  expect(
    presetDefaults({ ...base, price: null, renewal_mode: "unknown", credit_based: false }),
  ).toEqual({
    usage_status: "active",
    renewal_mode: "unknown",
    current_price_currency: "USD",
    billing_cycle: "monthly",
  });
  expect(presetServiceFields(base)).toEqual({
    name: "Lumen",
    preset_key: "lumen",
    brand_color: "#123456",
    icon_key: "lumen",
    website_url: "https://lumen.example",
  });
});

test("已有服务与预设双向对应（按 preset_key 或名称）", () => {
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
    { ...row, id: "svc_a", name: "  lumen ", preset_key: null },
    { ...row, id: "svc_b", name: "另一个", preset_key: "lumen" },
  ];
  expect(serviceForPreset(services, base)?.id).toBe("svc_b");
  expect(serviceForPreset(services.slice(0, 1), base)?.id).toBe("svc_a");
  expect(presetForService(catalog, services[0])?.key).toBe("lumen");
  expect(presetForService(catalog, services[1])?.key).toBe("lumen");
});
