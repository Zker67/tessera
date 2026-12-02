import { Outlet } from "@tanstack/react-router";
import { useDesktopLayout } from "@/lib/platform";
import { DesktopShell } from "./desktop-shell";
import { MobileShell } from "./mobile-shell";
import { NewSubscription } from "./new-subscription";

// 登录后的外壳：宽度 ≥ 720 用桌面布局，否则用手机布局；两套共用路由和数据层。
// 全局弹层（新建）挂在这里，桌面和手机都能打开。

export function AppShell() {
  const desktop = useDesktopLayout();
  const Shell = desktop ? DesktopShell : MobileShell;
  return (
    <>
      <Shell>
        <Outlet />
      </Shell>
      <NewSubscription />
    </>
  );
}
