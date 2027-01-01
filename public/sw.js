const CACHE_NAME = 'zanko-pwa-v59';
const PRECACHE_ASSETS = [
  './',
  './index.html',
  './zanko-app.html',
  './manifest.webmanifest',
  './manifest.json',
  './firebase-applet-config.json',
  './apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png'
];

function toCleanCacheResponse(response) {
  if (!response) return response;
  const cloned = response.clone();
  if (!cloned.redirected) return cloned;
  return new Response(cloned.body, {
    status: cloned.status,
    statusText: cloned.statusText,
    headers: cloned.headers
  });
}

self.addEventListener('message', (event) => {
  const data = event && event.data ? event.data : null;
  if (!data || !data.type) return;
  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }
  if (data.type === 'CLEAR_CACHES') {
    event.waitUntil(
      caches.keys().then((keys) => Promise.all(keys.map((key) => caches.delete(key)))).then(() => self.skipWaiting())
    );
  }
});

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      const extraAssets = new Set();
      for (const asset of PRECACHE_ASSETS) {
        try {
          const response = await fetch(asset, { cache: 'no-cache' });
          if (response && response.ok) {
            const cleanRes = toCleanCacheResponse(response);
            await cache.put(asset, cleanRes);
            if (asset === './index.html') {
              const html = await response.clone().text().catch(() => '');
              const matches = html.matchAll(/(?:src|href)=["'](\.?\/assets\/[^"']+)["']/g);
              for (const m of matches) {
                if (m[1]) extraAssets.add(m[1].startsWith('./') ? m[1] : `.${m[1]}`);
              }
            }
          }
        } catch {
          // Skip assets not present in single-file deployments
        }
      }
      for (const asset of extraAssets) {
        try {
          const response = await fetch(asset, { cache: 'no-cache' });
          if (response && response.ok) {
            await cache.put(asset, toCleanCacheResponse(response));
          }
        } catch {}
      }
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Only handle same-origin requests in local PWA cache (Firebase/Google APIs always hit network directly)
  if (url.origin !== self.location.origin) return;

  // Never cache version.json so mandatory update detection stays real-time
  if (url.pathname.endsWith('/version.json') || url.pathname === '/version.json') {
    event.respondWith(
      fetch(req, { cache: 'no-store' }).catch(() => new Response('{"versionCode":0}', {
        status: 503,
        headers: { 'Content-Type': 'application/json' }
      }))
    );
    return;
  }

  // Always fetch firebase-applet-config.json network-first with cache fallback
  if (url.pathname.endsWith('/firebase-applet-config.json') || url.pathname === '/firebase-applet-config.json') {
    event.respondWith(
      fetch(req, { cache: 'no-store' })
        .then((res) => {
          if (res && res.ok) {
            const copy = toCleanCacheResponse(res);
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  const isHtml =
    req.mode === 'navigate' ||
    url.pathname.endsWith('.html') ||
    url.pathname.endsWith('/');

  if (isHtml) {
    event.respondWith(
      fetch(req, { cache: 'no-store' })
        .then((res) => {
          if (res && res.ok) {
            const copy = toCleanCacheResponse(res);
            const appCopy = url.pathname.endsWith('/zanko-app.html') ? toCleanCacheResponse(res) : null;
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(req, copy).catch(() => {});
              if (appCopy) {
                cache.put('./zanko-app.html', appCopy).catch(() => {});
              }
            }).catch(() => {});
          }
          return res;
        })
        .catch(async () => {
          const cached = await caches.match(req);
          if (cached) return cached;
          if (url.pathname.endsWith('/zanko-app.html')) {
            const appCached = await caches.match('./zanko-app.html');
            if (appCached) return appCached;
          }
          return (
            (await caches.match('./index.html')) ||
            (await caches.match('./zanko-app.html')) ||
            (await caches.match('./')) ||
            new Response('', { status: 503, statusText: 'Offline' })
          );
        })
    );
    return;
  }

  const isCodeOrConfig =
    url.pathname.startsWith('/src/') ||
    url.pathname.startsWith('/@') ||
    url.pathname.endsWith('.js') ||
    url.pathname.endsWith('.mjs') ||
    url.pathname.endsWith('.ts') ||
    url.pathname.endsWith('.tsx') ||
    url.pathname.endsWith('.css') ||
    url.pathname.endsWith('.webmanifest') ||
    url.pathname.endsWith('.json');

  if (isCodeOrConfig) {
    event.respondWith(
      fetch(req, { cache: 'no-store' })
        .then((res) => {
          if (res && res.ok) {
            const copy = toCleanCacheResponse(res);
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) {
        fetch(req)
          .then((res) => {
            if (res && res.ok) {
              caches.open(CACHE_NAME).then((cache) => cache.put(req, toCleanCacheResponse(res))).catch(() => {});
            }
          })
          .catch(() => {});
        return cached;
      }
      return fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = toCleanCacheResponse(res);
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      });
    })
  );
});
