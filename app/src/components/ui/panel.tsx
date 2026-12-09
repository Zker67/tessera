import type { ReactNode } from "react";
import { cn } from "cn";
import type { LucideIcon } from "lucide-react";

// 面板：卡片底、圆角 16、内边距 16，无描边和阴影；标题行是图标 + 标题 + 数量，操作按钮紧跟在右侧。

export interface PanelProps {
  title?: string;
  icon?: LucideIcon;
  /** 标题后的数量 */
  count?: number;
  /** 标题旁的小标签（例如范围「2026 年 12 月」） */
  tag?: ReactNode;
  /** 标题行右侧的操作 */
  actions?: ReactNode;
  className?: string;
  children?: ReactNode;
  /** 标题的标签名，默认 h2 */
  as?: "h2" | "h3";
}

export function Panel({
  title,
  icon: Icon,
  count,
  tag,
  actions,
  className,
  children,
  as: Heading = "h2",
}: PanelProps) {
  return (
    <section className={cn("min-w-0 rounded-[16px] bg-card p-4", className)}>
      {(title || actions) && (
        <div className="mb-2.5 flex min-h-8 items-center gap-2">
          {Icon && <Icon aria-hidden className="size-[18px] shrink-0 text-ink-2" />}
          {title && (
            <Heading className="truncate text-[15px] font-[650] desk:text-[14.5px]">
              {title}
            </Heading>
          )}
          {count !== undefined && <span className="num text-[16px] text-ink-3">{count}</span>}
          {tag}
          <span className="flex-1" />
          {actions && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export interface PropItem {
  key: string;
  label: string;
  icon?: LucideIcon;
  value: ReactNode;
  /** 名称后面的说明标记（tooltip 图标） */
  hint?: ReactNode;
  /** 长文本（备注、依据）：名称占一行，值在下面整行左对齐，不挤在右列 */
  block?: boolean;
}

/** 属性表：左列名称、右列值，行间细线（详情的概况、设置的服务器信息等）。 */
export function PropList({ items, className }: { items: PropItem[]; className?: string }) {
  return (
    <dl className={cn("grid grid-cols-[auto_minmax(0,1fr)]", className)}>
      {items.map((item, i) => {
        const line = i < items.length - 1 ? "border-b border-line" : "";
        if (item.block) {
          return (
            <div key={item.key} className="contents">
              <dt className="col-span-2 flex items-center gap-1.5 pt-2.5 pb-1 text-[14px] text-ink-2 desk:text-[13.5px]">
                {item.icon && <item.icon aria-hidden className="size-4 shrink-0" />}
                <span className="whitespace-nowrap">{item.label}</span>
                {item.hint}
              </dt>
              <dd
                className={cn(
                  "col-span-2 min-w-0 pb-2.5 text-left text-[14.5px] leading-relaxed [overflow-wrap:anywhere] desk:text-[14px]",
                  line,
                )}
              >
                {item.value}
              </dd>
            </div>
          );
        }
        return (
          <div key={item.key} className="contents">
            <dt
              className={cn(
                "flex items-center gap-1.5 py-2.5 pr-4 text-[14px] text-ink-2 desk:text-[13.5px]",
                line,
              )}
            >
              {item.icon && <item.icon aria-hidden className="size-4 shrink-0" />}
              <span className="whitespace-nowrap">{item.label}</span>
              {item.hint}
            </dt>
            <dd
              className={cn(
                "flex min-w-0 flex-wrap items-center justify-end gap-1.5 py-2.5 text-right text-[14.5px] [overflow-wrap:anywhere] desk:text-[14px]",
                line,
              )}
            >
              {item.value}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

/** 未知、未填写这类值的淡色写法。 */
export function Faint({ children }: { children: ReactNode }) {
  return <span className="text-ink-3">{children}</span>;
}
