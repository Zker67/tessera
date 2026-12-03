import type { FieldSpec, FieldValue, FormValues } from "./fields";
import type { JsonSchema, MetaSchema } from "./types";

// 表单的纯逻辑：记录 → 表单值、输入解析、按 schema 校验、生成新建体和只含改动的更新体、冲突后的合并。
// 原则：空输入就是"未填"，提交 null，不会变成 0；金额保持十进制字符串，不做运算。

export type FormMode = "create" | "edit";

function emptyValue(spec: FieldSpec): FieldValue {
  if (spec.kind === "bool") return false;
  if (spec.kind === "tags") return [];
  return "";
}

/** 记录里的一个字段 → 表单值。 */
export function toFormValue(spec: FieldSpec, raw: unknown): FieldValue {
  if (spec.kind === "bool") return raw === true;
  if (spec.kind === "tags") return Array.isArray(raw) ? raw.map(String) : [];
  if (typeof raw === "string") return raw;
  if (typeof raw === "number" || typeof raw === "boolean") return String(raw);
  return "";
}

/** 表单初始值：编辑时取记录，新建时取默认值，其余为空。 */
export function initialValues(
  fields: FieldSpec[],
  record?: Record<string, unknown> | null,
  defaults: Record<string, unknown> = {},
): FormValues {
  const values: FormValues = {};
  for (const f of fields) {
    if (record) values[f.name] = toFormValue(f, record[f.name]);
    else if (f.name in defaults) values[f.name] = toFormValue(f, defaults[f.name]);
    else values[f.name] = emptyValue(f);
  }
  return values;
}

export function sameValue(a: FieldValue | undefined, b: FieldValue | undefined): boolean {
  if (Array.isArray(a) || Array.isArray(b)) {
    const x = Array.isArray(a) ? a : [];
    const y = Array.isArray(b) ? b : [];
    return x.length === y.length && x.every((v, i) => v === y[i]);
  }
  return (a ?? "") === (b ?? "");
}

const DATE_RE =
  /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/;

/** 灵活精度日期：YYYY-MM-DD、YYYY-MM-DDTHH:mm[:ss]、带 Z / ±HH:mm 的时间；还要是真实存在的日子。 */
export function isFlexDate(value: string): boolean {
  const m = DATE_RE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) {
    return false;
  }
  if (m[4] !== undefined && (Number(m[4]) > 23 || Number(m[5]) > 59)) return false;
  return true;
}

/** 十进制金额：可带正负号，最多 6 位小数；允许千分位逗号（提交时去掉）。 */
export function normalizeDecimal(value: string): string | null {
  const plain = value.replace(/[,，\s]/g, "").replace(/^\+/, "");
  if (!/^-?\d+(\.\d{1,6})?$/.test(plain)) return null;
  return plain.replace(/^(-?)0+(?=\d)/, "$1");
}

export type Parsed = { ok: true; value: unknown } | { ok: false; error: string };

/** 把一个输入解析成提交给服务端的值；空输入是 null。 */
export function parseField(spec: FieldSpec, value: FieldValue): Parsed {
  if (spec.kind === "bool") return { ok: true, value: value === true };
  if (spec.kind === "tags") {
    const list = Array.isArray(value) ? value : [];
    const seen = new Set<string>();
    const tags: string[] = [];
    for (const raw of list) {
      const t = raw.trim();
      if (t && !seen.has(t)) {
        seen.add(t);
        tags.push(t);
      }
    }
    return { ok: true, value: tags };
  }
  const text = typeof value === "string" ? value.trim() : "";
  if (text === "") return { ok: true, value: null };
  switch (spec.kind) {
    case "int":
      return /^-?\d+$/.test(text)
        ? { ok: true, value: Number(text) }
        : { ok: false, error: "应为整数" };
    case "number": {
      const n = Number(text.replace(/[,，]/g, ""));
      return Number.isFinite(n) ? { ok: true, value: n } : { ok: false, error: "应为数字" };
    }
    case "decimal": {
      const d = normalizeDecimal(text);
      return d === null
        ? { ok: false, error: "应为十进制数字，最多 6 位小数，例如 12.5" }
        : { ok: true, value: d };
    }
    case "currency":
      return /^[A-Za-z]{3}$/.test(text)
        ? { ok: true, value: text.toUpperCase() }
        : { ok: false, error: "币种是 3 个字母的代码，例如 USD" };
    case "date":
      return isFlexDate(text)
        ? { ok: true, value: text }
        : { ok: false, error: "日期写成 YYYY-MM-DD；需要时间时写成 YYYY-MM-DDTHH:mm" };
    case "url": {
      try {
        const u = new URL(text);
        if (u.protocol === "http:" || u.protocol === "https:") return { ok: true, value: text };
      } catch {
        // 下面统一提示
      }
      return { ok: false, error: "链接要以 http:// 或 https:// 开头" };
    }
    default:
      return { ok: true, value: text };
  }
}

function flatten(schema: JsonSchema | undefined): JsonSchema[] {
  if (!schema) return [];
  return schema.anyOf ? schema.anyOf.flatMap(flatten) : [schema];
}

