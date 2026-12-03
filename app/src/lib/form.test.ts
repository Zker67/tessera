import { describe, expect, test } from "vite-plus/test";
import type { FieldSpec } from "./fields";
import {
  buildPayload,
  initialValues,
  isFlexDate,
  normalizeDecimal,
  parseField,
  rebase,
  splitIssues,
  validateField,
} from "./form";
import type { MetaSchema } from "./types";

const fields: FieldSpec[] = [
  { name: "name", kind: "text", required: true },
  { name: "amount", kind: "decimal" },
  { name: "currency", kind: "currency" },
  { name: "lead_days", kind: "int" },
  { name: "paid_at", kind: "date" },
  { name: "tags", kind: "tags" },
  { name: "enabled", kind: "bool" },
  { name: "kind", kind: "enum", enumGroup: "payment_kind" },
  { name: "service_id", kind: "ref", createOnly: true },
];

const props = {
  name: { type: "string", maxLength: 5 },
  amount: { type: ["string", "number", "null"] },
  currency: { type: ["string", "null"] },
  lead_days: { type: "integer", minimum: 0, maximum: 365 },
  paid_at: { type: ["string", "null"] },
  tags: { type: "array", items: { type: "string", maxLength: 3 } },
  enabled: { type: "boolean" },
  kind: { type: "string", enum: ["payment", "refund"] },
};

const meta: MetaSchema = {
  type: "payments",
  label: "付款记录",
  id_prefix: "pay_",
  archivable: false,
  list_filters: [],
  create_schema: {
    required: ["name", "service_id"],
    properties: { ...props, service_id: { type: "string" } },
  },
  update_schema: { properties: props },
};

const spec = (name: string) => fields.find((f) => f.name === name)!;

describe("输入解析", () => {
  test("空输入是 null，不是 0", () => {
    expect(parseField(spec("amount"), "")).toEqual({ ok: true, value: null });
    expect(parseField(spec("lead_days"), "  ")).toEqual({ ok: true, value: null });
  });

  test("金额保持十进制字符串，去掉千分位和前导 0", () => {
    expect(normalizeDecimal("1,234.50")).toBe("1234.50");
    expect(normalizeDecimal("007.5")).toBe("7.5");
    expect(normalizeDecimal("-0.25")).toBe("-0.25");
    expect(normalizeDecimal("1.1234567")).toBeNull();
    expect(normalizeDecimal("12元")).toBeNull();
    expect(parseField(spec("amount"), "0")).toEqual({ ok: true, value: "0" });
  });

  test("币种转大写，长度不对时报错", () => {
    expect(parseField(spec("currency"), "usd")).toEqual({ ok: true, value: "USD" });
    expect(parseField(spec("currency"), "US").ok).toBe(false);
  });

  test("灵活精度日期", () => {
    expect(isFlexDate("2026-12-02")).toBe(true);
    expect(isFlexDate("2026-12-02T09:30")).toBe(true);
    expect(isFlexDate("2026-12-02T09:30:00+08:00")).toBe(true);
    expect(isFlexDate("2026-02-30")).toBe(false);
    expect(isFlexDate("2026/12/02")).toBe(false);
  });

  test("标签去重去空", () => {
    expect(parseField(spec("tags"), [" AI ", "AI", "", "写作"])).toEqual({
      ok: true,
      value: ["AI", "写作"],
    });
  });
});

describe("按 schema 校验", () => {
  test("新建时 schema 的必填生效", () => {
    expect(validateField(spec("service_id"), "", "create", meta)).toBe("必填");
    expect(validateField(spec("service_id"), "", "edit", meta)).toBeNull();
  });

  test("长度和整数范围", () => {
    expect(validateField(spec("name"), "一二三四五六", "create", meta)).toBe("最多 5 个字");
    expect(validateField(spec("lead_days"), "400", "edit", meta)).toBe("不能大于 365");
    expect(validateField(spec("lead_days"), "1.5", "edit", meta)).toBe("应为整数");
    expect(validateField(spec("tags"), ["很长的标签"], "create", meta)).toContain("最多 3 个字");
  });
});

describe("提交内容", () => {
  test("新建只带填了的字段", () => {
    const values = { ...initialValues(fields), name: "Pro", amount: "20", service_id: "svc_1" };
    const p = buildPayload(fields, values, initialValues(fields), "create", meta);
    expect(p.errors).toEqual({});
    expect(p.data).toEqual({ name: "Pro", amount: "20", service_id: "svc_1", enabled: false });
  });

  test("编辑只带改过的字段，清空的字段提交 null，创建后不可改的字段不提交", () => {
    const record = {
      name: "Pro",
      amount: "20.00",
      currency: "USD",
      lead_days: 3,
      paid_at: null,
      tags: ["AI"],
      enabled: true,
      kind: "payment",
      service_id: "svc_1",
    };
    const initial = initialValues(fields, record);
    const values = { ...initial, currency: "", lead_days: "7", service_id: "svc_2" };
    const p = buildPayload(fields, values, initial, "edit", meta);
    expect(p.data).toEqual({ currency: null, lead_days: 7 });
    expect(p.changed.sort()).toEqual(["currency", "lead_days"]);
  });

  test("有错误时不提交", () => {
    const values = { ...initialValues(fields), name: "", amount: "abc" };
    const p = buildPayload(fields, values, initialValues(fields), "create", meta);
    expect(Object.keys(p.errors).sort()).toEqual(["amount", "name", "service_id"]);
  });
});

test("服务端字段错误按字段分开", () => {
  const { byField, rest } = splitIssues(
    [
      { field: "data.amount", message: "金额无效" },
      { field: "other", message: "别的问题" },
    ],
    ["amount"],
  );
  expect(byField).toEqual({ amount: "金额无效" });
  expect(rest).toEqual(["别的问题"]);
});

describe("版本冲突后的合并", () => {
  const old = { name: "Pro", amount: "20", currency: "USD" };
  const f: FieldSpec[] = [
    { name: "name", kind: "text" },
    { name: "amount", kind: "decimal" },
    { name: "currency", kind: "currency" },
  ];

  test("保留用户改过的字段，其他取最新记录", () => {
    const initial = initialValues(f, old);
    const mine = { ...initial, amount: "25" };
    const r = rebase(f, initial, mine, { name: "Pro Max", amount: "20", currency: "USD" });
    expect(r.values).toEqual({ name: "Pro Max", amount: "25", currency: "USD" });
    expect(r.overlap).toEqual([]);
  });

  test("同一个字段两边都改了时列出来", () => {
    const initial = initialValues(f, old);
    const mine = { ...initial, amount: "25" };
    const r = rebase(f, initial, mine, { name: "Pro", amount: "30", currency: "USD" });
    expect(r.values.amount).toBe("25");
    expect(r.overlap).toEqual(["amount"]);
  });
});
