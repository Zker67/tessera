import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CheckIcon, PlusIcon } from "lucide-react";
import { SlidingNumber } from "@animate-ui/react/primitives/texts/sliding-number";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  AvailabilityBadge,
  DateText,
  EmptyState,
  ErrorState,
  LoadingBlock,
  MoneyText,
  PageHeader,
  Pill,
  Section,
} from "@/components/common";
import { ConvertedNote, CurrencyTotals } from "@/components/money";
import { api } from "@/lib/api";
import { label } from "@/lib/labels";
import { relativeDays } from "@/lib/format";
import { keys, useWrite } from "@/lib/queries";

export function DashboardPage() {
  const upcoming = useQuery({ queryKey: keys.upcoming, queryFn: () => api.upcoming(30) });
  const spending = useQuery({ queryKey: keys.spending, queryFn: () => api.spending() });
  const jobsQuery = { status: "sent", channel: "in_app", unacknowledged_only: true, limit: 100 };
  const jobs = useQuery({
    queryKey: keys.jobs(jobsQuery),
    queryFn: () => api.reminderJobs(jobsQuery),
  });
  const inApp = jobs.data?.items ?? [];
  const ack = useWrite((id: string) => api.acknowledgeJob(id), { success: "已标记为已处理" });

  return (
    <>
      <PageHeader
        title="概览"
        description="未来 30 天要处理的事、需要核对的记录和费用摘要"
        actions={
          <Link to="/subscriptions/new" className={buttonVariants()}>
            <PlusIcon />
            新建订阅
          </Link>
        }
      />

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="30 天内事件"
          value={upcoming.data?.events.length}
          tile="var(--tile-terracotta)"
        />
        <Stat
          label="需要核对"
          value={upcoming.data?.review_items.length}
          tile="var(--tile-ochre)"
        />
        <Stat
          label="余额待更新"
          value={upcoming.data?.stale_balances.length}
          tile="var(--tile-verdigris)"
        />
        <Stat label="未处理提醒" value={jobs.data?.total} tile="var(--tile-slate)" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section
          title="站内提醒"
          description="到期前发出的提醒，处理后标记即可"
          className="lg:col-span-2"
        >
          {jobs.isPending ? (
            <LoadingBlock rows={2} />
          ) : jobs.isError ? (
            <ErrorState error={jobs.error} onRetry={() => jobs.refetch()} />
          ) : inApp.length === 0 ? (
            <EmptyState title="没有未处理的提醒" />
          ) : (
            <ul className="divide-y">
              {inApp.map((j) => (
                <li
                  key={j.id}
                  className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium">
                      {j.subscription_id ? (
                        <Link
                          to="/subscriptions/$id"
                          params={{ id: j.subscription_id }}
                          className="hover:underline"
                        >
                          {j.title}
                        </Link>
                      ) : (
                        j.title
                      )}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {label("reminder_event", j.event_type)} · <DateText value={j.event_at} />
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={ack.isPending}
                    onClick={() => ack.mutate(j.id)}
                    className="self-start sm:self-auto"
                  >
                    <CheckIcon />
                    已处理
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title="未来 30 天" description="扣费、到期、领取 / 激活 / 取消截止和额度失效">
          {upcoming.isPending ? (
            <LoadingBlock />
          ) : upcoming.isError ? (
            <ErrorState error={upcoming.error} onRetry={() => upcoming.refetch()} />
          ) : upcoming.data.events.length === 0 ? (
            <EmptyState
              title="30 天内没有已知事件"
              description="日期未知的订阅不会出现在这里，可在“需要核对”中查看"
            />
          ) : (
            <ul className="divide-y">
              {upcoming.data.events.map((e) => (
                <li
                  key={`${e.event_type}-${e.target_id}-${e.event_at}`}
                  className="flex items-center justify-between gap-3 py-2.5"
                >
                  <div className="min-w-0">
                    <Link
                      to="/subscriptions/$id"
                      params={{ id: e.subscription_id }}
                      className="block truncate text-sm font-medium hover:underline"
                    >
                      {e.title}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      {e.label} · <DateText value={e.event_at} />
                    </p>
                  </div>
                  <Pill tone={e.days_left <= 3 ? "danger" : e.days_left <= 7 ? "warn" : "neutral"}>
                    {relativeDays(e.days_left)}
                  </Pill>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <div className="flex flex-col gap-4">
          <Section title="需要核对" description="信息不足或互相矛盾的订阅">
            {upcoming.isPending ? (
              <LoadingBlock rows={2} />
            ) : upcoming.isError ? (
              <ErrorState error={upcoming.error} />
            ) : upcoming.data.review_items.length === 0 ? (
              <EmptyState title="没有需要核对的订阅" />
            ) : (
              <ul className="divide-y">
                {upcoming.data.review_items.map((r) => (
                  <li key={r.subscription_id} className="flex flex-col gap-1 py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <Link
                        to="/subscriptions/$id"
                        params={{ id: r.subscription_id }}
                        className="truncate text-sm font-medium hover:underline"
                      >
                        {r.title}
                      </Link>
                      <AvailabilityBadge value={r.availability} />
                    </div>
                    <ul className="text-xs text-muted-foreground">
                      {r.attention.map((a) => (
                        <li key={a.code}>· {a.message}</li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title="余额待更新" description="超过设定天数没有更新的余额记录">
            {upcoming.isPending ? (
              <LoadingBlock rows={2} />
            ) : upcoming.isError ? (
              <ErrorState error={upcoming.error} />
            ) : upcoming.data.stale_balances.length === 0 ? (
              <EmptyState title="余额记录都还新" />
            ) : (
              <ul className="divide-y">
                {upcoming.data.stale_balances.map((b) => (
                  <li key={b.entitlement_id} className="py-2.5">
                    <Link
                      to="/subscriptions/$id"
                      params={{ id: b.subscription_id }}
                      className="text-sm font-medium hover:underline"
                    >
                      {b.name}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      {b.latest?.statement ?? "从未记录余额"}
                      {b.reason && ` · ${b.reason}`}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
      </div>

      <h2 className="mt-8 mb-3 text-lg font-semibold tracking-tight">费用</h2>
      {spending.isPending ? (
        <LoadingBlock rows={3} />
      ) : spending.isError ? (
        <ErrorState error={spending.error} onRetry={() => spending.refetch()} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          <Section title="实际支出" description={spending.data.actual.description}>
            <CurrencyTotals totals={spending.data.actual.totals} empty="还没有已确认的付款" />
            <ConvertedNote converted={spending.data.actual.converted} />
            <BriefList title="待核对付款（未计入）" items={spending.data.actual.pending_payments} />
            <BriefList
              title="缺少付款日期（未计入）"
              items={spending.data.actual.undated_payments}
            />
          </Section>
          <Section title="月均等效" description={spending.data.monthly_equivalent.description}>
            <CurrencyTotals
              totals={spending.data.monthly_equivalent.totals}
              empty="没有可折算的订阅"
            />
            <ConvertedNote converted={spending.data.monthly_equivalent.converted} />
            <SubList title="无法折算">
              {spending.data.monthly_equivalent.unknown.map((u) => (
                <SubItem
                  key={u.subscription_id}
                  id={u.subscription_id}
                  title={u.title}
                  note={u.explanation}
                />
              ))}
            </SubList>
          </Section>
          <Section
            title="预计扣费"
            description={`${spending.data.forecast.description}（未来 ${spending.data.forecast.horizon_days} 天）`}
          >
            <CurrencyTotals totals={spending.data.forecast.totals} empty="期间内没有可预计的扣费" />
            <ConvertedNote converted={spending.data.forecast.converted} />
            <SubList title="明细">
              {spending.data.forecast.items.map((f) => (
                <SubItem
                  key={`${f.subscription_id}-${f.next_charge_at}`}
                  id={f.subscription_id}
                  title={f.title}
                  note={<DateText value={f.next_charge_at} />}
                  amount={<MoneyText amount={f.amount} currency={f.currency} />}
                />
              ))}
            </SubList>
            <SubList title="金额或日期未知（未计入）">
              {spending.data.forecast.pending.map((p) => (
                <SubItem
                  key={p.subscription_id}
                  id={p.subscription_id}
                  title={p.title}
                  note={p.reason}
                />
              ))}
            </SubList>
          </Section>
        </div>
      )}
    </>
  );
}

function Stat({
  label: text,
  value,
  tile,
}: {
  label: string;
  value: number | undefined;
  tile: string;
}) {
  return (
    <div className="relative overflow-hidden rounded-xl border bg-card p-4">
      <span
        aria-hidden
        className="absolute top-3 right-3 size-2.5 rounded-[3px]"
        style={{ background: tile }}
      />
      <p className="text-xs text-muted-foreground">{text}</p>
      <p className="mt-1 text-2xl font-semibold tabular">
        {value === undefined ? (
          <span className="text-muted-foreground">—</span>
        ) : (
          <SlidingNumber number={value} />
        )}
      </p>
    </div>
  );
}

function BriefList({
  title,
  items,
}: {
  title: string;
  items: {
    payment_id: string;
    subscription_id: string;
    title: string;
    amount: string;
    currency: string | null;
  }[];
}) {
  if (items.length === 0) return null;
  return (
    <SubList title={title}>
      {items.map((p) => (
        <SubItem
          key={p.payment_id}
          id={p.subscription_id}
          title={p.title}
          amount={<MoneyText amount={p.amount} currency={p.currency} />}
        />
      ))}
    </SubList>
  );
}

function SubList({ title, children }: { title: string; children: ReactNode[] }) {
  if (children.length === 0) return null;
  return (
    <div className="mt-4">
      <p className="mb-1 text-xs font-medium text-muted-foreground">
        {title}（{children.length}）
      </p>
      <ul className="divide-y text-sm">{children}</ul>
    </div>
  );
}

function SubItem({
  id,
  title,
  note,
  amount,
}: {
  id: string;
  title: string;
  note?: ReactNode;
  amount?: ReactNode;
}) {
  return (
    <li className="flex items-start justify-between gap-3 py-1.5">
      <div className="min-w-0">
        <Link to="/subscriptions/$id" params={{ id }} className="block truncate hover:underline">
          {title}
        </Link>
        {note && <p className="text-xs text-muted-foreground">{note}</p>}
      </div>
      {amount && <span className="shrink-0 text-right">{amount}</span>}
    </li>
  );
}
