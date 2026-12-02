import type { Transition } from "motion/react";

// 动效 token（.ui/components.md「动效」）。CSS 里对应 --dur-fast / --dur-base / --dur-slow。
// 系统开启「减少动态效果」时，main.tsx 的 MotionConfig 和 index.css 会把时长归零。

const easeUi = [0.33, 1, 0.68, 1] as const; // easeOutCubic
const easeSlow = [0.2, 0.7, 0.2, 1] as const;

export const motionTokens = {
  /** 选中描边、悬停、按压回弹 */
  fast: { duration: 0.12, ease: easeUi },
  /** 页面切换、展开收起、toast */
  base: { duration: 0.2, ease: easeUi },
  /** 详情打开、底部面板、拼图重排 */
  slow: { duration: 0.32, ease: easeSlow },
  /** 底部面板滑入：slow 的时长，带一点回弹 */
  sheet: { duration: 0.32, ease: [0.34, 1.2, 0.64, 1] },
} satisfies Record<string, Transition>;

/** 依次出现：每项 30ms，总时长不超过 400ms（只用于月均拼图首次出现）。 */
export function stagger(index: number, count: number): number {
  const step = Math.min(0.03, 0.4 / Math.max(count, 1));
  return index * step;
}
