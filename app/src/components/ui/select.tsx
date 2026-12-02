import { cn } from "cn";
import { Check, ChevronDown, type LucideIcon } from "lucide-react";
import { Select as SelectPrimitive } from "@animate-ui/react/primitives/base-ui/select";

// 选择器：自建下拉，不用系统原生控件。选项可以带图标；尺寸与输入框一致。

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  icon?: LucideIcon;
}

export interface SelectProps<T extends string> {
  value: T | null;
  onValueChange: (value: T) => void;
  options: SelectOption<T>[];
  placeholder?: string;
  /** 触发按钮前面的图标（选中项自己有图标时用选中项的） */
  icon?: LucideIcon;
  invalid?: boolean;
  disabled?: boolean;
  id?: string;
  "aria-label"?: string;
  "aria-describedby"?: string;
  className?: string;
  /** compact：工具条里的紧凑样式（排序依据等） */
  size?: "field" | "compact";
}

export function Select<T extends string>({
  value,
  onValueChange,
  options,
  placeholder = "请选择",
  icon,
  invalid,
  disabled,
  id,
  className,
  size = "field",
  ...aria
}: SelectProps<T>) {
  const current = options.find((o) => o.value === value) ?? null;
  const Icon = current?.icon ?? icon;
  return (
    <SelectPrimitive.Root
      value={value}
      onValueChange={(v) => {
        if (v !== null) onValueChange(v as T);
      }}
      items={options.map((o) => ({ value: o.value, label: o.label }))}
      disabled={disabled}
    >
      <SelectPrimitive.Trigger
        id={id}
        aria-invalid={invalid || undefined}
        {...aria}
        className={cn(
          "group/select inline-flex w-full items-center gap-2 rounded-[8px] border border-line bg-card text-left text-ink select-none",
          "transition-[border-color,box-shadow] duration-120 ease-ui hover:border-ink-3 data-[popup-open]:border-ink",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:opacity-50",
          size === "field"
            ? "h-12 px-3.5 text-[16px] desk:h-[38px] desk:px-3 desk:text-[14px]"
            : "h-10 px-3 text-[14px] desk:h-8 desk:px-2.5 desk:text-[13px]",
          invalid && "border-red hover:border-red",
          className,
        )}
      >
        {Icon && <Icon aria-hidden className="size-[18px] shrink-0 text-ink-2 desk:size-4" />}
        <SelectPrimitive.Value
          className={cn("min-w-0 flex-1 truncate", !current && "text-ink-3")}
          placeholder={placeholder}
        />
        <SelectPrimitive.Icon
          render={
            <ChevronDown
              aria-hidden
              className="size-4 shrink-0 text-ink-3 transition-transform duration-200 ease-ui group-data-[popup-open]/select:rotate-180"
            />
          }
        />
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Positioner
          sideOffset={6}
          alignItemWithTrigger={false}
          className="z-[60] outline-none"
        >
          <SelectPrimitive.Popup className="max-h-[min(var(--available-height),360px)] min-w-[var(--anchor-width)] origin-[var(--transform-origin)] overflow-y-auto overscroll-contain rounded-[12px] border border-line bg-card p-1.5 text-ink shadow-[var(--shadow-pop)] outline-none">
            <SelectPrimitive.List>
              {options.map((o) => (
                <SelectPrimitive.Item
                  key={o.value}
                  value={o.value}
                  className="flex h-11 cursor-default items-center gap-2 rounded-[8px] px-2.5 text-[15px] outline-none select-none data-[highlighted]:bg-sunk data-[selected]:font-semibold desk:h-9 desk:text-[14px]"
                >
                  {o.icon && (
                    <o.icon aria-hidden className="size-[18px] shrink-0 text-ink-2 desk:size-4" />
                  )}
                  <SelectPrimitive.ItemText className="min-w-0 flex-1 truncate">
                    {o.label}
                  </SelectPrimitive.ItemText>
                  <SelectPrimitive.ItemIndicator className="shrink-0">
                    <Check aria-hidden className="size-4" />
                  </SelectPrimitive.ItemIndicator>
                </SelectPrimitive.Item>
              ))}
            </SelectPrimitive.List>
          </SelectPrimitive.Popup>
        </SelectPrimitive.Positioner>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}
