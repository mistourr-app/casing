import { BRAND } from './engine/brand.js';
import { createApp } from './ui/app.js';
import { COPY } from './ui/copy.js';

function registerServiceWorker() {
  const environment = document.querySelector('meta[name="app-env"]')?.getAttribute('content');
  if (environment !== 'production') return;
  if (!('serviceWorker' in navigator)) return;

  let refreshing = false;
  const hadController = Boolean(navigator.serviceWorker.controller);
  if (hadController) {
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    });
  }

  window.addEventListener(
    'load',
    () => {
      navigator.serviceWorker
        .register('./sw.js', { scope: './', updateViaCache: 'none' })
        .then((registration) => registration.update())
        .catch((error) => console.warn('Service worker registration failed.', error));
    },
    { once: true },
  );
}

function boot() {
  try {
    const app = createApp(document);
    const environment = document
      .querySelector('meta[name="app-env"]')
      ?.getAttribute('content');
    if (environment === 'dev') globalThis.__CASING__ = app;
  } catch (error) {
    console.error(`${BRAND} failed to start.`, error);
    const app = document.getElementById('app');
    if (app) app.dataset.boot = 'error';
    const notice = document.getElementById('notice');
    if (notice) notice.textContent = COPY.bootError;
  }
  registerServiceWorker();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
