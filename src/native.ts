import { Capacitor, registerPlugin } from '@capacitor/core';

// 安卓应用（Capacitor）专用：WebView 不支持网页的下载链接，结果由原生插件存进「下载/小说加密」。
// 网页版和 PWA 不会走到这里。
interface SaveFilePlugin {
  begin(options: { name: string; mimeType: string }): Promise<{ id: string }>;
  append(options: { id: string; data: string }): Promise<void>;
  finish(options: { id: string }): Promise<{ name: string; folder: string }>;
  abort(options: { id: string }): Promise<void>;
}

const SaveFile = registerPlugin<SaveFilePlugin>('SaveFile');
// 3 MB 一块：通过桥传输时编码成 base64，每块单独编码、单独解码
const CHUNK = 3 * 1024 * 1024;

export const isNativeApp = (): boolean => Capacitor.isNativePlatform();

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let start = 0; start < bytes.length; start += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  }
  return btoa(binary);
}

/** 保存到「下载/小说加密」，返回手机上显示的位置，例如「下载/小说加密/加密小说包.zip」 */
export async function saveToDownloads(blob: Blob, name: string): Promise<string> {
  const { id } = await SaveFile.begin({ name, mimeType: blob.type || 'application/zip' });
  try {
    for (let start = 0; start < blob.size; start += CHUNK) {
      const bytes = new Uint8Array(await blob.slice(start, start + CHUNK).arrayBuffer());
      await SaveFile.append({ id, data: toBase64(bytes) });
    }
    const saved = await SaveFile.finish({ id });
    return `下载/小说加密/${saved.name || name}`;
  } catch (error) {
    await SaveFile.abort({ id }).catch(() => {});
    throw error;
  }
}
