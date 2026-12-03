import type { ReactNode } from "react";
import { CircleHelp } from "lucide-react";
import { Tip } from "./tooltip";

// 说明标记：界面上不写说明文字，必要的解释收进这个小问号的 tooltip（.ui 总原则 2）。
// 手机上没有悬停，点一下也会显示。

export function InfoTip({ content, label = "说明" }: { content: ReactNode; label?: string }) {
  return (
    <Tip content={content} side="top">
      <button
        type="button"
        aria-label={label}
        className="inline-grid size-6 shrink-0 place-items-center rounded-[6px] text-ink-3 transition-colors duration-120 ease-ui hover:bg-sunk hover:text-ink-2 focus-visible:outline-2 focus-visible:outline-ink"
      >
        <CircleHelp aria-hidden className="size-4" />
      </button>
    </Tip>
  );
}
