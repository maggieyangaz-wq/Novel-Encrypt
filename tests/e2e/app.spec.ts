import { test, expect } from '@playwright/test';
import JSZip from 'jszip';
import { readFile } from 'node:fs/promises';

test('encrypt / decrypt downloads, legacy link and mobile layout', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /故事有边界/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await page.locator('#password').fill('test password');
  await page.locator('#file-input').setInputFiles({ name: '第一章.txt', mimeType: 'text/plain', buffer: Buffer.from('中文小说\r\n测试内容🔐') });
  const encryptedDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: '加密并下载 ZIP' }).click();
  const archive = await JSZip.loadAsync(await readFile((await (await encryptedDownload).path())!));
  const cipher = await archive.file('第一章_enc.txt')!.async('string');
  expect(cipher).toMatch(/^NOVELENC2:/);
  await page.goto('/decrypt.html');
  await expect(page.getByRole('button', { name: '解密小说', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#password').fill('test password');
  await page.locator('#file-input').setInputFiles({ name: '第一章_enc.txt', mimeType: 'text/plain', buffer: Buffer.from(cipher) });
  const decryptedDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: '解密并下载 ZIP' }).click();
  const result = await JSZip.loadAsync(await readFile((await (await decryptedDownload).path())!));
  expect(await result.file('第一章.txt')!.async('string')).toBe('中文小说\r\n测试内容🔐');
  expect(errors).toEqual([]);
});

test('PWA manifest, cached reload and offline encryption', async ({ page, context }) => {
  await page.goto('/');
  await expect(page.locator('#offline-status')).toHaveText('已就绪，可离线使用');
  await expect(page.locator('#update-banner')).toBeHidden();
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  const manifest = await page.evaluate(async () => (await fetch('./manifest.webmanifest')).json());
  expect(manifest.display).toBe('standalone');
  expect(manifest.icons.some((icon: { sizes: string; purpose: string }) => icon.sizes === '512x512' && icon.purpose === 'maskable')).toBe(true);
  await context.setOffline(true);
  await page.goto('/?mode=decrypt');
  await expect(page.getByRole('button', { name: '解密小说', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '加密小说', exact: true }).click();
  await page.locator('#password').fill('offline password');
  await page.locator('#file-input').setInputFiles({ name: '离线.txt', mimeType: 'text/plain', buffer: Buffer.from('离线正文') });
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: '加密并下载 ZIP' }).click();
  expect((await download).suggestedFilename()).toBe('加密小说包.zip');
  const stored = await page.evaluate(async () => {
    const keys = (await caches.keys()).filter((key) => key.startsWith('novel-encrypt:'));
    const requests = await Promise.all(keys.map(async (key) => (await (await caches.open(key)).keys()).map((request) => request.url)));
    return { requests: requests.flat(), local: Object.keys(localStorage), databases: await indexedDB.databases() };
  });
  expect(stored.local).toEqual([]);
  expect(stored.databases).toEqual([]);
  expect(stored.requests.every((url) => !url.includes('离线') && !url.startsWith('blob:'))).toBe(true);
});

test('errors and malicious-looking filenames remain safe text', async ({ page }) => {
  await page.goto('/?mode=decrypt');
  await page.locator('#password').fill('wrong');
  await page.locator('#file-input').setInputFiles({ name: '<img onerror=alert(1)>.txt', mimeType: 'text/plain', buffer: Buffer.from('bad file') });
  await expect(page.locator('#file-list img')).toHaveCount(0);
  await page.getByRole('button', { name: '解密并下载 ZIP' }).click();
  await expect(page.locator('#status')).toContainText('所有文件均处理失败');
  await expect(page.locator('#download')).toBeHidden();
  await expect(page.locator('#process')).toBeEnabled();
});

test('pinch and double-tap zoom are disabled', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'touch gestures only apply to mobile');
  await page.goto('/');
  expect(await page.locator('meta[name="viewport"]').getAttribute('content')).toContain('user-scalable=no');
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).touchAction)).toBe('pan-x pan-y');
  const allowed = await page.evaluate(() => {
    const target = document.querySelector('h1')!;
    const touch = (identifier: number) => new Touch({ identifier, target, clientX: 100 + identifier * 50, clientY: 200 });
    const move = (touches: Touch[]) => target.dispatchEvent(new TouchEvent('touchmove', { touches, bubbles: true, cancelable: true }));
    return { pinch: move([touch(0), touch(1)]), scroll: move([touch(0)]) };
  });
  expect(allowed).toEqual({ pinch: false, scroll: true });
});

test('long press does not select page text on touch screens', async ({ page, isMobile }) => {
  await page.goto('/');
  const userSelect = (selector: string) => page.locator(selector).evaluate((element) => getComputedStyle(element).userSelect);
  expect(await userSelect('h1')).toBe(isMobile ? 'none' : 'auto');
  expect(await userSelect('.help-content')).toBe(isMobile ? 'none' : 'auto');
  expect(await userSelect('#password')).not.toBe('none');
  await page.locator('#password').fill('可以编辑');
  await expect(page.locator('#password')).toHaveValue('可以编辑');
});
