import { expect, test } from "vite-plus/test";
import { getHealth } from "../src/index.ts";

test("getHealth 返回服务名和 ok 状态", () => {
  expect(getHealth()).toEqual({ status: "ok", service: "tessera" });
});
