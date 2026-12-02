import { cn } from "cn";
import type { LucideIcon } from "lucide-react";

// 筛选胶囊：一排全圆角胶囊，单选，带图标和数量；手机上横向滑动，不出滚动条。

export interface ChipOption<T extends string> {
  value: T;
  label: string;
  icon?: LucideIcon;
  /** 数量；未知时不显示 */
  count?: number;
}

export interface ChipsProps<T extends string> {
  value: T;
  onValueChange: (value: T) => void;
  options: ChipOption<T>[];
  "aria-label": string;
  className?: string;
}

export function Chips<T extends string>({
  value,
  onValueChange,
  options,
  className,
  ...aria
}: ChipsProps<T>) {
  return (
    <div
      role="radiogroup"
      {...aria}
      className={cn(
        "-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none] desk:mx-0 desk:flex-wrap desk:overflow-visible desk:px-0",
        className,
      )}
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onValueChange(o.value)}
            className={cn(
              "inline-flex h-[38px] shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[14px] whitespace-nowrap",
              "transition-[background-color,border-color,color] duration-120 ease-ui focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink",
              "desk:h-8 desk:px-3 desk:text-[13px]",
              on
                ? "border-ink bg-ink text-on-ink"
                : "border-line bg-card text-ink-2 hover:text-ink",
            )}
          >
            {o.icon && <o.icon aria-hidden className="size-4" />}
            {o.label}
            {o.count !== undefined && (
              <span className="num text-[15px] leading-none opacity-70">{o.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
