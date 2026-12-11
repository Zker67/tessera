import { homedir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "mygo-cli";

// Android 正式签名的密钥库放在仓库外，密码只从环境变量 MYGO_ANDROID_KEYSTORE_PASSWORD 读取（MyGo 的约定）。
// 没有设置密码时不配置密钥库，MyGo 改用调试密钥签名并打印警告。详见 README.md 的「Android 正式签名」。
const androidKeystore =
  process.env.TESSERA_ANDROID_KEYSTORE ??
  join(homedir(), ".tessera", "android", "tessera-release.jks");
const androidSigning = process.env.MYGO_ANDROID_KEYSTORE_PASSWORD
  ? { keystore: androidKeystore, keyAlias: "tessera" }
  : {};

export default defineConfig({
  name: "Tessera",
  identifier: "io.github.zker67.tessera",
  version: "0.3.0",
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
  // 图标默认取 resources/icon.png（由 brand/icon.svg 生成，见 brand/README.md）。
  // 安装程序和卸载程序带简体中文界面。
  windows: { installerInclude: "installer.nsh" },
  // Windows 自动更新：从本仓库的 GitHub Releases 读签名过的更新包（app/updates.go）。
  // 私钥不进仓库，打包时经环境变量 MYGO_UPDATER_PRIVATE_KEY 交给 mygo build（见 docs/operations.md「发布新版本」）。
  updates: {
    publicKey: "VL4FlEH/vjhgVmJWXDZs1pHYL8Ks8e7r/RvM5ICwqmU=",
    github: "Zker67/tessera",
    // 不做增量包：发布页只放安装版、便携版和自动更新用的两个文件（scripts/release.sh）
    deltas: 0,
    // 更新说明取仓库根 CHANGELOG.md 里这个版本的一节
    changelog: "../CHANGELOG.md",
  },
  // 手机：`vp run mygo:android` 在模拟器或真机上运行（`mygo devices` 列出设备，
  // `mygo doctor` 检查缺什么）。
  android: {
    // Android 8.0 及以上的启动器图标：前景层叠在墨色底上；旧系统用 resources/icon.png
    adaptiveIcon: { foreground: "brand/icon-foreground.png", background: "#29383C" },
    ...androidSigning,
  },
});
