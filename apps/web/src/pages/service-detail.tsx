import { useState } from "react";
import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArchiveIcon, ArchiveRestoreIcon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  AvailabilityBadge,
  BackIcon,
  backLinkClass,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  ExternalLink,
  Field,
  LoadingBlock,
  PageHeader,
  Pill,
  Section,
} from "@/components/common";
import {
  DeleteRecordDialog,
  DependencyList,
  RecordDialog,
  useDialogState,
} from "@/components/record-dialog";
import { AddButton, LinksList, RowActions, UseCasesList } from "@/components/sections";
import { api, ApiError } from "@/lib/api";
import { accountFields, serviceFields } from "@/lib/fields";
import { textOr } from "@/lib/format";
import { keys, listAll, useAccounts, useCategories, useWrite } from "@/lib/queries";
import type { Account, Link as LinkRow, Service, UseCase } from "@/lib/types";

const route = getRouteApi("/_app/services/$id");

export function ServiceDetailPage() {
  const { id } = route.useParams();
  const service = useQuery({
    queryKey: keys.record("services", id),
    queryFn: () => api.get<Service>("services", id),
  });
  if (service.isPending) return <LoadingBlock rows={6} />;
  if (service.isError)
    return <ErrorState error={service.error} onRetry={() => service.refetch()} />;
  return <ServiceView service={service.data} />;
}

