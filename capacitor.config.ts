import type { CapacitorConfig } from '@capacitor/cli';

// 安卓应用：把 `npm run build` 生成的 dist/ 打包进 APK，界面和加解密代码与网页版完全相同，全程离线。
// NE_APP_ID / NE_APP_NAME 只给快照包用，让快照包和正式版并存安装；正式版始终用默认值。
const config: CapacitorConfig = {
  appId: process.env.NE_APP_ID || 'com.novelencrypt.app',
  appName: process.env.NE_APP_NAME || '小说加密',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    captureInput: false,
    // 只有 CI 的测试包打开 WebView 调试（模拟器界面测试要用），正式包和快照包始终关闭
    webContentsDebuggingEnabled: process.env.NE_WEBVIEW_DEBUG === '1',
  },
  server: { androidScheme: 'https' },
};

export default config;
