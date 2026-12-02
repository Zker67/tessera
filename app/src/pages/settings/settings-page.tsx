import { useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Database, LogOut, MonitorSmartphone, Monitor, Moon, Server, Sun } from "lucide-react";
import type { Theme } from "@/mygo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { ListRow } from "@/components/ui/list-row";
import { Segmented } from "@/components/ui/segmented";
import { useReachable } from "@/lib/api";
import { callErrorMessage, useConnection, useSignOut } from "@/lib/connection";
import { localDate } from "@/lib/format";
import { useDesktopLayout } from "@/lib/platform";
import { THEMES, useSetTheme, useTheme } from "@/lib/theme";
import { notify } from "@/lib/toast";

// 设置（桌面 /settings）和「我的」（手机 /me）共用：G4 先做服务器与本机设备、外观、退出登录；
// 提醒规则、MCP 令牌、ntfy、导出与备份，以及手机上的服务与账号、分类与标签在 G5 做。
// 设置行第二行只写状态（components/ui/list-row.tsx）。

const THEME_ICONS: Record<Theme, typeof Sun> = { system: Monitor, light: Sun, dark: Moon };

const PLATFORM_LABELS: Record<string, string> = {
  windows: "Windows",
  android: "Android",
  other: "其他",
};

export function SettingsPage() {
  const desktop = useDesktopLayout();
  const navigate = useNavigate();
  const connection = useConnection();
  const reachable = useReachable();
  const theme = useTheme();
  const setTheme = useSetTheme();
  const signOut = useSignOut();
  const [confirming, setConfirming] = useState(false);

  const state = connection.data;
  const device = state?.device;
  const host = state?.serverUrl.replace(/^https?:\/\//, "") ?? "";

  async function doSignOut() {
    try {
      const result = await signOut.mutateAsync();
      if (!result.revoked) notify.info("已退出登录；服务器连不上，这台设备的令牌没有吊销");
      void navigate({ to: "/setup", replace: true });
    } catch (err) {
      notify.error(callErrorMessage(err));
      throw err;
    }
  }

  return (
    <div className={desktop ? "h-full overflow-y-auto" : undefined}>
      <div className="mx-auto grid max-w-[720px] gap-5 desk:px-8 desk:py-6">
        <Section title="服务器与本机设备">
          <ListRow
            icon={Server}
            title="服务器"
            status={host}
            trailing={
              reachable ? <Badge tone="ok">已连接</Badge> : <Badge tone="bad">连不上</Badge>
            }
          />
          <ListRow
            icon={MonitorSmartphone}
            title={device?.name ?? "本机设备"}
            status={
              device
                ? `${PLATFORM_LABELS[device.platform] ?? device.platform} · ${localDate(device.created_at) ?? ""} 登录`
                : undefined
            }
          />
        </Section>

        <Section title="外观">
          <div className="px-3 py-2">
            <Segmented
              aria-label="外观"
              value={theme.data ?? "system"}
              onValueChange={(value) =>
                setTheme.mutate(value, { onError: (err) => notify.error(callErrorMessage(err)) })
              }
              options={THEMES.map((t) => ({ ...t, icon: THEME_ICONS[t.value] }))}
            />
          </div>
        </Section>

        {!desktop && (
          <Section title="资料">
            <ListRow
              icon={Database}
              title="资料"
              onClick={() => void navigate({ to: "/library" })}
            />
          </Section>
        )}

        <div>
          <Button icon={LogOut} onClick={() => setConfirming(true)}>
            退出登录
          </Button>
        </div>
      </div>

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="退出登录？"
        consequence="这台设备的访问令牌会被吊销，再次使用要重新输入访问密码。服务器上的数据不受影响。"
        confirmLabel="退出登录"
        confirmIcon={LogOut}
        onConfirm={doSignOut}
      />
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-1.5">
      <h2 className="px-1 text-[13px] font-medium text-ink-3">{title}</h2>
      <div className="grid rounded-[16px] bg-card p-1">{children}</div>
    </section>
  );
}
