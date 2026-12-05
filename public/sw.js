/* Fluye PWA v2: only public, explicitly listed resources enter Cache Storage. */
const CACHE = 'fluye-pwa-public-v2';
const PUBLIC_FILES = [
  '/offline.html', '/instalar.html', '/pwa/offline.css', '/pwa/offline.js',
  '/pwa/lite-store.js', '/manifest.webmanifest', '/icons/fluye.svg', '/icons/fluye-192.png',
  '/icons/fluye-512.png', '/icons/fluye-maskable-512.png', '/icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(PUBLIC_FILES);
    if (typeof self.skipWaiting === 'function') await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('fluye-pwa-public-') && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  // Never intercept mutations, API traffic, or requests to another origin.
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(request);
        if (fresh.ok && !url.search && PUBLIC_FILES.includes(url.pathname)) {
          const cache = await caches.open(CACHE);
          if (typeof cache.put === 'function') await cache.put(url.pathname, fresh.clone());
        }
        return fresh;
      } catch {
        const cache = await caches.open(CACHE);
        const publicPage = !url.search && PUBLIC_FILES.includes(url.pathname)
          ? await cache.match(url.pathname) : null;
        return publicPage || (await cache.match('/offline.html')) || Response.error();
      }
    })());
    return;
  }

  if (PUBLIC_FILES.includes(url.pathname)) {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(request);
        if (fresh.ok) {
          const cache = await caches.open(CACHE);
          if (typeof cache.put === 'function') await cache.put(url.pathname, fresh.clone());
        }
        return fresh;
      } catch {
        const cache = await caches.open(CACHE);
        return (await cache.match(url.pathname)) || Response.error();
      }
    })());
  }
});

// Activated explicitly by the user preparing the new offline mode.
self.addEventListener('message', (event) => {
  if (event.data?.type === 'ACTIVATE_LITE' && typeof self.skipWaiting === 'function') {
    self.skipWaiting();
  }
});
