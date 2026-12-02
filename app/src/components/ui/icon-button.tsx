import type { ComponentProps } from "react";
import { cn } from "cn";
import type { LucideIcon } from "lucide-react";
import { Tip } from "./tooltip";

// 只有图标的按钮：名字放在 tooltip 和 aria-label 里。手机 44 × 44，桌面 34 × 34。

export interface IconButtonProps extends Omit<ComponentProps<"button">, "children"> {
  icon: LucideIcon;
  /** 按钮的名字：读屏和 tooltip 都用它 */
  label: string;
  shortcut?: string;
  /** 处于打开或选中状态 */
  active?: boolean;
  tipSide?: "top" | "bottom" | "left" | "right";
}

export function IconButton({
  icon: Icon,
  label,
  shortcut,
  active = false,
  tipSide,
  className,
  type = "button",
  ...props
}: IconButtonProps) {
  return (
    <Tip content={label} shortcut={shortcut} side={tipSide}>
      <button
        type={type}
        aria-label={label}
        aria-pressed={active || undefined}
        className={cn(
          "inline-grid size-11 shrink-0 place-items-center rounded-[12px] text-ink-2 transition-[background-color,color,scale] duration-120 ease-ui",
          "hover:bg-sunk hover:text-ink active:scale-[0.94] disabled:pointer-events-none disabled:opacity-40",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink desk:size-[34px] desk:rounded-[8px]",
          active && "bg-sunk text-ink",
          className,
        )}
        {...props}
      >
        <Icon aria-hidden className="size-5 desk:size-[18px]" />
      </button>
    </Tip>
  );
}
