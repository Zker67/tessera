// 生成 internal/core/testdata 下的对照基准：用 Node 版 @tessera/core（Zod、Temporal、ICU）
// 计算一批输入的结果，Go 测试逐条比对。只在 Node 版行为变化时重新生成：
//
//   node internal/parity/node/gen-fixtures.ts
//   vp check --fix internal/core/testdata    # 按仓库的格式化规则排版
//
// 输出文件里超过 64 个字符的重复字符串写成 {"$rep": 单元, "n": 次数}，Go 测试按同样规则展开。
/// <reference lib="esnext" />
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "../../../packages/core/node_modules/zod/index.js";
import * as core from "../../../packages/core/src/index.ts";

// core 用 "zod" 导入，类型来自 zod 的 index.d.cts；这里按路径导入，类型来自 index.d.ts，两份声明的类型不互通。
// 运行时是同一个模块实例，所以只在把 core 的 schema 交给 z 时转换类型。
const zodType = (s: unknown) => s as z.ZodType;

const OUT = fileURLToPath(new URL("../../core/testdata/", import.meta.url));

// ---------- 长字符串压缩 ----------
const UNITS = ["a", "😀", " ", "x"];
function compact(v: unknown): unknown {
  if (typeof v === "string" && v.length > 64) {
    for (const u of UNITS) {
      const n = v.length / u.length;
      if (Number.isInteger(n) && u.repeat(n) === v) return { $rep: u, n };
    }
    return v;
  }
  if (Array.isArray(v)) return v.map(compact);
  if (v && typeof v === "object") {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, compact(x)]));
  }
  return v;
}
function write(name: string, items: unknown[] | Record<string, unknown>) {
  const body = Array.isArray(items)
    ? `[\n${items.map((i) => JSON.stringify(compact(i))).join(",\n")}\n]\n`
    : `${JSON.stringify(compact(items), null, 1)}\n`;
  writeFileSync(join(OUT, name), body);
  console.log(`写入 ${name}（${Array.isArray(items) ? items.length + " 条" : "对象"}）`);
}
const rep = (u: string, n: number) => u.repeat(n);

// ---------- 1. describe ----------
// plain_schemas 是查询、续费、余额等非实体 schema 的 JSON Schema，G2 生成 MCP 工具参数时对照
const plainJSON = (s: unknown) =>
  z.toJSONSchema(zodType(s), { io: "input", unrepresentable: "any" });
write("describe.json", {
  all: core.describeAll(),
  entities: Object.fromEntries(core.ENTITY_TYPES.map((t) => [t, core.describeEntity(t)])),
  plain_schemas: {
    subscription_query: plainJSON(core.subscriptionQuerySchema),
    reminder_job_query: plainJSON(core.reminderJobQuerySchema),
    search_services: plainJSON(core.searchServicesSchema),
    renewal: plainJSON(core.renewalSchema),
    record_balance: plainJSON(core.recordBalanceSchema),
    settings_patch: plainJSON(core.settingsPatchSchema),
    create_token: plainJSON(core.createTokenSchema),
    create_app_device: plainJSON(core.createAppDeviceSchema),
  },
});

// ---------- 2. Zod 校验 ----------
type Issue = { field: string; message: string };
function runEntity(type: core.EntityType, which: "create" | "update", input: unknown) {
  const def = core.ENTITIES[type];
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, issues: [{ field: "(root)", message: "应为对象" }] };
  }
  const parsed = def[which].safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((i) => ({
        field: i.path.join(".") || "(root)",
        message:
          i.code === "unrecognized_keys"
            ? `${def.label}没有这些字段：${(i as any).keys.join(", ")}`
            : i.message,
      })),
    };
  }
  return { ok: true, data: parsed.data };
}
function runPlain(schema: z.ZodType, input: unknown) {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((i): Issue => ({
        field: i.path.join(".") || "(root)",
        message: i.message,
      })),
    };
  }
  return { ok: true, data: parsed.data };
}

