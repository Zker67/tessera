import { useId, useRef, type KeyboardEvent } from "react";
import { cn } from "cn";
import { motion } from "motion/react";
import type { LucideIcon } from "lucide-react";
import { motionTokens } from "@/lib/motion";

// 页签：图标 + 文字（+ 数量），选中项下方一条墨蓝线滑过去。用于订阅详情的分段（桌面）、资料页、设置页。
// 方向键切换；切换只换内容，不新增历史记录（调用方用 replace 写进地址）。

export interface TabOption<T extends string> {
  value: T;
  label: string;
  icon?: LucideIcon;
  count?: number;
}

export interface TabsProps<T extends string> {
  value: T;
  onValueChange: (value: T) => void;
  options: TabOption<T>[];
  "aria-label": string;
  /** 面板 id 前缀：面板用 `${idPrefix}-${value}`，页签用 `${idPrefix}-tab-${value}` */
  idPrefix?: string;
  className?: string;
}

export function Tabs<T extends string>({
  value,
  onValueChange,
  options,
  idPrefix,
  className,
  ...aria
}: TabsProps<T>) {
  const group = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  function onKeyDown(e: KeyboardEvent, index: number) {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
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
      role="tablist"
      {...aria}
      className={cn(
        "flex gap-1 overflow-x-auto border-b border-line [scrollbar-width:none]",
        className,
      )}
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
            role="tab"
            id={idPrefix ? `${idPrefix}-tab-${o.value}` : undefined}
            aria-controls={idPrefix ? `${idPrefix}-${o.value}` : undefined}
            aria-selected={on}
            tabIndex={on ? 0 : -1}
            onClick={() => onValueChange(o.value)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={cn(
              "relative flex h-11 shrink-0 items-center gap-1.5 rounded-t-[8px] px-3 text-[14px] whitespace-nowrap",
              "transition-colors duration-120 ease-ui focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink",
              "desk:h-10 desk:text-[13.5px]",
              on ? "font-semibold text-ink" : "text-ink-2 hover:text-ink",
            )}
          >
            {o.icon && <o.icon aria-hidden className="size-4" />}
            {o.label}
            {o.count !== undefined && o.count > 0 && (
              <span className="num text-[15px] leading-none opacity-60">{o.count}</span>
            )}
            {on && (
              <motion.span
                layoutId={`${group}-bar`}
                transition={motionTokens.base}
                className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-ink"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}
