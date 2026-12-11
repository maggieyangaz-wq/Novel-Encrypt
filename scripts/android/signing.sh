#!/usr/bin/env bash
# 安卓签名的准备与检查（GitHub Actions 用）。
#   signing.sh setup <release:true|false>
#       从仓库 Actions 密钥准备签名密钥库，供 Gradle 使用：有 ANDROID_KEYSTORE_BASE64 等就用现成的密钥库，
#       否则有 ANDROID_SIGNING_PASSWORD 就由它推出固定的密钥。密钥只写进运行器的临时目录，任务结束即删除，
#       不打印、不进构建产物。没有配置密钥时：正式发版直接失败；其他构建用调试签名（只能测试用）。
#   signing.sh verify <apk> [上一正式版.apk]
#       APK 只能有一个签名证书；有上一正式版时，证书必须与它一致，否则手机上无法覆盖升级。
set -euo pipefail
case "${1:-}" in
  setup)
    release="${2:-false}"
    if [ -n "${ANDROID_KEYSTORE_BASE64:-}" ] && [ -n "${ANDROID_KEYSTORE_PASSWORD:-}" ] && [ -n "${ANDROID_KEY_ALIAS:-}" ]; then
      # 方式一：现成的密钥库文件
      keystore="$RUNNER_TEMP/novel-encrypt-release.keystore"
      printf '%s' "$ANDROID_KEYSTORE_BASE64" | base64 --decode --ignore-garbage > "$keystore"
      {
        echo "NE_KEYSTORE_FILE=$keystore"
        echo "NE_KEYSTORE_PASSWORD=$ANDROID_KEYSTORE_PASSWORD"
        echo "NE_KEY_ALIAS=$ANDROID_KEY_ALIAS"
        echo "NE_KEY_PASSWORD=${ANDROID_KEY_PASSWORD:-$ANDROID_KEYSTORE_PASSWORD}"
        echo "SIGNED=true"
      } >> "$GITHUB_ENV"
      echo "✓ 已配置正式签名（密钥库文件）"
      exit 0
    fi
    if [ -n "${ANDROID_SIGNING_PASSWORD:-}" ]; then
      # 方式二：由一个签名密码推出固定的密钥（scripts/android/derive-keystore.py）
      # 单独的虚拟环境：系统 Python 不允许 pip 直接装包，而且 -I 模式不读用户目录里的包
      venv="$RUNNER_TEMP/novel-encrypt-signing-venv"
      python3 -m venv "$venv"
      scripts/ci/retry.sh 3 "$venv/bin/python" -m pip install --quiet --disable-pip-version-check "cryptography==50.0.1"
      keystore="$RUNNER_TEMP/novel-encrypt-release.p12"
      store_password="$("$venv/bin/python" -I scripts/android/derive-keystore.py "$keystore")"
      echo "::add-mask::$store_password"
      {
        echo "NE_KEYSTORE_FILE=$keystore"
        echo "NE_KEYSTORE_PASSWORD=$store_password"
        echo "NE_KEY_ALIAS=release"
        echo "NE_KEY_PASSWORD=$store_password"
        echo "SIGNED=true"
      } >> "$GITHUB_ENV"
      echo "✓ 已配置正式签名（由签名密码推出）"
      exit 0
    fi
    if [ "$release" = true ]; then
      echo "::error::发版需要安卓签名：请在仓库 Settings → Secrets and variables → Actions 里添加 ANDROID_SIGNING_PASSWORD（32 位以上的随机密码），或者添加现成密钥库用的 ANDROID_KEYSTORE_BASE64、ANDROID_KEYSTORE_PASSWORD、ANDROID_KEY_ALIAS，然后重新运行"
      exit 1
    fi
    echo "::warning::没有配置安卓签名，本次用调试签名（这样的 APK 只能测试用，不能覆盖安装正式版）"
    echo "SIGNED=false" >> "$GITHUB_ENV"
    ;;
  verify)
    apk="$2"
    previous="${3:-}"
    build_tools="$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)"
    digest() {
      "$build_tools/apksigner" verify --print-certs "$1" 2>/dev/null \
        | sed -n 's/^.*certificate SHA-256 digest: //p' | tr -d '[:blank:]' | sort -u
    }
    actual="$(digest "$apk")"
    if [ "$(grep -c . <<<"$actual")" -ne 1 ]; then
      echo "::error::APK 应只有一个签名证书，实际：${actual:-无}"
      exit 1
    fi
    echo "签名证书 SHA-256：$actual"
    if [ -n "$previous" ] && [ -f "$previous" ]; then
      expected="$(digest "$previous")"
      if [ "$actual" != "$expected" ]; then
        echo "::error::签名证书与上一正式版（$expected）不一致，手机上将无法覆盖升级。请检查仓库里的签名密钥（ANDROID_SIGNING_PASSWORD 或 ANDROID_KEYSTORE_BASE64）是否换过"
        exit 1
      fi
      echo "✓ 签名证书与上一正式版一致"
    else
      echo "ℹ︎ 没有上一正式版，跳过证书一致性检查"
    fi
    ;;
  *)
    echo "用法：signing.sh setup <true|false> | verify <apk> [上一正式版.apk]"
    exit 1
    ;;
esac
