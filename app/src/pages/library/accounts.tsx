import { useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  Archive,
  ArchiveRestore,
  AtSign,
  Boxes,
  Building2,
  MoreHorizontal,
  Pencil,
  Ticket,
  Trash2,
  UserRound,
} from "lucide-react";
import { DeleteRecordDialog, RecordDialog } from "@/components/form/record-dialog";
import { ServiceIcon, ServiceMark } from "@/components/service-icon/service-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { IconButton } from "@/components/ui/icon-button";
import { Menu } from "@/components/ui/menu";
import { Faint, PropList } from "@/components/ui/panel";
import { accountFields } from "@/lib/fields";
import { notifyError, useServices } from "@/lib/queries";
import { archiveRecord, restoreRecord } from "@/lib/records";
import type { Account } from "@/lib/types";
import {
  byId,
  countBy,
  filterAccounts,
  useAllAccounts,
  useServiceSubscriptions,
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
import { availabilityBadge } from "./services";

// 账号：表格（别名、服务、账号提示、工作区、订阅数）+ 详情栏（信息和用这个账号的订阅）。

type Editing = { record: Account | null; defaults?: Record<string, unknown> } | null;

export function AccountsTab({ state }: { state: LibraryState }) {
  const [archived, setArchived] = useState(false);
  const accounts = useAllAccounts(archived);
  const services = useServices(true);
  const subs = useSubscriptionRecords();
  const [editing, setEditing] = useState<Editing>(null);
  const [deleting, setDeleting] = useState<Account | null>(null);

  const serviceMap = useMemo(() => byId(services.data), [services.data]);
  const subCount = useMemo(() => countBy(subs.data, (s) => s.account_id), [subs.data]);
  const all = accounts.data ?? [];
  const rows = useMemo(
    () =>
      filterAccounts(all, state.q, serviceMap).sort(
        (a, b) =>
          (serviceMap.get(a.service_id)?.name ?? "").localeCompare(
            serviceMap.get(b.service_id)?.name ?? "",
          ) || a.alias.localeCompare(b.alias),
      ),
    [all, state.q, serviceMap],
  );
  const selected = state.id ? all.find((a) => a.id === state.id) : undefined;
  const serviceOptions = (services.data ?? [])
    .filter((s) => !s.archived_at)
    .map((s) => ({ value: s.id, label: s.name }));

  const menu = (a: Account) => (
    <Menu
      trigger={<IconButton icon={MoreHorizontal} label="更多操作" />}
      items={[
        a.archived_at
          ? {
              label: "恢复",
              icon: ArchiveRestore,
              onSelect: () => void restoreRecord("accounts", a, a.alias).catch(notifyError),
            }
          : {
              label: "归档",
              icon: Archive,
              onSelect: () => void archiveRecord("accounts", a, a.alias).catch(notifyError),
            },
        "separator",
        { label: "删除", icon: Trash2, tone: "danger", onSelect: () => setDeleting(a) },
      ]}
    />
  );

  const create = (alias?: string) =>
    setEditing({ record: null, defaults: alias ? { alias } : undefined });

  const empty =
    accounts.isError && !accounts.data ? (
      <LoadError error={accounts.error} onRetry={() => void accounts.refetch()} />
    ) : all.length === 0 ? (
      <EmptyTab icon={UserRound} text="还没有账号" action="新建账号" onAction={() => create()} />
    ) : (
      <NoMatch
        q={state.q}
        onClear={() => state.setQ("")}
        onCreate={() => create(state.q.trim())}
        createLabel={`新建账号「${state.q.trim()}」`}
      />
    );

  const list = state.desktop ? (
    <DataTable
      aria-label="账号"
      rows={rows}
      rowKey={(a) => a.id}
      onRowClick={(a) => state.select(a.id)}
      rowClassName={(a) =>
        a.id === state.id ? "[&>td]:bg-sel" : a.archived_at ? "opacity-60" : undefined
      }
      empty={empty}
      columns={[
        {
          key: "alias",
          header: "账号",
          icon: UserRound,
          grow: true,
          render: (a) => (
            <span className="inline-flex min-w-0 items-center gap-2">
              <span className="truncate font-semibold">{a.alias}</span>
              {a.archived_at && <Badge>已归档</Badge>}
            </span>
          ),
        },
        {
          key: "service",
          header: "服务",
          icon: Boxes,
          render: (a) => {
            const svc = serviceMap.get(a.service_id);
            return svc ? (
              <span className="inline-flex min-w-0 items-center gap-2">
                <ServiceIcon
                  name={svc.name}
                  iconKey={svc.icon_key}
                  brandColor={svc.brand_color}
                  size="sm"
                />
                <span className="truncate">{svc.name}</span>
              </span>
            ) : (
              <Faint>未知服务</Faint>
            );
          },
        },
        {
          key: "hint",
          header: "账号提示",
          icon: AtSign,
          render: (a) => a.identifier_hint ?? <Faint>无</Faint>,
        },
        {
          key: "workspace",
          header: "工作区",
          icon: Building2,
          render: (a) => a.workspace_name ?? <Faint>无</Faint>,
        },
        {
          key: "subs",
          header: "订阅",
          align: "end",
          render: (a) => <CountCell value={subs.data ? (subCount.get(a.id) ?? 0) : undefined} />,
        },
      ]}
      actions={(a) => (
        <span className="inline-flex">
          <IconButton icon={Pencil} label="编辑" onClick={() => setEditing({ record: a })} />
          {menu(a)}
        </span>
      )}
    />
  ) : rows.length === 0 ? (
    empty
  ) : (
    <MobileList>
      {rows.map((a) => {
        const svc = serviceMap.get(a.service_id);
        return (
          <ItemRow
            key={a.id}
            icon={UserRound}
            leading={
              svc && (
                <ServiceMark name={svc.name} iconKey={svc.icon_key} brandColor={svc.brand_color} />
              )
            }
            muted={Boolean(a.archived_at)}
            title={a.alias}
            sub={
              <span className="inline-flex items-center gap-3">
                {svc?.name ?? "未知服务"}
                <CountCell
                  icon={Ticket}
                  value={subs.data ? (subCount.get(a.id) ?? 0) : undefined}
                />
              </span>
            }
            onClick={() => state.select(a.id)}
          />
        );
      })}
    </MobileList>
  );

  return (
    <>
      <MasterDetail
        state={state}
        loading={accounts.isPending}
        toolbar={
          <Toolbar
            count={accounts.data ? rows.length : undefined}
            unit="个账号"
            q={state.q}
            onQ={state.setQ}
            placeholder="搜索账号"
            archived={archived}
            onArchived={setArchived}
            createLabel="新建账号"
            onCreate={() => create()}
          />
        }
        list={list}
        detail={
          selected ? (
            <AccountDetail
              key={selected.id}
              account={selected}
              serviceName={serviceMap.get(selected.service_id)?.name}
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
        type="accounts"
        title={editing?.record ? `编辑账号「${editing.record.alias}」` : "新建账号"}
        icon={UserRound}
        fields={accountFields(serviceOptions)}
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
        type="accounts"
        record={deleting}
        name={deleting?.alias ?? ""}
        consequence="只能删除没有关联订阅的账号。"
        onArchive={
          deleting && !deleting.archived_at
            ? () => archiveRecord("accounts", deleting, deleting.alias).catch(notifyError)
            : undefined
        }
        onDeleted={() => deleting?.id === state.id && state.close()}
      />
    </>
  );
}

function AccountDetail({
  account,
  serviceName,
  onEdit,
  onDelete,
  onClose,
}: {
  account: Account;
  serviceName: string | undefined;
  onEdit: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const subs = useServiceSubscriptions(account.id, "account");
  const archived = Boolean(account.archived_at);
  return (
    <div className="grid gap-3 desk:p-5">
      <DetailHeader
        title={account.alias}
        badges={archived ? <Badge>已归档</Badge> : null}
        onClose={onClose}
        actions={
          <>
            <Button size="sm" icon={Pencil} onClick={onEdit}>
              编辑
            </Button>
            {archived ? (
              <Button
                size="sm"
                icon={ArchiveRestore}
                onClick={() =>
                  void restoreRecord("accounts", account, account.alias).catch(notifyError)
                }
              >
                恢复
              </Button>
            ) : (
              <Button
                size="sm"
                icon={Archive}
                onClick={() =>
                  void archiveRecord("accounts", account, account.alias).catch(notifyError)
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
              key: "service",
              label: "服务",
              icon: Boxes,
              value: (
                <button
                  type="button"
                  className="rounded-[6px] font-medium hover:underline focus-visible:outline-2 focus-visible:outline-ink"
                  onClick={() =>
                    void navigate({
                      to: "/library",
                      search: { tab: "services", id: account.service_id },
                      replace: true,
                    })
                  }
                >
                  {serviceName ?? "未知服务"}
                </button>
              ),
            },
            {
              key: "hint",
              label: "账号提示",
              icon: AtSign,
              value: account.identifier_hint ?? <Faint>无</Faint>,
            },
            {
              key: "workspace",
              label: "工作区",
              icon: Building2,
              value: account.workspace_name ?? <Faint>无</Faint>,
            },
          ]}
        />
        {account.notes && (
          <p className="border-t border-line py-3 text-[14px] whitespace-pre-wrap text-ink-2 select-text [overflow-wrap:anywhere]">
            {account.notes}
          </p>
        )}
      </section>
      <DetailSection icon={Ticket} title="订阅" count={subs.data?.length}>
        {(subs.data ?? []).map((s) => (
          <ItemRow
            key={s.id}
            icon={Ticket}
            muted={Boolean(s.archived_at)}
            title={s.title}
            trailing={s.archived_at ? <Badge>已归档</Badge> : availabilityBadge(s.availability)}
            onClick={() => void navigate({ to: "/subscriptions/$id", params: { id: s.id } })}
          />
        ))}
        {subs.data?.length === 0 && (
          <p className="px-2 pb-2 text-[14px] text-ink-3">没有订阅用这个账号</p>
        )}
      </DetailSection>
    </div>
  );
}
