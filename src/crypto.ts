import CryptoJS from 'crypto-js';
import { base64ToBytes, bytesToBase64 } from './encoding.ts';

export const FORMAT_PREFIX = 'NOVELENC2';
export const PBKDF2_ITERATIONS = 600_000;

async function deriveKey(password: string, salt: Uint8Array<ArrayBuffer>, usage: KeyUsage): Promise<CryptoKey> {
  const baseKey = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    baseKey, { name: 'AES-GCM', length: 256 }, false, [usage],
  );
}

/** One key per batch, independent random IV per file. Format stays reader-compatible. */
export async function createEncryptor(password: string): Promise<(text: string) => Promise<string>> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const saltBase64 = bytesToBase64(salt);
  const key = await deriveKey(password, salt, 'encrypt');
  return async (text) => {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(text));
    return [FORMAT_PREFIX, saltBase64, bytesToBase64(iv), bytesToBase64(new Uint8Array(cipher))].join(':');
  };
}

function decryptLegacy(raw: string, password: string): string {
  try {
    // OpenSSL/CryptoJS data has no authentication. Validate framing and PKCS#7 padding
    // before decoding UTF-8, including correctly handling an encrypted empty document.
    const framed = base64ToBytes(raw);
    if (framed.length < 32 || (framed.length - 16) % 16 !== 0 ||
        new TextDecoder().decode(framed.slice(0, 8)) !== 'Salted__') throw new Error();
    const words = CryptoJS.AES.decrypt(raw, password, { padding: CryptoJS.pad.NoPadding });
    const bytes = Uint8Array.from({ length: words.sigBytes }, (_, i) =>
      (words.words[i >>> 2] >>> (24 - (i % 4) * 8)) & 0xff);
    const padding = bytes[bytes.length - 1];
    if (padding < 1 || padding > 16 || bytes.slice(-padding).some((byte) => byte !== padding)) {
      throw new Error();
    }
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes.slice(0, -padding));
  } catch {
    throw new Error('密码错误或文件损坏');
  }
}

/** Key cache is scoped to this batch and password; never persisted. */
export function createDecryptor(password: string): (raw: string) => Promise<string> {
  const keys = new Map<string, Promise<CryptoKey>>();
  return async (raw) => {
    const text = raw.trim();
    if (text.startsWith('U2FsdGVkX1')) return decryptLegacy(text, password);
    if (!text.startsWith(`${FORMAT_PREFIX}:`)) throw new Error('无法识别格式，请选择加密后的 TXT 文件');
    const parts = text.split(':');
    if (parts.length !== 4) throw new Error('文件头格式不正确');
    const [, saltBase64, ivBase64, cipherBase64] = parts;
    const salt = base64ToBytes(saltBase64);
    const iv = base64ToBytes(ivBase64);
    const cipher = base64ToBytes(cipherBase64);
    if (salt.length !== 16 || iv.length !== 12 || cipher.length < 16) {
      throw new Error('文件内容不完整或格式不正确');
    }
    let key = keys.get(saltBase64);
    if (!key) {
      key = deriveKey(password, salt, 'decrypt');
      keys.set(saltBase64, key);
    }
    try {
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await key, cipher);
      return new TextDecoder('utf-8', { fatal: true }).decode(plain);
    } catch {
      throw new Error('密码错误或文件损坏');
    }
  };
}
