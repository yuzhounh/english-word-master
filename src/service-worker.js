const manifest = __OFFLINE_MANIFEST__;
const prefix = 'wordmaster-shell-';
const cacheName = prefix + manifest.version;
const app = new URL(self.registration.scope);
const shell = new URL('index.html', app).href;
const assetUrls = new Set([...manifest.required, ...manifest.optional].map(path => new URL(path, app).href));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(manifest.required)));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const entries = await caches.keys();
    await Promise.all(entries.filter(name => name.startsWith(prefix) && name !== cacheName).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== app.origin) return;

  if (request.mode === 'navigate' && url.pathname === app.pathname) {
    // The fallback HTML and its compiled assets always come from the same build.
    event.respondWith(fetch(request).catch(async error => {
      const cached = await caches.match(shell, { cacheName });
      if (cached) return cached;
      throw error;
    }));
  } else if (assetUrls.has(url.href)) {
    event.respondWith((async () => {
      const cache = await caches.open(cacheName);
      const cached = await cache.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone()).catch(() => {});
      return response;
    })());
  }
});
