/* Casing service worker template. The build replaces both placeholders. */

const BUILD_ID = 'af66eab9ff';
const CACHE = `vault-${BUILD_ID}`;
const PRECACHE = ["CREDITS.md","assets/icons/apple-touch-icon.png","assets/icons/favicon.svg","assets/icons/icon-192.png","assets/icons/icon-512.png","assets/icons/icon-maskable-512.png","index.html","manifest.webmanifest","src/engine/brand.js","src/engine/constants.js","src/engine/floor.js","src/engine/game.js","src/engine/geometry.js","src/engine/rng.js","src/engine/selectors.js","src/main.js","src/styles/base.css","src/styles/board.css","src/styles/home.css","src/styles/hud.css","src/styles/layout.css","src/styles/motion.css","src/styles/result.css","src/styles/settings.css","src/styles/tokens.css","src/ui/alarm-feedback.js","src/ui/app.js","src/ui/audio.js","src/ui/board.js","src/ui/copy.js","src/ui/haptics.js","src/ui/hud.js","src/ui/icons.js","src/ui/motion.js","src/ui/result.js","src/ui/settings.js","src/ui/sound-cues.js"];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) =>
        // A unique query bypasses the old SW's cache-first asset handler, so
        // the new cache can never be seeded with stale JS/CSS.
        cache.addAll(
          PRECACHE.map(
            (url) =>
              new Request(`${url}?sw=${BUILD_ID}`, { cache: 'reload' }),
          ),
        ),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('vault-') && key !== CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() =>
        caches.match(new URL('./index.html', self.location).href, {
          ignoreSearch: true,
        }),
      ),
    );
    return;
  }

  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(request);
    }),
  );
});
