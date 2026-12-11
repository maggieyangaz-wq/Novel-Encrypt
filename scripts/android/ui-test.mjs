// 安卓界面测试：在模拟器上真正加密、解密一遍，并检查结果确实存进了手机的「下载/小说加密」。
// 测试的是「下一版本测试包」（只有它打开了 WebView 调试，测试脚本才能操作界面；正式包和快照包都关闭调试）。
//   1. 打开应用，界面显示，安装按钮和网页离线缓存提示都不出现
//   2. 输入密码，选一个中文 TXT，加密 → 结果 ZIP 出现在「下载/小说加密」，里面是 NOVELENC2 格式的密文
//   3. 切到解密，用同一个密码解开刚才的密文 → 结果 ZIP 里的正文与原文逐字一致
//   4. 点「再次保存 ZIP」再存一份，系统自动改名，不覆盖前一份
// 测试用的密码和正文都是公开的假数据，只在模拟器里出现。
// 用法：node scripts/android/ui-test.mjs <输出目录>
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { _android } from 'playwright';
import JSZip from 'jszip';

const PKG = 'com.novelencrypt.app';
const FOLDER = '/sdcard/Download/小说加密';
const PASSWORD = 'ci-only test password 测试';
const PLAIN = '第一章 测试\r\n这是模拟器测试用的正文🔐\r\n';
const out = process.argv[2] ?? 'android-ui-test';
mkdirSync(out, { recursive: true });

const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).replace(/\r/g, '');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const screenshot = (name) => {
  try { writeFileSync(join(out, name), execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 64 * 1024 * 1024 })); }
  catch { /* 截图失败不影响测试结论 */ }
};
const pull = (name) => {
  const local = join(out, `pulled-${Date.now()}.zip`);
  adb('pull', `${FOLDER}/${name}`, local);
  return readFileSync(local);
};

adb('shell', 'rm', '-rf', FOLDER);
adb('shell', 'am', 'force-stop', PKG);
adb('shell', 'pm', 'clear', PKG);
adb('shell', 'am', 'start', '-W', '-n', `${PKG}/.MainActivity`);

