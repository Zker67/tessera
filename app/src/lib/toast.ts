import { toast } from "sonner";

// 操作提示统一走顶部正中的 Toast（components/ui/toaster.tsx）。
// 文案写结果和后果，一句话，例如「已记录付款，下次扣费日改为 2027-01-31」。

/** 撤销窗口：带撤销的提示停留这么久，过后再更正就要走退款、调整等记录。 */
export const UNDO_WINDOW_MS = 8000;

export const notify = {
  success: (message: string) => toast.success(message),
  error: (message: string) => toast.error(message, { duration: 6000 }),
  info: (message: string) => toast(message),
  /**
   * 一步完成的操作给撤销（归档、确认付款、这期没扣、关闭续费……）。
   * onUndo 负责用操作返回的 version 把记录改回去；失败时由调用方提示原因。
   */
  undo: (message: string, onUndo: () => unknown) =>
    toast.success(message, {
      duration: UNDO_WINDOW_MS,
      action: { label: "撤销", onClick: () => void onUndo() },
    }),
};
