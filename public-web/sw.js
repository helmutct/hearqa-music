/**
 * Service worker for music.hearqa.com.
 *
 * `__HEARQA_BUILD_ID__` is LOAD-BEARING: scripts/deploy-web.sh replaces it with
 * a git-sha + timestamp on every deploy. Without a unique CACHE_NAME this file
 * ships byte-identical, the browser never detects an update, and an installed
 * SW keeps serving stale JS forever regardless of how fresh S3/CloudFront are.
 * hearqa-website hit exactly that bug in production.
 */
const CACHE_NAME = 'hearqa-music-__HEARQA_BUILD_ID__';
const CORE_ASSETS = ['/', '/manifest.json', '/icon.svg', '/icon-192.png', '/icon-512.png'];
const STATIC_PATHS = new Set(CORE_ASSETS.concat(['/.vite/manifest.json']));
const STATIC_EXT_RE = /\.(?:css|js|mjs|png|svg|ico|woff2?)$/;

async function precacheStaticAssets() {
  const cache = await caches.open(CACHE_NAME);
  const urls = new Set(CORE_ASSETS);

  try {
    const response = await fetch('/.vite/manifest.json', { cache: 'no-store' });
    if (response.ok) {
      urls.add('/.vite/manifest.json');
      const manifest = await response.json();
      for (const entry of Object.values(manifest)) {
        if (entry && typeof entry === 'object') {
          if (typeof entry.file === 'string') urls.add(`/${entry.file}`);
          if (Array.isArray(entry.css)) entry.css.forEach((css) => urls.add(`/${css}`));
          if (Array.isArray(entry.assets)) entry.assets.forEach((asset) => urls.add(`/${asset}`));
        }
      }
    }
  } catch {
    // Best-effort precache: the app still works with runtime caching if the
    // Vite manifest is unavailable in a particular preview environment.
  }

  await cache.addAll([...urls]);
}

function isStaticAssetRequest(request) {
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return false;
  return STATIC_PATHS.has(url.pathname) || url.pathname.startsWith('/assets/') || STATIC_EXT_RE.test(url.pathname);
}

self.addEventListener('install', (event) => {
  event.waitUntil(precacheStaticAssets().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  // NEVER TOUCH THE MODEL ASSETS. `/vad/` holds a 12 MB WASM runtime and a
  // 2 MB ONNX model; `/audio/` holds the downsample AudioWorklet. Three
  // reasons this bypass is not optional:
  //
  //   1. Caching 14 MB of binary in a SW cache is pure cost — these are
  //      fetched once, when voice is first used, and are already immutable
  //      behind a content hash in the path (/vad/v<hash>/).
  //   2. The CDN's Content-Type must always win. hearqa-website shipped a
  //      wrong `.mjs` MIME for ~24h and every user's service worker cached
  //      the broken response, then kept serving it AFTER the CDN was fixed.
  //      A SW that never intercepts cannot poison itself that way.
  //   3. An AudioWorklet is fetched by the audio thread with its own rules;
  //      a SW-rewritten response is a class of bug with no good symptoms.
  const path = new URL(request.url).pathname;
  if (path.startsWith('/vad/') || path.startsWith('/audio/')) {
    event.respondWith(fetch(request));
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(request);
        const cache = await caches.open(CACHE_NAME);
        cache.put('/', fresh.clone());
        return fresh;
      } catch {
        return (await caches.match('/')) || Response.error();
      }
    })());
    return;
  }

  if (!isStaticAssetRequest(request)) return;

  event.respondWith((async () => {
    const cached = await caches.match(request);
    if (cached) return cached;
    const response = await fetch(request);
    const url = new URL(request.url);
    if (url.origin === self.location.origin && response.ok) {
      const cache = await caches.open(CACHE_NAME);
      cache.put(request, response.clone());
    }
    return response;
  })());
});
