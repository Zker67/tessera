import { cn } from "cn";
import { Ticket } from "lucide-react";

// 应用标志：墨蓝票根图标。顶栏左端（桌面在导航栏正上方）和首次使用页用。

export function Logo({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "grid size-8 shrink-0 place-items-center rounded-[9px] bg-ink text-on-ink",
        className,
      )}
    >
      <Ticket aria-hidden className="size-[18px]" />
    </span>
  );
}
