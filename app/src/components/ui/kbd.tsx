import type { ReactNode } from "react";
import { cn } from "cn";

// 键帽：快捷键提示（搜索框里的 Ctrl K、tooltip 里的快捷键）。

export function Kbd({
  children,
  tone = "default",
}: {
  children: ReactNode;
  tone?: "default" | "inverse";
}) {
  return (
    <kbd
      className={cn(
        "num inline-flex h-5 min-w-5 items-center justify-center rounded-[5px] border px-1.5 text-[13px] leading-none",
        tone === "default"
          ? "border-line bg-sunk text-ink-2"
          : "border-on-ink/25 bg-on-ink/10 text-on-ink",
      )}
    >
      {children}
    </kbd>
  );
}
