import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { ChevronDownIcon, RotateCwIcon } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { ApiError } from "@/lib/api";
import { fieldLabel, options as enumOptions } from "@/lib/labels";
import { errorMessage } from "@/lib/queries";

export type FieldKind =
  | "text"
  | "textarea"
  | "url"
  | "date"
  | "int"
  | "number"
  | "decimal"
  | "currency"
  | "enum"
  | "bool"
  | "ref"
  | "tags";

export type FormValues = Record<string, string | boolean>;

export interface Option {
  value: string;
  label: string;
}

export interface FieldSpec {
  name: string;
  kind: FieldKind;
  label?: string;
  hint?: string;
  required?: boolean;
  group?: string;
  // 枚举字段对应 labels.ts 中的分组；省略时与字段名相同
  enumGroup?: string;
  // 引用字段的候选项；可以依赖当前表单值（例如账号随服务变化）
  options?: Option[] | ((values: FormValues) => Option[]);
  // 只在新建时可填（服务、所属订阅等创建后不可修改的字段）
  createOnly?: boolean;
  wide?: boolean;
  action?: (ctx: {
    values: FormValues;
    setValue: (name: string, value: string | boolean) => void;
  }) => ReactNode;
}

export interface FieldGroup {
  key: string;
  title: string;
  description?: string;
  defaultOpen?: boolean;
}

const NONE = "__none__";

function toFormValue(field: FieldSpec, value: unknown): string | boolean {
  if (field.kind === "bool") return value === true;
  if (value === null || value === undefined) return "";
  if (field.kind === "tags") return Array.isArray(value) ? value.join(", ") : "";
  return typeof value === "string" || typeof value === "number"
    ? String(value)
    : JSON.stringify(value);
}

export function initialValues(
  fields: FieldSpec[],
  record: Record<string, unknown> | null,
  defaults: Record<string, unknown> = {},
): FormValues {
  const values: FormValues = {};
  for (const f of fields) {
    const source = record ? record[f.name] : defaults[f.name];
    values[f.name] = toFormValue(f, source);
  }
  return values;
}

type Parsed = { ok: true; value: unknown } | { ok: false; message: string };

// 表单字符串 → 接口值。空字符串表示“未填写”，提交为 null，不当作 0
function parseValue(field: FieldSpec, raw: string | boolean): Parsed {
  if (field.kind === "bool") return { ok: true, value: raw === true };
  const text = String(raw).trim();
  if (text === "") return { ok: true, value: null };
  switch (field.kind) {
    case "int": {
      if (!/^-?\d+$/.test(text)) return { ok: false, message: "应为整数" };
      return { ok: true, value: Number(text) };
    }
    case "number": {
      const n = Number(text);
      if (!Number.isFinite(n)) return { ok: false, message: "应为数字" };
      return { ok: true, value: n };
    }
    case "decimal":
      if (!/^-?\d+(\.\d+)?$/.test(text)) return { ok: false, message: "应为十进制数字，例如 12.5" };
      return { ok: true, value: text };
    case "currency":
      if (!/^[A-Za-z]{3}$/.test(text)) return { ok: false, message: "应为三位币种代码，例如 USD" };
      return { ok: true, value: text.toUpperCase() };
    case "tags":
      return {
        ok: true,
        value: [
          ...new Set(
            text
              .split(/[,，、]/)
              .map((t) => t.trim())
              .filter(Boolean),
          ),
        ],
      };
    default:
      return { ok: true, value: text };
  }
}

