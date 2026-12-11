#!/usr/bin/env bash
# 等模拟器的系统服务都就绪：开机完成、软件包服务和 WebView 都能连续两次查到。
# 新版系统镜像上，开机完成之后系统服务有时还会重启一次（「Can't find service: package」）。
#   wait-ready.sh [最长秒数，默认 300]
set -uo pipefail
limit="${1:-300}"
ready=0
deadline=$((SECONDS + limit))
while [ $ready -lt 2 ]; do
  if [ "$(timeout 10 adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ] \
    && timeout 20 adb shell pm path android 2>/dev/null | grep -q '^package:' \
    && timeout 20 adb shell dumpsys webviewupdate 2>/dev/null | grep -q 'Current WebView package (name, version): (.*[0-9]'; then
    ready=$((ready + 1))
  else
    ready=0
  fi
  if [ $SECONDS -gt $deadline ]; then echo "::error::模拟器系统服务 ${limit} 秒内没有就绪"; exit 1; fi
  sleep 10
done
