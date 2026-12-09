import { useCallback, useState, type ReactNode } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { cn } from "cn";
import { Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Tip } from "@/components/ui/tooltip";
import { useReachable } from "@/lib/api";
import { useConnection } from "@/lib/connection";
import { useHotkey } from "@/lib/hooks";
import { useOverlay } from "@/lib/overlay";
import { modKey } from "@/lib/platform";
import { Logo } from "./brand";
import { DESKTOP_NAV, DESKTOP_SETTINGS, isActive, type NavItem } from "./nav";
import { usePageTitle } from "./page";
import { SearchPalette } from "./search-palette";
import { ThemeButton } from "./theme-button";

// 桌面布局（宽度 ≥ 720）：整窗不滚动，长内容在各自的栏内滚动。
// 顶栏只有一层：替代系统标题栏，空白处拖动窗口、双击最大化，右端让出系统窗口按钮；
// 左端标志对齐下方导航栏，接着是页面标题、全局搜索（Ctrl+K）、新建、外观。
// 左侧导航 78px：近期、日历、订阅、花费、资料，设置和连接状态在左下；选中项用 sel 底色 + 加粗，不用竖条。

export function DesktopShell({ children }: { children: ReactNode }) {
  const [searchOpen, setSearchOpen] = useState(false);
  const creating = useOverlay("new");
  const title = usePageTitle();
  useHotkey(
    "k",
    useCallback(() => setSearchOpen(true), []),
  );

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-bg">
      <header className="titlebar flex shrink-0 items-center border-b border-line bg-card">
        <div className="flex w-[78px] shrink-0 justify-center">
          <Logo />
        </div>
        <h1 className="min-w-0 shrink-0 truncate pr-4 pl-5 text-[18px] font-semibold">{title}</h1>
        <div className="flex min-w-0 flex-1 justify-center px-2">
          <Tip content="按名称、套餐、用途搜索订阅和服务" shortcut={`${modKey}+K`}>
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className={cn(
                "flex h-9 w-full max-w-[440px] min-w-0 items-center gap-2.5 rounded-[10px] border border-line bg-bg px-3 text-ink-3",
                "transition-colors duration-120 ease-ui hover:border-ink-3 hover:text-ink-2",
              )}
            >
              <Search aria-hidden className="size-[18px] shrink-0" />
              <span className="min-w-0 flex-1 truncate text-left">搜索</span>
              <span className="flex shrink-0 gap-0.5">
                <Kbd>{modKey}</Kbd>
                <Kbd>K</Kbd>
              </span>
            </button>
          </Tip>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 pr-3 pl-2">
          <Button variant="primary" size="sm" icon={Plus} onClick={() => creating.show()}>
            新建
          </Button>
          <ThemeButton />
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        <Rail />
        <main className="min-h-0 min-w-0 flex-1 overflow-hidden">{children}</main>
      </div>
      <SearchPalette open={searchOpen} onOpenChange={setSearchOpen} />
    </div>
  );
}

function Rail() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  return (
    <nav
      aria-label="主导航"
      className="flex w-[78px] shrink-0 flex-col items-center gap-1 border-r border-line bg-card py-3"
    >
      {DESKTOP_NAV.map((item) => (
        <RailLink key={item.to} item={item} active={isActive(item, pathname)} />
      ))}
      <span className="flex-1" />
      <RailLink item={DESKTOP_SETTINGS} active={isActive(DESKTOP_SETTINGS, pathname)} />
      <ConnectionStatus />
    </nav>
  );
}

function RailLink({ item, active }: { item: NavItem; active: boolean }) {
  const Icon = item.icon;
  return (
    <Link
      to={item.to}
      aria-current={active ? "page" : undefined}
      className={cn(
        "grid min-h-[58px] w-16 content-center justify-items-center gap-1 rounded-[12px] text-[12px] text-ink-3",
        "transition-colors duration-120 ease-ui hover:bg-sunk hover:text-ink",
        active && "bg-sel font-semibold text-ink hover:bg-sel",
      )}
    >
      <Icon aria-hidden className="size-[22px]" />
      {item.label}
    </Link>
  );
}

/** 左下角的连接状态：最近一次请求有没有连上服务器；悬停显示服务地址。 */
function ConnectionStatus() {
  const connection = useConnection();
  const reachable = useReachable();
  const host = connection.data?.serverUrl.replace(/^https?:\/\//, "") ?? "";
  return (
    <Tip content={host || "未设置服务地址"} side="right">
      <span
        tabIndex={0}
        className="mt-2 grid justify-items-center gap-1 rounded-[8px] px-1 py-1 text-[11px] text-ink-3"
      >
        <i
          className={cn(
            "size-2 rounded-full",
            reachable
              ? "bg-green shadow-[0_0_0_3px_color-mix(in_srgb,var(--green)_25%,transparent)]"
              : "bg-red shadow-[0_0_0_3px_color-mix(in_srgb,var(--red)_25%,transparent)]",
          )}
        />
        {reachable ? "已连接" : "连不上"}
      </span>
    </Tip>
  );
}
