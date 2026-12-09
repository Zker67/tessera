import type { ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { cn } from "cn";
import { ChevronDown } from "lucide-react";
import { Combobox } from "@/components/ui/combobox";
import { CurrencyPicker } from "@/components/ui/currency-picker";
import { DateInput } from "@/components/ui/date-picker";
import { Field, type FieldControlProps } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Stepper } from "@/components/ui/stepper";
import { Switch } from "@/components/ui/switch";
import { TagInput } from "@/components/ui/tag-input";
import { Textarea } from "@/components/ui/textarea";
import type { FieldSpec } from "@/lib/fields";
import { isEditable, isRequired } from "@/lib/form";
import { fieldLabel, options as enumOptions } from "@/lib/labels";
import { motionTokens } from "@/lib/motion";
import type { RecordFormState } from "./use-record-form";

// 按字段定义画表单：手机一列，桌面两列（wide 的占满一行）；收进「更多」的字段在折叠区里。
// 控件全是自建的（选择器、日期、币种），不用系统原生控件。

export function FieldControl({
  spec,
  form,
  control,
}: {
  spec: FieldSpec;
  form: RecordFormState;
  control: FieldControlProps;
}) {
  const value = form.values[spec.name];
  const text = typeof value === "string" ? value : "";
  const disabled = !isEditable(spec, form.mode, form.meta) || form.pending;
  const set = (v: string | boolean | string[]) => form.setValue(spec.name, v);
  const onBlur = () => form.blur(spec.name);
  const required = isRequired(spec, form.mode, form.meta);

  switch (spec.kind) {
    case "textarea":
      return (
        <Textarea
          {...control}
          value={text}
          disabled={disabled}
          placeholder={spec.placeholder}
          onChange={(e) => set(e.target.value)}
          onBlur={onBlur}
        />
      );
    case "int":
      if (spec.presets) {
        return (
          <Stepper
            aria-label={spec.label ?? fieldLabel(spec.name)}
            value={Number(text || 0)}
            onValueChange={(v) => set(String(v))}
            min={0}
            max={365}
            presets={spec.presets.map((p) => Number(p.value))}
            format={(d) => spec.presets?.find((p) => Number(p.value) === d)?.label ?? `${d} 天`}
          />
        );
      }
      return numberInput("numeric");
    case "number":
      return numberInput("decimal");
    case "decimal":
      return numberInput("decimal");
    case "currency":
      return (
        <CurrencyPicker
          {...control}
          value={text}
          required={required}
          disabled={disabled}
          onValueChange={set}
        />
      );
    case "date":
      return (
        <DateInput
          {...control}
          value={text}
          disabled={disabled}
          placeholder={spec.placeholder}
          suggestions={spec.presets}
          onValueChange={set}
          onBlur={onBlur}
        />
      );
    case "enum":
      return (
        <Select
          id={control.id}
          aria-describedby={control["aria-describedby"]}
          invalid={control["aria-invalid"]}
          value={text || null}
          disabled={disabled}
          placeholder="未填写"
          options={enumOptions(spec.enumGroup ?? spec.name).filter(
            (o) => !spec.exclude?.includes(o.value) || o.value === text,
          )}
          onValueChange={set}
        />
      );
    case "ref": {
      const opts =
        typeof spec.options === "function" ? spec.options(form.values) : (spec.options ?? []);
      const withCurrent =
        text && !opts.some((o) => o.value === text)
          ? [...opts, { value: text, label: text, detail: "已归档或不可选" }]
          : opts;
      return (
        <Combobox
          {...control}
          value={text}
          options={withCurrent}
          disabled={disabled}
          clearable={!required}
          placeholder={spec.placeholder ?? (required ? "请选择" : "不选")}
          onValueChange={set}
          onCreate={spec.create ? (q) => spec.create!(q, form.values) : undefined}
        />
      );
    }
    case "tags":
      return (
        <TagInput
          {...control}
          value={Array.isArray(value) ? value : []}
          disabled={disabled}
          suggestions={Array.isArray(spec.options) ? spec.options.map((o) => o.label) : undefined}
          onValueChange={set}
        />
      );
    case "bool":
      return (
        <Switch
          id={control.id}
          aria-describedby={control["aria-describedby"]}
          checked={value === true}
          disabled={disabled}
          onCheckedChange={set}
        />
      );
    case "url":
      return (
        <Input
          {...control}
          value={text}
          disabled={disabled}
          type="url"
          inputMode="url"
          placeholder={spec.placeholder ?? "https://"}
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          invalid={control["aria-invalid"]}
          onChange={(e) => set(e.target.value)}
          onBlur={onBlur}
        />
      );
    default:
      return (
        <Input
          {...control}
          value={text}
          disabled={disabled}
          placeholder={spec.placeholder}
          invalid={control["aria-invalid"]}
          onChange={(e) => set(e.target.value)}
          onBlur={onBlur}
        />
      );
  }

  function numberInput(mode: "numeric" | "decimal") {
    return (
      <Input
        {...control}
        value={text}
        disabled={disabled}
        inputMode={mode}
        placeholder={spec.placeholder ?? "未知"}
        autoComplete="off"
        invalid={control["aria-invalid"]}
        className="num text-[19px] desk:text-[16px]"
        onChange={(e) => set(e.target.value)}
        onBlur={onBlur}
      />
    );
  }
}

