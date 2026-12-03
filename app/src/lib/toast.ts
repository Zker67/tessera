import { toast, type ExternalToast } from "sonner";

// 操作提示统一走顶部正中的 Toast（components/ui/toaster.tsx）。
// 文案写结果和后果，一句话，例如「已记录付款，下次扣费日改为 2027-01-31」。
//
// 计时由这里管：sonner 只在鼠标悬停、按住或页面隐藏时暂停，键盘把焦点移进提示（例如 Tab 到「撤销」）时不暂停。
// 所以提示都以 duration: Infinity 交给 sonner 显示，这里按剩余时间计时；
// 鼠标在提示区、焦点在提示区、窗口隐藏，任一成立就暂停全部提示的计时（toaster.tsx 上报）。

/** 撤销窗口：带撤销的提示停留这么久，过后再更正就要走退款、调整等记录。 */
export const UNDO_WINDOW_MS = 8000;
const INFO_MS = 4000;
const ERROR_MS = 6000;

type ToastId = string | number;
type PauseReason = "hover" | "focus" | "hidden";

interface Timer {
  remaining: number;
  startedAt: number | null;
  handle: ReturnType<typeof setTimeout> | null;
}

const timers = new Map<ToastId, Timer>();
const pauseReasons = new Set<PauseReason>();

function run(id: ToastId) {
  const timer = timers.get(id);
  if (!timer || timer.handle || pauseReasons.size > 0) return;
  timer.startedAt = Date.now();
  timer.handle = setTimeout(() => {
    timers.delete(id);
    toast.dismiss(id);
  }, timer.remaining);
}

function hold(id: ToastId) {
  const timer = timers.get(id);
  if (!timer?.handle) return;
  clearTimeout(timer.handle);
  timer.handle = null;
  timer.remaining = Math.max(0, timer.remaining - (Date.now() - (timer.startedAt ?? Date.now())));
  timer.startedAt = null;
}

function forget(id: ToastId) {
  const timer = timers.get(id);
  if (timer?.handle) clearTimeout(timer.handle);
  timers.delete(id);
}

/** 提示区上报暂停原因（鼠标悬停、焦点在内、窗口隐藏）；任一成立时所有提示停止计时。 */
export function setToastPaused(reason: PauseReason, paused: boolean) {
  const before = pauseReasons.size > 0;
  if (paused) pauseReasons.add(reason);
  else pauseReasons.delete(reason);
  const after = pauseReasons.size > 0;
  if (before === after) return;
  for (const id of timers.keys()) {
    if (after) hold(id);
    else run(id);
  }
}

type Show = (message: string, data?: ExternalToast) => ToastId;

interface ToastAction {
  label: string;
  onClick: () => void;
}

function show(kind: Show, message: string, ms: number, action?: ToastAction): ToastId {
  // 提示被关掉时元素直接移除，不一定触发 mouseleave / blur；没有提示时悬停和焦点都不可能成立
  if (timers.size === 0) {
    pauseReasons.delete("hover");
    pauseReasons.delete("focus");
  }
  const id = kind(message, {
    duration: Infinity,
    onDismiss: (t) => forget(t.id),
    action: action
      ? {
          label: action.label,
          onClick: () => {
            forget(id);
            action.onClick();
          },
        }
      : undefined,
  });
  timers.set(id, { remaining: ms, startedAt: null, handle: null });
  run(id);
  return id;
}

export const notify = {
  success: (message: string) => show(toast.success, message, INFO_MS),
  error: (message: string) => show(toast.error, message, ERROR_MS),
  info: (message: string) => show(toast, message, INFO_MS),
  /**
   * 一步完成的操作给撤销（归档、确认付款、这期没扣、关闭续费……）。
   * onUndo 负责用操作返回的 version 把记录改回去；失败时由调用方提示原因。
   */
  undo: (message: string, onUndo: () => unknown) =>
    show(toast.success, message, UNDO_WINDOW_MS, { label: "撤销", onClick: () => void onUndo() }),
  /** 带一个动作按钮的提示（例如「刷新」「去新增」）；动作在别处也能找到，提示只是捷径。 */
  action: (
    message: string,
    action: { label: string; onClick: () => unknown },
    tone: "info" | "error" = "info",
  ) =>
    show(tone === "error" ? toast.error : toast, message, tone === "error" ? ERROR_MS : INFO_MS, {
      label: action.label,
      onClick: () => void action.onClick(),
    }),
};
