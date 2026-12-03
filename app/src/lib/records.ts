import { api } from "./api";
import { invalidateData, notifyError } from "./queries";
import { notify } from "./toast";
import type { EntityType, WriteResult } from "./types";

// 能撤销的写操作：一步完成，提示里给「撤销」（Subnook GL5）。撤销带上操作后拿到的 version，
// 期间别处改过这条记录就会冲突，提示「数据已被修改，刷新后重试」，不会覆盖别人的修改。

interface Target {
  id: string;
  version: number;
}

/** 归档服务、账号或订阅；提示里可以撤销（恢复）。 */
export async function archiveRecord(type: EntityType, row: Target, title: string) {
  const res = await api.remove(type, row.id, row.version, "archive");
  await invalidateData();
  notify.undo(`已归档「${title}」`, () => undoWith(type, row.id, res, "restore"));
  return res;
}

/** 恢复归档；提示里可以撤销（再次归档）。 */
export async function restoreRecord(type: EntityType, row: Target, title: string) {
  const res = await api.remove(type, row.id, row.version, "restore");
  await invalidateData();
  notify.undo(`已恢复「${title}」`, () => undoWith(type, row.id, res, "archive"));
  return res;
}

async function undoWith(
  type: EntityType,
  id: string,
  res: WriteResult,
  mode: "archive" | "restore",
) {
  try {
    await api.remove(type, id, res.version ?? 0, mode);
    await invalidateData();
  } catch (error) {
    notifyError(error, "撤销失败");
  }
}
