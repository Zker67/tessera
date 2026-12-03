import type { ReactNode } from "react";
import { cn } from "cn";
import type { LucideIcon } from "lucide-react";

// 表格（桌面资料页等）：表头吸顶、空表也保留表头；每列只占内容需要的宽度，名称列（grow）占剩余宽度。
// 行可以点开（编辑）；行尾操作固定在最右。滚动由外层的栏负责。

export interface Column<T> {
  key: string;
  header: string;
  icon?: LucideIcon;
  /** 名称列：占剩余宽度，超出省略 */
  grow?: boolean;
  align?: "start" | "end";
  render: (row: T) => ReactNode;
  className?: string;
}

export interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  /** 行尾操作列 */
  actions?: (row: T) => ReactNode;
  /** 没有数据时表格正中的内容（空状态或「清除筛选」） */
  empty?: ReactNode;
  rowClassName?: (row: T) => string | undefined;
  "aria-label": string;
}

const headCell =
  "sticky top-0 z-[2] border-b border-line bg-sunk px-3.5 py-2.5 text-[13px] font-semibold whitespace-nowrap text-ink-2";

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  onRowClick,
  actions,
  empty,
  rowClassName,
  ...aria
}: DataTableProps<T>) {
  return (
    <table {...aria} className="w-full border-separate border-spacing-0 text-[14px]">
      <thead>
        <tr>
          {columns.map((c) => (
            <th
              key={c.key}
              scope="col"
              className={cn(headCell, c.align === "end" ? "text-right" : "text-left")}
            >
              <span
                className={cn(
                  "inline-flex items-center gap-1.5",
                  c.align === "end" && "flex-row-reverse",
                )}
              >
                {c.icon && <c.icon aria-hidden className="size-4" />}
                {c.header}
              </span>
            </th>
          ))}
          {actions && (
            <th scope="col" className={cn(headCell, "w-0")}>
              <span className="sr-only">操作</span>
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr
            key={rowKey(row)}
            onClick={onRowClick ? () => onRowClick(row) : undefined}
            className={cn(
              "[&>td]:border-b [&>td]:border-line [&>td]:bg-card [&>td]:transition-colors [&>td]:duration-120",
              onRowClick && "cursor-pointer hover:[&>td]:bg-sel",
              rowClassName?.(row),
            )}
          >
            {columns.map((c) => (
              <td
                key={c.key}
                className={cn(
                  "px-3.5 py-2.5 whitespace-nowrap",
                  c.align === "end" && "text-right",
                  c.grow && "w-full max-w-0 truncate",
                  c.className,
                )}
              >
                {c.render(row)}
              </td>
            ))}
            {actions && (
              <td
                className="px-2 py-1 text-right whitespace-nowrap"
                onClick={(e) => e.stopPropagation()}
              >
                {actions(row)}
              </td>
            )}
          </tr>
        ))}
        {rows.length === 0 && empty && (
          <tr>
            <td colSpan={columns.length + (actions ? 1 : 0)} className="bg-card">
              {empty}
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}