function ServiceView({ service }: { service: Service }) {
  const navigate = useNavigate();
  const categories = useCategories();
  const accounts = useAccounts(service.id, true);
  const links = useQuery({
    queryKey: keys.records("links", { service_id: service.id }),
    queryFn: () => listAll<LinkRow>("links", { service_id: service.id }),
  });
  const useCases = useQuery({
    queryKey: keys.records("use_cases", { service_id: service.id }),
    queryFn: () => listAll<UseCase>("use_cases", { service_id: service.id }),
  });
  const subs = useQuery({
    queryKey: keys.subscriptions({ service_id: service.id, include_archived: true, limit: 100 }),
    queryFn: () =>
      api.subscriptions({ service_id: service.id, include_archived: true, limit: 100 }),
  });
  const [editOpen, setEditOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const archived = !!service.archived_at;
  const categoryName = categories.data?.find((c) => c.id === service.category_id)?.name;
  const archive = useWrite(
    () => api.remove("services", service.id, service.version, archived ? "restore" : "archive"),
    {
      success: archived ? "已恢复" : "已归档",
      onSuccess: () => setArchiveOpen(false),
    },
  );
  const subscriptionOptions = (subs.data?.items ?? []).map((s) => ({
    value: s.id,
    label: s.title,
  }));

  return (
    <>
      <PageHeader
        back={
          <Link to="/services" className={backLinkClass}>
            <BackIcon />
            服务列表
          </Link>
        }
        title={service.name}
        description={
          <span className="flex flex-wrap items-center gap-1.5">
            <span>{categoryName ?? "未分类"}</span>
            {archived && <Pill tone="off">已归档</Pill>}
          </span>
        }
        actions={
          <>
            <Link
              to="/subscriptions/new"
              search={{ service_id: service.id }}
              className={buttonVariants({ variant: "outline" })}
            >
              <PlusIcon />
              新建订阅
            </Link>
            <Button variant="outline" onClick={() => setArchiveOpen(true)}>
              {archived ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
              {archived ? "恢复" : "归档"}
            </Button>
            <Button variant="outline" onClick={() => setDeleteOpen(true)} aria-label="删除服务">
              <Trash2Icon />
            </Button>
            <Button onClick={() => setEditOpen(true)}>
              <PencilIcon />
              编辑
            </Button>
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="服务信息">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
            <Field label="官网">
              {service.website_url ? (
                <ExternalLink href={service.website_url}>{service.website_url}</ExternalLink>
              ) : (
                <span className="text-muted-foreground">未填写</span>
              )}
            </Field>
            <Field label="定价页">
              {service.pricing_url ? (
                <ExternalLink href={service.pricing_url}>{service.pricing_url}</ExternalLink>
              ) : (
                <span className="text-muted-foreground">未填写</span>
              )}
            </Field>
            <Field label="标签" className="col-span-2">
              {service.tags.length === 0 ? (
                <span className="text-muted-foreground">无</span>
              ) : (
                <span className="flex flex-wrap gap-1">
                  {service.tags.map((t) => (
                    <Pill key={t}>{t}</Pill>
                  ))}
                </span>
              )}
            </Field>
            <Field label="简介" className="col-span-2">
              <span className="whitespace-pre-wrap">{textOr(service.description)}</span>
            </Field>
            <Field label="备注" className="col-span-2">
              <span className="whitespace-pre-wrap">{textOr(service.notes)}</span>
            </Field>
          </dl>
        </Section>

        <Section title="订阅" description="这个服务下的全部订阅（含已归档）">
          {subs.isPending ? (
            <LoadingBlock rows={2} />
          ) : subs.isError ? (
            <ErrorState error={subs.error} />
          ) : subs.data.items.length === 0 ? (
            <EmptyState title="还没有订阅" />
          ) : (
            <ul className="divide-y">
              {subs.data.items.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <Link
                      to="/subscriptions/$id"
                      params={{ id: s.id }}
                      className="block truncate text-sm font-medium hover:underline"
                    >
                      {s.title}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      {s.account?.alias ?? "未关联账号"}
                      {s.archived_at && " · 已归档"}
                    </p>
                  </div>
                  <AvailabilityBadge value={s.availability} />
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title="账号" description="同一服务下的不同登录身份">
          {accounts.isPending ? (
            <LoadingBlock rows={2} />
          ) : accounts.isError ? (
            <ErrorState error={accounts.error} />
          ) : (
            <Accounts serviceId={service.id} accounts={accounts.data} />
          )}
        </Section>

        <Section title="用途场景">
          {useCases.isPending ? (
            <LoadingBlock rows={2} />
          ) : useCases.isError ? (
            <ErrorState error={useCases.error} />
          ) : (
            <UseCasesList useCases={useCases.data} serviceId={service.id} />
          )}
        </Section>

        <Section title="入口" className="lg:col-span-2">
          {links.isPending ? (
            <LoadingBlock rows={2} />
          ) : links.isError ? (
            <ErrorState error={links.error} />
          ) : (
            <LinksList
              links={links.data.map((l) => ({
                ...l,
                scope: l.subscription_id ? "subscription" : "service",
              }))}
              serviceId={service.id}
              subscriptionOptions={subscriptionOptions}
            />
          )}
        </Section>
      </div>

      <RecordDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        type="services"
        title="编辑服务"
        fields={serviceFields((categories.data ?? []).map((c) => ({ value: c.id, label: c.name })))}
        record={service}
        wide
      />
      <ConfirmDialog
        open={archiveOpen}
        onOpenChange={setArchiveOpen}
        title={archived ? "恢复这个服务？" : "归档这个服务？"}
        description={
          archived
            ? "恢复后它的订阅会重新出现在默认列表中。"
            : "归档后这个服务和它的订阅不再出现在默认列表，也不再生成提醒；数据保留。"
        }
        confirmLabel={archived ? "恢复" : "归档"}
        pending={archive.isPending}
        onConfirm={() => archive.mutate(undefined)}
      />
      <DeleteRecordDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        type="services"
        record={service}
        name={service.name}
        consequence="只能删除没有订阅和账号的服务；会一并删除它的入口和用途场景。"
        onDeleted={() => navigate({ to: "/services" })}
      />
    </>
  );
}

function Accounts({ serviceId, accounts }: { serviceId: string; accounts: Account[] }) {
  const dialog = useDialogState<Account>();
  const [toDelete, setToDelete] = useState<Account | null>(null);
  const [blocked, setBlocked] = useState<ApiError | null>(null);
  const archive = useWrite(
    (a: Account) => api.remove("accounts", a.id, a.version, a.archived_at ? "restore" : "archive"),
    {
      success: (r) => (r.result === "restored" ? "已恢复" : "已归档"),
      onError: (e) => {
        if (e instanceof ApiError && e.code === "dependency_conflict") {
          setBlocked(e);
          return true;
        }
      },
    },
  );
  return (
    <div className="flex flex-col gap-3">
      <div className="flex justify-end">
        <AddButton onClick={dialog.openCreate}>添加账号</AddButton>
      </div>
      {blocked && <DependencyList error={blocked} />}
      {accounts.length === 0 ? (
        <EmptyState title="还没有账号" description="同一服务有多个登录身份时，用账号区分" />
      ) : (
        <ul className="divide-y">
          {accounts.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <p className="text-sm font-medium">
                  {a.alias}
                  {a.archived_at && (
                    <span className="ml-1.5 text-xs font-normal text-muted-foreground">已归档</span>
                  )}
                </p>
                <p className="text-xs text-muted-foreground">
                  {[a.identifier_hint, a.workspace_name].filter(Boolean).join(" · ") ||
                    "无补充信息"}
                </p>
              </div>
              <div className="flex items-center gap-1">
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => archive.mutate(a)}
                  disabled={archive.isPending}
                >
                  {a.archived_at ? "恢复" : "归档"}
                </Button>
                <RowActions
                  name={a.alias}
                  onEdit={() => dialog.openEdit(a)}
                  onDelete={() => setToDelete(a)}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
      <RecordDialog
        open={dialog.open}
        onOpenChange={dialog.setOpen}
        type="accounts"
        title={dialog.record ? "编辑账号" : "添加账号"}
        fields={accountFields()}
        record={dialog.record}
        hiddenDefaults={{ service_id: serviceId }}
      />
      <DeleteRecordDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        type="accounts"
        record={toDelete}
        name={toDelete?.alias ?? ""}
        consequence="只能删除没有关联订阅的账号。"
      />
    </div>
  );
}
