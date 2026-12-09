import { useMutation, useQuery } from "@tanstack/react-query";
import { CircleAlert, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import { formatInstant } from "@/lib/format";
import { errorMessage, invalidateData, keys, queryClient } from "@/lib/queries";
import { notify } from "@/lib/toast";

// 自动汇率状态（SV7）：服务端每天从 open.er-api.com 拉一次以 USD 为基准的汇率，
// 这里显示汇率日期（上游给出的日期，不是拉取时间）、覆盖的币种数和上次失败原因，并能立即更新。
// 手工录入的汇率照常可用，同一天手工的优先。

export function RatesSyncBar() {
  const status = useQuery({ queryKey: keys.ratesStatus, queryFn: api.ratesStatus });
  const refresh = useMutation({
    mutationFn: api.refreshRates,
    onSuccess: async (res) => {
      queryClient.setQueryData(keys.ratesStatus, res.status);
      await invalidateData();
      notify.success(
        res.result.updated > 0
          ? `已更新 ${res.result.updated} 个币种，汇率日期 ${res.result.as_of}`
          : `汇率已是最新（${res.result.as_of}）`,
      );
    },
    onError: async (error) => {
      await queryClient.invalidateQueries({ queryKey: keys.ratesStatus });
      notify.error(errorMessage(error));
    },
  });
  const s = status.data;
  const failed =
    s?.last_error && (!s.last_success_at || (s.last_attempt_at ?? "") > s.last_success_at);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[12px] bg-sunk px-3 py-2 text-[13px] text-ink-2">
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5">
        <span className="font-medium text-ink">自动汇率</span>
        {!s ? (
          <span className="text-ink-3">…</span>
        ) : s.as_of ? (
          <>
            <span className="num">汇率日期 {s.as_of}</span>
            <span className="text-ink-3">
              {s.currency_count} 个币种 · {s.source}
            </span>
          </>
        ) : (
          <span className="text-ink-3">还没有拉取过</span>
        )}
        {s && !s.auto_sync && <span className="text-ink-3">（服务端已关闭自动拉取）</span>}
        {failed && (
          <Tip content={`${s?.last_error}（${formatInstant(s?.last_attempt_at)}）`} side="bottom">
            <button
              type="button"
              className="inline-flex items-center gap-1 rounded-[6px] text-red focus-visible:outline-2 focus-visible:outline-ink"
            >
              <CircleAlert aria-hidden className="size-3.5" />
              上次更新失败
            </button>
          </Tip>
        )}
      </span>
      <Button
        size="sm"
        variant="ghost"
        icon={RefreshCw}
        pending={refresh.isPending}
        onClick={() => refresh.mutate()}
      >
        立即更新
      </Button>
    </div>
  );
}
