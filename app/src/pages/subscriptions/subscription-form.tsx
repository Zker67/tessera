import { useMemo, useRef, useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { RecordDialog } from "@/components/form/record-dialog";
import { FieldControl, MoreSection } from "@/components/form/record-fields";
import type { RecordFormState } from "@/components/form/use-record-form";
import { Combobox } from "@/components/ui/combobox";
import { CyclePicker } from "@/components/ui/cycle-picker";
import { Field } from "@/components/ui/field";
import { Segmented } from "@/components/ui/segmented";
import { api, newRequestId } from "@/lib/api";
import { cycleFromRecord, cycleToRecord, type CycleState } from "@/lib/cycle";
import type { FieldSpec } from "@/lib/fields";
import { isRequired } from "@/lib/form";
import { fieldLabel } from "@/lib/labels";
import {
  invalidateData,
  notifyError,
  useAccounts,
  useCategories,
  useServices,
} from "@/lib/queries";
import { normalizeText } from "@/lib/search";
import { useSubscriptionList } from "@/lib/subscriptions";
import type { SubscriptionDetail, SubscriptionView, WriteResult } from "@/lib/types";

// 新建与编辑订阅（.ui/components.md「新建与编辑」，Subnook §6.3）：
// - 首屏：服务（搜索已有服务，搜不到直接「新建「q」」，保存时一起建）、套餐、价格 + 币种、周期「每 N 月 / 年」、
//   下次扣费日（编辑时 cycle_preview 的建议日期可点选）、开始订阅（填了按周期自动补记之前每一期）、自动续费；
//   其余字段收进「更多」。
// - 只有 schema 要求的字段必填（新建只要服务）；币种没有默认值；不知道就留空，不会记成 0。
// - 编辑只提交改过的字段；409 时保留输入，「刷新后重试」。保存后直接关闭，新订阅在列表里被选中。
// - 打开方式：?overlay=new（可带 draft：服务 id、「parent:订阅 id」或服务名），详情里 ?overlay=edit。

const NEW_SERVICE = "new:";

const MAIN: FieldSpec[] = [
  { name: "service_id", kind: "ref", required: true, createOnly: true, wide: true },
  { name: "plan_name", kind: "text", placeholder: "例如 Pro" },
  { name: "account_id", kind: "ref" },
  { name: "current_price_amount", kind: "decimal", label: "价格" },
  { name: "current_price_currency", kind: "currency", label: "币种" },
  { name: "billing_cycle", kind: "enum" },
  { name: "billing_cycle_months", kind: "int" },
  { name: "next_charge_at", kind: "date", label: "下次扣费日" },
  {
    name: "start_at",
    kind: "date",
    label: "开始订阅",
    hint: "填了会按周期自动补记从这天起每一期的付款；不填就只从下次扣费日起自动记",
  },
  { name: "auto_renew", kind: "enum", hint: "这里只记录状态，不会去服务商那里操作" },
];

const MORE: FieldSpec[] = [
  { name: "usage_status", kind: "enum" },
  { name: "display_name", kind: "text", hint: "留空时用「服务 套餐」作为标题" },
  { name: "source_type", kind: "enum" },
  { name: "source_name", kind: "text" },
  { name: "credit_based", kind: "enum" },
  { name: "validity_kind", kind: "enum" },
  { name: "end_at", kind: "date" },
  { name: "cancel_deadline", kind: "date" },
  { name: "cycle_anchor", kind: "enum" },
  { name: "renewal_price_amount", kind: "decimal" },
  { name: "renewal_price_currency", kind: "currency" },
  { name: "list_price_amount", kind: "decimal" },
  { name: "list_price_currency", kind: "currency" },
  { name: "auto_renew_checked_at", kind: "date" },
  { name: "claim_deadline", kind: "date" },
  { name: "activation_deadline", kind: "date" },
  { name: "activated_at", kind: "date" },
  { name: "parent_subscription_id", kind: "ref", wide: true },
  { name: "parent_dependency", kind: "enum" },
  { name: "status_basis", kind: "textarea", wide: true },
  { name: "rule_source", kind: "textarea", wide: true },
  { name: "rule_checked_at", kind: "date" },
  { name: "notes", kind: "textarea", wide: true },
];

const LEGACY: FieldSpec[] = [
  { name: "legacy_status", kind: "text" },
  { name: "legacy_monthly_fee", kind: "text" },
  { name: "legacy_actual_fee", kind: "text" },
  { name: "legacy_currency", kind: "text" },
  { name: "legacy_rollover_months", kind: "text" },
  { name: "legacy_url", kind: "url" },
];

const ALL_FIELDS = [
  ...MAIN,
  ...MORE.map((f) => ({ ...f, more: true })),
  ...LEGACY.map((f) => ({ ...f, more: true })),
];

const RENEW_OPTIONS = [
  { value: "on", label: "开启" },
  { value: "off", label: "关闭" },
  { value: "not_applicable", label: "不适用" },
  { value: "unknown", label: "未知" },
];

export interface SubscriptionFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 编辑的订阅；没有时是新建 */
  record?: SubscriptionView | null;
  /** 编辑时的周期预览（下次扣费日的建议日期） */
  cyclePreview?: SubscriptionDetail["cycle_preview"];
  /** 新建时的预填：服务 id、「parent:订阅 id」或服务名 */
  draft?: string;
  onSaved?: (id: string) => void;
}

