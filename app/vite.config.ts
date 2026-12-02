import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, lazyPlugins } from "vite-plus";

export default defineConfig({
  plugins: lazyPlugins(() => [react(), tailwindcss()]),
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  build: {
    // 页面打包进应用、从本机读取，不走网络，单个文件大一些没关系
    chunkSizeWarningLimit: 1500,
  },
  server: {
    // `mygo dev` 加载这个地址（mygo.config.ts 的 devUrl）；5173 留给 apps/web
    port: 5175,
    strictPort: true,
    // 开发版应用和打包产物不属于页面
    watch: { ignored: ["**/.mygo/**", "**/build/**"] },
  },
  run: {
    // MyGo 和 Go 的命令：每次都真正执行，不进 Vite+ 的任务缓存
    tasks: {
      "mygo:dev": { command: "mygo dev", cache: false },
      "mygo:android": { command: "mygo dev -platform android", cache: false },
      "mygo:build": { command: "mygo build", cache: false },
      "mygo:build:android": { command: "mygo build -platform android", cache: false },
      "mygo:generate": { command: "mygo generate", cache: false },
      "mygo:doctor": { command: "mygo doctor", cache: false },
      "go:test": { command: "go test ./...", cache: false },
      "go:vet": { command: "go vet ./...", cache: false },
    },
  },
});
