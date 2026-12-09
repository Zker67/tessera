import { useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  Archive,
  ArchiveRestore,
  BadgeDollarSign,
  Boxes,
  ExternalLink,
  Globe,
  Lightbulb,
  Link2,
  MoreHorizontal,
  Pencil,
  Plus,
  Tags,
  Ticket,
  Trash2,
  UserRound,
} from "lucide-react";
import { DeleteRecordDialog, RecordDialog } from "@/components/form/record-dialog";
import { ServiceIcon, ServiceMark } from "@/components/service-icon/service-icon";
import { CategorySeal } from "@/components/ticket/category-seal";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { IconButton } from "@/components/ui/icon-button";
import { Menu } from "@/components/ui/menu";
import { Faint, PropList } from "@/components/ui/panel";
import { api } from "@/lib/api";
import { accountFields, linkFields, serviceFields, useCaseFields } from "@/lib/fields";
import { useOverlay } from "@/lib/overlay";
import { invalidateData, notifyError, useCategories, useServices, useTags } from "@/lib/queries";
import { archiveRecord, restoreRecord } from "@/lib/records";
import { label } from "@/lib/labels";
import { openExternal } from "@/lib/system";
import type { Account, Availability, Link, Service, UseCase } from "@/lib/types";
import {
  byId,
  countBy,
  filterServices,
  useAllAccounts,
  useServiceLinks,
  useServiceSubscriptions,
  useServiceUseCases,
  useSubscriptionRecords,
} from "./library-data";
import {
  CountCell,
  DetailHeader,
  DetailSection,
  EmptyTab,
  LoadError,
  ItemRow,
  MasterDetail,
  MobileList,
  NoMatch,
  Toolbar,
  type LibraryState,
} from "./library-ui";

// 服务：表格（名称、分类、标签、账号数、订阅数）+ 详情栏（信息、订阅、账号、入口、用途）。
// 服务、账号、入口、用途的增删改都在这里；新建订阅交给全局的新建面板（预选这个服务）。

const AVAILABILITY_TONE: Record<Availability, BadgeTone> = {
  available: "ok",
  unavailable: "bad",
  pending: "warn",
  needs_review: "bad",
  unknown: "neutral",
};

export function availabilityBadge(a: Availability) {
  return <Badge tone={AVAILABILITY_TONE[a]}>{label("availability", a)}</Badge>;
}

/** 分类选择器里的「新建「q」」：直接建分类，返回 id。 */
export async function createCategory(name: string): Promise<string> {
  try {
    const res = await api.create("categories", { name });
    await invalidateData();
    return res.id;
  } catch (error) {
    notifyError(error, "分类没有建成");
    throw error;
  }
}

type Editing = { record: Service | null; defaults?: Record<string, unknown> } | null;

