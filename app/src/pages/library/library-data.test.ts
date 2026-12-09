import { expect, test } from "vite-plus/test";
import type { Account, Category, ExchangeRate, Service } from "@/lib/types";
import {
  byId,
  countBy,
  filterAccounts,
  filterRates,
  filterServices,
  parseRateDraft,
  sortRates,
  tagUsage,
} from "./library-data";

const row = { version: 1, created_at: "", updated_at: "" };

const services: Service[] = [
  {
    ...row,
    id: "svc_a",
    name: "Lumen AI",
    category_id: "cat_ai",
    description: "写作和代码助手",
    website_url: null,
    pricing_url: null,
    notes: null,
    archived_at: null,
    preset_key: null,
    icon_key: null,
    brand_color: null,
    tags: ["写作", "代码"],
  },
  {
    ...row,
    id: "svc_b",
    name: "Cloudnest",
    category_id: null,
    description: null,
    website_url: null,
    pricing_url: null,
    notes: null,
    archived_at: null,
    preset_key: null,
    icon_key: null,
    brand_color: null,
    tags: ["存储", "写作"],
  },
];
const categories = byId<Category>([{ ...row, id: "cat_ai", name: "AI 工具", description: null }]);

test("服务搜索宽松匹配名称、分类、标签、简介", () => {
  expect(filterServices(services, "lumen", categories).map((s) => s.id)).toEqual(["svc_a"]);
  expect(filterServices(services, "ai工具", categories).map((s) => s.id)).toEqual(["svc_a"]);
  expect(filterServices(services, "写作", categories).map((s) => s.id)).toEqual(["svc_a", "svc_b"]);
  expect(filterServices(services, "代码助手", categories).map((s) => s.id)).toEqual(["svc_a"]);
});

test("计数按外键和标签名", () => {
  expect(countBy([{ s: "a" }, { s: "a" }, { s: null }], (r) => r.s).get("a")).toBe(2);
  const usage = tagUsage(services);
  expect(usage.get("写作")).toBe(2);
  expect(usage.get("存储")).toBe(1);
});

test("账号按服务名也能搜到", () => {
  const accounts: Account[] = [
    {
      ...row,
      id: "acc_1",
      service_id: "svc_b",
      alias: "工作邮箱",
      identifier_hint: "a***@example.com",
      workspace_name: null,
      notes: null,
      archived_at: null,
    },
  ];
  expect(filterAccounts(accounts, "cloud", byId(services))).toHaveLength(1);
  expect(filterAccounts(accounts, "lumen", byId(services))).toHaveLength(0);
});

test("汇率新的在前，搜索匹配币种和来源", () => {
  const rate = (id: string, base: string, as_of: string): ExchangeRate => ({
    ...row,
    id,
    base_currency: base,
    quote_currency: "CNY",
    rate: "7.1",
    as_of,
    source: "银行牌价",
  });
  const rates = [
    rate("a", "USD", "2026-11-01"),
    rate("b", "EUR", "2026-12-01"),
    rate("c", "JPY", "2026-12-01"),
  ];
  expect(sortRates(rates).map((r) => r.id)).toEqual(["b", "c", "a"]);
  expect(filterRates(rates, "usd").map((r) => r.id)).toEqual(["a"]);
  expect(filterRates(rates, "牌价")).toHaveLength(3);
});

test("新增汇率的预填", () => {
  expect(parseRateDraft("usd-CNY")).toEqual({ base_currency: "USD", quote_currency: "CNY" });
  expect(parseRateDraft("(未知币种)-CNY")).toEqual({});
  expect(parseRateDraft(undefined)).toEqual({});
});
