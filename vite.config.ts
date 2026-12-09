import { defineConfig } from "vite-plus";

export default defineConfig({
  fmt: {
    // 原始需求包保持原样；客户端绑定由 mygo generate 生成、预设目录由 tools/presets/gen 生成，不参与格式化
    ignorePatterns: ["docs/requirements/**", "app/src/mygo.ts", "internal/presets/catalog.json"],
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
