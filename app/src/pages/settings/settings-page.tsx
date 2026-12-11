import { useCallback } from "react";
import { getRouteApi, useMatches, useNavigate, useRouter } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowRightLeft,
  Bell,
  BellRing,
  CircleArrowUp,
  Boxes,
  Clock,
  DatabaseBackup,
  FolderTree,
  KeyRound,
  MonitorSmartphone,
  Palette,
  Send,
  Server,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { IconButton } from "@/components/ui/icon-button";
import { ListRow } from "@/components/ui/list-row";
import { Tabs } from "@/components/ui/tabs";
import { useReachable } from "@/lib/api";
import { useConnection } from "@/lib/connection";
import { useDesktopLayout } from "@/lib/platform";
import { useSettings } from "@/lib/queries";
import type { SettingsSection } from "@/lib/search-params";
import { useChannels } from "@/lib/channels";
import { updateStatusText, useUpdates } from "@/lib/updates";
import { Group } from "./group";
import { backupStatusText, useBackups } from "./settings-data";
import {
  ConnectionSection,
  DataSection,
  NoChargeRow,
  PreferencesSection,
  RemindersSection,
  SignOutRow,
  ThemeControl,
  TokensSection,
  UpdatesSection,
  useDevices,
  useGlobalRules,
  useTokens,
} from "./sections";

// 设置（桌面 /settings）和「我的」（手机 /me）共用。
// 桌面：按常用程度排的页签（提醒 / MCP 令牌 / 连接与设备 / 偏好 / 数据 / 版本与更新），内容在栏内滚动。
// 手机：「我的」是分组的设置行，第二行只写状态；点进去是对应分组（?section=，返回键回到「我的」）。
// 资料（服务与账号、分类与标签、汇率）在手机上从这里进入资料页。

const SECTIONS: { value: SettingsSection; label: string; icon: typeof Bell }[] = [
  { value: "reminders", label: "提醒", icon: BellRing },
  { value: "tokens", label: "MCP 令牌", icon: KeyRound },
  { value: "connection", label: "连接与设备", icon: MonitorSmartphone },
  { value: "preferences", label: "偏好", icon: Palette },
  { value: "data", label: "数据", icon: DatabaseBackup },
  { value: "updates", label: "版本与更新", icon: CircleArrowUp },
];

function SectionBody({ section }: { section: SettingsSection }) {
  switch (section) {
    case "tokens":
      return <TokensSection />;
    case "connection":
      return <ConnectionSection />;
    case "preferences":
      return <PreferencesSection />;
    case "data":
      return <DataSection />;
    case "updates":
      return <UpdatesSection />;
    default:
      return <RemindersSection />;
  }
}

function useSettingsRoute() {
  // /settings 和 /me 共用这个页面，按当前匹配的路由取查询参数
  const matches = useMatches();
  const onMe = matches.some((m) => m.routeId === "/app/me");
  const route = getRouteApi(onMe ? "/app/me" : "/app/settings");
  return { onMe, search: route.useSearch() };
}

export function SettingsPage() {
  const desktop = useDesktopLayout();
  const { onMe, search } = useSettingsRoute();
  const navigate = useNavigate();
  const router = useRouter();
  const to = onMe ? "/me" : "/settings";

  const setSection = useCallback(
    (section: SettingsSection | undefined, push = false) =>
      void navigate({ to, search: { section }, replace: !push }),
    [navigate, to],
  );

  if (desktop) {
    const section = search.section ?? "reminders";
    return (
      <div className="flex h-full min-h-0 flex-col">
        <Tabs
          aria-label="设置"
          value={section}
          onValueChange={(s) => setSection(s)}
          options={SECTIONS}
          idPrefix="settings"
          className="shrink-0 bg-card px-4"
        />
        <div
          role="tabpanel"
          id={`settings-${section}`}
          aria-labelledby={`settings-tab-${section}`}
          className="min-h-0 flex-1 overflow-y-auto"
        >
          <div className="mx-auto max-w-[760px] px-8 py-6">
            <SectionBody section={section} />
          </div>
        </div>
      </div>
    );
  }

  if (search.section) {
    const current = SECTIONS.find((s) => s.value === search.section);
    const back = () => {
      const state = router.history.location.state as { __TSR_index?: number };
      if ((state.__TSR_index ?? 0) > 0) router.history.back();
      else setSection(undefined);
    };
    return (
      <div className="grid gap-4">
        <div className="flex items-center gap-1">
          <IconButton icon={ArrowLeft} label="返回" onClick={back} className="-ml-2" />
          <h2 className="text-[19px] font-bold">{current?.label}</h2>
        </div>
        <SectionBody section={search.section} />
      </div>
    );
  }

  return <MePage open={(s) => setSection(s, true)} />;
}

