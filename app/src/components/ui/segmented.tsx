import { useId, useRef, type KeyboardEvent } from "react";
import { cn } from "cn";
import { motion } from "motion/react";
import type { LucideIcon } from "lucide-react";
import { motionTokens } from "@/lib/motion";

// 分段控件：凹陷底 + 滑动的选中块（主题「跟随系统 / 浅色 / 深色」、周期「月 / 年」等）。

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: LucideIcon;
}

export interface SegmentedProps<T extends string> {
  value: T;
  onValueChange: (value: T) => void;
  options: SegmentedOption<T>[];
  "aria-label": string;
  className?: string;
}

export function Segmented<T extends string>({
  value,
  onValueChange,
  options,
  className,
  ...aria
}: SegmentedProps<T>) {
  const group = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  // 方向键在选项间移动并选中（单选组的标准键盘操作）
  function onKeyDown(e: KeyboardEvent, index: number) {
    const step =
      e.key === "ArrowRight" || e.key === "ArrowDown"
        ? 1
        : e.key === "ArrowLeft" || e.key === "ArrowUp"
          ? -1
          : 0;
    if (!step) return;
    e.preventDefault();
    const next = (index + step + options.length) % options.length;
    const option = options[next];
    if (!option) return;
    onValueChange(option.value);
    refs.current[next]?.focus();
  }

  return (
    <div
      role="radiogroup"
      {...aria}
      className={cn("flex gap-0.5 rounded-[12px] bg-sunk p-[3px]", className)}
    >
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            onClick={() => onValueChange(o.value)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={cn(
              "relative flex h-[38px] min-w-0 flex-1 items-center justify-center gap-1.5 rounded-[9px] px-3 text-[14px] whitespace-nowrap",
              "transition-colors duration-120 ease-ui focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink desk:h-8 desk:text-[13px]",
              on ? "font-semibold text-ink" : "text-ink-2 hover:text-ink",
            )}
          >
            {on && (
              <motion.span
                layoutId={`${group}-thumb`}
                transition={motionTokens.base}
                className="absolute inset-0 rounded-[9px] bg-card shadow-[var(--shadow-soft)]"
              />
            )}
            <span className="relative flex items-center gap-1.5">
              {o.icon && <o.icon aria-hidden className="size-4" />}
              {o.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
