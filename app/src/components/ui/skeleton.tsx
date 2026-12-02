import { cn } from "cn";

// 骨架屏：首次加载时按真实布局占好位置（和最终内容同尺寸），不用转圈；刷新时保留旧内容。

export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden className={cn("skeleton block rounded-[6px]", className)} />;
}

/** 读屏用的加载说明，配合一组骨架使用。 */
export function LoadingLabel({ children = "正在加载" }: { children?: string }) {
  return (
    <span role="status" className="sr-only">
      {children}
    </span>
  );
}
