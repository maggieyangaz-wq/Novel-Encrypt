import './styles.css';
import { processBatch } from './batch.ts';
import type { FileResult, Mode } from './batch.ts';
import { icon } from './icons.ts';
import { setupPwa } from './pwa.ts';
import { isNativeApp, saveToDownloads } from './native.ts';

const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
$('#app').innerHTML = `
  <header class="topbar">
    <a class="brand" href="./" aria-label="小说加密首页">
      <img src="./icons/icon-192.png" width="44" height="44" alt="" />
      <span>小说加密<small>NOVEL ENCRYPT</small></span>
    </a>
    <button class="button button-outline install-button" id="install">${icon('monitor')}<span>安装应用</span></button>
  </header>
  <main class="page">
    <div id="update-banner" class="update-banner" role="status" hidden>
      <span id="update-hint"></span>
    </div>
    <section class="intro" aria-labelledby="title">
      <div class="eyebrow"><span></span> 为你的文字，留一把钥匙</div>
      <h1 id="title">故事有边界，<br class="mobile-break" />阅读有密钥。</h1>
      <p>批量加密与解密小说，把每一份文字的访问权留在自己手中。</p>
    </section>
    <div class="workspace">
      <section class="tool-panel" aria-label="小说加解密工具">
        <div class="mode-switch" role="group" aria-label="处理模式">
          <button id="encrypt-mode" aria-pressed="true">${icon('lock')}加密小说</button>
          <button id="decrypt-mode" aria-pressed="false">${icon('unlock')}解密小说</button>
        </div>
        <form id="process-form">
          <fieldset id="controls">
            <div class="step-heading"><span class="step-number">01</span><label for="password" id="password-label">设置加密密码</label></div>
            <div class="password-wrap">
              <span class="input-icon">${icon('lock')}</span>
              <input id="password" type="password" placeholder="输入本批文件共用的密码" autocomplete="off" spellcheck="false" aria-describedby="password-hint" />
              <button type="button" id="toggle-password" class="icon-button" aria-label="显示密码" aria-pressed="false">${icon('eye')}</button>
            </div>
            <p id="password-hint" class="field-hint">请妥善保管密码，忘记后无法找回。</p>
            <div class="step-heading file-heading"><span class="step-number">02</span><span id="file-label">添加小说文件</span><span class="file-count" id="file-count">支持批量选择</span></div>
            <input id="file-input" class="visually-hidden" type="file" accept=".txt,text/plain" multiple tabindex="-1" aria-label="添加 TXT 文件" />
            <button type="button" class="dropzone" id="dropzone" aria-describedby="drop-hint">
              <span class="upload-symbol">${icon('upload')}</span>
              <strong>拖放文件到这里，或<span>选择文件</span></strong>
              <small id="drop-hint">TXT 文本 · 支持 UTF-8、UTF-16 和 GBK 编码</small>
            </button>
            <div id="queue" hidden>
              <div class="queue-heading"><span id="queue-summary"></span><button type="button" id="clear-files" class="text-button">清空</button></div>
              <ul id="file-list" class="file-list" aria-label="已选择文件"></ul>
            </div>
            <button type="submit" id="process" class="button button-primary">${icon('lock')}<span id="process-label">加密并下载 ZIP</span>${icon('arrow')}</button>
          </fieldset>
        </form>
        <div id="progress-area" class="progress-area" hidden>
          <div class="progress-heading"><span id="progress-text"></span><button class="text-button" id="cancel">取消处理</button></div>
          <progress id="progress" max="100" value="0" aria-label="处理进度"></progress>
        </div>
        <p id="status" class="status" role="status" aria-live="polite" hidden></p>
        <a id="download" class="button button-outline result-download" hidden>${icon('download')}再次下载 ZIP</a>
        <p class="local-note">${icon('shield')} 文件和密码仅在本机处理，不会上传</p>
      </section>
      <aside class="side-panel">
        <div class="art-card">
          <img src="./icons/icon-512.png" width="512" height="512" alt="象牙白书本与玫瑰金锁组成的应用图标" />
          <span class="art-caption">PRIVATE BY DESIGN</span>
        </div>
        <div class="side-copy">
          <h2>属于你的故事，<br />由你决定谁能打开。</h2>
          <p>选好文件，设置密码。<br />余下的，交给小说加密。</p>
        </div>
        <div class="feature-row">${icon('shield')}<div><strong>本地处理</strong><span>无需登录，也不经过服务器</span></div></div>
        <div class="feature-row">${icon('book')}<div><strong>旧文件也能打开</strong><span>兼容新旧版本的加密小说</span></div></div>
        <div class="feature-row">${icon('monitor')}<div><strong>像应用一样使用</strong><span>安装到桌面，离线也能处理</span></div></div>
      </aside>
    </div>
    <details class="help">
      <summary>${icon('help')}使用前的小提示<span>＋</span></summary>
      <div class="help-content">
        <p><strong>如何使用？</strong>选择加密或解密，输入同一个密码，添加一个或多个 TXT 文件。完成后下载 ZIP，解压即可获得结果，原始文件不会被修改。</p>
        <p><strong>支持哪些格式？</strong>导入 TXT 文本；加密后文件名增加 _enc，解密后恢复原文件名。同名结果自动编号，不会互相覆盖。</p>
        <p><strong>处理失败怎么办？</strong>在文件列表查看具体原因。部分失败时仍可下载成功的文件；修正密码或文件后可重新处理。取消会丢弃本批次结果。</p>
        <p><strong>离线和更新</strong>第一次联网打开，等页面底部显示「已就绪，可离线使用」。缓存只保存应用资源，文件、密码与结果不保存到站点存储；关闭页面前请下载结果。联网发现新版本后会自动更新；若有未完成的操作，会等你下载结果并清空文件与密码。</p>
      </div>
    </details>
    <footer><span class="offline"><i></i><span id="offline-status">正在检查应用状态…</span></span><span>你的文字，始终在你手中。</span></footer>
  </main>
  <dialog id="install-dialog" aria-labelledby="install-title">
    <div class="dialog-content">
      <button id="close-install" class="icon-button dialog-close" aria-label="关闭安装说明">${icon('close')}</button>
      <img src="./icons/icon-192.png" width="72" height="72" alt="" />
      <h2 id="install-title">让小说加密住进桌面</h2>
      <p>独立窗口打开，准备完成后可离线使用。</p>
      <ul class="install-steps">
        <li><strong>电脑 Chrome / Edge</strong><span>点击地址栏的安装图标，或在浏览器菜单中选择安装此应用。</span></li>
        <li><strong>iPhone / iPad</strong><span>用 Safari 打开此网页，点「分享」→「添加到主屏幕」。</span></li>
        <li><strong>Android</strong><span>用 Chrome 打开，在菜单中选择「安装应用」或「添加到主屏幕」。</span></li>
        <li><strong>Mac Safari</strong><span>在「文件」菜单选择「添加到程序坞」（支持此功能的系统版本）。</span></li>
      </ul>
      <p class="field-hint">若浏览器不支持安装，仍可直接在网页中使用。</p>
    </div>
  </dialog>`;

