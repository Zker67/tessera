import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { MotionConfig } from "motion/react";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { setUnauthorizedHandler } from "@/lib/api";
import { markSignedOut } from "@/lib/connection";
import { inMyGo } from "@/lib/platform";
import { queryClient } from "@/lib/queries";
import { initUpdates } from "@/lib/updates";
import { router } from "./router";
import "./index.css";

// 入口：数据层（TanStack Query）、路由（TanStack Router）、悬停说明、提示。
// 系统开启「减少动态效果」时 MotionConfig 让动画直接到终点。

// 服务端说令牌失效（401）：Go 已删掉令牌，这里清掉旧数据，回到输入密码那一步（服务地址保留）
setUnauthorizedHandler(() => {
  markSignedOut();
  if (router.state.location.pathname !== "/setup")
    void router.navigate({ to: "/setup", replace: true });
});

// 自动更新：读出版本和更新状态，发现新版本时提示（Go 侧按设置自动检查，见 app/updates.go）
if (inMyGo) void initUpdates();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <MotionConfig reducedMotion="user">
        <TooltipProvider>
          <RouterProvider router={router} />
          <Toaster />
        </TooltipProvider>
      </MotionConfig>
    </QueryClientProvider>
  </StrictMode>,
);
