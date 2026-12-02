import { cn } from "cn";
import type { LucideIcon } from "lucide-react";
import { Button, type ButtonVariant } from "./button";

// 空状态：一行说明 + 一个动作按钮，例如「还没有订阅」+「新建订阅」；筛选为空时是「清除筛选」。

export interface EmptyAction {
  label: string;
  icon?: LucideIcon;
  onClick: () => void;
  variant?: ButtonVariant;
}

export function EmptyState({
  icon: Icon,
  text,
  action,
  className,
}: {
  icon?: LucideIcon;
  text: string;
  action?: EmptyAction;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-3 px-4 py-10 text-center text-ink-2",
        className,
      )}
    >
      {Icon && (
        <span className="grid size-12 place-items-center rounded-[14px] bg-sunk text-ink-3">
          <Icon aria-hidden className="size-6" />
        </span>
      )}
      <p className="text-[15px] desk:text-[14px]">{text}</p>
      {action && (
        <Button variant={action.variant ?? "primary"} icon={action.icon} onClick={action.onClick}>
          {action.label}
        </Button>
      )}
    </div>
  );
}
