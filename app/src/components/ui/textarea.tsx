import type { ComponentProps } from "react";
import { cn } from "cn";

// 多行文本：尺寸固定，内容超出时在框内滚动，不把弹窗撑高（zker67-ui-way「文本框撑开页面」）。

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return (
    <textarea
      rows={3}
      {...props}
      className={cn(
        "block h-[96px] w-full resize-none overflow-y-auto rounded-[8px] border border-line bg-card px-3.5 py-2.5 text-[16px] leading-relaxed text-ink outline-none",
        "transition-[border-color,box-shadow] duration-120 ease-ui placeholder:text-ink-3 hover:border-ink-3",
        "focus:border-ink focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--ink)_12%,transparent)]",
        "aria-[invalid=true]:border-red disabled:opacity-50 desk:h-[84px] desk:px-3 desk:text-[14px]",
        className,
      )}
    />
  );
}
