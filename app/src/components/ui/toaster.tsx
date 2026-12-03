import { useEffect, type CSSProperties } from "react";
import { Toaster as Sonner } from "sonner";
import { CircleAlert, CircleCheck, Info, LoaderCircle, TriangleAlert } from "lucide-react";
import { hasTitleBar } from "@/lib/platform";
import { setToastPaused } from "@/lib/toast";

// 操作提示：顶部正中，墨蓝底白字，一句话写结果；一步完成的操作带「撤销」（lib/toast.ts 的 notify.undo）。
// 桌面窗口里落在顶栏下方，不挡窗口按钮；手机从顶部滑入，可以向上划掉。
// 鼠标停在提示上、键盘焦点在提示里（例如 Tab 到「撤销」）、窗口隐藏时，计时暂停（计时见 lib/toast.ts）。

const top = hasTitleBar ? "calc(var(--titlebar-h) + 8px)" : "12px";

export function Toaster() {
  useEffect(() => {
    const sync = () => setToastPaused("hidden", document.visibilityState === "hidden");
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, []);

  return (
    <div
      className="contents"
      onMouseEnter={() => setToastPaused("hover", true)}
      onMouseLeave={() => setToastPaused("hover", false)}
      onFocus={() => setToastPaused("focus", true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null))
          setToastPaused("focus", false);
      }}
    >
      <Sonner
        position="top-center"
        offset={{ top }}
        mobileOffset={{ top, left: "12px", right: "12px" }}
        gap={8}
        visibleToasts={3}
        containerAriaLabel="通知"
        style={{ "--width": "380px" } as CSSProperties}
        icons={{
          success: <CircleCheck aria-hidden className="size-[18px] text-green" />,
          error: <CircleAlert aria-hidden className="size-[18px] text-red" />,
          warning: <TriangleAlert aria-hidden className="size-[18px] text-yellow" />,
          info: <Info aria-hidden className="size-[18px] opacity-80" />,
          loading: <LoaderCircle aria-hidden className="size-[18px] animate-spin opacity-80" />,
        }}
        toastOptions={{
          unstyled: true,
          classNames: {
            toast:
              "flex w-[var(--width)] items-center gap-2.5 rounded-[12px] bg-ink py-2.5 pr-2.5 pl-3.5 text-[14px] leading-snug text-on-ink " +
              "shadow-[var(--shadow-pop)] desk:text-[13.5px]",
            icon: "flex size-[18px] shrink-0 items-center justify-center",
            content: "min-w-0 flex-1 py-1",
            title: "font-medium",
            description: "mt-0.5 opacity-75",
            actionButton:
              "h-9 shrink-0 rounded-[8px] bg-on-ink/12 px-3 text-[14px] font-semibold text-on-ink transition-colors duration-120 ease-ui " +
              "hover:bg-on-ink/22 focus-visible:outline-2 focus-visible:outline-on-ink desk:h-8 desk:text-[13px]",
          },
        }}
      />
    </div>
  );
}
