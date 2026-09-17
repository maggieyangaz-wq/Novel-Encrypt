import JSZip from 'jszip';
import { createDecryptor, createEncryptor } from './crypto.ts';
import { decodeTextBuffer } from './encoding.ts';

export type Mode = 'encrypt' | 'decrypt';
export type FileState = 'waiting' | 'processing' | 'success' | 'error';
export interface FileResult { index: number; state: FileState; message: string }
export interface BatchProgress { completed: number; total: number; stage: 'key' | 'files' | 'zip'; percent: number }
export interface BatchOptions {
  files: File[];
  password: string;
  mode: Mode;
  signal?: AbortSignal;
  onFile?: (result: FileResult) => void;
  onProgress?: (progress: BatchProgress) => void;
}

export function outputName(name: string, mode: Mode): string {
  // Strip path separators/control characters even for names supplied programmatically.
  const safe = name.split(/[/\\]/).pop()!.replace(/[\x00-\x1f]/g, '_') || '未命名.txt';
  if (mode === 'encrypt') return safe.replace(/\.txt$/i, '') + '_enc.txt';
  return /_enc\.txt$/i.test(safe) ? safe.replace(/_enc\.txt$/i, '.txt') : safe.replace(/\.txt$/i, '') + '_dec.txt';
}

export function uniqueZipName(zip: JSZip, name: string): string {
  if (!Object.hasOwn(zip.files, name)) return name;
  const base = name.replace(/\.txt$/i, '');
  let number = 2;
  while (Object.hasOwn(zip.files, `${base}(${number}).txt`)) number++;
  return `${base}(${number}).txt`;
}

export async function processBatch(options: BatchOptions): Promise<{ blob: Blob | null; succeeded: number; failed: number }> {
  const { files, password, mode, signal, onFile, onProgress } = options;
  if (!files.length) throw new Error('请先选择 TXT 文件');
  if (!password.trim()) throw new Error('请输入密码');
  if (!globalThis.crypto?.subtle) throw new Error('请使用 HTTPS 或 localhost 打开应用');
  signal?.throwIfAborted();
  const total = files.length;
  onProgress?.({ completed: 0, total, stage: 'key', percent: 0 });
  const transform = mode === 'encrypt' ? await createEncryptor(password) : createDecryptor(password);
  const zip = new JSZip();
  let succeeded = 0;
  for (const [index, file] of files.entries()) {
    signal?.throwIfAborted();
    onFile?.({ index, state: 'processing', message: '处理中' });
    try {
      if (!/\.txt$/i.test(file.name)) throw new Error('仅支持 TXT 文件');
      const content = mode === 'encrypt' ? decodeTextBuffer(await file.arrayBuffer()) : await file.text();
      const result = await transform(content);
      signal?.throwIfAborted();
      const name = uniqueZipName(zip, outputName(file.name, mode));
      zip.file(name, result);
      succeeded++;
      onFile?.({ index, state: 'success', message: name });
    } catch (error) {
      if (signal?.aborted) throw error;
      onFile?.({ index, state: 'error', message: error instanceof Error ? error.message : '文件读取或处理失败' });
    }
    onProgress?.({ completed: index + 1, total, stage: 'files', percent: ((index + 1) / total) * 90 });
  }
  signal?.throwIfAborted();
  if (!succeeded) return { blob: null, succeeded: 0, failed: total };
  const blob = await zip.generateAsync({ type: 'blob' }, ({ percent }) => {
    signal?.throwIfAborted();
    onProgress?.({ completed: total, total, stage: 'zip', percent: 90 + percent / 10 });
  });
  signal?.throwIfAborted();
  return { blob, succeeded, failed: total - succeeded };
}
