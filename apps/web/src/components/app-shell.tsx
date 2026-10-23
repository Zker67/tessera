import type { ReactNode } from "react";
import { Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  BellIcon,
  BoxesIcon,
  LayoutGridIcon,
  ListIcon,
  LogOutIcon,
  SettingsIcon,
} from "lucide-react";
import { cn } from "cn";
import { Highlight, HighlightItem } from "@animate-ui/react/primitives/effects/highlight";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { keys, queryClient } from "@/lib/queries";

// 标志：四块错落的马赛克方片
export function TesseraMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn("size-6", className)} aria-hidden>
      <rect x="2" y="2" width="9.5" height="9.5" rx="2" fill="var(--tile-terracotta)" />
      <rect x="12.5" y="2" width="9.5" height="9.5" rx="2" fill="var(--tile-ochre)" />
      <rect x="2" y="12.5" width="9.5" height="9.5" rx="2" fill="var(--tile-verdigris)" />
      <rect x="12.5" y="12.5" width="9.5" height="9.5" rx="2" fill="var(--tile-slate)" />
    </svg>
  );
}

const NAV = [
  { to: "/", label: "概览", icon: LayoutGridIcon },
  { to: "/subscriptions", label: "订阅", icon: ListIcon },
  { to: "/services", label: "服务", icon: BoxesIcon },
  { to: "/reminders", label: "提醒", icon: BellIcon },
  { to: "/settings", label: "设置", icon: SettingsIcon },
] as const;

function activeNav(pathname: string): string {
  if (pathname === "/") return "/";
  return NAV.find((n) => n.to !== "/" && pathname.startsWith(n.to))?.to ?? "/";
}

export async function logout() {
  try {
    await api.logout();
  } finally {
    queryClient.clear();
    queryClient.setQueryData(keys.session, { authenticated: false });
  }
}

function useUnackCount() {
  const query = { unacknowledged_only: true, status: "sent", channel: "in_app", limit: 1 };
  const { data } = useQuery({
    queryKey: keys.jobs(query),
    queryFn: () => api.reminderJobs(query),
    refetchInterval: 60_000,
  });
  return data?.total ?? 0;
}

function Count({ n }: { n: number }) {
  if (n === 0) return null;
  return (
    <span className="ml-auto inline-flex min-w-5 items-center justify-center rounded-full bg-tile-terracotta px-1.5 text-[11px] font-medium text-white tabular">
      {n > 99 ? "99+" : n}
      <span className="sr-only">条未处理提醒</span>
    </span>
  );
}

export function AppShell() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const active = activeNav(pathname);
  const unack = useUnackCount();
  const navigate = useNavigate();

  return (
    <div className="min-h-svh bg-background">
      {/* 桌面侧栏 */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-56 flex-col border-r bg-sidebar md:flex">
        <div className="flex h-14 items-center gap-2.5 px-5">
          <TesseraMark />
          <span className="text-[15px] font-semibold tracking-tight">Tessera</span>
        </div>
        <nav aria-label="主导航" className="flex-1 px-3 py-2">
          <Highlight
            controlledItems
            value={active}
            click={false}
            className="inset-0 rounded-md bg-sidebar-accent"
          >
            <ul className="flex flex-col gap-0.5">
              {NAV.map((item) => (
                <li key={item.to}>
                  <HighlightItem value={item.to}>
                    <Link
                      to={item.to}
                      aria-current={active === item.to ? "page" : undefined}
                      className={cn(
                        "flex h-9 items-center gap-2.5 rounded-md px-3 text-sm transition-colors",
                        active === item.to
                          ? "font-medium text-sidebar-accent-foreground"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <item.icon className="size-4" aria-hidden />
                      {item.label}
                      {item.to === "/reminders" && <Count n={unack} />}
                    </Link>
                  </HighlightItem>
                </li>
              ))}
            </ul>
          </Highlight>
        </nav>
        <div className="border-t p-3">
          <Button
            variant="ghost"
            className="w-full justify-start text-muted-foreground"
            onClick={async () => {
              await logout();
              await navigate({ to: "/login" });
            }}
          >
            <LogOutIcon />
            退出登录
          </Button>
        </div>
      </aside>

      {/* 移动端顶栏 */}
      <header className="sticky top-0 z-20 flex h-12 items-center gap-2 border-b bg-background/90 px-4 backdrop-blur md:hidden">
        <TesseraMark className="size-5" />
        <span className="font-semibold tracking-tight">Tessera</span>
      </header>

      <main className="px-4 pt-5 pb-24 md:ml-56 md:px-8 md:pt-8 md:pb-12">
        <div className="mx-auto max-w-6xl">
          <Outlet />
        </div>
      </main>

      {/* 移动端底部导航 */}
      <nav
        aria-label="主导航"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
      >
        {NAV.map((item) => (
          <BottomItem
            key={item.to}
            active={active === item.to}
            badge={item.to === "/reminders" ? unack : 0}
          >
            <Link
              to={item.to}
              aria-current={active === item.to ? "page" : undefined}
              className="flex h-14 flex-col items-center justify-center gap-0.5 text-[11px]"
            >
              <item.icon className="size-5" aria-hidden />
              {item.label}
            </Link>
          </BottomItem>
        ))}
      </nav>
    </div>
  );
}

function BottomItem({
  active,
  badge,
  children,
}: {
  active: boolean;
  badge: number;
  children: ReactNode;
}) {
  return (
    <div className={cn("relative", active ? "text-foreground" : "text-muted-foreground")}>
      {active && (
        <span
          aria-hidden
          className="absolute inset-x-6 top-0 h-0.5 rounded-full bg-tile-terracotta"
        />
      )}
      {badge > 0 && (
        <span className="absolute top-1.5 left-1/2 ml-2 size-2 rounded-full bg-tile-terracotta">
          <span className="sr-only">有未处理提醒</span>
        </span>
      )}
      {children}
    </div>
  );
}
