#!/usr/bin/env bash
# 带签名打包当前版本（Windows + Android），上传到 GitHub 的草稿 Release。
# 发布页只放安装版、便携版、Android APK 和 Windows 自动更新用的两个文件。步骤见 docs/operations.md「发布新版本」。
set -euo pipefail
cd "$(dirname "$0")/.."

repo="Zker67/tessera"
version=$(sed -n 's/^  version: "\(.*\)",\r\{0,1\}$/\1/p' app/mygo.config.ts)
tag="v$version"
key="${TESSERA_UPDATE_KEY:-$APPDATA/mygo/update-keys/tessera/mygo-update.key}"
android_env="${TESSERA_ANDROID_ENV:-$HOME/.tessera/android/tessera-release.env}"
vp="$PWD/node_modules/.bin/vp"

fail() { echo "release: $*" >&2; exit 1; }
[ -n "$version" ] || fail "读不到 app/mygo.config.ts 的 version"
[ -z "$(git status --porcelain)" ] || fail "工作区有没提交的改动"
git ls-remote --exit-code --tags origin "refs/tags/$tag" >/dev/null || fail "远端没有标签 $tag，先推送"
[ "$(git rev-parse "$tag^{commit}")" = "$(git rev-parse HEAD)" ] || fail "$tag 不是当前提交"
[ -f "$key" ] || fail "找不到更新私钥：$key"
[ -f "$android_env" ] || fail "找不到 Android 签名密码文件：$android_env"
notes=$(awk -v head="## $version" '{ sub(/\r$/, "") } $0 == head { on = 1; next } /^## / { on = 0 } on' CHANGELOG.md)
[ -n "$(echo "$notes" | tr -d '[:space:]')" ] || fail "CHANGELOG.md 里没有 ## $version 这一节"

# Windows：带更新私钥打包，生成安装包、程序和自动更新用的两个文件
(cd app && MYGO_UPDATER_PRIVATE_KEY="$(cat "$key")" "$vp" run mygo:build)
# Android：正式签名（密码只经环境变量交给 MyGo）；没拿到密码会退回调试签名，这里拦下
android_log=$(mktemp)
(cd app && set -a && . "$android_env" && set +a && "$vp" run mygo:build:android) | tee "$android_log"
! grep -qi "debug key" "$android_log" || fail "Android 用了调试签名，检查 $android_env"
rm -f "$android_log"

src="app/build/windows-amd64"
out="app/build/release"
setup="$out/Tessera-$version-Setup.exe"
portable="$out/Tessera-$version-Portable.zip"
apk="$out/Tessera-$version-Android.apk"
archive="$src/tessera-$version-windows-amd64.tar.gz"
manifest="$src/update-windows-amd64.json"
[ -f "$archive" ] && [ -f "$manifest" ] || fail "没有生成更新包，检查私钥"
[ -f "app/build/android/tessera-$version.apk" ] || fail "没有生成 APK"

rm -rf "$out"
mkdir -p "$out/Tessera"
cp "$src/tessera-setup-$version-amd64.exe" "$setup"
cp "app/build/android/tessera-$version.apk" "$apk"
cp "$src/Tessera.exe" "$src/icon.png" "$out/Tessera/"
# Windows 自带的 tar 能打 zip（Git Bash 里的 tar 不能）。
(cd "$out" && "$SYSTEMROOT/System32/tar.exe" -a -c -f "$(basename "$portable")" "Tessera")
rm -rf "$out/Tessera"

body="**下载**：Windows 安装版 \`Tessera-$version-Setup.exe\`（装在当前用户目录，不需要管理员权限，之后自动更新）；便携版 \`Tessera-$version-Portable.zip\`（解压后运行 \`Tessera.exe\`）；Android \`Tessera-$version-Android.apk\`（覆盖安装旧版本，登录和设置都会保留）。客户端要连自己部署的服务端，见 [deploy/README.md](https://github.com/$repo/blob/$tag/deploy/README.md)。另外两个文件是 Windows 自动更新用的，不用下载。

## 更新内容
$notes"

gh release create "$tag" --repo "$repo" --draft --verify-tag --title "Tessera $version" --notes "$body" \
  "$setup#Windows 安装版（推荐）" \
  "$portable#Windows 便携版（解压即用）" \
  "$apk#Android 安装包" \
  "$archive#自动更新用，不用下载" \
  "$manifest#自动更新用，不用下载"

echo "草稿已创建。检查后发布：gh release edit $tag --repo $repo --draft=false --latest"
