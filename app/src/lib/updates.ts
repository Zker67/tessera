import { useSyncExternalStore } from "react";
import { events, Updates, type UpdateCheck, type UpdateState } from "@/mygo";
import { callErrorMessage } from "./connection";
import { notify } from "./toast";

// 自动更新（Windows；Go 侧见 app/updates.go）：启动后按设置自动检查，发现新版本时右上角提示「去更新」「稍后」；
// 设置 →「版本与更新」里能手动检查、改自动检查方式。Android 不能自己更新，到 GitHub 下载新的 APK 覆盖安装。

/** GitHub 发布页：每个版本的 Windows 安装包和 Android APK。 */
export const RELEASES_URL = "https://github.com/Zker67/tessera/releases";

/** 自动检查的方式。 */
export const UPDATE_CHECKS: { value: UpdateCheck; label: string }[] = [
  { value: "launch", label: "启动时检查" },
  { value: "interval", label: "定时检查" },
  { value: "off", label: "不自动检查" },
];

/** 定时检查的间隔（小时），与 Go 侧一致。 */
export const UPDATE_INTERVALS = [1, 6, 24] as const;

export interface UpdatesSnapshot {
  /** Go 给的更新状态；还没读到时为 null */
  update: UpdateState | null;
  /** 上一次手动检查失败的原因 */
  checkError: string;
  /** 手动检查发现已是最新 */
  upToDate: boolean;
}

let snapshot: UpdatesSnapshot = { update: null, checkError: "", upToDate: false };
const listeners = new Set<() => void>();

function set(patch: Partial<UpdatesSnapshot>) {
  snapshot = { ...snapshot, ...patch };
  for (const l of listeners) l();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** 当前的更新状态（随 Go 的 updateChanged 事件变化）。 */
export function useUpdates(): UpdatesSnapshot {
  return useSyncExternalStore(subscribe, () => snapshot);
}

/** 发现新版本时提示一次（每个版本在这次运行里只提示一次）；错过了在设置里也能更新。 */
let prompted = "";

function promptIfFound(update: UpdateState) {
  if (update.phase !== "available" || !update.available) return;
  if (update.available === prompted) return;
  prompted = update.available;
  notify.action(`发现新版本 ${update.available}，更新后自动重新打开`, {
    label: "去更新",
    onClick: installUpdate,
  });
}

let started = false;

/** 读出更新状态并跟随变化；只在 MyGo 里调用一次。手机上只用来显示版本（不能自己更新）。 */
export async function initUpdates() {
  if (started) return;
  started = true;
  events.updateChanged.on((update) => {
    set({ update });
    promptIfFound(update);
  });
  try {
    set({ update: await Updates.state() });
  } catch {
    // 读不到时设置页等事件或手动检查带来状态
  }
}

/** 用户在设置里点「检查更新」。 */
export async function checkForUpdates() {
  set({ checkError: "", upToDate: false });
  try {
    const update = await Updates.check();
    set({ update, upToDate: update.phase === "idle" });
  } catch (error) {
    set({ checkError: callErrorMessage(error) });
  }
}

/** 下载新版本，装好后自动重启；进度经事件更新。 */
export function installUpdate() {
  Updates.install().catch((error: unknown) => notify.error(callErrorMessage(error)));
}

/** 设置行的第二行：现在的版本和更新状态。 */
export function updateStatusText(s: UpdatesSnapshot): string {
  const u = s.update;
  if (!u) return "";
  switch (u.phase) {
    case "checking":
      return `${u.version} · 正在检查…`;
    case "available":
      return `${u.version} · 发现新版本 ${u.available}`;
    case "downloading":
      return `正在更新到 ${u.available}，已下载 ${Math.floor(u.progress * 100)}%`;
    case "restarting":
      return `已更新到 ${u.available}，马上重新打开`;
    case "failed":
      return u.error || "没有更新成功";
    default:
      return s.upToDate ? `${u.version} · 已是最新` : u.version;
  }
}
