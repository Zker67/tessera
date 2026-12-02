import { useSyncExternalStore } from "react";
import { isMyGo } from "mygo-runtime";

// 运行环境与布局。手机和桌面是两套独立布局（.ui/layouts.md）：宽度 < 720 用手机布局，
// Windows 窗口缩窄时也一样切换；只有桌面窗口才有自绘顶栏。

/** 页面是否运行在 MyGo 窗口里（用浏览器直接打开开发服务器时为 false）。 */
export const inMyGo = isMyGo();

/** 是否 Android。MyGo 的 runtime().platform 只区分桌面系统，这里看 WebView 的 UA。 */
export const isAndroid = /Android/i.test(navigator.userAgent);

/** 是否有窗口顶栏：桌面上的 MyGo 窗口隐藏了系统标题栏，由页面自绘。 */
export const hasTitleBar = inMyGo && !isAndroid;

const desktopQuery = "(min-width: 720px)";

function subscribeDesktop(onChange: () => void) {
  const mq = window.matchMedia(desktopQuery);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

/** 当前是否桌面布局（宽度 ≥ 720）；窗口缩放时跟着变。 */
export function useDesktopLayout(): boolean {
  return useSyncExternalStore(subscribeDesktop, () => window.matchMedia(desktopQuery).matches);
}

/** 快捷键提示里的修饰键名称。 */
export const modKey = navigator.userAgent.includes("Mac") ? "⌘" : "Ctrl";
