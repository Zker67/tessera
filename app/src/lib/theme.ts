import { useMutation, useQuery } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { Appearance, type Theme } from "@/mygo";
import { inMyGo } from "./platform";
import { keys, queryClient } from "./queries";

// 外观：Go 把选择设到窗口上（mygo.Theme），窗口按钮、手机状态栏和页面的
// prefers-color-scheme 一起变；页面的颜色全在 CSS 里按 prefers-color-scheme 切换。

const darkQuery = "(prefers-color-scheme: dark)";

function subscribeDark(onChange: () => void) {
  const mq = window.matchMedia(darkQuery);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

/** 当前是否深色；跟着系统或手动切换实时变化。 */
export function useIsDark(): boolean {
  return useSyncExternalStore(subscribeDark, () => window.matchMedia(darkQuery).matches);
}

export const THEMES: { value: Theme; label: string }[] = [
  { value: "system", label: "跟随系统" },
  { value: "light", label: "浅色" },
  { value: "dark", label: "深色" },
];

/** 保存的外观。 */
export function useTheme() {
  return useQuery({
    queryKey: keys.theme,
    queryFn: (): Promise<Theme> => (inMyGo ? Appearance.theme() : Promise.resolve("system")),
    staleTime: Infinity,
  });
}

export function useSetTheme() {
  return useMutation({
    mutationFn: (theme: Theme) => Appearance.setTheme(theme),
    // 先切换显示，失败时退回
    onMutate: (theme) => {
      const prev = queryClient.getQueryData<Theme>(keys.theme);
      queryClient.setQueryData(keys.theme, theme);
      return { prev };
    },
    onError: (_err, _theme, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(keys.theme, ctx.prev);
    },
  });
}