const [device] = await _android.devices({ omitDriverInstall: true });
assert.ok(device, '没有找到模拟器');
let page;
try {
  const webview = await device.webView({ pkg: PKG }, { timeout: 60000 });
  page = await webview.page();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.getByRole('heading', { name: /故事有边界/ }).waitFor({ timeout: 30000 });
  assert.equal(await page.locator('#install').isHidden(), true, '安卓应用里不应显示「安装应用」按钮');
  assert.match(await page.locator('#offline-status').innerText(), /安卓应用/);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '页面出现了横向滚动');

  // 手机布局：单栏排列，标题栏不被状态栏压住，界面里没有网页版、浏览器才有的说法
  const layout = await page.evaluate(() => {
    const rect = (selector) => document.querySelector(selector).getBoundingClientRect();
    return {
      width: innerWidth,
      insetTop: parseFloat(getComputedStyle(document.body).paddingTop) || 0,
      topbarTop: rect('.topbar').top + scrollY,
      toolBottom: rect('.tool-panel').bottom,
      sideTop: rect('.side-panel').top,
      text: document.body.innerText,
    };
  });
  const sdk = Number(adb('shell', 'getprop', 'ro.build.version.sdk').trim());
  console.log(`页面宽 ${layout.width}px，顶部让开 ${layout.insetTop}px（API ${sdk}）`);
  assert.ok(layout.width <= 600, `页面宽度 ${layout.width}px，不是手机布局`);
  assert.ok(layout.sideTop >= layout.toolBottom - 1, '手机上侧栏应排在加密面板下面');
  // 安卓 15 起应用铺满全屏，页面要自己让开状态栏
  if (sdk >= 35) assert.ok(layout.insetTop >= 16 && layout.topbarTop >= layout.insetTop, `标题栏没有让开状态栏（让开 ${layout.insetTop}px）`);
  for (const word of ['浏览器', '拖放', '下载 ZIP', '安装到桌面', '网页']) {
    assert.ok(!layout.text.includes(word), `安卓应用界面里不应出现「${word}」`);
  }
  screenshot('1-home.png');
  await page.screenshot({ path: join(out, '1-home-full.png'), fullPage: true }).catch(() => {});

  // 用 DataTransfer 给文件选择框放入文件，与用户在系统文件选择器里选文件后的效果相同
  const addFile = (name, text) => page.evaluate(([fileName, content]) => {
    const input = document.querySelector('#file-input');
    const transfer = new DataTransfer();
    transfer.items.add(new File([content], fileName, { type: 'text/plain' }));
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, [name, text]);
  const savedName = async () => {
    const status = page.locator('#status');
    await page.waitForFunction(() => /已保存到|失败/.test(document.querySelector('#status')?.textContent ?? ''), null, { timeout: 60000 });
    const text = await status.innerText();
    const match = /已保存到 下载\/小说加密\/(.+\.zip)/.exec(text);
    assert.ok(match, `没有保存成功：${text}`);
    return match[1];
  };

  // 加密
  await page.locator('#password').fill(PASSWORD);
  await addFile('第一章.txt', PLAIN);
  await page.getByRole('button', { name: '加密并保存 ZIP' }).click();
  const encryptedName = await savedName();
  screenshot('2-encrypted.png');
  const encrypted = await JSZip.loadAsync(pull(encryptedName));
  const cipher = await encrypted.file('第一章_enc.txt')?.async('string');
  assert.ok(cipher, `加密结果里没有 第一章_enc.txt：${Object.keys(encrypted.files).join(', ')}`);
  assert.match(cipher, /^NOVELENC2:/);
  assert.ok(!cipher.includes('测试用的正文'), '密文里出现了原文');
  console.log(`✓ 加密成功，已存到 下载/小说加密/${encryptedName}`);

  // 再次保存：系统自动改名，不覆盖前一份
  await page.locator('#status').evaluate((element) => { element.textContent = ''; });
  await page.locator('#download').click();
  const againName = await savedName();
  assert.notEqual(againName, encryptedName, '再次保存覆盖了前一份文件');
  console.log(`✓ 再次保存成功：下载/小说加密/${againName}`);

  // 解密
  await page.getByRole('button', { name: '解密小说', exact: true }).click();
  await page.locator('#password').fill(PASSWORD);
  await addFile('第一章_enc.txt', cipher);
  await page.getByRole('button', { name: '解密并保存 ZIP' }).click();
  const decryptedName = await savedName();
  screenshot('3-decrypted.png');
  const decrypted = await JSZip.loadAsync(pull(decryptedName));
  assert.equal(await decrypted.file('第一章.txt')?.async('string'), PLAIN, '解密结果与原文不一致');
  console.log(`✓ 解密成功，正文与原文一致：下载/小说加密/${decryptedName}`);

  // 密码错误时给出提示，不保存文件
  await page.locator('#password').fill('wrong password');
  await addFile('第一章_enc.txt', cipher);
  await page.getByRole('button', { name: '解密并保存 ZIP' }).click();
  await page.waitForFunction(() => /失败/.test(document.querySelector('#status')?.textContent ?? ''), null, { timeout: 60000 });
  console.log(`✓ 密码错误时提示：${await page.locator('#status').innerText()}`);

  assert.deepEqual(errors, [], `页面脚本出错：${errors.join('; ')}`);
  const listing = adb('shell', 'ls', FOLDER).split('\n').filter(Boolean);
  assert.equal(listing.length, 3, `「下载/小说加密」里应有 3 个文件，实际：${listing.join(', ')}`);
  console.log('✓ 安卓界面测试通过');
} catch (error) {
  screenshot('failure.png');
  try { console.log(`---- 页面状态 ----\n${await page?.locator('#status').innerText()}`); } catch { /* 页面可能还没打开 */ }
  console.log('---- logcat ----');
  console.log(adb('logcat', '-d').split('\n').filter((line) => /novelencrypt|chromium|Capacitor|AndroidRuntime/i.test(line)).slice(-60).join('\n'));
  throw error;
} finally {
  await device.close();
}
