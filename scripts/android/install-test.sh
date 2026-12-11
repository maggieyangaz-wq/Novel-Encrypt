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

diagnose() {
  echo "---- 界面文字（$1，API $api）----"
  grep -o 'text="[^"]\+"\|content-desc="[^"]\+"' "$out/ui-api${api}-$1.xml" 2>/dev/null | head -40 || true
  echo "---- logcat（$1，API $api）----"
  grep -iE "$pkg|chromium|AndroidRuntime|Capacitor" "$out/logcat-api${api}-$1.txt" 2>/dev/null | tail -60 || true
  echo "---- 崩溃记录（$1，API $api）----"
  adb logcat -b crash -d 2>/dev/null | tr -d '\r' | tail -80 || true
}

launch_and_check() {
  local label="$1" attempt="${2:-1}" text="" pid="" system_before system_after
  system_before="$(adb shell pidof system_server | tr -d '\r' || true)"
  adb logcat -c || true
  adb shell am force-stop "$pkg" || true
  # 新版系统装完后软件包信息偶尔要过几秒才可查到（会报 Activity does not exist），稍等重试
  local started="" try
  for try in $(seq 1 10); do
    started="$(adb shell am start -W -n "$pkg/.MainActivity" 2>&1 | tr -d '\r' || true)"
    echo "$started"
    grep -q '^Error' <<<"$started" || break
    sleep 3
  done
  if grep -q '^Error' <<<"$started"; then
    echo "::error::启动 $label 失败（API $api）"
    adb shell cmd package resolve-activity --brief -c android.intent.category.LAUNCHER "$pkg" | tr -d '\r' || true
    adb shell dumpsys package "$pkg" | tr -d '\r' | grep -A6 -E 'Activity Resolver|versionName|pkgFlags|enabled' | head -40 || true
    exit 1
  fi
  for i in $(seq 1 20); do
    sleep 3
    pid="$(adb shell pidof "$pkg" | tr -d '\r' || true)"
    rm -f "$out/ui-api${api}-$label.xml"
    adb shell rm -f /sdcard/ui.xml >/dev/null 2>&1 || true
    adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 || true
    adb pull /sdcard/ui.xml "$out/ui-api${api}-$label.xml" >/dev/null 2>&1 || true
    text="$(cat "$out/ui-api${api}-$label.xml" 2>/dev/null || true)"
    if grep -qE "isn't responding|没有响应|无响应" <<<"$text"; then adb shell input keyevent KEYCODE_ENTER || true; continue; fi
    grep -q '故事有边界' <<<"$text" && break
    # 提示文字在页面里一开始就有（4 秒后才显示出来），所以多等几轮再认定界面没能运行
    [ "$i" -ge 5 ] && grep -q '小说加密没能打开' <<<"$text" && break
  done
  adb logcat -d > "$out/logcat-api${api}-$label.txt" || true
  system_after="$(adb shell pidof system_server | tr -d '\r' || true)"
  if [ -z "$pid" ] && [ "$system_after" != "$system_before" ] && [ "$attempt" -lt 2 ]; then
    # 模拟器的系统服务自己重启了，应用跟着被关掉：记下崩溃记录，等系统就绪后再试一次
    echo "::warning::API $api 模拟器的系统服务在测试中重启了（$system_before → $system_after），等它就绪后重试一次"
    adb logcat -b crash -d 2>/dev/null | tr -d '\r' | tail -80 || true
    "$(dirname "$0")/wait-ready.sh" 300 || exit 1
    launch_and_check "$label" 2
    return
  fi
  if [ -z "$pid" ]; then diagnose "$label"; echo "::error::$label 启动后进程不存在（API $api，系统服务 $system_before → $system_after）"; exit 1; fi
  if grep -A5 "FATAL EXCEPTION" "$out/logcat-api${api}-$label.txt" | grep -q "$pkg"; then
    diagnose "$label"; echo "::error::$label 运行时崩溃（API $api）"; exit 1
  fi
  if grep -q '故事有边界' <<<"$text"; then
    echo "✓ $label 界面已显示"
  elif grep -q '小说加密没能打开' <<<"$text"; then
    echo "ℹ︎ API $api 模拟器自带的 WebView 过旧，应用显示了更新 WebView 的提示（真机会通过应用商店更新 WebView）"
    [ -z "$require_ui" ] || { diagnose "$label"; echo "::error::API $api 上应用界面没能运行"; exit 1; }
  elif [ -n "$require_ui" ]; then
    diagnose "$label"; echo "::error::$label 没有检测到应用界面（API $api）"; exit 1
  else
    echo "::warning::$label 没能从界面树读到应用文字（API $api），进程运行正常"
    diagnose "$label"
  fi
}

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
