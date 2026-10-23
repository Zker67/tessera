import { useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BackIcon, backLinkClass, ErrorState, LoadingBlock, PageHeader } from "@/components/common";
import { RecordDialog } from "@/components/record-dialog";
import { RecordForm, type FieldSpec } from "@/components/record-form";
import { api, newRequestId } from "@/lib/api";
import { accountFields, serviceFields, subscriptionFields, subscriptionGroups } from "@/lib/fields";
import { invalidateData, keys, useAccounts, useCategories, useServices } from "@/lib/queries";
import type { Subscription, SubscriptionView } from "@/lib/types";

async function allSubscriptionViews(): Promise<SubscriptionView[]> {
  const items: SubscriptionView[] = [];
  let cursor: string | null = null;
  do {
    const page: { items: SubscriptionView[]; next_cursor: string | null } = await api.subscriptions(
      { limit: 100, cursor },
    );
    items.push(...page.items);
    cursor = page.next_cursor;
  } while (cursor);
  return items;
}

type Inline = {
  kind: "service" | "account";
  serviceId?: string;
  setValue: (name: string, value: string) => void;
};

export function SubscriptionFormPage() {
  const params = useParams({ strict: false }) as { id?: string };
  const search = useSearch({ strict: false }) as { service_id?: string; parent?: string };
  const id = params.id;
  const navigate = useNavigate();
  const services = useServices(!!id);
  const accounts = useAccounts(undefined, !!id);
  const categories = useCategories();
  const parents = useQuery({
    queryKey: ["subscriptions", "all-views"],
    queryFn: allSubscriptionViews,
  });
  const record = useQuery({
    queryKey: keys.record("subscriptions", id ?? ""),
    queryFn: () => api.get<Subscription>("subscriptions", id!),
    enabled: !!id,
  });
  const [requestId] = useState(newRequestId);
  const [inline, setInline] = useState<Inline | null>(null);

  const fields: FieldSpec[] = useMemo(
    () =>
      subscriptionFields({
        services: (services.data ?? []).map((s) => ({
          value: s.id,
          label: s.archived_at ? `${s.name}（已归档）` : s.name,
        })),
        accounts: (values) =>
          (accounts.data ?? [])
            .filter((a) => a.service_id === (values.service_id || record.data?.service_id))
            .map((a) => ({
              value: a.id,
              label: a.workspace_name ? `${a.alias} · ${a.workspace_name}` : a.alias,
            })),
        parents: (parents.data ?? [])
          .filter((p) => p.id !== id)
          .map((p) => ({ value: p.id, label: p.title })),
        serviceAction: ({ setValue }) => (
          <Button
            type="button"
            variant="link"
            size="xs"
            onClick={() => setInline({ kind: "service", setValue })}
          >
            <PlusIcon />
            新建服务
          </Button>
        ),
        accountAction: ({ values, setValue }) => {
          const serviceId = String(values.service_id || record.data?.service_id || "");
          return (
            <Button
              type="button"
              variant="link"
              size="xs"
              disabled={!serviceId}
              onClick={() => setInline({ kind: "account", serviceId, setValue })}
            >
              <PlusIcon />
              新建账号
            </Button>
          );
        },
      }),
    [services.data, accounts.data, parents.data, record.data?.service_id, id],
  );

  const loading = services.isPending || accounts.isPending || (!!id && record.isPending);
  const error = services.error ?? accounts.error ?? record.error;
  const title = id ? "编辑订阅" : "新建订阅";
  const back = id ? (
    <Link to="/subscriptions/$id" params={{ id }} className={backLinkClass}>
      <BackIcon />
      返回详情
    </Link>
  ) : (
    <Link to="/subscriptions" className={backLinkClass}>
      <BackIcon />
      订阅列表
    </Link>
  );

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        back={back}
        title={title}
        description="只有“服务”必填，其余信息不确定就先留空，之后随时补充。"
      />
      {error ? (
        <ErrorState error={error} onRetry={() => void invalidateData()} />
      ) : loading ? (
        <LoadingBlock rows={6} />
      ) : (
        <RecordForm
          fields={fields}
          groups={subscriptionGroups}
          record={id ? (record.data ?? null) : null}
          defaults={{
            service_id: search.service_id,
            parent_subscription_id: search.parent,
            source_type: search.parent ? "bundle_pass" : undefined,
          }}
          onCancel={() =>
            id
              ? navigate({ to: "/subscriptions/$id", params: { id } })
              : navigate({ to: "/subscriptions" })
          }
          onReload={() => record.refetch()}
          footerNote="保存后可以继续补充权益、付款和入口"
          onSubmit={async (data) => {
            if (id && record.data) {
              if (Object.keys(data).length === 0) {
                toast.info("没有需要保存的修改");
                return;
              }
              await api.update("subscriptions", id, record.data.version, data);
              await invalidateData();
              toast.success("已保存");
              await navigate({ to: "/subscriptions/$id", params: { id } });
            } else {
              const result = await api.create("subscriptions", data, requestId);
              await invalidateData();
              toast.success("已创建订阅");
              await navigate({ to: "/subscriptions/$id", params: { id: result.id } });
            }
          }}
        />
      )}

      <RecordDialog
        open={inline?.kind === "service"}
        onOpenChange={(o) => !o && setInline(null)}
        type="services"
        title="新建服务"
        description="服务是订阅所属的产品，例如 ChatGPT、iCloud"
        fields={serviceFields((categories.data ?? []).map((c) => ({ value: c.id, label: c.name })))}
        record={null}
        onSaved={(result) => {
          inline?.setValue("service_id", result.id);
          inline?.setValue("account_id", "");
        }}
      />
      <RecordDialog
        open={inline?.kind === "account"}
        onOpenChange={(o) => !o && setInline(null)}
        type="accounts"
        title="新建账号"
        fields={accountFields()}
        record={null}
        hiddenDefaults={{ service_id: inline?.serviceId }}
        onSaved={(result) => inline?.setValue("account_id", result.id)}
      />
    </div>
  );
}
