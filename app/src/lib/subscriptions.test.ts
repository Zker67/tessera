import { expect, test } from "vite-plus/test";
import { STATUS_FILTERS, dirLabel } from "./subscriptions";
import type { StatusCounts } from "./types";

const counts: StatusCounts = {
  all: 9,
  usage_status: {
    pending_claim: 1,
    pending_activation: 2,
    trial: 1,
    active: 3,
    paused: 0,
    expired: 1,
    revoked: 1,
    unknown: 0,
  },
  needs_attention: 4,
};

const filter = (value: string) => STATUS_FILTERS.find((f) => f.value === value)!;

test("状态胶囊：服务端筛选参数与 status_counts 的数量对应", () => {
  expect(filter("all").query).toEqual({});
  expect(filter("all").count(counts)).toBe(9);
  expect(filter("active").query).toEqual({ usage_status: "active" });
  expect(filter("active").count(counts)).toBe(3);
  // 待激活 = 待领取 + 待激活
  expect(filter("pending").query).toEqual({ usage_status_in: "pending_activation,pending_claim" });
  expect(filter("pending").count(counts)).toBe(3);
  // 已到期只看 expired，不含 revoked
  expect(filter("expired").count(counts)).toBe(1);
});

test("需核对：与首页数量同一口径（服务端 needs_attention），不看可用性", () => {
  expect(filter("review").query).toEqual({ needs_attention: true });
  expect(filter("review").count(counts)).toBe(4);
});

test("排序方向说明：月均金额默认高到低", () => {
  expect(dirLabel("monthly", "desc")).toBe("高 → 低");
  expect(dirLabel("monthly", "asc")).toBe("低 → 高");
});