function FieldItem({ spec, form }: { spec: FieldSpec; form: RecordFormState }) {
  const label = spec.label ?? fieldLabel(spec.name);
  const required = isRequired(spec, form.mode, form.meta);
  if (spec.kind === "bool") {
    return (
      <div className={cn("flex min-h-12 items-center gap-3", spec.wide && "desk:col-span-2")}>
        <label htmlFor={form.idFor(spec.name)} className="flex-1 text-[15px] desk:text-[14px]">
          {label}
        </label>
        <FieldControl
          spec={spec}
          form={form}
          control={{ id: form.idFor(spec.name), "aria-invalid": false }}
        />
      </div>
    );
  }
  return (
    <Field
      id={form.idFor(spec.name)}
      label={label}
      required={required}
      hint={spec.hint}
      error={form.errors[spec.name]}
      className={cn(spec.wide && "desk:col-span-2")}
    >
      {(control) => <FieldControl spec={spec} form={form} control={control} />}
    </Field>
  );
}

/** 一组字段：常用的直接显示，其余收进「更多」。 */
export function RecordFields({ fields, form }: { fields: FieldSpec[]; form: RecordFormState }) {
  const main = fields.filter((f) => !f.more);
  const more = fields.filter((f) => f.more);
  return (
    <div className="grid gap-4">
      <div className="grid gap-4 desk:grid-cols-2 desk:gap-x-3.5">
        {main.map((f) => (
          <FieldItem key={f.name} spec={f} form={form} />
        ))}
      </div>
      {more.length > 0 && (
        <MoreSection open={form.moreOpen} onOpenChange={form.setMoreOpen}>
          <div className="grid gap-4 pt-1 desk:grid-cols-2 desk:gap-x-3.5">
            {more.map((f) => (
              <FieldItem key={f.name} spec={f} form={form} />
            ))}
          </div>
        </MoreSection>
      )}
    </div>
  );
}

/** 「更多」折叠区：按钮右侧的箭头表示展开状态，内容高度平滑展开。 */
export function MoreSection({
  open,
  onOpenChange,
  label = "更多",
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  label?: string;
  children: ReactNode;
}) {
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => onOpenChange(!open)}
        className="-ml-2 inline-flex h-10 items-center gap-1.5 rounded-[8px] px-2 text-[14px] font-medium text-ink-2 transition-colors duration-120 ease-ui hover:bg-sunk hover:text-ink desk:h-8 desk:text-[13.5px]"
      >
        {label}
        <ChevronDown
          aria-hidden
          className={cn("size-4 transition-transform duration-200 ease-ui", open && "rotate-180")}
        />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={motionTokens.base}
            className="overflow-hidden"
          >
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
