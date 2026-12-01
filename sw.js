const CACHE_NAME = 'allbooks-cache-v220';
const CORE_URLS = [
  './index.html',
  './all_books.html',
  './styles.css',
  './icons.js',
  './api.js',
  './library.js',
  './search.js',
  './bookmark.js',
  './app.js',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './apple-touch-icon.png'
];

const OPTIONAL_ASSETS = [];

self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(async cache => {
      await Promise.all(CORE_URLS.map(url => cache.add(new Request(url, { cache: 'reload' }))));
      await Promise.allSettled(OPTIONAL_ASSETS.map(url => cache.add(url)));
    })
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(cacheNames =>
        Promise.all(
          cacheNames
            .filter(name => name !== CACHE_NAME)
            .map(name => caches.delete(name))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;

  const requestUrl = new URL(event.request.url);
  const isSameOrigin = requestUrl.origin === self.location.origin;
  if (!isSameOrigin) return;

  const isDynamicCore = isSameOrigin && (
    requestUrl.pathname.endsWith('/index.html') ||
    requestUrl.pathname.endsWith('/all_books.html') ||
    requestUrl.pathname.endsWith('/styles.css') ||
    requestUrl.pathname.endsWith('/icons.js') ||
    requestUrl.pathname.endsWith('/api.js') ||
    requestUrl.pathname.endsWith('/library.js') ||
    requestUrl.pathname.endsWith('/search.js') ||
    requestUrl.pathname.endsWith('/bookmark.js') ||
    requestUrl.pathname.endsWith('/app.js') ||
    requestUrl.pathname.endsWith('/manifest.json') ||
    requestUrl.pathname.endsWith('/')
  );

  // v218 P0: Stale-While-Revalidate — 캐시 즉시 응답 + 백그라운드 최신화
  if (isDynamicCore) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(event.request, { ignoreSearch: true })
        || (requestUrl.pathname.endsWith('/') ? await cache.match('./all_books.html') : null);

      const networkPromise = fetch(event.request, { cache: 'no-cache' })
        .then(response => {
          if (response && response.ok) {
            cache.put(event.request, response.clone());
          }
          return response;
        })
        .catch(() => null);

      if (cached) {
        event.waitUntil(networkPromise);
        return cached;
      }

      const fresh = await networkPromise;
      if (fresh) return fresh;

      return new Response('오프라인 상태입니다.', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      });
    })());
    return;
  }

  event.respondWith(
    caches.match(event.request, { ignoreSearch: true }).then(cached => {
      if (cached) return cached;
      return fetch(event.request, { cache: 'no-cache' })
        .then(response => {
          if (response && (response.ok || response.type === 'opaque')) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(event.request, clone));
          }
          return response;
        })
        .catch(() => new Response('', { status: 503, statusText: 'Offline' }));
    })
  );
});
