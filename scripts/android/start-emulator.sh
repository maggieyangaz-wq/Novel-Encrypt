#!/usr/bin/env bash
# 在 GitHub Actions 的 Ubuntu 运行器上启动无界面安卓模拟器（需要 KVM）。改编自大肥鱼仓库的同名脚本。
# 用法：scripts/android/start-emulator.sh <API 级别 | latest>
#   latest：用 Google 目前提供的最新安卓系统镜像（google_apis x86_64），日志里会写明是安卓几
set -euo pipefail
want="${1:-30}"
target=google_apis
arch=x86_64
sdkmanager="$(ls "$ANDROID_HOME"/cmdline-tools/*/bin/sdkmanager | sort -V | tail -1)"
avdmanager="$(dirname "$sdkmanager")/avdmanager"
yes 2>/dev/null | "$sdkmanager" --licenses >/dev/null 2>&1 || true

if [ "$want" = latest ]; then
  # 例如 system-images;android-36;google_apis;x86_64 或 system-images;android-37.0;google_apis;x86_64
  platform="$("$sdkmanager" --list 2>/dev/null | grep -oE "system-images;android-[0-9]+(\.[0-9]+)?;${target};${arch}" \
    | sed -E 's/^system-images;android-([^;]+);.*/\1/' | sort -uV | tail -1)"
  [ -n "$platform" ] || { echo "::error::找不到可用的安卓系统镜像"; exit 1; }
else
  platform="$want"
fi
image="system-images;android-${platform};${target};${arch}"
name="ne-api${platform//./-}"

# 允许当前用户使用 KVM 硬件加速
if [ -e /dev/kvm ]; then
  echo 'KERNEL=="kvm", GROUP="kvm", MODE="0666", OPTIONS+="static_node=kvm"' | sudo tee /etc/udev/rules.d/99-kvm4all.rules >/dev/null
  sudo udevadm control --reload-rules
  sudo udevadm trigger --name-match=kvm
fi

log="${RUNNER_TEMP:-/tmp}/emulator-${name}.log"
fail() {
  echo "::error::$1"
  echo "---- emulator log ----"
  tail -80 "$log" 2>/dev/null || true
  exit 1
}

echo "→ 安装 $image"
# 下载偶尔断线：没装上就再下一次
for attempt in 1 2 3; do
  yes 2>/dev/null | timeout 900 "$sdkmanager" --install "emulator" "platform-tools" "$image" | grep -vE '^\[=*\s*\]|^$' | tail -5 || true
  [ -d "$ANDROID_HOME/system-images/android-${platform}/${target}/${arch}" ] && break
  [ "$attempt" -lt 3 ] || fail "系统镜像 $image 安装失败（试了 3 次）"
  echo "::warning::系统镜像 $image 第 ${attempt} 次没装上，30 秒后重试"
  sleep 30
done
export ANDROID_AVD_HOME="${ANDROID_AVD_HOME:-$HOME/.android/avd}"
mkdir -p "$ANDROID_AVD_HOME"
echo no | "$avdmanager" create avd --force -n "$name" -k "$image" -p "$ANDROID_AVD_HOME/${name}.avd" || fail "创建 AVD 失败"
# 常见手机屏幕尺寸，便于截图检查；数据分区加到 6 GB（新版系统镜像默认的分区装完系统后放不下 APK）
cat >> "$ANDROID_AVD_HOME/${name}.avd/config.ini" <<'CONFIG'
hw.lcd.width=1080
hw.lcd.height=2400
hw.lcd.density=420
hw.keyboard=yes
disk.dataPartition.size=6G
CONFIG

export PATH="$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools:$PATH"
emulator -accel-check || true
boot() {
  echo "→ 启动模拟器 $name $*"
  nohup emulator -avd "$name" -no-window -no-audio -no-boot-anim -no-snapshot \
    -gpu swiftshader_indirect -camera-back none -camera-front none -memory 6144 -partition-size 6144 "$@" \
    >"$log" 2>&1 &
  local emulator_pid=$!
  local deadline=$((SECONDS + 600))
  until [ "$(timeout 10 adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ]; do
    if ! kill -0 "$emulator_pid" 2>/dev/null; then echo "模拟器进程已退出"; return 1; fi
    if [ $SECONDS -gt $deadline ]; then echo "模拟器启动超时"; return 1; fi
    sleep 5
  done
}
# 模拟器偶尔第一次起不来，清空数据再试一次；两次都不行才算失败
if ! boot; then
  echo "::warning::模拟器第一次没启动起来，清空数据重试一次"
  tail -40 "$log" 2>/dev/null || true
  "$(dirname "$0")/stop-emulator.sh"
  boot -wipe-data || fail "模拟器 $name 两次都没启动起来"
fi
"$(dirname "$0")/wait-ready.sh" 300 || fail "模拟器 $name 系统服务一直没有就绪"
# 新版系统镜像在 swiftshader 软件渲染下，手势导航条的区域取色会让 surfaceflinger 崩溃（Gralloc5Mapper::lock），
# 连带系统服务重启。改成三键导航就不再取色；这只是模拟器的图形问题，真机不受影响
if adb shell cmd overlay list 2>/dev/null | grep -q 'com.android.internal.systemui.navbar.threebutton'; then
  adb shell cmd overlay enable-exclusive --category com.android.internal.systemui.navbar.threebutton || true
  sleep 5
  "$(dirname "$0")/wait-ready.sh" 300 || fail "模拟器 $name 系统服务一直没有就绪"
fi
# 关闭动画、保持亮屏、解锁，不弹系统应用的无响应对话框
setup_device() {
  adb shell settings put global window_animation_scale 0 \
    && adb shell settings put global transition_animation_scale 0 \
    && adb shell settings put global animator_duration_scale 0 \
    && adb shell svc power stayon true
}
# 新版系统镜像就绪之后系统服务偶尔还会再重启一次（「Can't find service: settings」），
# 这时等系统恢复再设置，最多试 3 次
for attempt in 1 2 3; do
  if setup_device; then break; fi
  [ "$attempt" -lt 3 ] || fail "模拟器 $name 系统设置三次都没写进去"
  echo "::warning::模拟器 $name 系统服务暂时不可用，等恢复后重新设置（第 $attempt 次）"
  sleep 5
  "$(dirname "$0")/wait-ready.sh" 300 || fail "模拟器 $name 系统服务一直没有就绪"
done
adb shell settings put global hide_error_dialogs 1 || true
adb shell settings put secure anr_show_background 0 || true
adb shell input keyevent 82 || true
release="$(adb shell getprop ro.build.version.release | tr -d '\r')"
sdk="$(adb shell getprop ro.build.version.sdk | tr -d '\r')"
webview="$(adb shell dumpsys webviewupdate | sed -n 's/.*Current WebView package (name, version): //p' | tr -d '\r')"
free="$(adb shell df -h /data | tail -1 | awk '{print $4}' | tr -d '\r')"
echo "✓ 模拟器已启动：安卓 ${release}（API ${sdk}），WebView ${webview}，可用空间 ${free}"
[ -n "${GITHUB_STEP_SUMMARY:-}" ] && echo "- 模拟器：安卓 ${release}（API ${sdk}），WebView ${webview}" >> "$GITHUB_STEP_SUMMARY"
exit 0