const BASES: Record<core.EntityType, Record<string, unknown>> = {
  categories: { name: "分类" },
  tags: { name: "标签" },
  services: { name: "服务" },
  accounts: { service_id: "svc_1", alias: "个人" },
  subscriptions: { service_id: "svc_1" },
  entitlements: { subscription_id: "sub_1", name: "积分" },
  balance_observations: { entitlement_id: "ent_1" },
  credit_batches: { entitlement_id: "ent_1" },
  payments: { subscription_id: "sub_1", amount: "1" },
  links: { service_id: "svc_1", kind: "feature", label: "入口", url: "https://example.com" },
  use_cases: { service_id: "svc_1", title: "用途" },
  reminder_rules: { event_type: "charge", lead_days: 1 },
  exchange_rates: {
    base_currency: "USD",
    quote_currency: "CNY",
    rate: "7.1",
    as_of: "2027-01-01",
    source: "示例",
  },
};

const UNIVERSAL: unknown[] = [null, true, 1, "x", [], {}];
const DATE_PROBES = [
  "2027-01-31",
  "2027-02-29",
  "2028-02-29",
  "2027-13-01",
  "0000-01-01",
  "2027-1-1",
  " 2027-01-01",
  "2027-01-01T10:00",
  "2027-01-01T10:00:59",
  "2027-01-01T10:00:60",
  "2027-01-01T24:00",
  "2027-01-01T10:60",
  "2027-01-01T10:00Z",
  "2027-01-01T10:00:00.123456789+08:00",
  "2027-01-01T10:00:00.1234567891Z",
  "2027-01-01T10:00+24:00",
  "2027-01-01T10:00-00:00",
  "2027-01-01T10:00+05:60",
  "2027-01-01t10:00z",
  "2027-01-01T10:00.5Z",
  "",
  12,
];
const URL_PROBES = [
  "http://x",
  "https://example.com/a b",
  "HTTPS://EXAMPLE.COM",
  "ftp://x",
  "http://",
  " https://x ",
  "https://x　y",
  "",
  "   ",
];
const CURRENCY_PROBES = ["usd", " usd ", "US", "USDX", "ßd", "ﬀa", "ＵＳＤ", "", 840];
const ID_PROBES = ["svc_1", "acc_1", "sub_1", "ent_1", "pay_1", " svc_1 ", "svc", "SVC_1", ""];
const TEXT_EXTRA = ["", " ", "  x  ", "　全角空白　", "﻿bom"];
const DECIMAL_PROBES: unknown[] = [
  "12.5",
  " 12.5 ",
  "-3",
  "+3",
  "1.1234567",
  "1.123456",
  "00012.50",
  ".5",
  "5.",
  "1e3",
  "-0",
  "0",
  "abc",
  "1.1234567x",
  "",
  12.5,
  0,
  -2,
  1e21,
  0.30000000000000004,
  1e-7,
  123456789012345680000,
  false,
];
const INT_PROBES: unknown[] = [
  0,
  1,
  -1,
  1.5,
  365,
  366,
  9007199254740991,
  9007199254740992,
  -9007199254740992,
  "1",
  1e21,
];
const NUMBER_PROBES: unknown[] = [0, -1, 1.5, 1e21, 1e-7, "1", false];
const BOOL_PROBES: unknown[] = [true, false, "true", 0];
const ARRAY_PROBES: unknown[] = [
  [],
  ["a"],
  [""],
  ["  b  ", "a"],
  ["a", "a"],
  [1],
  [rep("a", 40)],
  [rep("a", 41)],
  Array.from({ length: 50 }, (_, i) => `t${i}`),
  Array.from({ length: 51 }, (_, i) => `t${i}`),
  "a",
  [null],
];

