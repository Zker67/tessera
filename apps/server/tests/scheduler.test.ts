import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import { createCtx, createRecord, listReminderJobs, OWNER, retryReminderJob } from "@tessera/core";
import { ntfyDeliver, runSchedulerTick } from "../src/scheduler.ts";
import { startServer, type TestServer } from "./helpers.ts";

// 用一个真实的本地 HTTP 服务充当 ntfy，可以切换成功 / 失败
let ntfy: Server;
let ntfyUrl: string;
let ntfyMode: "ok" | "fail" = "fail";
const received: { url: string; body: string }[] = [];

let s: TestServer;

beforeAll(async () => {
  ntfy = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      if (ntfyMode === "fail") {
        res.statusCode = 503;
        return res.end("unavailable");
      }
      received.push({ url: req.url!, body });
      res.end("{}");
    });
  }).listen(0, "127.0.0.1");
  await new Promise<void>((r) => ntfy.once("listening", r));
  ntfyUrl = `http://127.0.0.1:${(ntfy.address() as AddressInfo).port}/tessera-test`;
  s = await startServer({ NTFY_URL: ntfyUrl });
});
afterAll(async () => {
  await s.close();
  await new Promise<void>((r) => ntfy.close(() => r()));
});

describe("提醒调度与 ntfy", () => {
  test("AC-023 / AC-024：服务端调度发送提醒，渠道失败可追踪并在恢复后重试成功", async () => {
    const ctx = createCtx(s.handle, OWNER);
    const svc = createRecord(ctx, "services", { name: "调度服务" });
    // 已经进入提醒窗口的到期事件：明天到期
    const tomorrow = Temporal.Now.plainDateISO("Asia/Shanghai").add({ days: 1 }).toString();
    const sub = createRecord(ctx, "subscriptions", {
      service_id: svc.id,
      usage_status: "active",
      end_at: tomorrow,
    });
    createRecord(ctx, "reminder_rules", {
      subscription_id: sub.id,
      event_type: "expiry",
      lead_days: 3,
      channel: "ntfy",
    });

    const deliver = ntfyDeliver(s.config);
    const first = await runSchedulerTick(s.handle, deliver);
    expect(first).toEqual({ sent: 0, failed: 1 });
    let job = listReminderJobs(ctx, { subscription_id: sub.id }).find((j) => j.channel === "ntfy")!;
    expect([job.status, job.last_error]).toEqual(["failed", "ntfy 返回 HTTP 503"]);

    // 渠道恢复，手动重试
    ntfyMode = "ok";
    retryReminderJob(ctx, job.id);
    const second = await runSchedulerTick(s.handle, deliver);
    expect(second).toEqual({ sent: 1, failed: 0 });
    job = listReminderJobs(ctx, { subscription_id: sub.id }).find((j) => j.channel === "ntfy")!;
    expect(job.status).toBe("sent");
    expect(received).toHaveLength(1);
    expect(new URL(received[0]!.url, "http://x").searchParams.get("title")).toBe(
      "Tessera · 服务到期",
    );
    expect(received[0]!.body).toContain(tomorrow);

    // 再次调度不会重复发送同一事件
    const third = await runSchedulerTick(s.handle, deliver);
    expect(third).toEqual({ sent: 0, failed: 0 });
    expect(received).toHaveLength(1);
  });

  test("站内提醒到时间即视为送达，界面可确认处理", async () => {
    const ctx = createCtx(s.handle, OWNER);
    const svc = createRecord(ctx, "services", { name: "站内提醒服务" });
    const tomorrow = Temporal.Now.plainDateISO("Asia/Shanghai").add({ days: 1 }).toString();
    const sub = createRecord(ctx, "subscriptions", {
      service_id: svc.id,
      usage_status: "active",
      end_at: tomorrow,
    });
    await runSchedulerTick(s.handle, ntfyDeliver(s.config));
    const res = await s.api(`/api/reminder-jobs?subscription_id=${sub.id}&status=sent`);
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0].channel).toBe("in_app");
    const ack = await s.api(`/api/reminder-jobs/${res.body.items[0].id}/acknowledge`, {
      method: "POST",
    });
    expect(ack.body.acknowledged_at).toBeTruthy();
  });
});
