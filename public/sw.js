/* Fluye PWA v4: only public, explicitly listed resources enter Cache Storage. */
const CACHE = 'fluye-pwa-public-v7-7cf0ad70e0bfb3ee';
const PUBLIC_FILES = [
  '/offline.html', '/instalar.html', '/pwa/offline.css', '/pwa/offline.js',
  '/pwa/lite-store.js', '/pwa/offline-model.js', '/pwa/locale.js', '/manifest.webmanifest', '/icons/fluye.svg', '/icons/fluye-192.png',
  '/icons/fluye-512.png', '/icons/fluye-maskable-512.png', '/icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(PUBLIC_FILES);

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
      const cache = await caches.open(CACHE);
      if (!url.search && PUBLIC_FILES.includes(url.pathname)) {
        const cached = await cache.match(url.pathname);
        if (cached) return cached;
      }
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

  if (!url.search && PUBLIC_FILES.includes(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(url.pathname);
      if (cached) return cached;
      return fetch(request);
    })());
  }
});

// Activated explicitly by the user; keys remain in memory and expire.
const liteKeys=new Map();
self.addEventListener('message',event=>{
 if(['ACTIVATE_LITE','ACTIVATE_UPDATE'].includes(event.data?.type)&&typeof self.skipWaiting==='function'){self.skipWaiting();return;}
 const {type,userId,key,expiresAt}=event.data||{};if(!['SET_LITE_KEY','GET_LITE_KEY','CLEAR_LITE_KEY'].includes(type)||!event.ports?.[0])return;
 if(type==='SET_LITE_KEY'&&key?.type==='secret'&&key.extractable===false&&key.algorithm?.name==='AES-GCM')liteKeys.set(userId,{key,expiresAt:Math.min(Number(expiresAt)||0,Date.now()+900000)});
 if(type==='CLEAR_LITE_KEY')liteKeys.delete(userId);
 const stored=liteKeys.get(userId);if(stored&&stored.expiresAt<=Date.now())liteKeys.delete(userId);
 event.ports[0].postMessage(type==='GET_LITE_KEY'?liteKeys.get(userId)||null:{ok:true});
});
