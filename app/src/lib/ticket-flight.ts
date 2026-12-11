import type { CSSProperties } from "react";
import { useDesktopLayout } from "./platform";
import type { SubscriptionView } from "./types";

// 手机上打开订阅详情：点中的票根飞到详情头部（.ui/components.md「动效 · 打开订阅详情」，slow）。
// 用 View Transitions：点击时给这张票根起名 ticket-flight，导航时带 viewTransition；详情头部的票根用同一个名字。
// 浏览器截下前后两帧，把票根从原位置移动、缩放到头部，其余内容交叉淡入（时长和缓动在 index.css）。
// 桌面、WebView 不支持、系统开启「减少动态效果」时不飞，直接切换。
// 详情数据还没到时，先用点中的那条订阅画出头部票根（种子），飞行的落点就不是骨架。

export const FLIGHT_NAME = "ticket-flight";

/** 详情头部票根的样式：手机上带过渡名，桌面不带。 */
export function flightTarget(desktop: boolean): CSSProperties | undefined {
  return desktop ? undefined : { viewTransitionName: FLIGHT_NAME };
}

let named: HTMLElement | null = null;
let seed: SubscriptionView | null = null;

function canFly(): boolean {
  return (
    typeof document !== "undefined" &&
    typeof document.startViewTransition === "function" &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * 点票根打开详情前调用：能飞时给票根起名、记下种子，返回值传给 navigate 的 viewTransition。
 * from 是点中的元素（票根本身或票根里的标题按钮），会向上找到 .ticket。
 */
export function useTicketFlight(): (from: EventTarget | null, sub?: SubscriptionView) => boolean {
  const desktop = useDesktopLayout();
  return (from, sub) => prepareTicketFlight(desktop, from, sub);
}

export function prepareTicketFlight(
  desktop: boolean,
  from: EventTarget | null,
  sub?: SubscriptionView,
): boolean {
  // 上一次起的名字如果还留着（例如导航被取消），先清掉，同一时刻只能有一个元素叫这个名字
  named?.style.removeProperty("view-transition-name");
  named = null;
  seed = null;
  if (desktop || !canFly() || !hasClosest(from)) return false;
  const ticket = from.closest<HTMLElement>(".ticket");
  if (!ticket) return false;
  ticket.style.setProperty("view-transition-name", FLIGHT_NAME);
  named = ticket;
  seed = sub ?? null;
  return true;
}

function hasClosest(target: EventTarget | null): target is Element {
  return typeof (target as Element | null)?.closest === "function";
}

/** 详情页加载中时用来先画头部票根的订阅（只认刚点开的那一个）。 */
export function ticketFlightSeed(id: string): SubscriptionView | null {
  return seed?.id === id ? seed : null;
}