export function SubscriptionForm({
  open,
  onOpenChange,
  record,
  cyclePreview,
  draft,
  onSaved,
}: SubscriptionFormProps) {
  const services = useServices(Boolean(record));
  const newServiceCategory = useRef("");
  const serviceRequest = useRef(newRequestId());

  const defaults = useMemo(() => {
    const d: Record<string, unknown> = {};
    if (!draft) return d;
    if (draft.startsWith("parent:")) {
      d.parent_subscription_id = draft.slice("parent:".length);
      d.source_type = "bundle_pass";
    } else if (draft.startsWith("svc_")) {
      d.service_id = draft;
    } else {
      const found = services.data?.find((s) => normalizeText(s.name) === normalizeText(draft));
      d.service_id = found ? found.id : `${NEW_SERVICE}${draft}`;
    }
    return d;
  }, [draft, services.data]);

  // 服务列表还没取回时先不画表单：预填的服务名要先和已有服务对一下
  const ready = Boolean(record) || !draft || draft.startsWith("parent:") || services.data;

  return (
    <RecordDialog
      open={open && Boolean(ready)}
      onOpenChange={onOpenChange}
      type="subscriptions"
      title={record ? `编辑「${record.title}」` : "新建订阅"}
      icon={record ? Pencil : Plus}
      size="lg"
      saveLabel={record ? "保存" : "保存订阅"}
      fields={ALL_FIELDS}
      record={record ?? null}
      defaults={defaults}
      submit={async (data, ctx) => {
        if (ctx.mode === "edit") {
          return api.update("subscriptions", record!.id, ctx.version!, data);
        }
        let serviceId = typeof data.service_id === "string" ? data.service_id : "";
        if (serviceId.startsWith(NEW_SERVICE)) {
          // 搜不到的服务和订阅一起建；同一次表单重试时用同一个请求标识，不会建出两个服务
          const created = await api.create(
            "services",
            {
              name: serviceId.slice(NEW_SERVICE.length),
              ...(newServiceCategory.current ? { category_id: newServiceCategory.current } : {}),
            },
            serviceRequest.current,
          );
          serviceId = created.id;
        }
        return api.create("subscriptions", { ...data, service_id: serviceId }, ctx.requestId);
      }}
      onSaved={(result) => {
        const id = (result as WriteResult | null)?.id ?? record?.id;
        if (id) onSaved?.(id);
      }}
      render={(form) => (
        <SubscriptionFields
          form={form}
          record={record ?? null}
          cyclePreview={cyclePreview}
          newServiceCategory={newServiceCategory}
        />
      )}
    />
  );
}

