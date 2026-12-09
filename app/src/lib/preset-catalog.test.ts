import { expect, test } from "vite-plus/test";
import { presetPriceText } from "@/pages/subscriptions/presets";
import { normalizePresetCatalog } from "./preset-catalog";

// 数据都是虚构的：模拟旧版服务端返回的预设（没有 plans、aliases 字段）。
const legacy = {
  version: 1,
  upstream: { repo: "example/presets", commit: "abc", license: "MIT" },
  categories: [{ key: "ai", label: "AI" }],
  presets: [
    {
      key: "demoai",
      name: "Demo AI",
      category: "ai",
      category_label: "AI",
      brand_color: "#123456",
      price: "20",
      currency: "USD",
      billing_cycle: "monthly" as const,
      billing_cycle_months: null,
      cycle_note: null,
    },
  ],
};

test("旧服务端缺 plans / aliases 时补成空数组，单档参考价照常显示", () => {
  const catalog = normalizePresetCatalog(legacy);
  const [preset] = catalog.presets;
  expect(preset?.plans).toEqual([]);
  expect(preset?.aliases).toEqual([]);
  expect(preset && presetPriceText(preset)).toBe("$20/月");
});

test("空响应得到空目录", () => {
  expect(normalizePresetCatalog(null)).toMatchObject({ categories: [], presets: [] });
});
