import type { ReactNode } from "react";
import { cn } from "cn";
import { ChevronRight, type LucideIcon } from "lucide-react";

// 设置行：图标块 + 标题 + 第二行只写状态（上次备份、连接状态……）+ 右侧箭头或状态胶囊。

export interface ListRowProps {
  icon: LucideIcon;
  title: string;
  /** 第二行：只写状态 */
  status?: ReactNode;
  /** 右侧内容；不给时可点的行显示箭头 */
  trailing?: ReactNode;
  onClick?: () => void;
  className?: string;
}

export function ListRow({ icon: Icon, title, status, trailing, onClick, className }: ListRowProps) {
  const body = (
    <>
      <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-sunk text-ink-2">
        <Icon aria-hidden className="size-[18px]" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[15px] font-medium desk:text-[14px]">{title}</span>
        {status && <span className="truncate text-[12.5px] text-ink-2">{status}</span>}
      </span>
      {trailing ?? (onClick && <ChevronRight aria-hidden className="size-4 shrink-0 text-ink-3" />)}
    </>
  );
  const cls = cn(
    "flex min-h-[60px] w-full items-center gap-3 rounded-[12px] px-3 py-2 text-left desk:min-h-[52px]",
    className,
  );
  if (!onClick) return <div className={cls}>{body}</div>;
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        cls,
        "transition-colors duration-120 ease-ui hover:bg-sunk focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink",
      )}
    >
      {body}
    </button>
  );
}
