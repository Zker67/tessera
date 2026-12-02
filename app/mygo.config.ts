import { defineConfig } from "mygo-cli";

export default defineConfig({
  name: "Tessera",
  identifier: "io.github.zker67.tessera",
  version: "0.1.0",
  // `mygo dev` 运行 devCommand 并加载 devUrl；`mygo build` 运行 buildCommand，
  // 把 frontendDist 打进应用。两条命令都经由 `vp run mygo:*` 启动，node_modules/.bin 在 PATH 上。
  devUrl: "http://localhost:5175",
  devCommand: "vp dev",
  buildCommand: "vp run build",
  frontendDist: "dist",
  bindings: "src/mygo.ts",
  out: "build",
  // resources/ 里的目录说明不随应用分发
  resourcesExclude: ["README.md"],
  // 手机：`vp run mygo:android` 在模拟器或真机上运行（`mygo devices` 列出设备，
  // `mygo doctor` 检查缺什么）。签名密钥库放在仓库外，G6 再配。
  android: {},
});
