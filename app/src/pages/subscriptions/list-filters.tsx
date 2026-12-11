import {
  Activity,
  Archive,
  Building2,
  Coins,
  FilterX,
  FolderTree,
  Gift,
  Repeat,
  ShieldCheck,
  SlidersHorizontal,
  Tag,
  UserRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { Field } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { options as enumOptions } from "@/lib/labels";
import { useAccounts, useCategories, useServices, useTags } from "@/lib/queries";
import type { SubscriptionsSearch } from "@/lib/search-params";
import type { ListFilters } from "@/lib/subscriptions";

// 订阅列表的「更多筛选」：覆盖对象的主要属性（分类、标签、服务、账号、获得方式、续费、积分制、可用性、已归档），
// 选项来自真实数据；改了立即生效（写进地址，替换历史）。桌面对话框，手机底部面板。

const FILTER_KEYS = [
  "category",
  "tag",
  "service",
  "account",
  "source",
  "renew",
  "credit",
  "availability",
  "archived",
] as const;

/** 地址里的筛选 → 列表接口参数。 */
export function filtersOf(search: SubscriptionsSearch): ListFilters {
  return {
    category_id: search.category,
    tag: search.tag,
    service_id: search.service,
    account_id: search.account,
    source_type: search.source,
    renewal_mode: search.renew,
    credit_based: search.credit,
    availability: search.availability,
    include_archived: search.archived,
  };
}

export function activeFilterCount(search: SubscriptionsSearch): number {
  return FILTER_KEYS.filter((k) => search[k] !== undefined).length;
}

const ALL = "__all";

function EnumFilter({
  label,
  icon,
  group,
  value,
  onChange,
}: {
  label: string;
  icon: typeof Activity;
  group: string;
  value: string | undefined;
  onChange: (value: string | undefined) => void;
}) {
  return (
    <Field label={label} icon={icon}>
      {(control) => (
        <Select
          id={control.id}
          value={value ?? ALL}
          options={[{ value: ALL, label: "全部" }, ...enumOptions(group)]}
          onValueChange={(v) => onChange(v === ALL ? undefined : v)}
        />
      )}
    </Field>
  );
}

export function FilterPanel({
  open,
  onOpenChange,
  search,
  onChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  search: SubscriptionsSearch;
  onChange: (patch: Partial<SubscriptionsSearch>) => void;
}) {
  const categories = useCategories();
  const tags = useTags();
  const services = useServices(true);
  const accounts = useAccounts(undefined, true);
  const serviceName = new Map((services.data ?? []).map((s) => [s.id, s.name]));
  const count = activeFilterCount(search);

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="筛选"
      icon={SlidersHorizontal}
      size="md"
      footer={
        <>
          <Button
            variant="ghost"
            icon={FilterX}
            disabled={count === 0}
            onClick={() => onChange(Object.fromEntries(FILTER_KEYS.map((k) => [k, undefined])))}
            className="mr-auto -ml-2"
          >
            清除筛选
          </Button>
          <Button variant="primary" onClick={() => onOpenChange(false)}>
            完成
          </Button>
        </>
      }
    >
      <div className="grid gap-4 desk:grid-cols-2 desk:gap-x-3.5">
        <Field label="分类" icon={FolderTree}>
          {(control) => (
            <Combobox
              {...control}
              value={search.category ?? ""}
              clearable
              clearLabel="全部"
              placeholder="全部"
              options={(categories.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
              onValueChange={(v) => onChange({ category: v || undefined })}
            />
          )}
        </Field>
        <Field label="标签" icon={Tag}>
          {(control) => (
            <Combobox
              {...control}
              value={search.tag ?? ""}
              clearable
              clearLabel="全部"
              placeholder="全部"
              options={(tags.data ?? []).map((t) => ({ value: t.name, label: t.name }))}
              onValueChange={(v) => onChange({ tag: v || undefined })}
            />
          )}
        </Field>
        <Field label="服务" icon={Building2}>
          {(control) => (
            <Combobox
              {...control}
              value={search.service ?? ""}
              clearable
              clearLabel="全部"
              placeholder="全部"
              options={(services.data ?? []).map((s) => ({
                value: s.id,
                label: s.name,
                detail: s.archived_at ? "已归档" : undefined,
              }))}
              onValueChange={(v) => onChange({ service: v || undefined })}
            />
          )}
        </Field>
        <Field label="账号" icon={UserRound}>
          {(control) => (
            <Combobox
              {...control}
              value={search.account ?? ""}
              clearable
              clearLabel="全部"
              placeholder="全部"
              options={(accounts.data ?? []).map((a) => ({
                value: a.id,
                label: a.alias,
                detail: serviceName.get(a.service_id),
              }))}
              onValueChange={(v) => onChange({ account: v || undefined })}
            />
          )}
        </Field>
        <EnumFilter
          label="获得方式"
          icon={Gift}
          group="source_type"
          value={search.source}
          onChange={(v) => onChange({ source: v })}
        />
        <EnumFilter
          label="续费方式"
          icon={Repeat}
          group="renewal_mode"
          value={search.renew}
          onChange={(v) => onChange({ renew: v })}
        />
        <EnumFilter
          label="是否积分制"
          icon={Coins}
          group="credit_based"
          value={search.credit}
          onChange={(v) => onChange({ credit: v })}
        />
        <EnumFilter
          label="可用性"
          icon={ShieldCheck}
          group="availability"
          value={search.availability}
          onChange={(v) => onChange({ availability: v })}
        />
        <label className="flex min-h-12 items-center gap-3 desk:col-span-2">
          <Archive aria-hidden className="size-4 text-ink-2" />
          <span className="flex-1 text-[15px] desk:text-[14px]">包含已归档</span>
          <Switch
            checked={search.archived === true}
            onCheckedChange={(on) => onChange({ archived: on || undefined })}
          />
        </label>
      </div>
    </Modal>
  );
}