/** 手机「我的」：分组的设置行，点进去是对应分组。 */
function MePage({ open }: { open: (section: SettingsSection) => void }) {
  const navigate = useNavigate();
  const connection = useConnection();
  const reachable = useReachable();
  const settings = useSettings();
  const devices = useDevices();
  const tokens = useTokens();
  const rules = useGlobalRules();
  const channels = useChannels();
  const backups = useBackups();
  const updates = useUpdates();
  const host = connection.data?.serverUrl.replace(/^https?:\/\//, "") ?? "";
  const library = (tab: "services" | "categories" | "rates") =>
    void navigate({ to: "/library", search: { tab } });

  return (
    <div className="grid gap-5">
      <Group title="资料">
        <ListRow icon={Boxes} title="服务与账号" onClick={() => library("services")} />
        <ListRow icon={FolderTree} title="分类与标签" onClick={() => library("categories")} />
        <ListRow icon={ArrowRightLeft} title="汇率" onClick={() => library("rates")} />
      </Group>
      <Group title="提醒与访问">
        <ListRow
          icon={BellRing}
          title="提醒规则"
          status={rules.data ? `${rules.global.filter((r) => r.enabled).length} 条启用` : undefined}
          onClick={() => open("reminders")}
        />
        <ListRow
          icon={Send}
          title="通知渠道"
          status={
            channels.data ? `${channels.data.filter((c) => c.enabled).length} 个启用` : undefined
          }
          onClick={() => open("reminders")}
        />
        <ListRow
          icon={KeyRound}
          title="MCP 令牌"
          status={
            tokens.data ? `${tokens.data.filter((t) => !t.revoked_at).length} 个可用` : undefined
          }
          onClick={() => open("tokens")}
        />
      </Group>
      <Group title="连接">
        <ListRow
          icon={Server}
          title="服务器"
          status={host}
          trailing={reachable ? <Badge tone="ok">已连接</Badge> : <Badge tone="bad">连不上</Badge>}
          onClick={() => open("connection")}
        />
        <ListRow
          icon={MonitorSmartphone}
          title="本机设备"
          status={
            devices.data
              ? `${devices.data.filter((d) => !d.revoked_at).length} 台已登录`
              : undefined
          }
          onClick={() => open("connection")}
        />
      </Group>
      <Group title="偏好">
        <ListRow
          icon={Clock}
          title="时区与币种"
          status={
            settings.data
              ? `${settings.data.time_zone}，${settings.data.display_currency ?? "不换算"}`
              : undefined
          }
          onClick={() => open("preferences")}
        />
        <div className="px-3 py-2">
          <ThemeControl />
        </div>
        <NoChargeRow />
        <ListRow
          icon={DatabaseBackup}
          title="导出与备份"
          status={backupStatusText(backups.data)}
          onClick={() => open("data")}
        />
      </Group>
      <Group title="关于">
        <ListRow
          icon={CircleArrowUp}
          title="版本与更新"
          status={updateStatusText(updates)}
          onClick={() => open("updates")}
        />
      </Group>
      <Group title="账号">
        <SignOutRow status={connection.data?.device?.name} />
      </Group>
    </div>
  );
}
