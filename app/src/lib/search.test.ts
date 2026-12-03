import { expect, test } from "vite-plus/test";
import { looseMatch, normalizeText } from "./search";

test("宽松匹配忽略空格、大小写、全角和标点", () => {
  expect(normalizeText("Ｃｌａｕｄｅ Pro·年付")).toBe("claudepro年付");
  expect(looseMatch("Claude Pro", "claudepro")).toBe(true);
  expect(looseMatch("Claude Pro", "PRO  claude")).toBe(true);
  expect(looseMatch(["Lumen AI", null, "写作"], "lumen 写作")).toBe(true);
  expect(looseMatch("Lumen AI", "Notion")).toBe(false);
  expect(looseMatch("任何", "  ")).toBe(true);
});
