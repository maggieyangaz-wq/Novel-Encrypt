# 小说加密

一个可安装到桌面、也有安卓应用的小说批量加密 / 解密应用。文件、密码和结果仅在浏览器内存中处理，不上传，不写入站点存储。

采用 **TypeScript + CSS + Vite**，无前端框架、无服务端。JSZip 与旧格式兼容依赖均随应用打包，无运行时 CDN。

## 使用

1. 选择「加密小说」或「解密小说」，输入密码。
2. 选择或拖入多个 TXT 文件，开始处理。
3. 下载 ZIP；部分失败时仍可下载成功的结果，具体原因显示在文件列表。

支持追加文件、移除文件、取消处理和再次下载。文件与结果只保留到页面关闭或清空；请先下载结果。忘记密码无法找回。

新版本保持 `NOVELENC2` 参数与旧版 CryptoJS 文件的解密兼容；原来的 `decrypt.html` 链接继续可用。编码、命名规则和阅读器接口见 [格式文档](docs/format.md)。

## 安装与离线

- **安卓应用（安卓 11 及以上）**：在 [Releases](../../releases/latest) 下载 `NovelEncrypt-<版本>-Android.apk` 安装；新版本直接覆盖安装。结果 ZIP 保存在手机的「下载/小说加密」文件夹。应用不申请联网和存储权限，全程离线。
- **电脑 Chrome / Edge、Android Chrome**：点击「安装应用」或浏览器安装入口。
- **iPhone / iPad**：Safari → 分享 → 添加到主屏幕。
- **Mac Safari**：支持的系统版本可从文件菜单添加到程序坞。

首次联网打开，等待底部显示「已就绪，可离线使用」。此后可离线打开、加密、解密和下载。浏览器清除站点缓存后需要再次联网准备。

应用在打开、恢复联网、回到前台及前台停留期间检查新版本。下载完成后，空闲页面会自动切换并刷新；有文件、密码、处理中批次或尚可再次下载的结果时，会等到下载结果并清空文件与密码后再刷新，避免丢失本次操作。安装需要 HTTPS 或本机 localhost；不再支持双击源 HTML 直接运行。

## 部署

线上版本只部署在 **Cloudflare Workers**。GitHub Pages 已停用，请使用 Cloudflare 上的地址。

Cloudflare 通过 GitHub 集成（Workers Builds）读取本仓库：合并到 `main` 后自动发布正式版，其他分支和 PR 会生成预览链接。发布的是构建目录 `dist`，不是仓库根目录。

| 配置 | 值 |
| --- | --- |
| 安装 | 自动 `npm ci` |
| 构建命令 | 可留空，Wrangler 按 `wrangler.jsonc` 执行 `npm run build` |
| 输出目录 | `wrangler.jsonc` 已指定 `./dist` |
| 部署命令 | `npx wrangler deploy`（不要带 `--assets=.`） |
| Node.js | 24 |

Worker 名称为 `novel-encrypt`，需与 `wrangler.jsonc` 的 `name` 一致。本仓库不包含 Cloudflare 账号凭据和安卓签名密钥，可以公开。

配置依据：[Cloudflare 静态资源](https://developers.cloudflare.com/workers/static-assets/)、[Vite 构建](https://vite.dev/guide/build)、[PWA 安装要求](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable)。

## 安卓应用与自动发版

安卓应用用 [Capacitor](https://capacitorjs.com/) 把 `npm run build` 生成的 `dist/` 打包进 APK，界面和加解密代码与网页版完全相同。网页的下载链接在安卓 WebView 里不能用，所以结果由应用内的小插件（`android/app/src/main/java/com/novelencrypt/app/SaveFilePlugin.java`）通过系统媒体库存进「下载/小说加密」，不需要存储权限。

全部构建和测试都在 GitHub Actions 上运行：

| 时机 | 做什么 |
| --- | --- |
| 拉取请求 | 网页版测试；构建 APK，在安卓 11 和最新安卓模拟器上测试安装、覆盖升级、加密解密并保存；快照 APK 作为这次运行的附件（Artifacts，保留 14 天） |
| 合并到 `main` | 同样构建和测试，然后替换 [最新快照](../../releases/tag/snapshot) 预发布里的快照 APK |
| 合并到 `main`，且 `package.json` 版本号是新的 | 再发布正式版 `v<版本>`：APK + SHA256SUMS |

- **快照包**桌面名「小说加密快照」，应用 ID 与正式版不同，两者可以同时安装；新快照能覆盖旧快照。
- **发新正式版**：在 PR 里运行 `node scripts/version.mjs bump patch`（或 `minor` / `major`），合并后自动发布。版本号没变时合并只更新快照包。
- **签名**：在仓库 Settings → Secrets and variables → Actions 里添加 `ANDROID_SIGNING_PASSWORD`（32 位以上的随机密码），发版流程由它推出固定的签名密钥（`scripts/android/derive-keystore.py`），密码不进仓库、不打印到日志。也可以改用现成的密钥库：添加 `ANDROID_KEYSTORE_BASE64`（密钥库文件的 base64）、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`，密钥密码不同时再加 `ANDROID_KEY_PASSWORD`，两种都配了时用密钥库。正式发版缺签名会直接失败；其他构建退回调试签名，只能测试用。第一次正式发版后，签名密码或密钥库都不能再换，发版流程会检查证书与上一正式版一致，否则手机上无法覆盖升级。

## 本地开发

Node.js 24，首次安装后：

```sh
npm ci
npm run dev
```

```sh
npm test             # 加密协议、编码、批量处理与取消测试
npm run build        # TypeScript 检查、构建与离线资源清单
npx playwright install chromium
npm run test:e2e     # 桌面和移动视口的浏览器测试
npm run preview     # 验证正式构建与离线功能
```

`npm run deploy` 可通过已登录的 Wrangler 部署到 Cloudflare Workers。GitHub Actions 不部署网页版，只负责测试和安卓发版（见上一节）。`npm run android:sync` 构建网页并同步到 `android/`（需要 Node.js 24），之后可用 Android Studio 打开 `android/` 目录调试。

## 代码结构

| 路径 | 用途 |
| --- | --- |
| `src/main.ts`、`src/styles.css` | 界面和交互、响应式样式 |
| `src/crypto.ts`、`src/encoding.ts`、`src/batch.ts` | 加解密、文本解码、ZIP 批处理 |
| `src/pwa.ts`、`src/sw.template.js` | 安装、离线缓存和更新提示 |
| `scripts/build-sw.mjs` | 按构建内容生成版本化缓存 |
| `public/manifest.webmanifest`、`public/icons/` | 应用名称、快捷入口和多尺寸图标 |
| `design/`、`scripts/generate-icons.mjs` | 图标源图、提示词与导出脚本 |
| `tests/` | 独立加密兼容测试与真实浏览器测试 |
| `src/native.ts`、`android/`、`capacitor.config.ts` | 安卓应用：保存到「下载」、安卓工程与 Capacitor 配置 |
| `scripts/android/`、`.github/workflows/` | 模拟器测试、签名检查、CI 与自动发版 |
| `scripts/version.mjs` | 版本号（安卓 versionCode 由它计算） |

Service Worker 仅缓存构建出的应用资源。密码强度由使用者选择；大量文本和 ZIP 在内存中处理，设备内存不足时请减少单批文件数量。
