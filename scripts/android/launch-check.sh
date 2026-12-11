#!/usr/bin/env bash
# 在已启动的模拟器上启动一个已安装的应用并检查：进程在运行、没有崩溃、界面能显示。
# 用法：scripts/android/launch-check.sh <包名> <标签> <输出目录> [--require-ui]
#   --require-ui：界面必须真正显示出来（最新安卓用）；不加时，系统自带 WebView 过旧只记一条说明
# 模拟器的系统服务在测试中自己重启时（新版系统镜像上见过），记下崩溃记录，等系统就绪后重试一次。
set -euo pipefail
pkg="$1"
label_arg="$2"
out="$3"
require_ui="${4:-}"
mkdir -p "$out"
api="$(adb shell getprop ro.build.version.sdk | tr -d '\r')"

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
    started="$(adb shell am start -W -n "$pkg/com.novelencrypt.app.MainActivity" 2>&1 | tr -d '\r' || true)"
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
  # 新版安卓模拟器（软件渲染）上 screencap 会断言失败并让系统进程崩溃重启，只在旧版上截图
  if [ "$api" -lt 33 ]; then adb exec-out screencap -p > "$out/screen-api${api}-$label.png" 2>/dev/null || true; fi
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

launch_and_check "$label_arg"
