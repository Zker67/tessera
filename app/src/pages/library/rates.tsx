import { useMemo, useState } from "react";
import { ArrowRightLeft, CalendarDays, FileText, Pencil, Trash2 } from "lucide-react";
import { DeleteRecordDialog, RecordDialog } from "@/components/form/record-dialog";
import { DataTable } from "@/components/ui/data-table";
import { IconButton } from "@/components/ui/icon-button";
import { exchangeRateFields } from "@/lib/fields";
import { plainAmount, todayIso } from "@/lib/format";
import { useOverlay } from "@/lib/overlay";
import type { ExchangeRate } from "@/lib/types";
import { filterRates, parseRateDraft, sortRates, useRates } from "./library-data";
import { RatesSyncBar } from "./rates-sync";
import {
  EmptyTab,
  ItemRow,
  LoadError,
  MobileList,
  NoMatch,
  Toolbar,
  type LibraryState,
} from "./library-ui";

// 汇率：每条写「1 USD = 7.11 CNY」、汇率日期和来源，新的在前。服务端每天自动拉取以 USD 为基准的汇率
// （来源 open.er-api.com，见 rates-sync.tsx），也可以手工新增；同一天手工录入的优先。
// 新建走 ?overlay=rate（花费页「新增汇率」带着 draft=USD-CNY 跳过来时直接打开并预填币种）。

export function rateText(r: Pick<ExchangeRate, "base_currency" | "quote_currency" | "rate">) {
  return `1 ${r.base_currency} = ${plainAmount(r.rate)} ${r.quote_currency}`;
}

export function RatesTab({ state }: { state: LibraryState }) {
  const rates = useRates();
  const creating = useOverlay("rate");
  const [editing, setEditing] = useState<ExchangeRate | null>(null);
  const [deleting, setDeleting] = useState<ExchangeRate | null>(null);
  const all = rates.data ?? [];
  const rows = useMemo(() => sortRates(filterRates(all, state.q)), [all, state.q]);

  const empty =
    rates.isError && !rates.data ? (
      <LoadError error={rates.error} onRetry={() => void rates.refetch()} />
    ) : all.length === 0 ? (
      <EmptyTab
        icon={ArrowRightLeft}
        text="还没有汇率"
        action="新增汇率"
        onAction={() => creating.show()}
      />
    ) : (
      <NoMatch
        q={state.q}
        onClear={() => state.setQ("")}
        onCreate={() => creating.show()}
        createLabel="新增汇率"
      />
    );

  const actions = (r: ExchangeRate) => (
    <span className="inline-flex">
      <IconButton icon={Pencil} label="编辑汇率" onClick={() => setEditing(r)} />
      <IconButton icon={Trash2} label="删除汇率" onClick={() => setDeleting(r)} />
    </span>
  );

  const list = state.desktop ? (
    <DataTable
      aria-label="汇率"
      rows={rows}
      rowKey={(r) => r.id}
      onRowClick={(r) => setEditing(r)}
      empty={empty}
      columns={[
        {
          key: "rate",
          header: "汇率",
          icon: ArrowRightLeft,
          render: (r) => <span className="num text-[16px]">{rateText(r)}</span>,
        },
        {
          key: "as_of",
          header: "日期",
          icon: CalendarDays,
          render: (r) => <span className="num text-[16px]">{r.as_of}</span>,
        },
        { key: "source", header: "来源", icon: FileText, grow: true, render: (r) => r.source },
      ]}
      actions={actions}
    />
  ) : rows.length === 0 ? (
    empty
  ) : (
    <MobileList>
      {rows.map((r) => (
        <ItemRow
          key={r.id}
          icon={ArrowRightLeft}
          title={<span className="num text-[17px]">{rateText(r)}</span>}
          sub={
            <span className="inline-flex gap-2">
              <span className="num text-[14px]">{r.as_of}</span>
              {r.source}
            </span>
          }
          onClick={() => setEditing(r)}
          trailing={<IconButton icon={Trash2} label="删除汇率" onClick={() => setDeleting(r)} />}
        />
      ))}
    </MobileList>
  );

  const toolbar = (
    <Toolbar
      count={rates.data ? rows.length : undefined}
      unit="条汇率"
      q={state.q}
      onQ={state.setQ}
      placeholder="搜索币种或来源"
      createLabel="新增汇率"
      onCreate={() => creating.show()}
    />
  );

  return (
    <>
      {state.desktop ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="grid shrink-0 gap-2.5 border-b border-line px-5 py-3">
            <RatesSyncBar />
            {toolbar}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">{list}</div>
        </div>
      ) : (
        <div className="grid gap-3">
          <RatesSyncBar />
          {toolbar}
          {list}
        </div>
      )}
      <RecordDialog
        open={creating.open || editing !== null}
        onOpenChange={(open) => {
          if (open) return;
          if (creating.open) creating.hide();
          setEditing(null);
        }}
        type="exchange_rates"
        title={editing ? "编辑汇率" : "新增汇率"}
        icon={ArrowRightLeft}
        fields={exchangeRateFields}
        record={editing}
        defaults={{ as_of: todayIso(), ...parseRateDraft(creating.draft) }}
      />
      <DeleteRecordDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        type="exchange_rates"
        record={deleting}
        name={deleting ? rateText(deleting) : ""}
        consequence="用到这个币种的换算附注会缺少汇率，原币金额不受影响。"
      />
    </>
  );
}
