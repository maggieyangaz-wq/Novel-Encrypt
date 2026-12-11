#!/usr/bin/env bash
# 安卓安装 / 启动 / 覆盖升级测试（在已启动的模拟器上运行）。思路来自大肥鱼仓库的 upgrade-test.sh。
#   0. 检查 APK：界面文件已打包、没有网页版专用的离线缓存脚本、不申请联网等任何权限
#   1. 有上一正式版时：先装上一版，再覆盖安装本版本（真实升级路径）；否则直接安装本版本
#   2. 启动并检查：进程在运行、没有崩溃、界面能显示
#   3. 用同一签名的「下一版本」测试包覆盖升级，确认今后的新版本都能覆盖安装
#   4. 降级安装必须被系统拒绝
# 用法：scripts/android/install-test.sh <本版本.apk> <下一版本测试.apk> <输出目录> [上一正式版.apk] [--require-ui]
#   --require-ui：界面必须真正显示出来（最新安卓用）；不加时，系统自带 WebView 过旧只记一条说明
set -euo pipefail
current="$1"
next="$2"
out="$3"
previous="${4:-}"
require_ui="${5:-}"
pkg=com.novelencrypt.app
mkdir -p "$out"
build_tools="$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)"
api="$(adb shell getprop ro.build.version.sdk | tr -d '\r')"

apk_version() { "$build_tools/aapt2" dump badging "$1" | sed -n "s/^package: .*versionName='\([^']*\)'.*/\1/p"; }
installed_field() { adb shell dumpsys package "$pkg" | tr -d '\r' | sed -n "s/^ *$1=//p" | head -1; }

# 0. APK 内容
files="$(unzip -Z1 "$current")"
grep -qx 'assets/public/index.html' <<<"$files" || { echo "::error::APK 里缺少界面文件 assets/public/index.html"; exit 1; }
if grep -qx 'assets/public/sw.js' <<<"$files"; then echo "::error::APK 不应包含网页版的离线缓存脚本 sw.js"; exit 1; fi
permissions="$("$build_tools/aapt2" dump permissions "$current" | grep -E '^uses-permission' || true)"
# 安卓 13 起构建工具会自动加一条应用内部用的 DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION，这不是要用户授权的权限
unexpected="$(grep -v 'DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION' <<<"$permissions" || true)"
if [ -n "$unexpected" ]; then
  echo "::error::APK 不应申请权限，实际：$unexpected"
  exit 1
fi
echo "✓ APK 内容正常：界面已打包，不申请联网、存储等权限（$(du -k "$current" | cut -f1) KB）"

install_apk() {
  local apk="$1" label="$2" result expected installed
  echo "→ 安装 $label：$(basename "$apk")（$(apk_version "$apk")）"
  result="$(adb install -r "$apk" 2>&1 | tr -d '\r' || true)"
  echo "$result"
  grep -q '^Success' <<<"$result" || { echo "::error::安装 $label 失败（API $api）：$result"; exit 1; }
  expected="$(apk_version "$apk")"
  installed="$(installed_field versionName)"
  [ "$installed" = "$expected" ] || { echo "::error::安装后版本为 $installed，期望 $expected"; exit 1; }
}

launch_and_check() { "$(dirname "$0")/launch-check.sh" "$pkg" "$1" "$out" "$require_ui"; }
adb uninstall "$pkg" >/dev/null 2>&1 || true
if [ -n "$previous" ] && [ -f "$previous" ]; then
  install_apk "$previous" "上一正式版"
  launch_and_check previous
  first="$(installed_field firstInstallTime)"
  install_apk "$current" "本版本（覆盖升级）"
  [ "$(installed_field firstInstallTime)" = "$first" ] || { echo "::error::覆盖升级后 firstInstallTime 变了，不是原地升级"; exit 1; }
  echo "✓ 上一正式版 → 本版本 覆盖升级成功"
else
  install_apk "$current" "本版本"
fi
launch_and_check current

first="$(installed_field firstInstallTime)"
install_apk "$next" "下一版本测试包（覆盖升级）"
[ "$(installed_field firstInstallTime)" = "$first" ] || { echo "::error::覆盖升级后 firstInstallTime 变了，不是原地升级"; exit 1; }
launch_and_check next
echo "✓ 本版本 → 下一版本 覆盖升级成功"

downgrade="$(adb install -r "$current" 2>&1 | tr -d '\r' || true)"
if grep -q '^Success' <<<"$downgrade"; then echo "::error::降级安装没有被拒绝"; exit 1; fi
echo "✓ 降级安装被拒绝：$(grep -o 'INSTALL_FAILED_[A-Z_]*' <<<"$downgrade" | head -1 || true)"
echo "✓ 安装测试通过（API $api）"
