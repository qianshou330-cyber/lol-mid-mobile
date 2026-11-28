// Versioned Service Worker for fast repeat loads & offline-resilient asset caching
const CACHE_NAME = 'rift-moba-assets-v16';

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(Promise.resolve());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  // Pass through HTTP Byte-Range requests natively so iOS Safari / Mobile Chrome <video> streaming (206) always works!
  if (req.headers.has('range')) return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Cache-First for immutable binary/media game assets (models, textures, icons, mp3 audio, mp4 loops)
  const isStaticAsset =
    url.pathname.includes('/assets/lol_models/') ||
    url.pathname.includes('/assets/world/') ||
    url.pathname.includes('/assets/ui/') ||
    url.pathname.includes('/assets/vfx/') ||
    url.pathname.includes('/assets/video/') ||
    url.pathname.includes('/assets/audio/');

  if (isStaticAsset) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        const resp = await fetch(req);
        if (resp && resp.status === 200) {
          cache.put(req, resp.clone()).catch(() => {});
        }
        return resp;
      }),
    );
  }
});
