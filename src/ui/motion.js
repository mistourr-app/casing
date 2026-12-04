/**
 * Temporary, fixed-position flight layer for item-use feedback. Everything is
 * overlaid above the board so there is no layout shift.
 */

import { createIcon } from './icons.js';

export function prefersReducedMotion() {
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

export function createFlightLayer() {
  const layer = document.createElement('div');
  layer.className = 'flight-layer';
  document.body.appendChild(layer);
  return layer;
}

export function removeFlightLayer(layer) {
  layer?.remove();
}

export function addFlightCover(layer, rect) {
  const cover = document.createElement('div');
  cover.className = 'flight-cover';
  cover.style.left = `${rect.left}px`;
  cover.style.top = `${rect.top}px`;
  cover.style.width = `${rect.width}px`;
  cover.style.height = `${rect.height}px`;
  layer.appendChild(cover);
  return cover;
}

export function flyIcon(layer, name, fromRect, toRect, { delay = 0, duration = 340 } = {}) {
  return new Promise((resolve) => {
    if (!layer || fromRect.width === 0 || toRect.width === 0) {
      resolve();
      return;
    }
    const icon = document.createElement('div');
    icon.className = 'flight-icon';
    icon.dataset.icon = name;
    const svg = createIcon(name, 'flight-icon__svg');
    if (svg) icon.appendChild(svg);

    const size = 24;
    const startX = fromRect.left + fromRect.width / 2 - size / 2;
    const startY = fromRect.top + fromRect.height / 2 - size / 2;
    const endX = toRect.left + toRect.width / 2;
    const endY = toRect.top + toRect.height / 2;
    const dx = endX - (startX + size / 2);
    const dy = endY - (startY + size / 2);

    icon.style.left = `${startX}px`;
    icon.style.top = `${startY}px`;
    layer.appendChild(icon);

    const finish = () => {
      icon.remove();
      resolve();
    };

    if (typeof icon.animate !== 'function') {
      window.setTimeout(finish, delay + duration);
      return;
    }

    const animation = icon.animate(
      [
        { transform: 'translate(0, 0) scale(1)', opacity: 0.9 },
        { transform: `translate(${dx}px, ${dy}px) scale(1.05)`, opacity: 1 },
      ],
      {
        duration,
        delay,
        easing: 'cubic-bezier(0.22, 0.61, 0.36, 1)',
        fill: 'both',
      },
    );
    animation.finished.then(finish, finish);
  });
}
