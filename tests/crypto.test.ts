import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCipheriv, createDecipheriv, createHash, pbkdf2Sync } from 'node:crypto';
import { createDecryptor, createEncryptor } from '../src/crypto.ts';
import { bytesToBase64, base64ToBytes, decodeTextBuffer } from '../src/encoding.ts';

const password = '  长篇小说 / Key!  ';
const text = '第一章 重逢\r\n春天又回到了这座小城。\n🔐 café\n';

// Independent Node/OpenSSL-compatible implementations pin the pre-migration formats.
function oldV2(content: string): string {
  const salt = Buffer.from('00112233445566778899aabbccddeeff', 'hex');
  const iv = Buffer.from('00112233445566778899aabb', 'hex');
  const cipher = createCipheriv('aes-256-gcm', pbkdf2Sync(password, salt, 600000, 32, 'sha256'), iv);
  const encrypted = Buffer.concat([cipher.update(content, 'utf8'), cipher.final(), cipher.getAuthTag()]);
  return ['NOVELENC2', salt.toString('base64'), iv.toString('base64'), encrypted.toString('base64')].join(':');
}
function oldLegacy(content: string): string {
  const salt = Buffer.from('1234567890abcdef', 'hex');
  let key = Buffer.alloc(0);
  let previous = Buffer.alloc(0);
  while (key.length < 48) {
    previous = createHash('md5').update(Buffer.concat([previous, Buffer.from(password), salt])).digest();
    key = Buffer.concat([key, previous]);
  }
  const cipher = createCipheriv('aes-256-cbc', key.subarray(0, 32), key.subarray(32, 48));
  return Buffer.concat([Buffer.from('Salted__'), salt, cipher.update(content, 'utf8'), cipher.final()]).toString('base64');
}

test('reads v2 files produced by the original algorithm, preserving all whitespace and Unicode', async () => {
  assert.equal(await createDecryptor(password)(oldV2(text)), text);
  assert.equal(await createDecryptor(password)(oldV2('')), '');
});
test('new output is readable by independent v2 readers with unchanged parameters', async () => {
  const encrypt = await createEncryptor(password);
  const first = await encrypt(text);
  const second = await encrypt(text);
  const [prefix, salt, iv, data] = first.split(':');
  assert.equal(prefix, 'NOVELENC2');
  assert.equal(salt, second.split(':')[1]);
  assert.notEqual(iv, second.split(':')[2]);
  const cipher = Buffer.from(data, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', pbkdf2Sync(password, Buffer.from(salt, 'base64'), 600000, 32, 'sha256'), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(cipher.subarray(-16));
  assert.equal(Buffer.concat([decipher.update(cipher.subarray(0, -16)), decipher.final()]).toString('utf8'), text);
});
test('wrong password, damaged ciphertext and malformed headers fail clearly', async () => {
  const encrypted = oldV2(text);
  await assert.rejects(createDecryptor('wrong')(encrypted), /密码错误或文件损坏/);
  const parts = encrypted.split(':');
  const damaged = Buffer.from(parts[3], 'base64'); damaged[0] ^= 1;
  parts[3] = damaged.toString('base64');
  await assert.rejects(createDecryptor(password)(parts.join(':')), /密码错误或文件损坏/);
  for (const invalid of ['NOVELENC2:bad:bad:bad', 'NOVELENC2:a:b', 'NOVELENC2:AAAA:AAAA:AAAA', 'plain text']) {
    await assert.rejects(createDecryptor(password)(invalid));
  }
});
test('key caches cannot leak a previous batch password into the next batch', async () => {
  assert.equal(await createDecryptor(password)(oldV2(text)), text);
  await assert.rejects(createDecryptor('different')(oldV2(text)));
});
test('legacy OpenSSL/CryptoJS files remain readable, including empty documents', async () => {
  assert.equal(await createDecryptor(password)(oldLegacy(text)), text);
  assert.equal(await createDecryptor(password)(oldLegacy('')), '');
  await assert.rejects(createDecryptor('wrong')(oldLegacy(text)), /密码错误或文件损坏/);
  await assert.rejects(createDecryptor(password)('U2FsdGVkX1broken'), /密码错误或文件损坏/);
});
test('Chinese encoding detection covers UTF-8 BOM, both UTF-16 BOMs and GBK', () => {
  const cases: [number[], string][] = [
    [[0xef, 0xbb, 0xbf, 0xe4, 0xb8, 0xad, 0xe6, 0x96, 0x87], '中文'],
    [[0xff, 0xfe, 0x2d, 0x4e, 0x87, 0x65], '中文'],
    [[0xfe, 0xff, 0x4e, 0x2d, 0x65, 0x87], '中文'],
    [[0xd6, 0xd0, 0xce, 0xc4], '中文'],
    [[], ''],
  ];
  for (const [bytes, expected] of cases) assert.equal(decodeTextBuffer(Uint8Array.from(bytes).buffer), expected);
});
test('base64 handles large novels without call stack overflow', () => {
  const bytes = new Uint8Array(200000).fill(128);
  assert.deepEqual(base64ToBytes(bytesToBase64(bytes)), bytes);
});
