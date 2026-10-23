import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { CheckIcon, RotateCwIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  DateText,
  EmptyState,
  EnumBadge,
  ErrorState,
  LoadingBlock,
  PageHeader,
  Section,
} from "@/components/common";
import { ReminderRulesList } from "@/components/sections";
import { api } from "@/lib/api";
import { label } from "@/lib/labels";
import { formatInstant } from "@/lib/format";
import { keys, useRecords, useSettings, useWrite } from "@/lib/queries";
import type { ReminderRule } from "@/lib/types";

const route = getRouteApi("/_app/reminders");
const STATUSES = ["all", "pending", "sent", "failed", "cancelled"] as const;

export function RemindersPage() {
  const rules = useRecords<ReminderRule>("reminder_rules");
  const subs = useQuery({
    queryKey: keys.subscriptions({ limit: 100, include_archived: true }),
    queryFn: () => api.subscriptions({ limit: 100, include_archived: true }),
  });
  const settings = useSettings();
  const titles = new Map((subs.data?.items ?? []).map((s) => [s.id, s.title]));
  const options = (subs.data?.items ?? [])
    .filter((s) => !s.archived_at)
    .map((s) => ({ value: s.id, label: s.title }));
  const global = (rules.data ?? []).filter((r) => !r.subscription_id);
  const scoped = (rules.data ?? []).filter((r) => r.subscription_id);

  return (
    <>
      <PageHeader
        title="提醒"
        description={
          settings.data && !settings.data.ntfy_configured
            ? "ntfy 未配置：ntfy 渠道的提醒会发送失败，站内提醒不受影响"
            : "全局规则适用于所有订阅；订阅规则只适用于对应订阅"
        }
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="全局规则" description="对每条订阅都生效">
          {rules.isPending ? (
            <LoadingBlock rows={2} />
          ) : rules.isError ? (
            <ErrorState error={rules.error} onRetry={() => rules.refetch()} />
          ) : (
            <ReminderRulesList rules={global} />
          )}
        </Section>
        <Section title="订阅规则" description="只对指定订阅生效，可在订阅详情里管理">
          {rules.isPending ? (
            <LoadingBlock rows={2} />
          ) : rules.isError ? (
            <ErrorState error={rules.error} />
          ) : (
            <ReminderRulesList
              rules={scoped}
              subscriptionOptions={options}
              titleOf={(r) => titles.get(r.subscription_id ?? "") ?? r.subscription_id ?? "全局"}
            />
          )}
        </Section>
      </div>
      <Jobs />
    </>
  );
}

function Jobs() {
  const { status } = route.useSearch();
  const navigate = useNavigate({ from: "/reminders" });
  const current = status && (STATUSES as readonly string[]).includes(status) ? status : "all";
  // 待发送、失败的先看最早的；其余按时间倒序，先看最近的
  const query = {
    status: current === "all" ? undefined : current,
    order: current === "pending" || current === "failed" ? "asc" : "desc",
  };
  const jobs = useInfiniteQuery({
    queryKey: keys.jobs(query),
    queryFn: ({ pageParam }) => api.reminderJobs({ ...query, cursor: pageParam, limit: 50 }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });
  const items = jobs.data?.pages.flatMap((p) => p.items) ?? [];
  const total = jobs.data?.pages[0]?.total ?? 0;
  const retry = useWrite((id: string) => api.retryJob(id), {
    success: "已重新排队，调度器会在下一轮发送",
  });
  const ack = useWrite((id: string) => api.acknowledgeJob(id), { success: "已标记为已处理" });

  return (
    <div className="mt-4">
      <Section title="提醒任务" description="根据规则自动生成；失败的可以手动重试">
        <Tabs
          value={current}
          onValueChange={(v) =>
            navigate({ search: { status: v === "all" ? undefined : String(v) }, replace: true })
          }
        >
          <div className="-mx-4 mb-3 overflow-x-auto px-4 sm:mx-0 sm:px-0">
            <TabsList>
              {STATUSES.map((s) => (
                <TabsTrigger key={s} value={s}>
                  {s === "all" ? "全部" : label("job_status", s)}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
        </Tabs>
        {jobs.isPending ? (
          <LoadingBlock rows={4} />
        ) : jobs.isError ? (
          <ErrorState error={jobs.error} onRetry={() => jobs.refetch()} />
        ) : items.length === 0 ? (
          <EmptyState title="没有这类提醒任务" />
        ) : (
          <>
            <ul className="divide-y">
              {items.map((j) => (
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
                      {label("reminder_event", j.event_type)} ·{" "}
                      {label("reminder_channel", j.channel)} · 事件 <DateText value={j.event_at} />{" "}
                      · 计划 {formatInstant(j.fire_at)}
                    </p>
                    {j.attempts > 0 && j.status !== "sent" && (
                      <p className="text-xs text-muted-foreground">
                        已尝试 {j.attempts} 次
                        {j.next_attempt_at && ` · 下次 ${formatInstant(j.next_attempt_at)}`}
                      </p>
                    )}
                    {j.last_error && <p className="text-xs text-destructive">{j.last_error}</p>}
                    {j.acknowledged_at && (
                      <p className="text-xs text-muted-foreground">
                        已处理于 {formatInstant(j.acknowledged_at)}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <EnumBadge group="job_status" value={j.status} />
                    {j.status === "failed" && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={retry.isPending}
                        onClick={() => retry.mutate(j.id)}
                      >
                        <RotateCwIcon />
                        重试
                      </Button>
                    )}
                    {j.status === "sent" && j.channel === "in_app" && !j.acknowledged_at && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={ack.isPending}
                        onClick={() => ack.mutate(j.id)}
                      >
                        <CheckIcon />
                        已处理
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            {jobs.hasNextPage && (
              <div className="mt-4 flex justify-center">
                <Button
                  variant="outline"
                  onClick={() => jobs.fetchNextPage()}
                  disabled={jobs.isFetchingNextPage}
                >
                  {jobs.isFetchingNextPage
                    ? "加载中…"
                    : `加载更多（还有 ${total - items.length} 条）`}
                </Button>
              </div>
            )}
          </>
        )}
      </Section>
    </div>
  );
}
