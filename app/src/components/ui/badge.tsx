import type { ReactNode } from "react";
import { cn } from "cn";
import type { LucideIcon } from "lucide-react";

// 徽标：可用性、使用状态、续费状态等，全圆角胶囊，前面带图标。

export type BadgeTone = "neutral" | "ok" | "warn" | "bad";

const tones: Record<BadgeTone, string> = {
  neutral: "bg-sunk text-ink-2",
  ok: "bg-green/15 text-green",
  warn: "bg-yellow/35 text-ink",
  bad: "bg-red/14 text-red",
};

export function Badge({
  icon: Icon,
  tone = "neutral",
  className,
  children,
}: {
  icon?: LucideIcon;
  tone?: BadgeTone;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2.5 text-[12.5px] font-semibold whitespace-nowrap",
        tones[tone],
        className,
      )}
    >
      {Icon && <Icon aria-hidden className="size-3.5" />}
      {children}
    </span>
  );
}