export function ServicesTab({ state }: { state: LibraryState }) {
  const [archived, setArchived] = useState(false);
  const services = useServices(archived);
  const categories = useCategories();
  const tags = useTags();
  const accounts = useAllAccounts(true);
  const subs = useSubscriptionRecords();
  const [editing, setEditing] = useState<Editing>(null);
  const [deleting, setDeleting] = useState<Service | null>(null);

  const categoryMap = useMemo(() => byId(categories.data), [categories.data]);
  const accountCount = useMemo(() => countBy(accounts.data, (a) => a.service_id), [accounts.data]);
  const subCount = useMemo(() => countBy(subs.data, (s) => s.service_id), [subs.data]);
  const all = services.data ?? [];
  const rows = useMemo(
    () => filterServices(all, state.q, categoryMap).sort((a, b) => a.name.localeCompare(b.name)),
    [all, state.q, categoryMap],
  );
  const selected = state.id ? all.find((s) => s.id === state.id) : undefined;

  const fields = useMemo(
    () =>
      serviceFields({
        categories: (categories.data ?? []).map((c) => ({ value: c.id, label: c.name })),
        createCategory: (q) => createCategory(q),
        tags: (tags.data ?? []).map((t) => ({ value: t.name, label: t.name })),
      }),
    [categories.data, tags.data],
  );

  async function createNamed(name: string) {
    try {
      const res = await api.create("services", { name });
      await invalidateData();
      state.select(res.id);
    } catch (error) {
      notifyError(error, "服务没有建成");
    }
  }

  const menu = (s: Service) => (
    <Menu
      trigger={<IconButton icon={MoreHorizontal} label="更多操作" />}
      items={[
        s.archived_at
          ? {
              label: "恢复",
              icon: ArchiveRestore,
              onSelect: () => void restoreRecord("services", s, s.name).catch(notifyError),
            }
          : {
              label: "归档",
              icon: Archive,
              onSelect: () => void archiveRecord("services", s, s.name).catch(notifyError),
            },
        "separator",
        { label: "删除", icon: Trash2, tone: "danger", onSelect: () => setDeleting(s) },
      ]}
    />
  );

  const empty =
    services.isError && !services.data ? (
      <LoadError error={services.error} onRetry={() => void services.refetch()} />
    ) : all.length === 0 ? (
      <EmptyTab
        icon={Boxes}
        text="还没有服务"
        action="新建服务"
        onAction={() => setEditing({ record: null })}
      />
    ) : (
      <NoMatch
        q={state.q}
        onClear={() => state.setQ("")}
        onCreate={() => void createNamed(state.q.trim())}
      />
    );

  const list = state.desktop ? (
    <DataTable
      aria-label="服务"
      rows={rows}
      rowKey={(s) => s.id}
      onRowClick={(s) => state.select(s.id)}
      rowClassName={(s) =>
        s.id === state.id ? "[&>td]:bg-sel" : s.archived_at ? "opacity-60" : undefined
      }
      empty={empty}
      columns={[
        {
          key: "name",
          header: "服务",
          icon: Boxes,
          grow: true,
          render: (s) => (
            <span className="inline-flex min-w-0 items-center gap-2">
              <ServiceIcon
                name={s.name}
                iconKey={s.icon_key}
                brandColor={s.brand_color}
                size="sm"
                muted={Boolean(s.archived_at)}
              />
              <span className="truncate font-semibold">{s.name}</span>
              {s.archived_at && <Badge>已归档</Badge>}
            </span>
          ),
        },
        {
          key: "category",
          header: "分类",
          render: (s) => {
            const c = s.category_id ? categoryMap.get(s.category_id)?.name : null;
            return (
              <span className="inline-flex items-center gap-1.5">
                <CategorySeal category={c ?? null} />
                {c ?? <Faint>未分类</Faint>}
              </span>
            );
          },
        },
        {
          key: "tags",
          header: "标签",
          icon: Tags,
          className: "max-w-[220px] truncate",
          render: (s) =>
            s.tags.length ? (
              <span className="inline-flex gap-1">
                {s.tags.map((t) => (
                  <span key={t} className="rounded-[6px] bg-sunk px-1.5 py-0.5 text-[12.5px]">
                    {t}
                  </span>
                ))}
              </span>
            ) : (
              <Faint>无</Faint>
            ),
        },
        {
          key: "accounts",
          header: "账号",
          align: "end",
          render: (s) => (
            <CountCell value={accounts.data ? (accountCount.get(s.id) ?? 0) : undefined} />
          ),
        },
        {
          key: "subs",
          header: "订阅",
          align: "end",
          render: (s) => <CountCell value={subs.data ? (subCount.get(s.id) ?? 0) : undefined} />,
        },
      ]}
      actions={(s) => (
        <span className="inline-flex">
          <IconButton icon={Pencil} label="编辑" onClick={() => setEditing({ record: s })} />
          {menu(s)}
        </span>
      )}
    />
  ) : rows.length === 0 ? (
    empty
  ) : (
    <MobileList>
      {rows.map((s) => {
        const c = s.category_id ? categoryMap.get(s.category_id)?.name : null;
        return (
          <ItemRow
            key={s.id}
            muted={Boolean(s.archived_at)}
            leading={<ServiceMark name={s.name} iconKey={s.icon_key} brandColor={s.brand_color} />}
            title={s.name}
            sub={
              <span className="inline-flex items-center gap-3">
                <span className="inline-flex items-center gap-1">
                  <CategorySeal category={c ?? null} />
                  {c ?? "未分类"}
                </span>
                <CountCell
                  icon={UserRound}
                  value={accounts.data ? (accountCount.get(s.id) ?? 0) : undefined}
                />
                <CountCell
                  icon={Ticket}
                  value={subs.data ? (subCount.get(s.id) ?? 0) : undefined}
                />
              </span>
            }
            onClick={() => state.select(s.id)}
          />
        );
      })}
    </MobileList>
  );

  return (
    <>
      <MasterDetail
        state={state}
        loading={services.isPending}
        toolbar={
          <Toolbar
            count={services.data ? rows.length : undefined}
            unit="个服务"
            q={state.q}
            onQ={state.setQ}
            placeholder="搜索服务"
            archived={archived}
            onArchived={setArchived}
            createLabel="新建服务"
            onCreate={() =>
              setEditing({ record: null, defaults: state.q ? { name: state.q } : {} })
            }
          />
        }
        list={list}
        detail={
          selected ? (
            <ServiceDetail
              key={selected.id}
              service={selected}
              categoryName={
                selected.category_id ? categoryMap.get(selected.category_id)?.name : null
              }
              onEdit={() => setEditing({ record: selected })}
              onDelete={() => setDeleting(selected)}
              onClose={state.close}
            />
          ) : null
        }
      />
      <RecordDialog
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
        type="services"
        title={editing?.record ? `编辑「${editing.record.name}」` : "新建服务"}
        icon={Boxes}
        fields={fields}
        record={editing?.record ?? null}
        defaults={editing?.defaults}
        onSaved={(result) => {
          const id = (result as { id?: string } | null)?.id;
          if (!editing?.record && id) state.select(id);
        }}
      />
      <DeleteRecordDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        type="services"
        record={deleting}
        name={deleting?.name ?? ""}
        consequence="只能删除没有订阅和账号的服务；会一并删除它的入口和用途场景。"
        onArchive={
          deleting && !deleting.archived_at
            ? () => archiveRecord("services", deleting, deleting.name).catch(notifyError)
            : undefined
        }
        onDeleted={() => deleting?.id === state.id && state.close()}
      />
    </>
  );
}

