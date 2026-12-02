import { Monitor, Moon, Sun, type LucideIcon } from "lucide-react";
import type { Theme } from "@/mygo";
import { IconButton } from "@/components/ui/icon-button";
import { notify } from "@/lib/toast";
import { callErrorMessage } from "@/lib/connection";
import { useSetTheme, useTheme } from "@/lib/theme";

// 顶栏里的外观切换：跟随系统 → 浅色 → 深色，循环；当前状态写在 tooltip 里。设置页另有三段选择。

const CYCLE: Record<Theme, { next: Theme; label: string; icon: LucideIcon }> = {
  system: { next: "light", label: "外观：跟随系统", icon: Monitor },
  light: { next: "dark", label: "外观：浅色", icon: Sun },
  dark: { next: "system", label: "外观：深色", icon: Moon },
};

export function ThemeButton({ className }: { className?: string }) {
  const theme = useTheme();
  const setTheme = useSetTheme();
  const at = CYCLE[theme.data ?? "system"];
  return (
    <IconButton
      icon={at.icon}
      label={at.label}
      className={className}
      onClick={() =>
        setTheme.mutate(at.next, { onError: (err) => notify.error(callErrorMessage(err)) })
      }
    />
  );
}
