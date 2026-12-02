import type { ComponentProps } from "react";
import { cn } from "cn";
import { LoaderCircle, type LucideIcon } from "lucide-react";

// 按钮：图标 + 文字横排。手机主要控件高 ≥ 44，桌面 32–36（.ui/tokens.md）。

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

const base =
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-[8px] font-[550] whitespace-nowrap select-none " +
  "transition-[background-color,border-color,color,filter,scale] duration-120 ease-ui active:scale-[0.98] " +
  "disabled:pointer-events-none disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink";

const sizes: Record<ButtonSize, string> = {
  sm: "h-9 px-3 text-[14px] desk:h-8 desk:px-2.5 desk:text-[13px]",
  md: "h-11 px-4 text-[15px] desk:h-9 desk:px-3.5 desk:text-[14px]",
  lg: "h-[50px] px-5 text-[16px] desk:h-[42px] desk:px-4 desk:text-[14px]",
};

const variants: Record<ButtonVariant, string> = {
  primary: "bg-ink text-on-ink hover:brightness-[1.12]",
  secondary: "border border-line bg-card text-ink hover:border-ink-3",
  ghost: "text-ink-2 hover:bg-sunk hover:text-ink",
  danger: "bg-red text-white hover:brightness-[1.08]",
};

export interface ButtonProps extends ComponentProps<"button"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: LucideIcon;
  /** 进行中：图标换成转动的圆圈，按钮不能再点 */
  pending?: boolean;
  /** 占满一行 */
  block?: boolean;
}

export function buttonClass(
  variant: ButtonVariant = "secondary",
  size: ButtonSize = "md",
  block = false,
) {
  return cn(base, sizes[size], variants[variant], block && "w-full");
}

export function Button({
  variant = "secondary",
  size = "md",
  icon: Icon,
  pending = false,
  block = false,
  disabled,
  className,
  children,
  type = "button",
  ...props
}: ButtonProps) {
  const Shown = pending ? LoaderCircle : Icon;
  return (
    <button
      type={type}
      disabled={disabled || pending}
      aria-busy={pending || undefined}
      className={cn(buttonClass(variant, size, block), className)}
      {...props}
    >
      {Shown && (
        <Shown aria-hidden className={cn("size-[18px] desk:size-4", pending && "animate-spin")} />
      )}
      {children}
    </button>
  );
}