function propertyProbes(name: string, schema: any): unknown[] {
  const probes: unknown[] = [...UNIVERSAL];
  const variants: any[] = schema.anyOf ?? [schema];
  const types = new Set<string>();
  let enumValues: string[] | null = null;
  let maxLength: number | null = null;
  for (const v of variants) {
    for (const t of [v.type].flat()) if (t) types.add(t);
    if (v.enum) enumValues = v.enum;
    if (v.maxLength !== undefined) maxLength = v.maxLength;
  }
  if (enumValues) {
    probes.push(
      enumValues[0],
      enumValues.at(-1),
      "not_a_value",
      enumValues[0]!.toUpperCase(),
      ` ${enumValues[0]}`,
    );
    return probes;
  }
  if (types.has("array")) return [...probes, ...ARRAY_PROBES];
  if (types.has("boolean")) return [...probes, ...BOOL_PROBES];
  if (types.has("string") && types.has("number")) return [...probes, ...DECIMAL_PROBES];
  if (types.has("integer")) return [...probes, ...INT_PROBES];
  if (types.has("number")) return [...probes, ...NUMBER_PROBES];
  if (maxLength !== null) {
    return [
      ...probes,
      ...TEXT_EXTRA,
      rep("a", maxLength),
      rep("a", maxLength + 1),
      ` ${rep("a", maxLength)}`,
      rep("😀", maxLength),
      rep("😀", maxLength + 1),
      rep(" ", maxLength + 1),
    ];
  }
  if (name.endsWith("_id") || name === "entitlement_id") return [...probes, ...ID_PROBES];
  if (name.includes("url")) return [...probes, ...URL_PROBES];
  if (name.includes("currency")) return [...probes, ...CURRENCY_PROBES];
  if (name.endsWith("_at") || name.includes("deadline") || name === "as_of") {
    return [...probes, ...DATE_PROBES];
  }
  // 其他普通字符串（查询参数等）
  return [...probes, "", "  x  ", rep("a", 200), rep("a", 201)];
}

const zodCases: unknown[] = [];
function caseFor(schemaName: string, input: unknown, result: unknown) {
  zodCases.push({ schema: schemaName, input, ...(result as object) });
}
function withField(base: Record<string, unknown>, field: string, value: unknown) {
  return { ...base, [field]: value };
}
function without(base: Record<string, unknown>, field: string) {
  const copy = { ...base };
  delete copy[field];
  return copy;
}

for (const type of core.ENTITY_TYPES) {
  for (const which of ["create", "update"] as const) {
    const name = `${which}:${type}`;
    const schema = core.ENTITIES[type][which];
    const json = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as any;
    const base = which === "create" ? BASES[type] : {};
    const run = (input: unknown) => caseFor(name, input, runEntity(type, which, input));
    run(base);
    for (const root of [null, [], "x", 1]) run(root);
    run({});
    run({ ...base, colour: "red" });
    run({ ...base, zeta: 1, alpha: 2 });
    run({ ...base, b: 1, "10": 2, "2": 3 });
    for (const [field, prop] of Object.entries(json.properties as Record<string, unknown>)) {
      if (field in base) run(without(base, field));
      // 更新 schema 的字段规则与新建相同（只多了可省略），只测通用探针，控制基准文件大小
      const probes = which === "create" ? propertyProbes(field, prop) : UNIVERSAL;
      for (const p of probes) run(withField(base, field, p));
    }
    // 多个字段同时出错，并带未知字段：检查问题的顺序
    const bad: Record<string, unknown> = { extra_field: 1 };
    for (const field of Object.keys(json.properties))
      bad[field] = field === "tags" ? "x" : { nested: true };
    run(bad);
  }
}

