import { expect, test } from "vite-plus/test";
import type { UpdateState } from "@/mygo";
import { updateStatusText } from "./updates";

const state = (over: Partial<UpdateState>): UpdateState => ({
  version: "0.2.0",
  enabled: true,
  phase: "idle",
  available: "",
  progress: 0,
  error: "",
  ...over,
});

test("版本与更新的状态文字", () => {
  const snap = (over: Partial<UpdateState>, upToDate = false) => ({
    update: state(over),
    checkError: "",
    upToDate,
  });
  expect(updateStatusText({ update: null, checkError: "", upToDate: false })).toBe("");
  expect(updateStatusText(snap({}))).toBe("0.2.0");
  expect(updateStatusText(snap({}, true))).toBe("0.2.0 · 已是最新");
  expect(updateStatusText(snap({ phase: "checking" }))).toBe("0.2.0 · 正在检查…");
  expect(updateStatusText(snap({ phase: "available", available: "0.3.0" }))).toBe(
    "0.2.0 · 发现新版本 0.3.0",
  );
  expect(
    updateStatusText(snap({ phase: "downloading", available: "0.3.0", progress: 0.426 })),
  ).toBe("正在更新到 0.3.0，已下载 42%");
  expect(updateStatusText(snap({ phase: "failed", error: "没有更新成功" }))).toBe("没有更新成功");
});