const password = $<HTMLInputElement>('#password');
const fileInput = $<HTMLInputElement>('#file-input');
const controls = $<HTMLFieldSetElement>('#controls');
const download = $<HTMLAnchorElement>('#download');
const progress = $<HTMLProgressElement>('#progress');
let mode: Mode = new URLSearchParams(location.search).get('mode') === 'decrypt' || /\/decrypt(?:\.html)?\/?$/.test(location.pathname) ? 'decrypt' : 'encrypt';
let files: File[] = [];
let results = new Map<number, FileResult>();
let busy = false;
let controller: AbortController | undefined;
let resultUrl: string | undefined;
// 安卓应用里保留结果本身，供「再次保存」使用；网页版用 resultUrl 下载
let resultBlob: Blob | undefined;
const native = isNativeApp();
if (native) {
  // 安卓应用：去掉网页版、浏览器才有的说法（拖放、下载、安装到桌面、联网更新）
  document.documentElement.classList.add('native-app');
  download.lastChild!.textContent = '再次保存 ZIP';
  $('#dropzone strong').innerHTML = '<span>点这里选择 TXT 文件</span>';
  const offlineFeature = $('.feature-row:last-of-type div');
  offlineFeature.innerHTML = '<strong>全程离线</strong><span>不联网，也不申请任何权限</span>';
  const help = document.querySelectorAll<HTMLParagraphElement>('.help-content p');
  help[0].innerHTML = '<strong>如何使用？</strong>选择加密或解密，输入同一个密码，添加一个或多个 TXT 文件。完成后 ZIP 自动存到手机的「下载/小说加密」文件夹，解压即可获得结果，原始文件不会被修改。';
  help[2].innerHTML = '<strong>处理失败怎么办？</strong>在文件列表查看具体原因。部分失败时仍会保存成功的文件；修正密码或文件后可重新处理。取消会丢弃本批次结果。';
  help[3].innerHTML = '<strong>离线和隐私</strong>应用全程不联网。文件、密码与结果都不会留在应用里，处理完的 ZIP 只存在「下载/小说加密」文件夹。';
}
const actionVerb = native ? '保存' : '下载';