function SubscriptionFields({
  form,
  record,
  cyclePreview,
  newServiceCategory,
}: {
  form: RecordFormState;
  record: SubscriptionView | null;
  cyclePreview?: SubscriptionDetail["cycle_preview"];
  newServiceCategory: { current: string };
}) {
  const services = useServices(Boolean(record));
  const categories = useCategories();
  const serviceId = typeof form.values.service_id === "string" ? form.values.service_id : "";
  const isNewService = serviceId.startsWith(NEW_SERVICE);
  const accounts = useAccounts(isNewService || !serviceId ? "" : serviceId);
  const parents = useSubscriptionList("");
  const [category, setCategory] = useState(newServiceCategory.current);
  const [cycle, setCycle] = useState<CycleState>(() =>
    cycleFromRecord(
      String(form.values.billing_cycle || "unknown"),
      form.values.billing_cycle_months as string,
    ),
  );

  const serviceOptions = [
    ...(services.data ?? []).map((s) => ({
      value: s.id,
      label: s.name,
      detail: s.archived_at ? "已归档" : undefined,
    })),
    ...(isNewService
      ? [{ value: serviceId, label: serviceId.slice(NEW_SERVICE.length), detail: "新服务" }]
      : []),
  ];

  const spec = (name: string) => ALL_FIELDS.find((f) => f.name === name)!;
  const withOptions = (name: string, extra: Partial<FieldSpec>): FieldSpec => ({
    ...spec(name),
    ...extra,
  });

  const fields: Record<string, FieldSpec> = {
    service_id: withOptions("service_id", {
      options: serviceOptions,
      placeholder: "搜索或新建服务",
      create: async (q) => `${NEW_SERVICE}${q.trim()}`,
      resets: ["account_id"],
    }),
    account_id: withOptions("account_id", {
      options: (accounts.data ?? []).map((a) => ({
        value: a.id,
        label: a.alias,
        detail: a.workspace_name ?? undefined,
      })),
      placeholder: isNewService ? "保存后再选账号" : "不选",
      create:
        serviceId && !isNewService
          ? async (q) => {
              try {
                const res = await api.create("accounts", {
                  service_id: serviceId,
                  alias: q.trim(),
                });
                await invalidateData();
                return res.id;
              } catch (error) {
                notifyError(error, "账号没有建成");
                throw error;
              }
            }
          : undefined,
    }),
    next_charge_at: withOptions("next_charge_at", {
      presets: (cyclePreview?.dates ?? []).map((d) => ({ value: d, label: d })),
    }),
    parent_subscription_id: withOptions("parent_subscription_id", {
      options: (parents.data ?? [])
        .filter((s) => s.id !== record?.id)
        .map((s) => ({ value: s.id, label: s.title })),
    }),
  };
  const field = (name: string) => fields[name] ?? spec(name);

  function item(name: string, className?: string) {
    const f = field(name);
    return (
      <Field
        key={name}
        id={form.idFor(name)}
        label={f.label ?? fieldLabel(name)}
        required={isRequired(f, form.mode, form.meta)}
        hint={f.hint}
        error={form.errors[name]}
        className={className ?? (f.wide ? "desk:col-span-2" : undefined)}
      >
        {(control) => <FieldControl spec={f} form={form} control={control} />}
      </Field>
    );
  }

  return (
    <div className="grid gap-4">
      <div className="grid gap-4 desk:grid-cols-2 desk:gap-x-3.5">
        {item("service_id")}
        {isNewService && (
          <Field label="新服务的分类" className="desk:col-span-2">
            {(control) => (
              <Combobox
                {...control}
                value={category}
                clearable
                clearLabel="不选"
                placeholder="不选"
                options={(categories.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
                onValueChange={(v) => {
                  setCategory(v);
                  newServiceCategory.current = v;
                }}
                onCreate={async (q) => {
                  try {
                    const res = await api.create("categories", { name: q.trim() });
                    await invalidateData();
                    return res.id;
                  } catch (error) {
                    notifyError(error, "分类没有建成");
                    throw error;
                  }
                }}
              />
            )}
          </Field>
        )}
        {item("plan_name")}
        {item("account_id")}
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,150px)] items-start gap-2 desk:col-span-2 desk:grid-cols-[minmax(0,1fr)_200px]">
          {item("current_price_amount", "")}
          {item("current_price_currency", "")}
        </div>
        <Field
          id={form.idFor("billing_cycle_months")}
          label="周期"
          error={form.errors.billing_cycle_months ?? form.errors.billing_cycle}
          className="desk:col-span-2"
        >
          {(control) => (
            <CyclePicker
              {...control}
              value={cycle}
              disabled={form.pending}
              onValueChange={(next) => {
                setCycle(next);
                const mapped = cycleToRecord(next);
                if (mapped.ok) {
                  form.setValue("billing_cycle", mapped.billing_cycle);
                  form.setValue(
                    "billing_cycle_months",
                    mapped.billing_cycle_months === null ? "" : String(mapped.billing_cycle_months),
                  );
                } else {
                  form.setValue("billing_cycle", "custom");
                  form.setValue("billing_cycle_months", "");
                }
              }}
            />
          )}
        </Field>
        {item("next_charge_at")}
        {item("start_at")}
        <Field label="自动续费" hint="这里只记录状态，不会去服务商那里操作">
          {() => (
            <Segmented
              aria-label="自动续费"
              value={String(form.values.auto_renew || "unknown")}
              options={RENEW_OPTIONS}
              onValueChange={(v) => form.setValue("auto_renew", v)}
            />
          )}
        </Field>
      </div>
      <MoreSection open={form.moreOpen} onOpenChange={form.setMoreOpen}>
        <div className="grid gap-4 pt-1 desk:grid-cols-2 desk:gap-x-3.5">
          {MORE.map((f) => item(f.name))}
          <p className="pt-2 text-[13px] font-semibold text-ink-2 desk:col-span-2">原台账字段</p>
          {LEGACY.map((f) => item(f.name))}
        </div>
      </MoreSection>
    </div>
  );
}
