/** Persisted player preferences. Pure storage logic, safe when storage is unavailable. */

export const SETTINGS_KEY = 'casing.settings.v1';

export const DEFAULT_SETTINGS = Object.freeze({
  sound: true,
  music: true,
  haptics: true,
  volume: 100,
});

export const SETTING_KEYS = Object.freeze(['sound', 'music', 'haptics']);

function defaultStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function normalizeVolume(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_SETTINGS.volume;
  return Math.max(0, Math.min(100, Math.round(parsed)));
}

export function normalizeSettings(value) {
  const source = value && typeof value === 'object' ? value : {};
  return {
    sound:
      typeof source.sound === 'boolean' ? source.sound : DEFAULT_SETTINGS.sound,
    music:
      typeof source.music === 'boolean' ? source.music : DEFAULT_SETTINGS.music,
    haptics:
      typeof source.haptics === 'boolean'
        ? source.haptics
        : DEFAULT_SETTINGS.haptics,
    volume: normalizeVolume(source.volume ?? DEFAULT_SETTINGS.volume),
  };
}

export function loadSettings(storage = defaultStorage()) {
  if (!storage) return { ...DEFAULT_SETTINGS };
  try {
    const raw = storage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return normalizeSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings, storage = defaultStorage()) {
  const normalized = normalizeSettings(settings);
  if (!storage) return normalized;
  try {
    storage.setItem(SETTINGS_KEY, JSON.stringify(normalized));
  } catch {
    // Storage can be unavailable or full; preferences stay in memory.
  }
  return normalized;
}

export function toggleSetting(settings, key) {
  const normalized = normalizeSettings(settings);
  if (!SETTING_KEYS.includes(key)) return normalized;
  return { ...normalized, [key]: !normalized[key] };
}

export function setVolume(settings, value) {
  return normalizeSettings({ ...settings, volume: value });
}
