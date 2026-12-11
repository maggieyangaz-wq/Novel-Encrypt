#!/usr/bin/env bash
# 安卓签名的准备与检查（GitHub Actions 用）。
#   signing.sh setup <release:true|false>
#       从仓库 Actions 密钥解出签名密钥库，供 Gradle 使用。密钥只写进运行器的临时目录，任务结束即删除，
#       不打印、不进构建产物。没有配置密钥时：正式发版直接失败；其他构建用调试签名（只能测试用）。
#   signing.sh verify <apk> [上一正式版.apk]
#       APK 只能有一个签名证书；有上一正式版时，证书必须与它一致，否则手机上无法覆盖升级。
set -euo pipefail
case "${1:-}" in
  setup)
    release="${2:-false}"
    if [ -z "${ANDROID_KEYSTORE_BASE64:-}" ] || [ -z "${ANDROID_KEYSTORE_PASSWORD:-}" ] || [ -z "${ANDROID_KEY_ALIAS:-}" ]; then
      if [ "$release" = true ]; then
        echo "::error::发版需要安卓签名密钥：请在仓库 Settings → Secrets and variables → Actions 里添加 ANDROID_KEYSTORE_BASE64、ANDROID_KEYSTORE_PASSWORD、ANDROID_KEY_ALIAS（密钥密码与密钥库密码不同时再加 ANDROID_KEY_PASSWORD），然后重新运行"
        exit 1
      fi
      echo "::warning::没有配置安卓签名密钥，本次用调试签名（这样的 APK 只能测试用，不能覆盖安装正式版）"
      echo "SIGNED=false" >> "$GITHUB_ENV"
      exit 0
    fi
    keystore="$RUNNER_TEMP/novel-encrypt-release.keystore"
    printf '%s' "$ANDROID_KEYSTORE_BASE64" | base64 --decode --ignore-garbage > "$keystore"
    {
      echo "NE_KEYSTORE_FILE=$keystore"
      echo "NE_KEYSTORE_PASSWORD=$ANDROID_KEYSTORE_PASSWORD"
      echo "NE_KEY_ALIAS=$ANDROID_KEY_ALIAS"
      echo "NE_KEY_PASSWORD=${ANDROID_KEY_PASSWORD:-$ANDROID_KEYSTORE_PASSWORD}"
      echo "SIGNED=true"
    } >> "$GITHUB_ENV"
    echo "✓ 已配置正式签名"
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
        echo "::error::签名证书与上一正式版（$expected）不一致，手机上将无法覆盖升级。请检查仓库里的 ANDROID_KEYSTORE_BASE64 是否换成了别的密钥"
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