function notifyWork(): void { window.dispatchEvent(new Event('workchange')); }
function formatSize(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${(bytes / 1024).toFixed(1)} KB`;
}
function status(message: string, kind: 'info' | 'success' | 'error' = 'info'): void {
  $('#status').textContent = message;
  $('#status').className = `status ${kind}`;
  $('#status').hidden = !message;
}
function releaseResult(): void {
  if (resultUrl) URL.revokeObjectURL(resultUrl);
  resultUrl = undefined;
  resultBlob = undefined;
  download.hidden = true;
  download.removeAttribute('href');
  $('#progress-area').hidden = true;
}
function resetResults(): void { releaseResult(); results.clear(); status(''); }
function renderFiles(): void {
  $('#queue').hidden = !files.length;
  $('#file-count').textContent = files.length ? `${files.length} 个文件` : '支持批量选择';
  $('#queue-summary').textContent = `已选择 ${files.length} 个文件 · ${formatSize(files.reduce((sum, file) => sum + file.size, 0))}`;
  const list = $('#file-list');
  list.replaceChildren();
  for (const [index, file] of files.entries()) {
    const result = results.get(index);
    const row = document.createElement('li');
    row.className = `file-row ${result?.state ?? 'waiting'}`;
    // Only static markup is templated. File names and errors always use textContent.
    row.innerHTML = `${icon(result?.state === 'success' ? 'check' : 'file')}<div class="file-info"><strong></strong><span></span></div><button type="button" class="icon-button remove-file">${icon('close')}</button>`;
    row.querySelector('strong')!.textContent = file.name;
    row.querySelector('.file-info span')!.textContent = result?.message ?? `${formatSize(file.size)} · 等待处理`;
    const remove = row.querySelector<HTMLButtonElement>('button')!;
    remove.disabled = busy;
    remove.setAttribute('aria-label', `移除 ${file.name}`);
    remove.addEventListener('click', () => {
      if (busy) return;
      files.splice(index, 1);
      resetResults(); renderFiles(); notifyWork();
    });
    list.append(row);
  }
}
function setMode(next: Mode, changeUrl = true): void {
  if (busy) return;
  mode = next;
  files = []; password.value = ''; fileInput.value = '';
  password.type = 'password';
  $('#toggle-password').setAttribute('aria-label', '显示密码');
  $('#toggle-password').setAttribute('aria-pressed', 'false');
  resetResults(); renderFiles();
  const encrypt = mode === 'encrypt';
  $('#encrypt-mode').setAttribute('aria-pressed', String(encrypt));
  $('#decrypt-mode').setAttribute('aria-pressed', String(!encrypt));
  $('#password-label').textContent = encrypt ? '设置加密密码' : '输入解密密码';
  password.placeholder = encrypt ? '输入本批文件共用的密码' : '输入加密时使用的密码';
  $('#password-hint').textContent = encrypt ? '请妥善保管密码，忘记后无法找回。' : '请使用原始密码，大小写和空格需要保持一致。';
  $('#file-label').textContent = encrypt ? '添加小说文件' : '添加加密文件';
  $('#drop-hint').textContent = encrypt ? 'TXT 文本 · 支持 UTF-8、UTF-16 和 GBK 编码' : '加密后的 TXT 文件 · 兼容新旧格式';
  $('#process-label').textContent = `${encrypt ? '加密' : '解密'}并${actionVerb} ZIP`;
  document.title = `${encrypt ? '小说加密' : '小说解密'} · 私密文本工具`;
  if (changeUrl) {
    const url = new URL('./', location.href);
    if (!encrypt) url.searchParams.set('mode', 'decrypt');
    history.replaceState(null, '', url);
  }
  notifyWork();
}
function addFiles(incoming: File[]): void {
  if (busy || !incoming.length) return;
  const supported = incoming.filter((file) => /\.txt$/i.test(file.name));
  resetResults();
  files.push(...supported);
  renderFiles(); notifyWork();
  if (supported.length !== incoming.length) status(`已忽略 ${incoming.length - supported.length} 个非 TXT 文件。`, 'error');
}
$('#encrypt-mode').addEventListener('click', () => { if (mode !== 'encrypt') setMode('encrypt'); });
$('#decrypt-mode').addEventListener('click', () => { if (mode !== 'decrypt') setMode('decrypt'); });
$('#toggle-password').addEventListener('click', () => {
  const show = password.type === 'password';
  password.type = show ? 'text' : 'password';
  $('#toggle-password').setAttribute('aria-label', show ? '隐藏密码' : '显示密码');
  $('#toggle-password').setAttribute('aria-pressed', String(show));
});
$('#dropzone').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => { addFiles(Array.from(fileInput.files ?? [])); fileInput.value = ''; });
$('#clear-files').addEventListener('click', () => { if (!busy) { files = []; resetResults(); renderFiles(); notifyWork(); } });
for (const eventName of ['dragenter', 'dragover'] as const) {
  $('#dropzone').addEventListener(eventName, (event) => { event.preventDefault(); if (!busy) $('#dropzone').classList.add('dragover'); });
}
$('#dropzone').addEventListener('dragleave', () => $('#dropzone').classList.remove('dragover'));
$('#dropzone').addEventListener('drop', (event) => {
  event.preventDefault(); $('#dropzone').classList.remove('dragover');
  addFiles(Array.from(event.dataTransfer?.files ?? []));
});
// Avoid accidental navigation when a file is dropped outside the upload target.
window.addEventListener('dragover', (event) => event.preventDefault());
window.addEventListener('drop', (event) => event.preventDefault());
// Block pinch zoom, including iOS Safari (which ignores user-scalable=no) and trackpad pinch (ctrl + wheel).
for (const eventName of ['gesturestart', 'gesturechange'] as const) document.addEventListener(eventName, (event) => event.preventDefault());
document.addEventListener('touchmove', (event) => { if (event.touches.length > 1) event.preventDefault(); }, { passive: false });
window.addEventListener('wheel', (event) => { if (event.ctrlKey) event.preventDefault(); }, { passive: false });
$('#cancel').addEventListener('click', () => { controller?.abort(); status('正在取消，等待当前步骤结束…'); });
password.addEventListener('input', notifyWork);
window.addEventListener('beforeunload', (event) => { if (busy) { event.preventDefault(); event.returnValue = ''; } });

// 安卓应用：保存到「下载/小说加密」。失败时保留结果，可以点「再次保存 ZIP」重试
async function saveNative(summary = '', kind: 'success' | 'error' = 'success'): Promise<void> {
  if (!resultBlob) return;
  try {
    const where = await saveToDownloads(resultBlob, download.download);
    status(`${summary}已保存到 ${where}`, kind);
  } catch {
    status(`${summary}保存到「下载」文件夹失败，请检查手机存储空间后点「再次保存 ZIP」。`, 'error');
  }
}
download.addEventListener('click', (event) => {
  if (!native) return;
  event.preventDefault();
  if (!busy) void saveNative();
});

$('#process-form').addEventListener('submit', (event) => {
  event.preventDefault();
  void run();
});
async function run(): Promise<void> {
  if (busy) return;
  if (!password.value.trim()) { status('请先输入密码。', 'error'); password.focus(); return; }
  if (!files.length) { status('请先添加至少一个 TXT 文件。', 'error'); $('#dropzone').focus(); return; }
  resetResults();
  busy = true; controls.disabled = true;
  $<HTMLButtonElement>('#encrypt-mode').disabled = true;
  $<HTMLButtonElement>('#decrypt-mode').disabled = true;
  controller = new AbortController();
  renderFiles(); notifyWork();
  $('#progress-area').hidden = false; $('#cancel').hidden = false;
  try {
    const result = await processBatch({
      files: [...files], password: password.value, mode, signal: controller.signal,
      onFile: (item) => { results.set(item.index, item); renderFiles(); },
      onProgress: (item) => {
        progress.value = item.percent;
        $('#progress-text').textContent = item.stage === 'key' ? '正在准备密钥…'
          : item.stage === 'zip' ? '正在打包 ZIP…' : `已处理 ${item.completed} / ${item.total} 个文件`;
      },
    });
    if (!result.blob) { status('所有文件均处理失败，请查看文件列表中的原因。', 'error'); return; }
    resultUrl = URL.createObjectURL(result.blob);
    resultBlob = result.blob;
    download.href = resultUrl;
    download.download = mode === 'encrypt' ? '加密小说包.zip' : '解密小说包.zip';
    download.hidden = false;
    const summary = `已完成 ${result.succeeded} 个文件${result.failed ? `，${result.failed} 个失败，请查看列表` : ''}。`;
    const kind = result.failed ? 'error' : 'success';
    $('#progress-text').textContent = '处理完成';
    if (native) {
      status(`${summary}正在保存到「下载」文件夹…`, kind);
      await saveNative(summary, kind);
    } else {
      download.click();
      status(`${summary}ZIP 已准备好；若下载未开始，请点击下方按钮。`, kind);
    }
  } catch (error) {
    if (controller.signal.aborted) {
      results.clear();
      status('已取消处理，本批次结果已丢弃，可以重新开始。');
    } else status(error instanceof Error ? error.message : '处理失败，请重试。', 'error');
  } finally {
    busy = false; controls.disabled = false;
    $<HTMLButtonElement>('#encrypt-mode').disabled = false;
    $<HTMLButtonElement>('#decrypt-mode').disabled = false;
    $('#cancel').hidden = true;
    if (!resultUrl) $('#progress-area').hidden = true;
    renderFiles(); notifyWork();
  }
}
setMode(mode, false);
setupPwa(() => busy || files.length > 0 || Boolean(password.value) || Boolean(resultUrl), native);
