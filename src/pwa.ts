interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function setupPwa(hasWork: () => boolean, native = false): void {
  const install = document.querySelector<HTMLButtonElement>('#install')!;
  if (native) {
    // 安卓应用：界面已打包在 APK 里，本来就离线可用，不需要安装按钮、离线缓存和网页更新检查
    install.hidden = true;
    document.querySelector<HTMLElement>('#offline-status')!.textContent = '安卓应用 · 全程离线，不联网';
    return;
  }
  const dialog = document.querySelector<HTMLDialogElement>('#install-dialog')!;
  const offline = document.querySelector<HTMLElement>('#offline-status')!;
  const updateBanner = document.querySelector<HTMLElement>('#update-banner')!;
  const updateHint = document.querySelector<HTMLElement>('#update-hint')!;
  let prompt: InstallPromptEvent | undefined;
  let registration: ServiceWorkerRegistration | undefined;
  let reloadRequested = false;
  let updatedController = false;
  let ready = false;
  const display = matchMedia('(display-mode: standalone)');
  const isStandalone = () => display.matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const reflectInstalled = () => {
    if (isStandalone()) { install.textContent = '已安装'; install.disabled = true; }
  };
  reflectInstalled();
  display.addEventListener('change', reflectInstalled);
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    prompt = event as InstallPromptEvent;
  });
  window.addEventListener('appinstalled', () => {
    prompt = undefined;
    install.textContent = '已安装';
    install.disabled = true;
    dialog.close();
  });
  install.addEventListener('click', async () => {
    if (!prompt) { dialog.showModal(); return; }
    try { await prompt.prompt(); await prompt.userChoice; }
    catch { dialog.showModal(); }
    finally { prompt = undefined; }
  });
  document.querySelector('#close-install')!.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
  const reflectNetwork = () => {
    offline.textContent = ready
      ? (navigator.onLine ? '已就绪，可离线使用' : '离线模式 · 可以正常使用')
      : (navigator.onLine ? '正在准备离线使用…' : '尚未准备好离线资源');
  };
  const checkForUpdates = () => {
    if (navigator.onLine) void registration?.update().catch(() => {});
  };
  window.addEventListener('online', () => { reflectNetwork(); checkForUpdates(); });
  window.addEventListener('offline', reflectNetwork);
  const reflectUpdate = () => {
    if (reloadRequested) {
      if (updatedController && !hasWork()) { location.reload(); return; }
      updateBanner.hidden = false;
      updateHint.textContent = updatedController
        ? '新版本已就绪。下载结果并清空文件与密码后会自动更新。'
        : '正在应用新版本…';
      return;
    }
    const worker = registration?.waiting;
    if (!worker || !navigator.serviceWorker.controller) {
      updateBanner.hidden = true;
      return;
    }
    updateBanner.hidden = false;
    if (hasWork()) {
      updateHint.textContent = '新版本已下载。下载结果并清空文件与密码后会自动更新。';
      return;
    }
    reloadRequested = true;
    updatedController = false;
    updateHint.textContent = '正在应用新版本…';
    worker.postMessage({ type: 'SKIP_WAITING' });
  };
  window.addEventListener('workchange', reflectUpdate);
  if (!import.meta.env.PROD || !('serviceWorker' in navigator) || !isSecureContext) {
    offline.textContent = import.meta.env.DEV ? '开发预览 · 离线功能在正式版启用' : '当前浏览器暂不支持离线缓存';
    return;
  }
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    updatedController = true;
    reflectUpdate();
  });
  reflectNetwork();
  void navigator.serviceWorker.register(new URL('./sw.js', document.baseURI), { scope: './', updateViaCache: 'none' })
    .then(async (value) => {
      registration = value;
      reflectUpdate();
      registration.addEventListener('updatefound', () => {
        const worker = registration?.installing;
        worker?.addEventListener('statechange', () => { if (worker.state === 'installed') reflectUpdate(); });
      });
      await navigator.serviceWorker.ready;
      ready = true;
      reflectNetwork();
      reflectUpdate();
      checkForUpdates();
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') checkForUpdates();
      });
      window.setInterval(() => {
        if (document.visibilityState === 'visible') checkForUpdates();
      }, 60 * 60 * 1000);
    })
    .catch(() => { offline.textContent = '离线准备失败，联网刷新后可重试'; });
}