/** 按 schema 检查长度和整数范围（必填另算）。 */
export function checkSchema(value: unknown, schema: JsonSchema | undefined): string | null {
  for (const s of flatten(schema)) {
    if (typeof value === "string" && s.maxLength !== undefined && value.length > s.maxLength) {
      return `最多 ${s.maxLength} 个字`;
    }
    if (typeof value === "number") {
      if (s.minimum !== undefined && value < s.minimum) return `不能小于 ${s.minimum}`;
      if (s.maximum !== undefined && s.maximum < 1e15 && value > s.maximum) {
        return `不能大于 ${s.maximum}`;
      }
    }
    if (Array.isArray(value) && s.items) {
      for (const item of value) {
        const err = checkSchema(item, s.items);
        if (err) return `标签「${String(item)}」${err}`;
      }
    }
  }
  return null;
}

function isEmpty(value: unknown): boolean {
  return value === null || value === "" || (Array.isArray(value) && value.length === 0);
}

/** 这个字段在当前模式下是否必填：schema 的 required 加上字段自己的标记。 */
export function isRequired(spec: FieldSpec, mode: FormMode, meta?: MetaSchema): boolean {
  if (spec.required) return true;
  return mode === "create" && (meta?.create_schema.required ?? []).includes(spec.name);
}

/** 字段是否可编辑：编辑时创建后不可改的字段（service_id 等）只读。 */
export function isEditable(spec: FieldSpec, mode: FormMode, meta?: MetaSchema): boolean {
  if (mode === "create") return true;
  if (spec.createOnly) return false;
  return meta ? spec.name in meta.update_schema.properties : true;
}

/** 校验一个字段，返回错误文字或 null。 */
export function validateField(
  spec: FieldSpec,
  value: FieldValue,
  mode: FormMode,
  meta?: MetaSchema,
): string | null {
  const parsed = parseField(spec, value);
  if (!parsed.ok) return parsed.error;
  if (isRequired(spec, mode, meta) && spec.kind !== "bool" && isEmpty(parsed.value)) {
    return "必填";
  }
  const schema =
    meta?.[mode === "create" ? "create_schema" : "update_schema"].properties[spec.name];
  return checkSchema(parsed.value, schema);
}

export interface Payload {
  data: Record<string, unknown>;
  errors: Record<string, string>;
  /** 编辑时改动过的字段名 */
  changed: string[];
}

/**
 * 生成提交内容。新建：所有填了的字段（schema 里没有的字段不提交）。
 * 编辑：只提交和初始值不同的字段，清空的字段提交 null。
 */
export function buildPayload(
  fields: FieldSpec[],
  values: FormValues,
  initial: FormValues,
  mode: FormMode,
  meta?: MetaSchema,
): Payload {
  const data: Record<string, unknown> = {};
  const errors: Record<string, string> = {};
  const changed: string[] = [];
  const props = meta?.[mode === "create" ? "create_schema" : "update_schema"].properties;
  for (const f of fields) {
    if (!isEditable(f, mode, meta)) continue;
    const value = values[f.name] ?? emptyValue(f);
    if (mode === "edit" && sameValue(value, initial[f.name])) continue;
    const err = validateField(f, value, mode, meta);
    if (err) {
      errors[f.name] = err;
      continue;
    }
    const parsed = parseField(f, value);
    if (!parsed.ok) continue;
    if (props && !(f.name in props)) continue;
    if (mode === "create") {
      if (isEmpty(parsed.value)) continue;
      data[f.name] = parsed.value;
    } else {
      // 枚举不能清空（只能改成「未知」），空值不提交
      if (f.kind === "enum" && parsed.value === null) continue;
      data[f.name] = parsed.value;
      changed.push(f.name);
    }
  }
  return { data, errors, changed };
}

/** 服务端校验错误（details.issues）按字段分开；对不上字段的合成一句。 */
export function splitIssues(
  issues: { field: string; message: string }[],
  fieldNames: string[],
): { byField: Record<string, string>; rest: string[] } {
  const byField: Record<string, string> = {};
  const rest: string[] = [];
  for (const issue of issues) {
    const name = issue.field.replace(/^data\./, "").split(".")[0] ?? "";
    if (fieldNames.includes(name) && !byField[name]) byField[name] = issue.message;
    else rest.push(issue.message);
  }
  return { byField, rest };
}

export interface Rebased {
  values: FormValues;
  initial: FormValues;
  /** 用户改了、别处也改了的字段：需要用户再确认 */
  overlap: string[];
}

/**
 * 版本冲突后的合并：取最新记录作为新的初始值，保留用户改过的字段。
 * 用户和别处改了同一个字段时列进 overlap，由用户决定。
 */
export function rebase(
  fields: FieldSpec[],
  oldInitial: FormValues,
  userValues: FormValues,
  latest: Record<string, unknown>,
): Rebased {
  const initial = initialValues(fields, latest);
  const values: FormValues = { ...initial };
  const overlap: string[] = [];
  for (const f of fields) {
    const mine = userValues[f.name];
    if (sameValue(mine, oldInitial[f.name])) continue;
    values[f.name] = mine ?? emptyValue(f);
    if (!sameValue(initial[f.name], oldInitial[f.name]) && !sameValue(initial[f.name], mine)) {
      overlap.push(f.name);
    }
  }
  return { values, initial, overlap };
}
