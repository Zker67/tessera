import { useRef, type ComponentProps, type ReactNode } from "react";
import { cn } from "cn";
import { AnimatePresence, motion } from "motion/react";
import { Search, X, type LucideIcon } from "lucide-react";
import { motionTokens } from "@/lib/motion";

// 输入框：手机高 48、字号 16（避免系统放大页面），桌面高 38、字号 14；圆角 8。

const frame =
  "group/input flex h-12 w-full items-center gap-2 rounded-[8px] border border-line bg-card px-3.5 text-ink " +
  "transition-[border-color,box-shadow] duration-120 ease-ui hover:border-ink-3 " +
  "focus-within:border-ink focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--ink)_12%,transparent)] " +
  "desk:h-[38px] desk:px-3";

export interface InputProps extends Omit<ComponentProps<"input">, "size"> {
  icon?: LucideIcon;
  invalid?: boolean;
  /** 输入框末尾的内容：清空按钮、单位、键帽等 */
  end?: ReactNode;
  frameClassName?: string;
}

export function Input({
  icon: Icon,
  invalid,
  end,
  frameClassName,
  className,
  disabled,
  ...props
}: InputProps) {
  return (
    <div
      className={cn(
        frame,
        invalid && "border-red hover:border-red focus-within:border-red",
        disabled && "opacity-50",
        frameClassName,
      )}
    >
      {Icon && (
        <Icon
          aria-hidden
          className="size-[18px] shrink-0 text-ink-3 transition-colors duration-120 group-focus-within/input:text-ink desk:size-4"
        />
      )}
      <input
        disabled={disabled}
        aria-invalid={invalid || undefined}
        className={cn(
          "h-full min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-ink-3 desk:text-[14px]",
          className,
        )}
        {...props}
      />
      {end}
    </div>
  );
}

export interface SearchInputProps extends Omit<InputProps, "value" | "onChange" | "icon"> {
  value: string;
  onValueChange: (value: string) => void;
  /** 输入框为空时末尾显示的内容（例如快捷键提示） */
  idleEnd?: ReactNode;
}

/** 搜索框：带放大镜和清空按钮；Esc 先清空，再次按下离开输入框。 */
export function SearchInput({
  value,
  onValueChange,
  idleEnd,
  placeholder = "搜索",
  onKeyDown,
  ...props
}: SearchInputProps) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <Input
      ref={ref}
      type="search"
      icon={Search}
      value={value}
      placeholder={placeholder}
      spellCheck={false}
      autoComplete="off"
      enterKeyHint="search"
      onChange={(e) => onValueChange(e.target.value)}
      onKeyDown={(e) => {
        onKeyDown?.(e);
        if (e.defaultPrevented || e.key !== "Escape" || e.nativeEvent.isComposing) return;
        if (value) {
          e.preventDefault();
          onValueChange("");
        } else {
          ref.current?.blur();
        }
      }}
      className="[&::-webkit-search-cancel-button]:hidden"
      end={
        <AnimatePresence initial={false} mode="popLayout">
          {value ? (
            <motion.button
              key="clear"
              type="button"
              aria-label="清空搜索"
              initial={{ opacity: 0, scale: 0.6 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.6 }}
              transition={motionTokens.fast}
              className="-mr-1 grid size-7 shrink-0 place-items-center rounded-full text-ink-3 hover:bg-sunk hover:text-ink desk:size-6"
              onClick={() => {
                onValueChange("");
                ref.current?.focus();
              }}
            >
              <X className="size-4 desk:size-3.5" />
            </motion.button>
          ) : idleEnd ? (
            <motion.span
              key="idle"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={motionTokens.fast}
              className="flex shrink-0 items-center gap-0.5 group-focus-within/input:opacity-0"
            >
              {idleEnd}
            </motion.span>
          ) : null}
        </AnimatePresence>
      }
      {...props}
    />
  );
}
