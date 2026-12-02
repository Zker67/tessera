import { useMatches } from "@tanstack/react-router";

// 页面信息写在路由的 staticData 里（router.tsx）：标题显示在顶栏，hideMobileNav 让手机上的详情页盖住底部导航。

/** 当前页面的标题：取最深一层写了 title 的路由。 */
export function usePageTitle(): string {
  const matches = useMatches();
  for (let i = matches.length - 1; i >= 0; i--) {
    const title = matches[i]?.staticData.title;
    if (title) return title;
  }
  return "Tessera";
}

/** 手机上当前页面是否不显示底部导航和新建按钮（订阅详情等二级页面）。 */
export function useHideMobileNav(): boolean {
  const matches = useMatches();
  return matches.some((m) => m.staticData.hideMobileNav);
}
