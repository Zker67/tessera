import { cn } from "cn";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Pencil, Plus } from "lucide-react";
import { RecordDialog } from "@/components/form/record-dialog";
import { ServiceIcon } from "@/components/service-icon/service-icon";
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
import { todayIso } from "@/lib/format";
import { fieldLabel } from "@/lib/labels";
import {
  invalidateData,
  notifyError,
  useAccounts,
  useCategories,
  usePresets,
  useServices,
} from "@/lib/queries";
import { notify } from "@/lib/toast";
import { normalizeText } from "@/lib/search";
import { useSubscriptionList } from "@/lib/subscriptions";
import type {
  Preset,
  PresetPlan,
  SubscriptionDetail,
  SubscriptionView,
  WriteResult,
} from "@/lib/types";
import {
  PRESET_DRAFT,
  planDefaults,
  planPriceText,
  presetDefaults,
  presetForService,
  presetServiceFields,
  serviceForPreset,
} from "./presets";

// 新建与编辑订阅（.ui/components.md「新建与编辑」，Subnook §6.3）：
// - 首屏：服务（搜索已有服务，搜不到直接「新建「q」」，保存时一起建）、套餐、价格 + 币种、周期「每 N 月 / 年」、
//   下次扣费日（编辑时 cycle_preview 的建议日期可点选）、开始订阅（填了按周期自动补记之前每一期）、续费方式；
//   其余字段收进「更多」。
// - 只有 schema 要求的字段必填（新建只要服务）；币种没有默认值；不知道就留空，不会记成 0。
// - 编辑只提交改过的字段；409 时保留输入，「刷新后重试」。保存后直接关闭，新订阅在列表里被选中。
// - 打开方式：?overlay=new（可带 draft：服务 id、「parent:订阅 id」、「preset:预设 key」、「blank:」或服务名），
//   详情里 ?overlay=edit。从预设来的：预填价格、币种、周期、自动续费；本地还没有这个服务时，保存时一起建服务
//   （带预设图标、品牌色、官网和同名分类），预设有管理入口的再补一条「管理」入口。新建默认「正在使用」。
// - 新建时按周期和开始订阅日推算之后几次扣费日（POST /api/cycle-preview），在下次扣费日下面一键点选。

const NEW_SERVICE = "new:";

/** 自定义（不用预设）新建的 draft。 */
export const BLANK_DRAFT = "blank:";

const RENEW_HINT = "手动：每期自己付，计入计划支出、到日子提醒。只记录，不会去服务商那里操作";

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
  { name: "renewal_mode", kind: "enum", hint: RENEW_HINT },
];

// 「更多」分组（默认收起）：账号与状态、价格细节、权益与来源；原台账字段单独一组
const MORE_GROUPS: { title: string; fields: FieldSpec[] }[] = [
  {
    title: "账号与状态",
    fields: [
      { name: "usage_status", kind: "enum" },
      { name: "display_name", kind: "text", hint: "留空时用「服务 套餐」作为标题" },
      { name: "validity_kind", kind: "enum" },
      { name: "end_at", kind: "date" },
      { name: "cancel_deadline", kind: "date" },
      { name: "renewal_checked_at", kind: "date" },
      { name: "claim_deadline", kind: "date" },
      { name: "activation_deadline", kind: "date" },
      { name: "activated_at", kind: "date" },
    ],
  },
  {
    title: "价格与周期细节",
    fields: [
      { name: "cycle_anchor", kind: "enum" },
      { name: "renewal_price_amount", kind: "decimal" },
      { name: "renewal_price_currency", kind: "currency" },
      { name: "list_price_amount", kind: "decimal" },
      { name: "list_price_currency", kind: "currency" },
      {
        name: "promo_end_at",
        kind: "date",
        hint: "免费或打折到哪天：这天之前按当前价格，这天起按预计续费价格",
      },
    ],
  },
  {
    title: "权益、来源与父子包",
    fields: [
      { name: "credit_based", kind: "enum" },
      { name: "source_type", kind: "enum" },
      { name: "source_name", kind: "text" },
      { name: "parent_subscription_id", kind: "ref", wide: true },
      { name: "parent_dependency", kind: "enum" },
      { name: "status_basis", kind: "textarea", wide: true },
      { name: "rule_source", kind: "textarea", wide: true },
      { name: "rule_checked_at", kind: "date" },
      { name: "notes", kind: "textarea", wide: true },
    ],
  },
];

