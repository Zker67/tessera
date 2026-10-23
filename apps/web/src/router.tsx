import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  lazyRouteComponent,
  Link,
  Outlet,
  redirect,
} from "@tanstack/react-router";
import type { QueryClient } from "@tanstack/react-query";
import { AppShell } from "@/components/app-shell";
import { buttonVariants } from "@/components/ui/button";
import { api } from "@/lib/api";
import { keys, queryClient } from "@/lib/queries";

function str(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

// 页面按路由拆分成独立的包，首屏只加载当前页面
const PAGES = {
  LoginPage: lazyRouteComponent(() => import("@/pages/login"), "LoginPage"),
  DashboardPage: lazyRouteComponent(() => import("@/pages/dashboard"), "DashboardPage"),
  SubscriptionsPage: lazyRouteComponent(() => import("@/pages/subscriptions"), "SubscriptionsPage"),
  SubscriptionDetailPage: lazyRouteComponent(
    () => import("@/pages/subscription-detail"),
    "SubscriptionDetailPage",
  ),
  SubscriptionFormPage: lazyRouteComponent(
    () => import("@/pages/subscription-form"),
    "SubscriptionFormPage",
  ),
  ServicesPage: lazyRouteComponent(() => import("@/pages/services"), "ServicesPage"),
  ServiceDetailPage: lazyRouteComponent(
    () => import("@/pages/service-detail"),
    "ServiceDetailPage",
  ),
  RemindersPage: lazyRouteComponent(() => import("@/pages/reminders"), "RemindersPage"),
  SettingsPage: lazyRouteComponent(() => import("@/pages/settings"), "SettingsPage"),
};

const session = () =>
  queryClient.ensureQueryData({ queryKey: keys.session, queryFn: api.session, staleTime: 60_000 });

const rootRoute = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: Outlet,
  notFoundComponent: NotFound,
});

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/login",
  validateSearch: (search: Record<string, unknown>): { redirect?: string } => ({
    redirect: str(search.redirect),
  }),
  beforeLoad: async () => {
    const s = await session().catch(() => ({ authenticated: false }));
    if (s.authenticated) throw redirect({ to: "/" });
  },
  component: PAGES.LoginPage,
});

const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "_app",
  beforeLoad: async ({ location }) => {
    const s = await session();
    if (!s.authenticated) {
      throw redirect({
        to: "/login",
        search: { redirect: location.href === "/" ? undefined : location.href },
      });
    }
  },
  component: AppShell,
});

const indexRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/",
  component: PAGES.DashboardPage,
});

export interface SubscriptionSearch {
  q?: string;
  availability?: string;
  usage_status?: string;
  auto_renew?: string;
  source_type?: string;
  credit_based?: string;
  category_id?: string;
  tag?: string;
  service_id?: string;
  needs_attention?: string;
  include_archived?: string;
  sort?: string;
}

const SEARCH_KEYS: (keyof SubscriptionSearch)[] = [
  "q",
  "availability",
  "usage_status",
  "auto_renew",
  "source_type",
  "credit_based",
  "category_id",
  "tag",
  "service_id",
  "needs_attention",
  "include_archived",
  "sort",
];

const subscriptionsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/subscriptions",
  validateSearch: (search: Record<string, unknown>): SubscriptionSearch =>
    Object.fromEntries(
      SEARCH_KEYS.map((k) => [k, str(search[k])]).filter(([, v]) => v !== undefined),
    ),
  component: PAGES.SubscriptionsPage,
});

const subscriptionNewRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/subscriptions/new",
  validateSearch: (search: Record<string, unknown>): { service_id?: string; parent?: string } => ({
    service_id: str(search.service_id),
    parent: str(search.parent),
  }),
  component: PAGES.SubscriptionFormPage,
});

const subscriptionRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/subscriptions/$id",
  component: PAGES.SubscriptionDetailPage,
});

const subscriptionEditRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/subscriptions/$id/edit",
  component: PAGES.SubscriptionFormPage,
});

const servicesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/services",
  component: PAGES.ServicesPage,
});

const serviceRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/services/$id",
  component: PAGES.ServiceDetailPage,
});

const remindersRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/reminders",
  validateSearch: (search: Record<string, unknown>): { status?: string } => ({
    status: str(search.status),
  }),
  component: PAGES.RemindersPage,
});

const settingsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/settings",
  component: PAGES.SettingsPage,
});

const routeTree = rootRoute.addChildren([
  loginRoute,
  appRoute.addChildren([
    indexRoute,
    subscriptionsRoute,
    subscriptionNewRoute,
    subscriptionRoute,
    subscriptionEditRoute,
    servicesRoute,
    serviceRoute,
    remindersRoute,
    settingsRoute,
  ]),
]);

export const router = createRouter({
  routeTree,
  context: { queryClient },
  defaultPreload: "intent",
  scrollRestoration: true,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

function NotFound() {
  return (
    <div className="flex min-h-[50svh] flex-col items-center justify-center gap-3 text-center">
      <p className="text-sm text-muted-foreground">404</p>
      <h1 className="text-xl font-semibold">页面不存在</h1>
      <Link to="/" className={buttonVariants({ variant: "outline" })}>
        回到概览
      </Link>
    </div>
  );
}
