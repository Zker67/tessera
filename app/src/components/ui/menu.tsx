import type { ReactElement } from "react";
import { cn } from "cn";
import type { LucideIcon } from "lucide-react";
import { Menu as MenuPrimitive } from "@animate-ui/react/primitives/base-ui/menu";

// 「更多」菜单：每项图标 + 文字；危险操作（删除）红字放在最后，前面用分隔线隔开。

export type MenuEntry =
  | {
      label: string;
      icon?: LucideIcon;
      onSelect: () => void;
      tone?: "danger";
      disabled?: boolean;
      /** 快捷键提示，例如 "E" */
      shortcut?: string;
    }
  | "separator";

export interface MenuProps {
  /** 触发元素，通常是 IconButton（必须能接收 ref 和事件属性） */
  trigger: ReactElement;
  items: MenuEntry[];
  side?: "top" | "bottom" | "left" | "right";
  align?: "start" | "center" | "end";
}

export function Menu({ trigger, items, side = "bottom", align = "end" }: MenuProps) {
  return (
    <MenuPrimitive.Root>
      <MenuPrimitive.Trigger render={trigger} />
      <MenuPrimitive.Portal>
        <MenuPrimitive.Positioner
          side={side}
          align={align}
          sideOffset={6}
          className="z-[60] outline-none"
        >
          <MenuPrimitive.Popup className="min-w-44 origin-[var(--transform-origin)] rounded-[12px] border border-line bg-card p-1.5 text-ink shadow-[var(--shadow-pop)] outline-none">
            {items.map((item, i) =>
              item === "separator" ? (
                <MenuPrimitive.Separator
                  key={`separator-${i}`}
                  className="mx-1.5 my-1 h-px bg-line"
                />
              ) : (
                <MenuPrimitive.Item
                  key={item.label}
                  disabled={item.disabled}
                  onClick={item.onSelect}
                  className={cn(
                    "flex h-11 cursor-default items-center gap-2.5 rounded-[8px] px-2.5 text-[15px] outline-none select-none",
                    "data-[highlighted]:bg-sunk data-[disabled]:opacity-40 desk:h-9 desk:text-[14px]",
                    item.tone === "danger" && "text-red",
                  )}
                >
                  {item.icon && (
                    <item.icon aria-hidden className="size-[18px] shrink-0 desk:size-4" />
                  )}
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {item.shortcut && (
                    <span className="num text-[13px] text-ink-3">{item.shortcut}</span>
                  )}
                </MenuPrimitive.Item>
              ),
            )}
          </MenuPrimitive.Popup>
        </MenuPrimitive.Positioner>
      </MenuPrimitive.Portal>
    </MenuPrimitive.Root>
  );
}