function sameValue(a: unknown, b: unknown) {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

interface RecordFormProps {
  fields: FieldSpec[];
  groups?: FieldGroup[];
  record: Record<string, unknown> | null;
  defaults?: Record<string, unknown>;
  submitLabel?: string;
  onSubmit: (data: Record<string, unknown>) => Promise<unknown>;
  onCancel?: () => void;
  // 版本冲突时重新读取最新记录
  onReload?: () => Promise<unknown> | void;
  footerNote?: ReactNode;
}

export function RecordForm({
  fields,
  groups,
  record,
  defaults,
  submitLabel,
  onSubmit,
  onCancel,
  onReload,
  footerNote,
}: RecordFormProps) {
  const editing = record !== null;
  const visible = useMemo(
    () => fields.filter((f) => !(editing && f.createOnly)),
    [fields, editing],
  );
  const [values, setValues] = useState<FormValues>(() => initialValues(fields, record, defaults));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [pending, setPending] = useState(false);

  // 记录版本变化（例如重新读取后）时，用最新数据重置表单
  const recordVersion = record ? `${String(record.id)}:${String(record.version)}` : null;
  useEffect(() => {
    if (recordVersion === null) return;
    setValues(initialValues(fields, record, defaults));
    setErrors({});
    setConflict(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recordVersion]);

  const setValue = (name: string, value: string | boolean) => {
    setValues((prev) => ({ ...prev, [name]: value }));
    setErrors((prev) => {
      if (!prev[name]) return prev;
      const next = { ...prev };
      delete next[name];
      return next;
    });
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};
    const data: Record<string, unknown> = {};
    const original = record ? initialValues(fields, record) : null;
    for (const f of visible) {
      const parsed = parseValue(f, values[f.name] ?? "");
      if (!parsed.ok) {
        nextErrors[f.name] = parsed.message;
        continue;
      }
      if (
        f.required &&
        (parsed.value === null || (Array.isArray(parsed.value) && parsed.value.length === 0))
      ) {
        nextErrors[f.name] = "必填";
        continue;
      }
      if (original) {
        const before = parseValue(f, original[f.name] ?? "");
        if (before.ok && sameValue(before.value, parsed.value)) continue;
        // 枚举不允许清空，只能改成“未知”
        if (f.kind === "enum" && parsed.value === null) continue;
        data[f.name] = parsed.value;
      } else {
        if (parsed.value === null) continue;
        if (f.kind === "bool" && parsed.value === false && defaults?.[f.name] === undefined)
          continue;
        data[f.name] = parsed.value;
      }
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      setFormError("请先修正标出的字段");
      return;
    }
    setFormError(null);
    setPending(true);
    try {
      await onSubmit(data);
    } catch (error) {
      if (error instanceof ApiError && error.code === "version_conflict") {
        setConflict(true);
      } else if (error instanceof ApiError && error.issues.length > 0) {
        const mapped: Record<string, string> = {};
        const rest: string[] = [];
        for (const issue of error.issues) {
          const name = issue.field.replace(/^data\./, "").split(".")[0] ?? "";
          if (visible.some((f) => f.name === name)) mapped[name] = issue.message;
          else rest.push(issue.message);
        }
        setErrors(mapped);
        setFormError(rest.length > 0 ? rest.join("；") : error.message);
      } else {
        setFormError(errorMessage(error));
      }
    } finally {
      setPending(false);
    }
  }

  const ungrouped = visible.filter((f) => !f.group);
  const renderFields = (list: FieldSpec[]) => (
    <div className="grid gap-4 sm:grid-cols-2">
      {list.map((f) => (
        <FieldInput
          key={f.name}
          field={f}
          values={values}
          error={errors[f.name]}
          setValue={setValue}
        />
      ))}
    </div>
  );

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      {conflict && (
        <Alert variant="destructive">
          <AlertTitle>记录已被修改</AlertTitle>
          <AlertDescription>
            这条记录在你编辑期间被其他操作（例如另一个页面或
            MCP）修改过。为避免覆盖，请重新加载最新内容后再修改；重新加载会丢弃当前未保存的输入。
          </AlertDescription>
          {onReload && (
            <AlertAction>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={async () => {
                  await onReload();
                  setConflict(false);
                }}
              >
                <RotateCwIcon />
                重新加载
              </Button>
            </AlertAction>
          )}
        </Alert>
      )}
      {ungrouped.length > 0 && renderFields(ungrouped)}
      {groups?.map((g) => {
        const list = visible.filter((f) => f.group === g.key);
        if (list.length === 0) return null;
        const hasError = list.some((f) => errors[f.name]);
        return (
          <FormGroup key={g.key} group={g} forceOpen={hasError}>
            {renderFields(list)}
          </FormGroup>
        );
      })}
      {formError && !conflict && (
        <p role="alert" className="text-sm text-destructive">
          {formError}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
        {footerNote && <div className="mr-auto text-xs text-muted-foreground">{footerNote}</div>}
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel}>
            取消
          </Button>
        )}
        <Button type="submit" disabled={pending || conflict}>
          {pending ? "保存中…" : (submitLabel ?? (editing ? "保存修改" : "创建"))}
        </Button>
      </div>
    </form>
  );
}

