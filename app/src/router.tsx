import {
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
  Outlet,
  redirect,
} from "@tanstack/react-router";
import { AppShell } from "@/components/shell/app-shell";
import { ensureConnection } from "@/lib/connection";
import { validateOverlaySearch } from "@/lib/overlay";
import { isStatusFilter, type StatusFilter } from "@/lib/subscriptions";
import { NotFoundPage, PlaceholderPage } from "@/pages/placeholder-page";
import { SettingsPage } from "@/pages/settings/settings-page";
import { SetupPage } from "@/pages/setup/setup-page";
import { SubscriptionDetailPage } from "@/pages/subscriptions/subscription-detail";
import { SubscriptionEmpty, SubscriptionsPage } from "@/pages/subscriptions/subscriptions-page";

// 路由（代码定义）。页面都在地址里：手机返回键（MyGo 里等于浏览器后退）、刷新、深链接都按地址恢复。
//   /setup                 首次使用：服务地址 → 访问密码（未登录时所有页面都跳到这里）
//   /upcoming /spending /library   近期、花费、资料（G5）
//   /subscriptions[/$id]   订阅列表；桌面右栏 / 手机二级页是详情
//   /settings /me          桌面的设置、手机的「我的」
//   /gallery               组件陈列（只在开发时有）
// 所有页面都接受 ?overlay=（弹层，见 lib/overlay.ts）。

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
  interface StaticDataRouteOption {
    /** 顶栏上的页面标题 */
    title?: string;
    /** 手机上盖住底部导航和新建按钮的二级页面 */
    hideMobileNav?: boolean;
  }
}

const rootRoute = createRootRoute({
  validateSearch: validateOverlaySearch,
  component: Outlet,
  notFoundComponent: NotFoundPage,
});

const setupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/setup",
  staticData: { title: "连接服务器" },
  beforeLoad: async () => {
    const connection = await ensureConnection();
    if (connection.signedIn) throw redirect({ to: "/" });
  },
  component: SetupPage,
});

// 登录后的页面：没有令牌时回到 /setup（服务地址保留，直接到输入密码那一步）
const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "app",
  beforeLoad: async () => {
    const connection = await ensureConnection();
    if (!connection.signedIn) throw redirect({ to: "/setup" });
  },
  component: AppShell,
});

const indexRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/",
  beforeLoad: () => {
    throw redirect({ to: "/upcoming" });
  },
});

const upcomingRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/upcoming",
  staticData: { title: "近期" },
  component: () => <PlaceholderPage page="upcoming" />,
});

export interface SubscriptionsSearch {
  /** 搜索词（服务端匹配名称、套餐、用途） */
  q?: string;
  /** 状态筛选，默认全部 */
  status?: StatusFilter;
}

const subscriptionsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/subscriptions",
  staticData: { title: "订阅" },
  validateSearch: (search: Record<string, unknown>): SubscriptionsSearch => ({
    q: typeof search.q === "string" && search.q ? search.q : undefined,
    status: isStatusFilter(search.status) && search.status !== "all" ? search.status : undefined,
  }),
  component: SubscriptionsPage,
});

const subscriptionsIndexRoute = createRoute({
  getParentRoute: () => subscriptionsRoute,
  path: "/",
  component: SubscriptionEmpty,
});

const subscriptionRoute = createRoute({
  getParentRoute: () => subscriptionsRoute,
  path: "$id",
  staticData: { hideMobileNav: true },
  component: SubscriptionDetailPage,
});

const spendingRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/spending",
  staticData: { title: "花费" },
  component: () => <PlaceholderPage page="spending" />,
});

const libraryRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/library",
  staticData: { title: "资料" },
  component: () => <PlaceholderPage page="library" />,
});

const settingsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/settings",
  staticData: { title: "设置" },
  component: SettingsPage,
});

const meRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/me",
  staticData: { title: "我的" },
  component: SettingsPage,
});

const appChildren = [
  indexRoute,
  upcomingRoute,
  subscriptionsRoute.addChildren([subscriptionsIndexRoute, subscriptionRoute]),
  spendingRoute,
  libraryRoute,
  settingsRoute,
  meRoute,
];

// 组件陈列：开发时用浏览器或 mygo dev 打开 /gallery，不需要登录；生产构建里没有这一页
const devRoutes = import.meta.env.DEV
  ? [
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/gallery",
        staticData: { title: "组件" },
        component: lazyRouteComponent(() => import("@/pages/gallery/gallery-page"), "GalleryPage"),
      }),
    ]
  : [];

const routeTree = rootRoute.addChildren([
  setupRoute,
  appRoute.addChildren(appChildren),
  ...devRoutes,
]);

export const router = createRouter({
  routeTree,
  scrollRestoration: true,
  defaultPreload: false,
});