const MORE: FieldSpec[] = MORE_GROUPS.flatMap((g) => g.fields);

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
  { value: "auto", label: "自动" },
  { value: "manual", label: "手动" },
  { value: "none", label: "不再续" },
  { value: "not_applicable", label: "无需" },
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
  const catalog = usePresets();
  const categories = useCategories();
  const newServiceCategory = useRef("");
  const serviceRequest = useRef(newRequestId());
  const presetKey = draft?.startsWith(PRESET_DRAFT) ? draft.slice(PRESET_DRAFT.length) : null;
  const preset = presetKey
    ? (catalog.data?.presets.find((p) => p.key === presetKey) ?? null)
    : null;

  const defaults = useMemo(() => {
    const d: Record<string, unknown> = {};
    if (!draft) return d;
    // 新建默认「正在使用」；不知道的仍可在「更多」里改成未知
    d.usage_status = "active";
    if (draft === BLANK_DRAFT) return d;
    if (presetKey) {
      if (!preset) return d;
      Object.assign(d, presetDefaults(preset));
      const found = serviceForPreset(services.data ?? [], preset);
      d.service_id = found ? found.id : `${NEW_SERVICE}${preset.name}`;
      return d;
    }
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
  }, [draft, presetKey, preset, services.data]);

  // 服务列表还没取回时先不画表单：预填的服务名要先和已有服务对一下
  const ready =
    Boolean(record) ||
    !draft ||
    draft === BLANK_DRAFT ||
    draft.startsWith("parent:") ||
    (services.data && (!presetKey || catalog.data));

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
        // 新服务仍是预设里的那个（用户没有改成别的服务）时，带上预设的图标、品牌色和官网
        const fromPreset = preset && serviceId === `${NEW_SERVICE}${preset.name}` ? preset : null;
        if (serviceId.startsWith(NEW_SERVICE)) {
          // 搜不到的服务和订阅一起建；同一次表单重试时用同一个请求标识，不会建出两个服务
          let categoryId = newServiceCategory.current;
          if (!categoryId && fromPreset) {
            categoryId = await presetCategory(fromPreset, categories.data ?? []);
          }
          const created = await api.create(
            "services",
            {
              ...(fromPreset ? presetServiceFields(fromPreset) : {}),
              name: serviceId.slice(NEW_SERVICE.length),
              ...(categoryId ? { category_id: categoryId } : {}),
            },
            serviceRequest.current,
          );
          serviceId = created.id;
          if (fromPreset?.manage_url) {
            // 管理入口没写进去不影响订阅本身
            await api
              .create("links", {
                service_id: serviceId,
                kind: "manage",
                label: "管理订阅",
                url: fromPreset.manage_url,
              })
              .catch(() => notify.error("订阅已保存，默认的管理入口没有写入"));
          }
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
          preset={preset}
        />
      )}
    />
  );
}

/** 预设对应的分类：已有同名分类就用它，没有就新建（失败时不选分类，不挡住保存）。 */
async function presetCategory(p: Preset, categories: { id: string; name: string }[]) {
  const found = categories.find((c) => c.name === p.category_label);
  if (found) return found.id;
  try {
    const res = await api.create("categories", { name: p.category_label });
    return res.id;
  } catch {
    return "";
  }
}

