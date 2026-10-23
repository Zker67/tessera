import { defineConfig } from "vite-plus";

// 内部包：直接以 src/*.ts 被 apps/server 与 apps/web 引用，不单独打包
export default defineConfig({});
