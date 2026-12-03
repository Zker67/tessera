import type { ReactNode } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { cn } from "cn";
import { Plus, Search } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { useOverlay } from "@/lib/overlay";
import { hasTitleBar } from "@/lib/platform";
import { Logo } from "./brand";
import { isActive, MOBILE_NAV } from "./nav";
import { useHideMobileNav, usePageTitle } from "./page";
import { ThemeButton } from "./theme-button";

// 手机布局（宽度 < 720）：整页滚动，没有内部滚动条；底部导航 4 项 + 右下角「新建」。
// Android 上页面排在系统状态栏和导航栏之间，不需要顶栏；Windows 窗口缩窄时也用这套布局，
// 这时顶部保留一条可拖动的窗口顶栏。订阅详情等二级页面盖住底部导航，自己带返回。
// 一级页面顶部是页面标题 + 搜索按钮，点开全屏搜索（/search）。

export function MobileShell({ children }: { children: ReactNode }) {
  const creating = useOverlay("new");
  const title = usePageTitle();
  const hideNav = useHideMobileNav();
  const navigate = useNavigate();
  const openSearch = () => void navigate({ to: "/search" });

  return (
    <div className="min-h-dvh bg-bg">
      {hasTitleBar ? (
        <header className="titlebar sticky top-0 z-30 flex items-center gap-2.5 border-b border-line bg-card pl-3">
          <Logo className="size-7 rounded-[8px]" />
          <h1 className="min-w-0 flex-1 truncate text-[16px] font-semibold">{title}</h1>
          {!hideNav && <IconButton icon={Search} label="搜索" onClick={openSearch} />}
          <ThemeButton className="mr-1" />
        </header>
      ) : hideNav ? (
        <h1 className="sr-only">{title}</h1>
      ) : (
        <header className="flex items-center gap-2 px-4 pt-3">
          <h1 className="min-w-0 flex-1 truncate text-[22px] font-bold">{title}</h1>
          <IconButton icon={Search} label="搜索" onClick={openSearch} className="-mr-2" />
        </header>
      )}
      <main
        className={cn(
          "px-4 pt-3",
          hideNav ? "pb-8" : "pb-[calc(66px+88px+env(safe-area-inset-bottom,0px))]",
        )}
      >
        {children}
      </main>
      {!hideNav && (
        <>
          <button
            type="button"
            onClick={() => creating.show()}
            className={cn(
              "fixed right-[18px] bottom-[calc(82px+env(safe-area-inset-bottom,0px))] z-20 inline-flex h-14 items-center gap-2 rounded-[18px] bg-ink pr-5 pl-4",
              "font-semibold text-on-ink shadow-[0_10px_24px_-10px_rgb(0_0_0/0.55)] transition-transform duration-120 ease-ui active:scale-96",
            )}
          >
            <Plus aria-hidden className="size-[22px]" />
            新建
          </button>
          <BottomNav />
        </>
      )}
    </div>
  );
}

function BottomNav() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  return (
    <nav
      aria-label="主导航"
      className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-4 border-t border-line bg-card px-1.5 pb-[env(safe-area-inset-bottom,0px)]"
    >
      {MOBILE_NAV.map((item) => {
        const active = isActive(item, pathname);
        const Icon = item.icon;
        return (
          <Link
            key={item.to}
            to={item.to}
            aria-current={active ? "page" : undefined}
            className={cn(
              "group grid h-[66px] content-center justify-items-center gap-[3px] text-[12px] text-ink-3",
              active && "font-semibold text-ink",
            )}
          >
            <span
              className={cn(
                "grid h-[30px] w-14 place-items-center rounded-full transition-colors duration-200 ease-ui group-active:bg-line",
                active && "bg-sunk",
              )}
            >
              <Icon aria-hidden className="size-[22px]" />
            </span>
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