const PLAIN_SCHEMAS: [string, unknown, Record<string, unknown>][] = [
  ["subscription_query", core.subscriptionQuerySchema, {}],
  ["reminder_job_query", core.reminderJobQuerySchema, {}],
  ["search_services", core.searchServicesSchema, {}],
  ["renewal", core.renewalSchema, { auto_renew: "off", version: 1 }],
  [
    "record_balance",
    core.recordBalanceSchema,
    { entitlement_id: "ent_1", value: 1, observed_at: null },
  ],
  ["settings_patch", core.settingsPatchSchema, {}],
  ["create_token", core.createTokenSchema, { name: "令牌", scope: "read" }],
  ["create_app_device", core.createAppDeviceSchema, { device_name: "手机", platform: "android" }],
];
for (const [name, raw, base] of PLAIN_SCHEMAS) {
  const schema = zodType(raw);
  const json = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as any;
  const run = (input: unknown) => caseFor(name, input, runPlain(schema, input));
  run(base);
  for (const root of [null, [], "x", 1]) run(root);
  run({});
  run({ ...base, colour: "red" });
  run({ ...base, zeta: 1, alpha: 2 });
  for (const [field, prop] of Object.entries(json.properties as Record<string, unknown>)) {
    if (field in base) run(without(base, field));
    const probes = propertyProbes(field, prop);
    if (field === "time_zone") {
      probes.push(
        "Asia/Shanghai",
        "asia/shanghai",
        "UTC",
        "utc",
        "Etc/GMT+8",
        "America/Argentina/ComodRivadavia",
        "America/Port-au-Prince",
        "US/Eastern",
        "+08:00",
        "-0530",
        "+08",
        "+24:00",
        "Mars/Olympus",
        "Z",
      );
    }
    if (field === "status") {
      probes.push(["pending"], ["pending", "sent"], ["done"], ["pending", "done"], ["pending", 1]);
    }
    if (field === "cursor") probes.push(null, "abc");
    if (field === "q") probes.push(rep("a", 200), rep("a", 201), rep("😀", 201));
    if (field === "balance_stale_days") probes.push(3650, 3651, 0, 30);
    if (field === "name" || field === "device_name") {
      probes.push(rep("a", 80), rep("a", 81), "  ", "  名称  ");
    }
    if (field === "note" || field === "source_note")
      probes.push(rep("a", 1000), rep("a", 1001), null);
    if (field === "request_id") probes.push(rep("a", 200), rep("a", 201));
    for (const p of probes) run(withField(base, field, p));
  }
}
write("zod_cases.json", zodCases);

// ---------- 3. Temporal：日期精度、换算、周期 ----------
const DATE_STRINGS = [
  ...DATE_PROBES.filter((s): s is string => typeof s === "string"),
  "2027-03-14",
  "2027-03-14T02:30",
  "2027-11-07T01:30",
  "2027-11-07",
  "2027-03-28",
  "2027-10-31",
  "2011-12-30",
  "2011-12-29T23:30",
  "2018-11-04",
  "2027-09-05",
  "2027-09-04T23:30",
  "1900-01-01",
  "9999-12-31",
  "2027-01-01T23:59:59.5+08:00",
  "9999-12-31T23:59:59.999999999-23:59",
  "2027-06-15T12:00:00+05:45",
  "2027-04-04",
  "2027-04-04T02:00",
  "2027-10-03",
];
const ZONES = [
  "Asia/Shanghai",
  "UTC",
  "America/New_York",
  "Europe/London",
  "Australia/Lord_Howe",
  "America/Sao_Paulo",
  "Pacific/Apia",
  "America/Santiago",
  "America/Havana",
  "Asia/Kolkata",
  "Pacific/Chatham",
  "+08:00",
  "-05:30",
  "asia/shanghai",
];
function attempt<T>(fn: () => T): { out: T } | { err: true } {
  try {
    return { out: fn() };
  } catch {
    return { err: true };
  }
}
const temporal: Record<string, unknown[]> = {
  precision: DATE_STRINGS.map((s) => ({
    s,
    precision: core.datePrecision(s),
    valid: core.flexDateSchema.safeParse(s).success,
  })),
  instants: [],
  plain_dates: [],
  fire: [],
  add_months: [],
  until: [],
  instant_strings: [],
  zones: [],
};
const validDates = DATE_STRINGS.filter((s) => core.flexDateSchema.safeParse(s).success);
for (const s of validDates) {
  for (const tz of ZONES) {
    for (const edge of ["start", "end"] as const) {
      temporal.instants!.push({
        s,
        tz,
        edge,
        ...attempt(() => core.flexToInstant(s, tz, edge).toString()),
      });
    }
    temporal.plain_dates!.push({ s, tz, ...attempt(() => core.flexToPlainDate(s, tz).toString()) });
    for (const lead of [0, 7]) {
      temporal.fire!.push({
        s,
        tz,
        lead,
        ...attempt(() => core.fireInstant(s, lead, tz).toString()),
      });
    }
  }
}
for (const tz of [
  ...ZONES,
  "Etc/GMT+8",
  "US/Eastern",
  "Mars/Olympus",
  "+24:00",
  "Z",
  "-0530",
  "+08",
  "",
]) {
  let valid = true;
  try {
    Temporal.Now.zonedDateTimeISO(tz);
  } catch {
    valid = false;
  }
  temporal.zones!.push({ tz, valid });
}
const BASE_DATES = [
  "2027-01-31",
  "2027-01-30",
  "2027-01-28",
  "2027-01-15",
  "2027-01-01",
  "2027-02-28",
  "2028-02-29",
  "2027-03-31",
  "2027-04-30",
  "2027-12-31",
  "2028-01-31",
];
for (const b of BASE_DATES) {
  const base = Temporal.PlainDate.from(b);
  for (const n of [-25, -13, -12, -1, 0, 1, 2, 3, 11, 12, 13, 24, 25]) {
    for (const anchor of ["same_day", "month_end"] as const) {
      temporal.add_months!.push({
        base: b,
        n,
        anchor,
        out: core.addCalendarMonths(base, n, anchor).toString(),
      });
    }
  }
  for (const delta of [
    -400, -366, -365, -59, -31, -30, -29, -28, -1, 0, 1, 14, 15, 16, 27, 28, 29, 30, 31, 32, 58, 59,
    60, 61, 89, 90, 91, 180, 181, 364, 365, 366, 367, 400, 730,
  ]) {
    const other = base.add({ days: delta });
    const d = base.until(other, { largestUnit: "months" });
    temporal.until!.push({
      a: b,
      b: other.toString(),
      months: d.months,
      days: d.days,
      years: d.years,
    });
  }
}
for (const ns of [
  0n,
  1n,
  1000n,
  1_000_000n,
  1_500_000_000n,
  1_792_771_108_743_000_000n,
  -1n,
  253402300799999999999n,
  253402300800000000000n,
  -62167219200000000000n,
  -62167219200000000001n,
]) {
  temporal.instant_strings!.push({ ns: ns.toString(), out: new Temporal.Instant(ns).toString() });
}
write("temporal.json", temporal);

