import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import type { AddressInfo } from 'node:net';

test('Cloudflare canonical redirects still allow cached navigation and offline processing', async ({ page, context }) => {
  const root = resolve('dist');
  const csp = (await readFile('public/_headers', 'utf8')).split('\n')
    .find((line) => line.includes('Content-Security-Policy:'))!.split('Content-Security-Policy: ')[1];
  const server = createServer(async (request, response) => {
    const path = new URL(request.url!, 'http://localhost').pathname;
    if (path === '/index.html' || path === '/decrypt.html') {
      response.writeHead(307, { Location: path === '/index.html' ? '/' : '/decrypt' }); response.end(); return;
    }
    const file = resolve(root, '.' + (path === '/' ? '/index.html' : path === '/decrypt' ? '/decrypt.html' : path));
    if (!file.startsWith(root + '/')) { response.writeHead(404); response.end(); return; }
    const types: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
    try {
      const content = await readFile(file);
      response.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream', 'Content-Security-Policy': csp });
      response.end(content);
    } catch { response.writeHead(404); response.end(); }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const violations: string[] = [];
  page.on('console', (message) => { if (message.text().startsWith('CSP-VIOLATION:')) violations.push(message.text()); });
  await page.addInitScript(() => window.addEventListener('securitypolicyviolation', (event) => console.error('CSP-VIOLATION:' + event.violatedDirective)));
  try {
    await page.goto(base + '/');
    await expect(page.locator('#offline-status')).toHaveText('已就绪，可离线使用');
    await page.reload();
    await expect(page.locator('#title')).toBeVisible();
    await context.setOffline(true);
    await page.goto(base + '/decrypt');
    await expect(page.locator('#decrypt-mode')).toHaveAttribute('aria-pressed', 'true');
    await page.goto(base + '/decrypt.html');
    await expect(page.locator('#decrypt-mode')).toHaveAttribute('aria-pressed', 'true');
    await page.goto(base + '/');
    await page.locator('#password').fill('offline');
    await page.locator('#file-input').setInputFiles({ name: '小说.txt', mimeType: 'text/plain', buffer: Buffer.from('正文') });
    const download = page.waitForEvent('download');
    await page.locator('#process').click();
    expect((await download).suggestedFilename()).toBe('加密小说包.zip');
    expect(violations).toEqual([]);
  } finally {
    await context.setOffline(false);
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('reconnecting installs an update and waits for unfinished work before reloading', async ({ page, context }) => {
  const root = resolve('dist');
  const originalWorker = await readFile(resolve(root, 'sw.js'), 'utf8');
  let version = 1;
  const server = createServer(async (request, response) => {
    const path = new URL(request.url!, 'http://localhost').pathname;
    if (path === '/sw.js') {
      response.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-cache' });
      response.end(originalWorker.replace(/const CACHE = PREFIX \+ '[^']+';/, `const CACHE = PREFIX + 'test-version-${version}';`));
      return;
    }
    const file = resolve(root, '.' + (path === '/' ? '/index.html' : path));
    if (!file.startsWith(root + '/')) { response.writeHead(404); response.end(); return; }
    try {
      const content = await readFile(file);
      const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
      response.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream' });
      response.end(content);
    } catch { response.writeHead(404); response.end(); }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    await page.goto(base + '/');
    await expect(page.locator('#offline-status')).toHaveText('已就绪，可离线使用');
    await page.reload();
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    await page.locator('#password').fill('unsaved password');
    await context.setOffline(true);
    version = 2;
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(page.locator('#update-hint')).toContainText('清空文件与密码后会自动更新');
    await expect(page.locator('#password')).toHaveValue('unsaved password');
    const loaded = page.waitForEvent('load');
    await page.locator('#password').fill('');
    await loaded;
    await expect(page.locator('#update-banner')).toBeHidden();
    await expect.poll(() => page.evaluate(async () =>
      (await caches.keys()).filter((key) => key.startsWith('novel-encrypt:'))
    )).toEqual([expect.stringContaining('test-version-2')]);
  } finally {
    await context.setOffline(false);
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
