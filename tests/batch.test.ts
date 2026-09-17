import { test } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { processBatch, outputName } from '../src/batch.ts';
import type { FileResult } from '../src/batch.ts';

test('batch ZIP round-trip keeps duplicate names, Chinese text and blank documents', async () => {
  const files = [new File(['甲'], '小说.txt'), new File(['乙'], '小说.txt'), new File([''], '空白.TXT')];
  const encrypted = await processBatch({ files, password: 'batch password', mode: 'encrypt' });
  assert.equal(encrypted.succeeded, 3);
  const archive = await JSZip.loadAsync(await encrypted.blob!.arrayBuffer());
  assert.deepEqual(Object.keys(archive.files), ['小说_enc.txt', '小说_enc(2).txt', '空白_enc.txt']);
  const encryptedFiles = await Promise.all(Object.values(archive.files).map(async (file) => new File([await file.async('string')], file.name)));
  const decrypted = await processBatch({ files: encryptedFiles, password: 'batch password', mode: 'decrypt' });
  const output = await JSZip.loadAsync(await decrypted.blob!.arrayBuffer());
  assert.deepEqual(await Promise.all(Object.values(output.files).map((file) => file.async('string'))), ['甲', '乙', '']);
});
test('a failed file does not discard successful output; total failure creates no ZIP', async () => {
  const input = await processBatch({ files: [new File(['正文'], '小说.txt')], password: 'pw', mode: 'encrypt' });
  const archive = await JSZip.loadAsync(await input.blob!.arrayBuffer());
  const valid = new File([await archive.file('小说_enc.txt')!.async('string')], '小说_enc.txt');
  const results: FileResult[] = [];
  const mixed = await processBatch({ files: [valid, new File(['bad'], '错误.txt')], password: 'pw', mode: 'decrypt', onFile: (result) => results.push(result) });
  assert.equal(mixed.succeeded, 1); assert.equal(mixed.failed, 1); assert.ok(mixed.blob);
  assert.equal(results.at(-1)?.state, 'error');
  const failed = await processBatch({ files: [valid], password: 'wrong', mode: 'decrypt' });
  assert.equal(failed.blob, null);
});
test('cancel discards the current batch and is observed before ZIP output', async () => {
  const controller = new AbortController();
  await assert.rejects(processBatch({
    files: [new File(['content'], 'a.txt'), new File(['other'], 'b.txt')], password: 'pw', mode: 'encrypt', signal: controller.signal,
    onFile: (result) => { if (result.state === 'success') controller.abort(); },
  }), { name: 'AbortError' });
});
test('output naming only replaces the final extension and removes path components', () => {
  assert.equal(outputName('a.txt.notes.TXT', 'encrypt'), 'a.txt.notes_enc.txt');
  assert.equal(outputName('小说_enc.TXT', 'decrypt'), '小说.txt');
  assert.equal(outputName('../../novel.txt', 'encrypt'), 'novel_enc.txt');
});
