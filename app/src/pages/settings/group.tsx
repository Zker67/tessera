import type { ReactNode } from "react";
import { RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/queries";

// 设置页的分组外框、加载骨架和加载失败，各分组（sections.tsx、channels.tsx）共用。

/** 一组设置行：卡片底，组标题在上方。 */
export function Group({
  title,
  actions,
  children,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="grid gap-1.5">
      <div className="flex min-h-8 items-center gap-2 px-1">
        <h2 className="text-[13px] font-medium text-ink-3">{title}</h2>
        <span className="flex-1" />
        {actions}
      </div>
      <div className="grid rounded-[16px] bg-card p-1">{children}</div>
    </section>
  );
}

export function RowsSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div aria-busy className="grid">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex min-h-[60px] items-center gap-3 px-3 desk:min-h-[52px]">
          <Skeleton className="size-9 rounded-[10px]" />
          <div className="grid flex-1 gap-1.5">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-3 w-24" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** 列表没加载到：说明原因并给重试，不显示成「还没有……」。 */
export function LoadFailed({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-8 text-center text-[14px] text-ink-2">
      {errorMessage(error)}
      <Button icon={RotateCw} onClick={onRetry}>
        重试
      </Button>
    </div>
  );
}
