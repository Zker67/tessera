import type { ReactNode, RefObject } from "react";
import type { LucideIcon } from "lucide-react";
import { useDesktopLayout } from "@/lib/platform";
import { Dialog } from "./dialog";
import { Sheet } from "./sheet";

// 新建、编辑等弹层的统一入口：桌面布局是居中对话框，手机布局是底部面板（.ui/components.md「新建与编辑」）。
// 内容和底部按钮两边共用；要让手机返回键能关闭，open 状态用 lib/overlay.ts 的 useOverlay 管。

export interface ModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  icon?: LucideIcon;
  footer?: ReactNode;
  children?: ReactNode;
  /** 桌面对话框的宽度 */
  size?: "sm" | "md" | "lg";
  /** 手机面板的高度 */
  height?: "auto" | "full";
  initialFocus?: RefObject<HTMLElement | null>;
  onClosed?: () => void;
}

export function Modal({ size, height, ...props }: ModalProps) {
  const desktop = useDesktopLayout();
  return desktop ? <Dialog size={size} {...props} /> : <Sheet height={height} {...props} />;
}
