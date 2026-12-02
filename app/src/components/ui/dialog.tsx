import { useRef, useState, type ReactNode, type RefObject } from "react";
import { cn } from "cn";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { X, type LucideIcon } from "lucide-react";
import { Button } from "./button";

// 桌面的居中对话框：缩放 0.96 → 1 并淡入（base 200ms），关闭时反向退出。
// 标题不要太重；操作按钮固定在底部，内容区单独滚动，滚动不会传到下面的页面。
// 不锁 html / body 的滚动（modal="trap-focus"），靠遮罩和 overscroll-behavior 拦住滚动。
// 手机上的新建、编辑用底部面板（sheet.tsx）；两种布局共用的入口见 modal.tsx。
// 确认框也是同一个原件：role=alertdialog、点遮罩不关闭，焦点先落在「取消」上。
// Animate UI 的对话框动画是翻转 + 模糊，和设计合同的「缩放 + 淡入」不同，所以直接用 Base UI 原件。

const backdropClass = cn(
  "overlay-backdrop fixed inset-0 z-50 bg-scrim transition-opacity duration-200 ease-ui",
  "data-[starting-style]:opacity-0 data-[ending-style]:opacity-0",
);

const popupClass = cn(
  "fixed top-1/2 left-1/2 z-50 flex max-h-[min(760px,calc(100dvh-64px))] -translate-x-1/2 -translate-y-1/2 flex-col",
  "overflow-hidden overscroll-contain rounded-[18px] bg-bg text-ink shadow-[var(--shadow-modal)] outline-none",
  "transition-[opacity,scale] duration-200 ease-ui data-[starting-style]:scale-96 data-[starting-style]:opacity-0",
  "data-[ending-style]:scale-96 data-[ending-style]:opacity-0",
);

const closeClass =
  "grid size-11 place-items-center rounded-[12px] text-ink-2 transition-colors duration-120 ease-ui hover:bg-sunk hover:text-ink " +
  "focus-visible:outline-2 focus-visible:outline-ink desk:size-[34px] desk:rounded-[8px]";

const widths = {
  sm: "w-[min(420px,calc(100vw-32px))]",
  md: "w-[min(560px,calc(100vw-32px))]",
  lg: "w-[min(680px,calc(100vw-32px))]",
};

export interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  icon?: LucideIcon;
  /** 底部固定的操作区（按钮靠右） */
  footer?: ReactNode;
  size?: keyof typeof widths;
  children?: ReactNode;
  /** 打开后先聚焦的元素；默认是第一个可聚焦元素 */
  initialFocus?: RefObject<HTMLElement | null>;
  /** 关闭动画结束后调用（清理表单等） */
  onClosed?: () => void;
}

export function Dialog({
  open,
  onOpenChange,
  title,
  icon: Icon,
  footer,
  size = "md",
  children,
  initialFocus,
  onClosed,
}: DialogProps) {
  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(next) => onOpenChange(next)}
      onOpenChangeComplete={(next) => {
        if (!next) onClosed?.();
      }}
      modal="trap-focus"
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className={backdropClass} />
        <DialogPrimitive.Popup initialFocus={initialFocus} className={cn(popupClass, widths[size])}>
          <div className="flex shrink-0 items-center gap-2 py-3 pr-3 pl-[22px]">
            {Icon && <Icon aria-hidden className="size-[18px] text-ink-2" />}
            <DialogPrimitive.Title className="min-w-0 flex-1 truncate text-[17px] font-semibold">
              {title}
            </DialogPrimitive.Title>
            <DialogPrimitive.Close aria-label="关闭" className={closeClass}>
              <X aria-hidden className="size-5 desk:size-[18px]" />
            </DialogPrimitive.Close>
          </div>
          <div className="overlay-scroll min-h-0 flex-1 px-[22px] pt-1 pb-5">{children}</div>
          {footer && (
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-line px-[22px] py-3.5">
              {footer}
            </div>
          )}
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

// ---------- 确认对话框 ----------

/** 比确认的操作更轻的替代做法，例如删除时给「改为归档」。 */
export interface ConfirmAlternative {
  label: string;
  icon?: LucideIcon;
  onSelect: () => unknown;
}

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 问句，例如「删除 Claude Pro？」 */
  title: string;
  /** 后果：会发生什么、什么不会变，例如「付款记录和余额一起删除，不能撤销。」 */
  consequence: ReactNode;
  confirmLabel: string;
  confirmIcon?: LucideIcon;
  /** danger：删除、吊销这类不能撤销的操作 */
  tone?: "danger" | "primary";
  /** 返回 Promise 时按钮显示进行中，成功后关闭；失败时保持打开，错误由调用方提示 */
  onConfirm: () => unknown;
  alternative?: ConfirmAlternative;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  consequence,
  confirmLabel,
  confirmIcon,
  tone = "danger",
  onConfirm,
  alternative,
}: ConfirmDialogProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState<"confirm" | "alternative" | null>(null);

  async function run(which: "confirm" | "alternative", action: () => unknown) {
    setBusy(which);
    try {
      await action();
      onOpenChange(false);
    } catch {
      // 失败时留在对话框里，错误提示由调用方（useWrite 等）负责
    } finally {
      setBusy(null);
    }
  }

  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
      modal="trap-focus"
      disablePointerDismissal
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className={backdropClass} />
        <DialogPrimitive.Popup
          role="alertdialog"
          initialFocus={cancelRef}
          className={cn(popupClass, widths.sm)}
        >
          <div className="px-[22px] pt-5 pb-4">
            <DialogPrimitive.Title className="text-[17px] font-semibold">
              {title}
            </DialogPrimitive.Title>
            <DialogPrimitive.Description className="mt-2 text-[15px] leading-relaxed text-ink-2 desk:text-[14px]">
              {consequence}
            </DialogPrimitive.Description>
          </div>
          <div className="flex flex-wrap items-center gap-2 px-[22px] pb-5">
            {alternative && (
              <Button
                variant="ghost"
                icon={alternative.icon}
                pending={busy === "alternative"}
                disabled={busy !== null}
                onClick={() => void run("alternative", alternative.onSelect)}
                className="-ml-2"
              >
                {alternative.label}
              </Button>
            )}
            <span className="flex-1" />
            <DialogPrimitive.Close
              ref={cancelRef}
              disabled={busy !== null}
              render={<Button variant="secondary" />}
            >
              取消
            </DialogPrimitive.Close>
            <Button
              variant={tone === "danger" ? "danger" : "primary"}
              icon={confirmIcon}
              pending={busy === "confirm"}
              disabled={busy !== null}
              onClick={() => void run("confirm", onConfirm)}
            >
              {confirmLabel}
            </Button>
          </div>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
