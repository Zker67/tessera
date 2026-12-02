import type { ReactNode, RefObject } from "react";
import { cn } from "cn";
import { Drawer } from "@animate-ui/react/primitives/base-ui/drawer";
import { X, type LucideIcon } from "lucide-react";
import { motionTokens } from "@/lib/motion";

// 手机的底部面板：顶部圆角 24、拖动条、标题；内容区单独滚动，底部按钮固定。
// 从下方滑入（slow 320ms，带一点回弹），向下拖、点遮罩或按返回关闭。
// 和对话框一样不锁 html / body 的滚动，靠遮罩和 overscroll-behavior 拦住滚动。

export interface SheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  icon?: LucideIcon;
  /** 底部固定的操作区 */
  footer?: ReactNode;
  /** auto：高度随内容；full：接近满屏（表单） */
  height?: "auto" | "full";
  children?: ReactNode;
  initialFocus?: RefObject<HTMLElement | null>;
  /** 关闭动画结束后调用 */
  onClosed?: () => void;
}

export function Sheet({
  open,
  onOpenChange,
  title,
  icon: Icon,
  footer,
  height = "auto",
  children,
  initialFocus,
  onClosed,
}: SheetProps) {
  return (
    <Drawer.Root
      open={open}
      onOpenChange={(next) => onOpenChange(next)}
      onOpenChangeComplete={(next) => {
        if (!next) onClosed?.();
      }}
      modal="trap-focus"
      swipeDirection="down"
    >
      <Drawer.Portal>
        <Drawer.Backdrop
          transition={motionTokens.base}
          className="overlay-backdrop fixed inset-0 z-50 min-h-dvh bg-scrim"
        />
        <Drawer.Viewport className="fixed inset-0 z-50 flex items-end justify-center">
          <Drawer.Popup
            transition={motionTokens.sheet}
            exitTransition={motionTokens.base}
            initialFocus={initialFocus}
            className={cn(
              "flex w-full max-w-[640px] flex-col overflow-hidden overscroll-contain rounded-t-[24px] bg-bg text-ink",
              "shadow-[var(--shadow-modal)] outline-none data-[swiping]:select-none",
              height === "full" ? "h-[calc(100dvh-24px)]" : "max-h-[calc(100dvh-24px)]",
            )}
          >
            <div className="shrink-0 touch-none px-5 pt-2 select-none">
              <span aria-hidden className="mx-auto block h-1 w-10 rounded-full bg-line" />
              <div className="flex items-center gap-2 pt-2 pb-1">
                {Icon && <Icon aria-hidden className="size-5 text-ink-2" />}
                <Drawer.Title className="min-w-0 flex-1 truncate text-[18px] font-semibold">
                  {title}
                </Drawer.Title>
                <Drawer.Close
                  aria-label="关闭"
                  className="-mr-2 grid size-11 place-items-center rounded-[12px] text-ink-2 transition-colors duration-120 ease-ui hover:bg-sunk hover:text-ink focus-visible:outline-2 focus-visible:outline-ink"
                >
                  <X aria-hidden className="size-5" />
                </Drawer.Close>
              </div>
            </div>
            <Drawer.Content className="overlay-scroll min-h-0 flex-1 touch-auto px-5 pt-1 pb-5">
              {children}
            </Drawer.Content>
            {footer ? (
              <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-line px-5 pt-3 pb-[calc(12px+env(safe-area-inset-bottom,0px))]">
                {footer}
              </div>
            ) : (
              <div aria-hidden className="h-[env(safe-area-inset-bottom,0px)] shrink-0" />
            )}
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
