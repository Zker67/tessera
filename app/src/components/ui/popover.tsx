import type { ReactElement, ReactNode, RefObject } from "react";
import { cn } from "cn";
import { Popover as PopoverPrimitive } from "@base-ui/react/popover";

// 贴着控件展开的浮层（日期、币种、可搜索选择器共用）：从控件下沿展开，带缩放淡入；
// 点浮层外面或按 Esc 关闭；放不下时自动翻到上方。样式和下拉菜单一致。

export interface PickerPopoverProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 触发元素（按钮），必须能接收 ref 和事件属性 */
  trigger: ReactElement;
  children: ReactNode;
  align?: "start" | "center" | "end";
  /** 打开后先聚焦的元素（例如搜索框） */
  initialFocus?: RefObject<HTMLElement | null>;
  className?: string;
  /** 浮层宽度至少等于触发元素 */
  matchWidth?: boolean;
}

export function PickerPopover({
  open,
  onOpenChange,
  trigger,
  children,
  align = "start",
  initialFocus,
  className,
  matchWidth = false,
}: PickerPopoverProps) {
  return (
    <PopoverPrimitive.Root open={open} onOpenChange={(next) => onOpenChange(next)}>
      <PopoverPrimitive.Trigger render={trigger} />
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Positioner
          side="bottom"
          align={align}
          sideOffset={6}
          collisionPadding={8}
          className="z-[60] outline-none"
        >
          <PopoverPrimitive.Popup
            initialFocus={initialFocus}
            className={cn(
              "max-h-[min(var(--available-height),420px)] origin-[var(--transform-origin)] overflow-y-auto overscroll-contain",
              "rounded-[12px] border border-line bg-card p-1.5 text-ink shadow-[var(--shadow-pop)] outline-none",
              "transition-[opacity,scale] duration-120 ease-ui data-[starting-style]:scale-96 data-[starting-style]:opacity-0",
              "data-[ending-style]:scale-96 data-[ending-style]:opacity-0",
              matchWidth && "min-w-[var(--anchor-width)]",
              className,
            )}
          >
            {children}
          </PopoverPrimitive.Popup>
        </PopoverPrimitive.Positioner>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}

/** 选择器触发按钮的外框：与输入框同尺寸（手机 48、桌面 38）。 */
export const pickerTriggerClass = cn(
  "group/picker inline-flex h-12 w-full min-w-0 items-center gap-2 rounded-[8px] border border-line bg-card px-3.5 text-left text-[16px] text-ink select-none",
  "transition-[border-color,box-shadow] duration-120 ease-ui hover:border-ink-3 data-[popup-open]:border-ink",
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:opacity-50",
  "aria-[invalid=true]:border-red desk:h-[38px] desk:px-3 desk:text-[14px]",
);

/** 浮层里的选项行。 */
export const optionClass = cn(
  "flex min-h-11 w-full cursor-default items-center gap-2 rounded-[8px] px-2.5 text-left text-[15px] outline-none select-none",
  "hover:bg-sunk data-[active=true]:bg-sunk aria-selected:font-semibold desk:min-h-9 desk:text-[14px]",
);
