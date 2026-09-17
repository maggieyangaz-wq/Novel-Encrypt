/* Generated during build. Cache only app resources, never user files or results. */
const PREFIX = 'novel-encrypt:' + self.registration.scope + ':';
const CACHE = PREFIX + '__VERSION__';
const ASSETS = __ASSETS__;
const urls = new Set(ASSETS.map((path) => new URL(path, self.registration.scope).href));

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all([...urls].map(async (url) => {
      const response = await fetch(new Request(url, { cache: 'reload' }));
      if (!response.ok) throw new Error('Unable to cache app resource: ' + url);
      // Cloudflare redirects index.html to / and decrypt.html to /decrypt.
      // Navigation requests cannot consume a redirected response from respondWith.
      // Copy the body and headers to make each cached entry an ordinary response.
      await cache.put(url, new Response(response.body, {
        status: response.status, statusText: response.statusText, headers: response.headers,
      }));
    }));
  })());
});
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(PREFIX) && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') event.waitUntil(self.skipWaiting());
});
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  const root = new URL(self.registration.scope);
  if (url.origin !== root.origin || !url.pathname.startsWith(root.pathname)) return;
  let path = url.pathname.slice(root.pathname.length);
  if (event.request.mode === 'navigate') {
    // Query strings select modes, but all modes share the same cached shell.
    if (path === '' || path === 'index.html') path = 'index.html';
    else if (path === 'decrypt' || path === 'decrypt.html') path = 'decrypt.html';
    else return;
  }
  const key = new URL(path, root).href;
  if (!urls.has(key)) return;
  event.respondWith((async () => {
    const cached = await (await caches.open(CACHE)).match(key);
    return cached || fetch(event.request);
  })());
});