// ---------- 4. 金额 ----------
const DECIMALS = [
  "0",
  "-0",
  "1",
  "12.5",
  "12.50",
  "007",
  "0.000001",
  "-0.000001",
  "123456789012345678901234567890.123456",
  "-1.5",
  "99999.999999",
  "0.1",
  "0.2",
  "1.005",
  "2.675",
  "-2.675",
  "1000000",
];
const money: Record<string, unknown[]> = { normalize: [], units: [], round: [], divide: [] };
for (const d of DECIMALS) {
  money.normalize!.push({ in: d, out: core.normalizeDecimal(d) });
  const u = core.toUnits(d);
  money.units!.push({
    in: d,
    units: u.toString(),
    from0: core.fromUnits(u, 0),
    from2: core.fromUnits(u),
    from6: core.fromUnits(u, 6),
  });
  for (const digits of [0, 2, 4, 6])
    money.round!.push({ units: u.toString(), digits, out: core.roundUnits(u, digits).toString() });
  for (const divisor of [1, 2, 3, 6, 7, 12, 0.5, 1.5, 24, 1.0000005, 0.0000005]) {
    money.divide!.push({
      units: u.toString(),
      divisor,
      ...attempt(() => core.divideUnits(u, divisor).toString()),
    });
  }
}
write("money.json", money);

