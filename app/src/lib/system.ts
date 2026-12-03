import { System } from "@/mygo";
import { ApiError } from "./api";
import { inMyGo } from "./platform";

// 系统能力（Go 的 System 服务，见 app/system.go）：用系统浏览器打开链接、写剪贴板、导出文件。
// 用浏览器直接打开开发服务器时没有 Go，退回到浏览器自己的做法，方便调界面。

/** 用系统默认浏览器打开 http / https 链接。 */
export async function openExternal(url: string): Promise<void> {
  if (!inMyGo) {
    window.open(url, "_blank", "noopener");
    return;
  }
  await System.openURL(url);
}

/** 复制文字到剪贴板。 */
export async function copyText(text: string): Promise<void> {
  if (!inMyGo) {
    await navigator.clipboard.writeText(text);
    return;
  }
  await System.copyText(text);
}

export interface ExportOutcome {
  /** 文件存到的位置；用户取消时为 null */
  saved: string | null;
  name: string;
}

/** 导出全部业务数据：Go 带令牌取 /api/export，再让用户选保存位置（文件名带日期）。 */
export async function exportData(): Promise<ExportOutcome> {
  if (!inMyGo) throw new ApiError(0, "no_runtime", "请在 Tessera 应用里导出", false, {});
  const result = await System.exportData();
  if (result.status >= 400) {
    const err = (result.error as { error?: { code?: string; message?: string } } | undefined)
      ?.error;
    throw new ApiError(
      result.status,
      err?.code ?? "http_error",
      err?.message ?? `导出失败（HTTP ${result.status}）`,
      result.status >= 500,
      {},
    );
  }
  return { saved: result.saved || null, name: result.name };
}