function FormGroup({
  group,
  forceOpen,
  children,
}: {
  group: FieldGroup;
  forceOpen: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(group.defaultOpen ?? false);
  const isOpen = open || forceOpen;
  return (
    <Collapsible open={isOpen} onOpenChange={setOpen} className="rounded-lg border">
      <CollapsibleTrigger className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left">
        <span>
          <span className="block text-sm font-medium">{group.title}</span>
          {group.description && (
            <span className="block text-xs text-muted-foreground">{group.description}</span>
          )}
        </span>
        <ChevronDownIcon
          className={cn(
            "size-4 shrink-0 text-muted-foreground transition-transform",
            isOpen && "rotate-180",
          )}
        />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="border-t px-4 py-4">{children}</div>
      </CollapsibleContent>
    </Collapsible>
  );
}

const PLACEHOLDER: Partial<Record<FieldKind, string>> = {
  date: "YYYY-MM-DD 或 YYYY-MM-DDTHH:mm",
  decimal: "例如 20 或 19.99",
  currency: "USD / CNY …",
  url: "https://",
  tags: "用逗号分隔，例如 AI, 写作",
  int: "整数",
  number: "数字",
};

function FieldInput({
  field,
  values,
  error,
  setValue,
}: {
  field: FieldSpec;
  values: FormValues;
  error?: string;
  setValue: (name: string, value: string | boolean) => void;
}) {
  const id = `field-${field.name}`;
  const value = values[field.name];
  const text = field.label ?? fieldLabel(field.name);
  const describedBy =
    [error ? `${id}-error` : null, field.hint ? `${id}-hint` : null].filter(Boolean).join(" ") ||
    undefined;
  const wide = field.wide || field.kind === "textarea";

  let control: ReactNode;
  if (field.kind === "bool") {
    control = (
      <div className="flex h-8 items-center gap-2">
        <Switch
          id={id}
          checked={value === true}
          onCheckedChange={(checked) => setValue(field.name, checked)}
        />
        <span className="text-sm text-muted-foreground">{value === true ? "是" : "否"}</span>
      </div>
    );
  } else if (field.kind === "enum" || field.kind === "ref") {
    const opts =
      field.kind === "enum"
        ? enumOptions(field.enumGroup ?? field.name)
        : typeof field.options === "function"
          ? field.options(values)
          : (field.options ?? []);
    const items = [
      ...(field.kind === "ref" || !field.required
        ? [{ value: NONE, label: field.kind === "ref" ? "未选择" : "未填写" }]
        : []),
      ...opts,
    ];
    const current = String(value ?? "");
    // 当前值不在候选项里（例如已归档的对象）时仍显示其标识，避免静默丢失
    if (current && !items.some((o) => o.value === current))
      items.push({ value: current, label: current });
    control = (
      <Select
        items={items}
        value={current === "" ? NONE : current}
        onValueChange={(v) => setValue(field.name, v === NONE || v === null ? "" : String(v))}
      >
        <SelectTrigger
          id={id}
          className="w-full"
          aria-invalid={!!error}
          aria-describedby={describedBy}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  } else if (field.kind === "textarea") {
    control = (
      <Textarea
        id={id}
        value={String(value ?? "")}
        onChange={(e) => setValue(field.name, e.target.value)}
        aria-invalid={!!error}
        aria-describedby={describedBy}
        rows={3}
      />
    );
  } else {
    control = (
      <Input
        id={id}
        value={String(value ?? "")}
        onChange={(e) => setValue(field.name, e.target.value)}
        placeholder={PLACEHOLDER[field.kind]}
        inputMode={
          field.kind === "int"
            ? "numeric"
            : field.kind === "number" || field.kind === "decimal"
              ? "decimal"
              : undefined
        }
        type={field.kind === "url" ? "url" : "text"}
        aria-invalid={!!error}
        aria-describedby={describedBy}
        autoComplete="off"
      />
    );
  }

  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", wide && "sm:col-span-2")}>
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id}>
          {text}
          {field.required && (
            <span className="text-destructive" aria-hidden>
              {" "}
              *
            </span>
          )}
        </Label>
        {field.action?.({ values, setValue })}
      </div>
      {control}
      {field.hint && !error && (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {field.hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