// ---------- 5. JavaScript 字符串与数字 ----------
const NUMBERS = [
  0,
  1,
  -1,
  0.1,
  0.2,
  0.1 + 0.2,
  1 / 3,
  2 / 3,
  1e21,
  1e20,
  123456789012345680000,
  1e-6,
  1e-7,
  1.5e-7,
  5e-324,
  1.7976931348623157e308,
  100,
  1500,
  12.5,
  4200,
  1820.5,
  -123.456,
  2 ** 53,
  2 ** 53 + 2,
  0.000001234,
  123e-20,
  1.23e25,
];
const STRINGS = [
  "",
  " ",
  "a",
  "A",
  "b",
  "B",
  "_x",
  "-a",
  "·a",
  "+a",
  "1",
  "10",
  "2",
  "a_b",
  "a-b",
  "a+b",
  "ab",
  "é",
  "e",
  "E",
  "f",
  "z",
  "中",
  "啊",
  "中文",
  "中文 · 专业版",
  "lumen ai · pro",
  "lumen ai",
  "lumen ai pro",
  "lumen-ai",
  "northwind dev pass · 年度 pass",
  "chatgpt plus",
  "chatgpt · plus",
  "chatgptplus",
  "ｆｕｌｌ",
  "full",
  "Ǆ",
  "ǆ",
  "ß",
  "ss",
  "😀",
  "😀a",
  "｡",
  "2027-01-01",
  "2027-01-01T10:00",
  "2027-01-01T10:00+08:00",
  "2027-01-01T10:00-05:00",
  "2027-01-01T10:00Z",
  "02027-01-01",
  "1",
  "(未知币种)",
  "CNY",
  "USD",
  "sub_01M8TZSJG4Q4E3AK9FY7H17ZCJ",
  "sub_01M8TZSJJECWMV68VFBXJ3BD9T",
  "2026-12-02T09:01:29.495343994Z",
  "2026-12-02T09:01:29.49534Z",
  "2026-12-02T09:01:29Z",
  "á",
  "á",
  "İstanbul",
  "ΟΔΟΣ",
  "Σ",
  "ΑΣ ΒΣ",
];
const uniqueStrings = [...new Set(STRINGS)];
const jsstrings: Record<string, unknown> = {
  numbers: NUMBERS.map((n) => ({ n, s: String(n) })),
  strings: uniqueStrings,
  compare: uniqueStrings.map((a) =>
    uniqueStrings
      .map((b) => Math.sign(a.localeCompare(b)))
      .map((c) => (c < 0 ? "-" : c > 0 ? "+" : "0"))
      .join(""),
  ),
  lower: uniqueStrings.map((s) => s.toLowerCase()),
  upper_currency: ["usd", "ßd", "ﬀa", "ǆa", "ıab", "ſab", "ＵＳＤ"].map((s) => ({
    s,
    upper: s.trim().toUpperCase(),
    valid: /^[A-Z]{3}$/.test(s.trim().toUpperCase()),
  })),
  trim: [" a ", "　a　", "﻿a﻿", "\u0085a\u0085", " a ", " a ", "᠎a᠎", "​a​"].map((s) => ({
    s,
    out: s.trim(),
  })),
  split: ["a b", "a  b", " a", "a ", "", "a　b\tc"].map((s) => ({ s, out: s.split(/\s+/) })),
  sort_default: [["b", "a", "B", "中", "😀", "｡", "a_b", "ab"]].map((arr) => ({
    in: arr,
    out: [...arr].sort(),
  })),
};
write("jsstrings.json", jsstrings);

// ---------- 6. 幂等摘要（stableStringify，与 records.ts 相同） ----------
function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}
const PAYLOADS = [
  {
    op: "create:payments",
    payload: { subscription_id: "sub_1", amount: "100", currency: "CNY", paid_at: "2027-01-02" },
  },
  {
    op: "create:services",
    payload: { name: '示例 <A&B> "引号" \\ \n', tags: ["b", "a"], notes: null },
  },
  {
    op: "record_balance",
    payload: { entitlement_id: "ent_1", value: 0.1, observed_at: null, value_kind: "measured" },
  },
  {
    op: "renewal:sub_1",
    payload: { auto_renew: "off", version: 2, checked_at: "2027-01-01", note: "备注 " },
  },
  {
    op: "create:reminder_rules",
    payload: { event_type: "charge", lead_days: 3, enabled: true, channel: "ntfy" },
  },
  { op: "create:x", payload: { b: 1e21, a: 1e-7, c: [1, "2", null, true, { z: 1, y: 2 }] } },
];
write(
  "stable_hash.json",
  PAYLOADS.map((p) => ({
    ...p,
    text: stableStringify(p),
    hash: createHash("sha256").update(stableStringify(p)).digest("hex"),
  })),
);

// ---------- 7. 新建数据库的表结构 ----------
const dir = mkdtempSync(join(tmpdir(), "tessera-gen-"));
const handle = core.openDatabase(join(dir, "fresh.db"));
write("fresh_schema.json", {
  objects: handle.sqlite
    .prepare("select type, name, tbl_name, sql from sqlite_master order by type, name")
    .all(),
  migrations: handle.sqlite
    .prepare(
      `select id, hash, created_at, typeof(created_at) as created_at_type from "__drizzle_migrations" order by created_at`,
    )
    .all(),
});
handle.close();
rmSync(dir, { recursive: true, force: true });
