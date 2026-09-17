# 小说加密

一个可安装到桌面的小说批量加密 / 解密应用。文件、密码和结果仅在浏览器内存中处理，不上传，不写入站点存储。

采用 **TypeScript + CSS + Vite**，无前端框架、无服务端。JSZip 与旧格式兼容依赖均随应用打包，无运行时 CDN。

## 使用

1. 选择「加密小说」或「解密小说」，输入密码。
2. 选择或拖入多个 TXT 文件，开始处理。
3. 下载 ZIP；部分失败时仍可下载成功的结果，具体原因显示在文件列表。

支持追加文件、移除文件、取消处理和再次下载。文件与结果只保留到页面关闭或清空；请先下载结果。忘记密码无法找回。

新版本保持 `NOVELENC2` 参数与旧版 CryptoJS 文件的解密兼容；原来的 `decrypt.html` 链接继续可用。编码、命名规则和阅读器接口见 [格式文档](docs/format.md)。

## 安装与离线

- **电脑 Chrome / Edge、Android Chrome**：点击「安装应用」或浏览器安装入口。
- **iPhone / iPad**：Safari → 分享 → 添加到主屏幕。
- **Mac Safari**：支持的系统版本可从文件菜单添加到程序坞。

首次联网打开，等待底部显示「已就绪，可离线使用」。此后可离线打开、加密、解密和下载。浏览器清除站点缓存后需要再次联网准备。

应用更新会提示，清空当前文件和密码后才允许点击更新，避免打断批次。安装需要 HTTPS 或本机 localhost；不再支持双击源 HTML 直接运行。

## Cloudflare 部署

**从旧的 HTML 版本迁移时，需要检查构建目录。应发布 `dist`，不要发布仓库根目录。**

| 配置 | Cloudflare Pages | Cloudflare Workers 静态资源 |
| --- | --- | --- |
| 框架预设 | 无 / Vite | 使用仓库配置 |
| 安装 | 自动 `npm ci` | 自动 `npm ci` |
| 构建命令 | `npm run build` | 可留空，Wrangler 会执行构建 |
| 输出目录 | `dist` | `wrangler.jsonc` 已指定 `./dist` |
| 部署命令 | 平台自动执行 | `npx wrangler deploy` |
| Node.js | 24 | 24 |

Workers 项目名默认为 `novel-encrypt`；如果现有 Worker 名称不同，部署前将 `wrangler.jsonc` 的 `name` 改为现有名称，保留原域名。若旧部署命令带 `--assets=.`，请移除该覆盖参数。Pages 项目继续使用 Pages，不需要切换托管产品。

本仓库不包含 Cloudflare 账号凭据，也不会自动创建另一个托管站点。仓库可以保持私有，由 Cloudflare 的 GitHub 集成读取。

配置依据：[Cloudflare 静态资源](https://developers.cloudflare.com/workers/static-assets/)、[Vite 构建](https://vite.dev/guide/build)、[PWA 安装要求](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable)。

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

`npm run deploy` 可通过已登录的 Wrangler 部署到 Cloudflare Workers。GitHub Actions 在 PR 和 main 提交上执行测试及构建。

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

Service Worker 仅缓存构建出的应用资源。密码强度由使用者选择；大量文本和 ZIP 在内存中处理，设备内存不足时请减少单批文件数量。
