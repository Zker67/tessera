import { describe, expect, test } from "vite-plus/test";
import { channelLabel, parseHeaders } from "./channels";
import type { NotificationChannel } from "./types";

describe("通知渠道", () => {
  test("请求头按「名称: 值」每行一个解析，空行跳过，值里可以有冒号", () => {
    expect(parseHeaders("Authorization: Bearer a:b\n\n  X-Env:prod  ")).toEqual({
      ok: true,
      value: { Authorization: "Bearer a:b", "X-Env": "prod" },
    });
    expect(parseHeaders("")).toEqual({ ok: true, value: {} });
    expect(parseHeaders("X-A: 1\n没有冒号")).toEqual({
      ok: false,
      error: "第 2 行应为「名称: 值」",
    });
    expect(parseHeaders(": 值")).toMatchObject({ ok: false });
  });

  test("提醒任务的渠道显示成渠道名：站内、已删除、未加载", () => {
    const channels = [{ id: "ch_1", name: "我的 TG" }] as NotificationChannel[];
    expect(channelLabel("in_app", undefined)).toBe("站内");
    expect(channelLabel("ch_1", channels)).toBe("我的 TG");
    expect(channelLabel("ch_gone", channels)).toBe("已删除的渠道");
    expect(channelLabel("ch_1", undefined)).toBe("通知渠道");
  });
});
