import {
  CalendarClock,
  CalendarDays,
  ChartColumn,
  Database,
  Settings,
  Ticket,
  UserRound,
  type LucideIcon,
} from "lucide-react";

// 导航项（.ui/components.md「导航」）：桌面左侧 5 项 + 左下设置；手机底部 5 项，资料和设置收进「我的」。
// 日历用 CalendarDays（月历网格），近期改用 CalendarClock，两个图标并排时不混淆。

export interface NavItem {
  to: "/upcoming" | "/calendar" | "/subscriptions" | "/spending" | "/library" | "/settings" | "/me";
  label: string;
  icon: LucideIcon;
  /** 这些路径下也算选中 */
  also?: string[];
}

export const DESKTOP_NAV: NavItem[] = [
  { to: "/upcoming", label: "近期", icon: CalendarClock },
  { to: "/calendar", label: "日历", icon: CalendarDays },
  { to: "/subscriptions", label: "订阅", icon: Ticket },
  { to: "/spending", label: "花费", icon: ChartColumn },
  { to: "/library", label: "资料", icon: Database },
];

/** 桌面左下角 */
export const DESKTOP_SETTINGS: NavItem = {
  to: "/settings",
  label: "设置",
  icon: Settings,
  also: ["/me"],
};

export const MOBILE_NAV: NavItem[] = [
  { to: "/upcoming", label: "近期", icon: CalendarClock },
  { to: "/calendar", label: "日历", icon: CalendarDays },
  { to: "/subscriptions", label: "订阅", icon: Ticket },
  { to: "/spending", label: "花费", icon: ChartColumn },
  { to: "/me", label: "我的", icon: UserRound, also: ["/settings", "/library"] },
];

export function isActive(item: NavItem, pathname: string): boolean {
  return [item.to, ...(item.also ?? [])].some(
    (p) => pathname === p || pathname.startsWith(`${p}/`),
  );
}
