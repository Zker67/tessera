import { defineConfig } from "vite-plus";

export default defineConfig({
  fmt: {
    // 原始需求包保持原样；迁移文件由 drizzle-kit 生成、客户端绑定由 mygo generate 生成，不参与格式化
    ignorePatterns: ["docs/requirements/**", "packages/core/drizzle/**", "app/src/mygo.ts"],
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