// ---------- 服务详情 ----------

type Dialog =
  | { kind: "account"; record: Account | null }
  | { kind: "link"; record: Link | null }
  | { kind: "use_case"; record: UseCase | null }
  | null;

type Deleting =
  | { kind: "account"; record: Account }
  | { kind: "link"; record: Link }
  | { kind: "use_case"; record: UseCase }
  | null;

function host(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function ServiceDetail({
  service,
  categoryName,
  onEdit,
  onDelete,
  onClose,
}: {
  service: Service;
  categoryName: string | null | undefined;
  onEdit: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const creating = useOverlay("new");
  const subs = useServiceSubscriptions(service.id, "service");
  const accounts = useAllAccounts(true);
  const links = useServiceLinks(service.id);
  const useCases = useServiceUseCases(service.id);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [deleting, setDeleting] = useState<Deleting>(null);
  const mine = (accounts.data ?? []).filter((a) => a.service_id === service.id);
  const subOptions = (subs.data ?? []).map((s) => ({ value: s.id, label: s.title }));
  const subTitle = new Map((subs.data ?? []).map((s) => [s.id, s.title]));
  const archived = Boolean(service.archived_at);

  const openUrl = (url: string) => void openExternal(url).catch(notifyError);

  return (
    <div className="grid gap-3 desk:p-5">
      <DetailHeader
        title={service.name}
        leading={
          <ServiceIcon
            name={service.name}
            iconKey={service.icon_key}
            brandColor={service.brand_color}
            muted={archived}
          />
        }
        badges={archived ? <Badge>已归档</Badge> : null}
        onClose={onClose}
        actions={
          <>
            <Button size="sm" icon={Pencil} onClick={onEdit}>
              编辑
            </Button>
            <Button
              size="sm"
              icon={Plus}
              onClick={() => creating.show(service.id)}
              disabled={archived}
            >
              新建订阅
            </Button>
            {archived ? (
              <Button
                size="sm"
                icon={ArchiveRestore}
                onClick={() =>
                  void restoreRecord("services", service, service.name).catch(notifyError)
                }
              >
                恢复
              </Button>
            ) : (
              <Button
                size="sm"
                icon={Archive}
                onClick={() =>
                  void archiveRecord("services", service, service.name).catch(notifyError)
                }
              >
                归档
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              icon={Trash2}
              onClick={onDelete}
              className="text-red hover:text-red"
            >
              删除
            </Button>
          </>
        }
      />

      <section className="rounded-[16px] bg-card px-4 py-1">
        <PropList
          items={[
            {
              key: "category",
              label: "分类",
              value: categoryName ?? <Faint>未分类</Faint>,
            },
            {
              key: "website",
              label: "官网",
              icon: Globe,
              value: service.website_url ? (
                <Button
                  size="sm"
                  variant="ghost"
                  icon={ExternalLink}
                  onClick={() => openUrl(service.website_url!)}
                >
                  {host(service.website_url)}
                </Button>
              ) : (
                <Faint>未填写</Faint>
              ),
            },
            {
              key: "pricing",
              label: "定价页",
              icon: BadgeDollarSign,
              value: service.pricing_url ? (
                <Button
                  size="sm"
                  variant="ghost"
                  icon={ExternalLink}
                  onClick={() => openUrl(service.pricing_url!)}
                >
                  {host(service.pricing_url)}
                </Button>
              ) : (
                <Faint>未填写</Faint>
              ),
            },
            {
              key: "tags",
              label: "标签",
              icon: Tags,
              value: service.tags.length ? (
                service.tags.map((t) => (
                  <span key={t} className="rounded-[6px] bg-sunk px-2 py-0.5 text-[13px]">
                    {t}
                  </span>
                ))
              ) : (
                <Faint>无</Faint>
              ),
            },
          ]}
        />
        {(service.description || service.notes) && (
          <div className="grid gap-2 border-t border-line py-3 text-[14px] leading-relaxed whitespace-pre-wrap select-text [overflow-wrap:anywhere]">
            {service.description && <p>{service.description}</p>}
            {service.notes && <p className="text-ink-2">{service.notes}</p>}
          </div>
        )}
      </section>

      <DetailSection
        icon={Ticket}
        title="订阅"
        count={subs.data?.length}
        onAdd={archived ? undefined : () => creating.show(service.id)}
        addLabel="新建订阅"
      >
        {(subs.data ?? []).map((s) => (
          <ItemRow
            key={s.id}
            icon={Ticket}
            muted={Boolean(s.archived_at)}
            title={s.title}
            sub={s.account?.alias ?? "未关联账号"}
            trailing={s.archived_at ? <Badge>已归档</Badge> : availabilityBadge(s.availability)}
            onClick={() => void navigate({ to: "/subscriptions/$id", params: { id: s.id } })}
          />
        ))}
        {subs.data?.length === 0 && <p className="px-2 pb-2 text-[14px] text-ink-3">还没有订阅</p>}
      </DetailSection>

      <DetailSection
        icon={UserRound}
        title="账号"
        count={mine.length}
        onAdd={() => setDialog({ kind: "account", record: null })}
      >
        {mine.map((a) => (
          <ItemRow
            key={a.id}
            icon={UserRound}
            muted={Boolean(a.archived_at)}
            title={a.alias}
            sub={[a.identifier_hint, a.workspace_name].filter(Boolean).join("，") || undefined}
            trailing={
              <>
                <IconButton
                  icon={Pencil}
                  label="编辑账号"
                  onClick={() => setDialog({ kind: "account", record: a })}
                />
                <Menu
                  trigger={<IconButton icon={MoreHorizontal} label="账号的更多操作" />}
                  items={[
                    a.archived_at
                      ? {
                          label: "恢复",
                          icon: ArchiveRestore,
                          onSelect: () =>
                            void restoreRecord("accounts", a, a.alias).catch(notifyError),
                        }
                      : {
                          label: "归档",
                          icon: Archive,
                          onSelect: () =>
                            void archiveRecord("accounts", a, a.alias).catch(notifyError),
                        },
                    "separator",
                    {
                      label: "删除",
                      icon: Trash2,
                      tone: "danger",
                      onSelect: () => setDeleting({ kind: "account", record: a }),
                    },
                  ]}
                />
              </>
            }
          />
        ))}
        {mine.length === 0 && <p className="px-2 pb-2 text-[14px] text-ink-3">还没有账号</p>}
      </DetailSection>

      <DetailSection
        icon={Link2}
        title="入口"
        count={links.data?.length}
        onAdd={() => setDialog({ kind: "link", record: null })}
      >
        {(links.data ?? []).map((l) => (
          <ItemRow
            key={l.id}
            icon={Link2}
            title={
              <>
                {l.label}
                <span className="ml-1.5 text-[12.5px] text-ink-3">
                  {label("link_kind", l.kind)}
                </span>
              </>
            }
            sub={
              l.subscription_id
                ? `只用于 ${subTitle.get(l.subscription_id) ?? "某个订阅"}`
                : (host(l.url) ?? l.instructions ?? undefined)
            }
            onClick={l.url ? () => openUrl(l.url!) : undefined}
            trailing={
              <>
                <IconButton
                  icon={Pencil}
                  label="编辑入口"
                  onClick={() => setDialog({ kind: "link", record: l })}
                />
                <IconButton
                  icon={Trash2}
                  label="删除入口"
                  onClick={() => setDeleting({ kind: "link", record: l })}
                />
              </>
            }
          />
        ))}
        {links.data?.length === 0 && <p className="px-2 pb-2 text-[14px] text-ink-3">还没有入口</p>}
      </DetailSection>

      <DetailSection
        icon={Lightbulb}
        title="用途"
        count={useCases.data?.length}
        onAdd={() => setDialog({ kind: "use_case", record: null })}
      >
        {(useCases.data ?? []).map((u) => (
          <ItemRow
            key={u.id}
            icon={Lightbulb}
            title={u.title}
            sub={u.limitations ? `限制：${u.limitations}` : (u.description ?? undefined)}
            trailing={
              <>
                <IconButton
                  icon={Pencil}
                  label="编辑用途"
                  onClick={() => setDialog({ kind: "use_case", record: u })}
                />
                <IconButton
                  icon={Trash2}
                  label="删除用途"
                  onClick={() => setDeleting({ kind: "use_case", record: u })}
                />
              </>
            }
          />
        ))}
        {useCases.data?.length === 0 && (
          <p className="px-2 pb-2 text-[14px] text-ink-3">还没有用途</p>
        )}
      </DetailSection>

      <RecordDialog
        open={dialog?.kind === "account"}
        onOpenChange={(open) => !open && setDialog(null)}
        type="accounts"
        title={
          dialog?.kind === "account" && dialog.record
            ? `编辑账号「${dialog.record.alias}」`
            : "新建账号"
        }
        icon={UserRound}
        fields={accountFields()}
        record={dialog?.kind === "account" ? dialog.record : null}
        hidden={{ service_id: service.id }}
      />
      <RecordDialog
        open={dialog?.kind === "link"}
        onOpenChange={(open) => !open && setDialog(null)}
        type="links"
        title={
          dialog?.kind === "link" && dialog.record
            ? `编辑入口「${dialog.record.label}」`
            : "新建入口"
        }
        icon={Link2}
        fields={linkFields(subOptions)}
        record={dialog?.kind === "link" ? dialog.record : null}
        defaults={{ kind: "feature" }}
        hidden={{ service_id: service.id }}
      />
      <RecordDialog
        open={dialog?.kind === "use_case"}
        onOpenChange={(open) => !open && setDialog(null)}
        type="use_cases"
        title={dialog?.kind === "use_case" && dialog.record ? "编辑用途" : "新建用途"}
        icon={Lightbulb}
        fields={useCaseFields}
        record={dialog?.kind === "use_case" ? dialog.record : null}
        hidden={{ service_id: service.id }}
      />
      <DeleteRecordDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        type={
          deleting?.kind === "account"
            ? "accounts"
            : deleting?.kind === "link"
              ? "links"
              : "use_cases"
        }
        record={deleting?.record ?? null}
        name={
          deleting?.kind === "account"
            ? deleting.record.alias
            : deleting?.kind === "link"
              ? deleting.record.label
              : (deleting?.record.title ?? "")
        }
        consequence={
          deleting?.kind === "account"
            ? "只能删除没有关联订阅的账号。"
            : deleting?.kind === "link"
              ? "这条入口会从服务和订阅上移除，不能撤销。"
              : "按用途找服务时不再匹配这一条，不能撤销。"
        }
        onArchive={
          deleting?.kind === "account" && !deleting.record.archived_at
            ? () =>
                archiveRecord("accounts", deleting.record, deleting.record.alias).catch(notifyError)
            : undefined
        }
      />
    </div>
  );
}
