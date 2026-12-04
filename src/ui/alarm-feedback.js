/** Pure alarm-feedback policy: three flashes per rolling second. */

export const FLASH_LIMIT = 3;
export const FLASH_WINDOW_MS = 1000;

export const ALARM_FEEDBACK = Object.freeze({
  guard: Object.freeze({
    className: 'is-alarm-strong',
    duration: 300,
    opacity: 0.42,
  }),
  camera: Object.freeze({
    className: 'is-alarm-soft',
    duration: 220,
    opacity: 0.24,
  }),
});

export function recentFlashes(times, now) {
  return times.filter((time) => now - time < FLASH_WINDOW_MS);
}

export function canFlash(times, now) {
  return recentFlashes(times, now).length < FLASH_LIMIT;
}

export function feedbackFor(source) {
  return ALARM_FEEDBACK[source] ?? ALARM_FEEDBACK.guard;
}
