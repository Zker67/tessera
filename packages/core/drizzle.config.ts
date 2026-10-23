import { defineConfig } from "drizzle-kit";

// 只用于生成迁移 SQL（drizzle-kit generate）；运行时迁移在 openDatabase 中执行
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
});
