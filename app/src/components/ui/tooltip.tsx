import type { ReactElement, ReactNode } from "react";
import { Tooltip as TooltipPrimitive } from "@animate-ui/react/primitives/base-ui/tooltip";
import { Kbd } from "./kbd";

// 悬停说明：图标按钮的名字、快捷键和简短解释都放在这里，界面上不写说明文字。
// 只在有悬停的设备上出现；手机上靠图标 + 文字本身表达。

export function TooltipProvider({ children }: { children: ReactNode }) {
  return (
    <TooltipPrimitive.Provider delay={400} closeDelay={0}>
      {children}
    </TooltipPrimitive.Provider>
  );
}

export interface TipProps {
  content: ReactNode;
  /** 快捷键，例如 "Ctrl+K"，显示成键帽 */
  shortcut?: string;
  side?: "top" | "bottom" | "left" | "right";
  /** 触发元素：必须能接收 ref 和事件属性（按钮等） */
  children: ReactElement;
}

export function Tip({ content, shortcut, side = "bottom", children }: TipProps) {
  return (
    <TooltipPrimitive.Root>
      <TooltipPrimitive.Trigger render={children} />
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Positioner side={side} sideOffset={6} className="z-[70]">
          <TooltipPrimitive.Popup className="flex max-w-72 items-center gap-2 rounded-[8px] bg-ink px-2.5 py-1.5 text-[12px] leading-snug font-medium text-on-ink shadow-[var(--shadow-pop)]">
            {content}
            {shortcut && (
              <span className="flex gap-0.5">
                {shortcut.split("+").map((k) => (
                  <Kbd key={k} tone="inverse">
                    {k}
                  </Kbd>
                ))}
              </span>
            )}
          </TooltipPrimitive.Popup>
        </TooltipPrimitive.Positioner>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}