/** 新建时的扣费日建议：按周期从开始订阅日（没填就从今天）往后推，取今天及以后的 3 个。 */
function useNewCyclePreview(form: RecordFormState, enabled: boolean) {
  const cycle = String(form.values.billing_cycle || "");
  const months = String(form.values.billing_cycle_months || "");
  const anchor = String(form.values.cycle_anchor || "");
  const start = String(form.values.start_at || "");
  const today = todayIso();
  const base = /^\d{4}-\d{2}-\d{2}$/.test(start) ? start : today;
  const supported =
    cycle === "monthly" || cycle === "yearly" || (cycle === "custom" && /^\d+$/.test(months));
  const query = useQuery({
    queryKey: ["cycle-preview", cycle, months, anchor, base],
    queryFn: () =>
      api.cyclePreview({
        billing_cycle: cycle,
        billing_cycle_months: cycle === "custom" ? Number(months) : null,
        cycle_anchor: anchor || null,
        base_date: base,
        start_at: base === start ? start : null,
        count: 24,
      }),
    enabled: enabled && supported,
    staleTime: Infinity,
  });
  if (!enabled || !supported) return [];
  const dates = [base, ...(query.data?.dates ?? [])].filter((d) => d >= today);
  return dates.slice(0, 3);
}

function SubscriptionFields({
  form,
  record,
  cyclePreview,
  newServiceCategory,
  preset,
}: {
  form: RecordFormState;
  record: SubscriptionView | null;
  cyclePreview?: SubscriptionDetail["cycle_preview"];
  newServiceCategory: { current: string };
  preset: Preset | null;
}) {
  const services = useServices(Boolean(record));
  const catalog = usePresets();
  const categories = useCategories();
  const serviceId = typeof form.values.service_id === "string" ? form.values.service_id : "";
  const isNewService = serviceId.startsWith(NEW_SERVICE);
  const accounts = useAccounts(isNewService || !serviceId ? "" : serviceId);
  const parents = useSubscriptionList("");
  const suggested = useNewCyclePreview(form, !record);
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
      presets: (record ? (cyclePreview?.dates ?? []) : suggested).map((d) => ({
        value: d,
        label: d,
      })),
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

  const selectedService = services.data?.find((s) => s.id === serviceId);
  const fromPreset =
    Boolean(preset) && isNewService && serviceId === `${NEW_SERVICE}${preset?.name}`;
  // 新建时若当前服务对应某个含层级的预设（无论是选预设进来的，还是已有服务/同名新服务），都提供层级快捷切换
  const activePreset = fromPreset
    ? preset
    : selectedService
      ? presetForService(catalog.data, selectedService)
      : isNewService
        ? presetForService(catalog.data, {
            name: serviceId.slice(NEW_SERVICE.length),
            preset_key: null,
          })
        : null;
  const plans = !record && activePreset && activePreset.plans.length > 0 ? activePreset.plans : [];
  const currentPlanName = String(form.values.plan_name ?? "")
    .trim()
    .toLowerCase();
  const matchedPlanKey =
    plans.find((pl) => pl.name.trim().toLowerCase() === currentPlanName)?.key ?? null;

  function applyPlan(pl: PresetPlan) {
    const filled = planDefaults(pl);
    for (const [k, v] of Object.entries(filled)) {
      form.setValue(k, v);
    }
    setCycle(cycleFromRecord(pl.billing_cycle, filled.billing_cycle_months));
  }

  // 账号：这个服务已经有账号（或编辑的订阅本来就有账号）时放在首屏，否则收进「账号与状态」
  const accountUpFront = (accounts.data?.length ?? 0) > 0 || Boolean(record?.account_id);

  return (
    <div className="grid gap-4">
      {(fromPreset || selectedService?.icon_key || selectedService?.brand_color) && (
        <div className="flex items-center gap-2.5 rounded-[12px] bg-sunk px-3 py-2">
          <ServiceIcon
            name={fromPreset ? preset!.name : (selectedService?.name ?? "")}
            iconKey={
              fromPreset ? (preset!.has_icon ? preset!.key : null) : selectedService?.icon_key
            }
            brandColor={fromPreset ? preset!.brand_color : selectedService?.brand_color}
            size="md"
          />
          <span className="grid min-w-0">
            <span className="truncate text-[14.5px] font-[600]">
              {fromPreset ? preset!.name : selectedService?.name}
            </span>
            <span className="truncate text-[12.5px] text-ink-3">
              {fromPreset ? `来自预设 · ${preset!.category_label}` : "已有服务"}
            </span>
          </span>
        </div>
      )}
      {plans.length > 0 && (
        <div className="grid gap-1.5" role="radiogroup" aria-label="选择订阅层级">
          <p className="text-[12.5px] text-ink-3">选择层级</p>
          <div className="flex flex-wrap gap-1.5">
            {plans.map((pl) => {
              const on = matchedPlanKey === pl.key;
              return (
                <button
                  key={pl.key}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  disabled={form.pending}
                  onClick={() => applyPlan(pl)}
                  className={cn(
                    "inline-flex min-h-[36px] items-center gap-1.5 rounded-[10px] border px-3 py-1.5 text-[13.5px]",
                    "transition-[background-color,border-color,color] duration-120 ease-ui",
                    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink",
                    on
                      ? "border-ink bg-ink text-on-ink"
                      : "border-line bg-card text-ink-2 hover:text-ink",
                  )}
                >
                  <span className="font-[550]">{pl.name}</span>
                  <span className="num text-[12.5px] opacity-75">{planPriceText(pl)}</span>
                </button>
              );
            })}
            <button
              type="button"
              role="radio"
              aria-checked={matchedPlanKey === null}
              disabled={form.pending}
              onClick={() => {
                if (matchedPlanKey !== null) form.setValue("plan_name", "");
                document.getElementById(form.idFor("plan_name"))?.focus();
              }}
              className={cn(
                "inline-flex min-h-[36px] items-center rounded-[10px] border px-3 py-1.5 text-[13.5px]",
                "transition-[background-color,border-color,color] duration-120 ease-ui",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink",
                matchedPlanKey === null
                  ? "border-ink bg-ink text-on-ink"
                  : "border-line bg-card text-ink-2 hover:text-ink",
              )}
            >
              自定义
            </button>
          </div>
        </div>
      )}
      <div className="grid gap-4 desk:grid-cols-2 desk:gap-x-3.5">
        {item("service_id")}
        {isNewService && !fromPreset && (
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
        {accountUpFront && item("account_id")}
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
        <Field label="续费方式" hint={RENEW_HINT}>
          {() => (
            <Segmented
              aria-label="续费方式"
              value={String(form.values.renewal_mode || "unknown")}
              options={RENEW_OPTIONS}
              onValueChange={(v) => form.setValue("renewal_mode", v)}
            />
          )}
        </Field>
      </div>
      <MoreSection open={form.moreOpen} onOpenChange={form.setMoreOpen}>
        <div className="grid gap-4 pt-1 desk:grid-cols-2 desk:gap-x-3.5">
          {MORE_GROUPS.map((g, i) => (
            <MoreGroup key={g.title} title={g.title} first={i === 0}>
              {g.title === "账号与状态" && !accountUpFront && item("account_id")}
              {g.fields.map((f) => item(f.name))}
            </MoreGroup>
          ))}
          <MoreGroup title="原台账字段">{LEGACY.map((f) => item(f.name))}</MoreGroup>
        </div>
      </MoreSection>
    </div>
  );
}

function MoreGroup({
  title,
  first,
  children,
}: {
  title: string;
  first?: boolean;
  children: ReactNode;
}) {
  return (
    <>
      <p
        className={
          first
            ? "text-[13px] font-semibold text-ink-2 desk:col-span-2"
            : "pt-2 text-[13px] font-semibold text-ink-2 desk:col-span-2"
        }
      >
        {title}
      </p>
      {children}
    </>
  );
}
