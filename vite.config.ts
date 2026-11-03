import { defineConfig } from "vite-plus";

export default defineConfig({
  fmt: {
    // 原始需求包保持原样；迁移文件由 drizzle-kit 生成，不参与格式化；
    // apps/app 是 Flutter 工程，用 dart format / flutter analyze 检查
    ignorePatterns: ["docs/requirements/**", "packages/core/drizzle/**", "apps/app/**"],
  },
  lint: {
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: { "vite-plus/prefer-vite-plus-imports": "error" },
    options: { typeAware: true, typeCheck: true },
  },
  run: {
    cache: true,
  },
});
