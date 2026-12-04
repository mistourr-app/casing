/** Haptic vocabulary from the approved sound map. No-ops when disabled/unsupported. */

import { EVENT, PLAN_TYPE } from '../engine/constants.js';
import { CUE } from './sound-cues.js';

export const HAPTIC_PATTERNS = Object.freeze({
  [CUE.start]: 10,
  [CUE.toggleOn]: 6,
  [CUE.toggleOff]: 6,
  [CUE.restartOpen]: 8,
  [CUE.restartConfirm]: 20,
  [CUE.exitHome]: 10,
  [CUE.mark]: 8,
  [CUE.unmark]: 6,
  [CUE.guard]: 40,
  [CUE.camera]: 20,
  [CUE.key]: 10,
  [CUE.objectPlan]: 8,
  [CUE.enemyPlan]: 8,
  [CUE.artifact]: 12,
  [CUE.lockedSafe]: 15,
  [CUE.safeUnlock]: 25,
  [CUE.exitLockedFound]: 12,
  [CUE.exitLockedTap]: 8,
  [CUE.exitActive]: 15,
  [CUE.entry]: 6,
  [CUE.floor]: 20,
  [CUE.keyFlight]: 8,
  [CUE.planFlight]: 6,
  [CUE.planApply]: 10,
  [CUE.alarm30]: 10,
  [CUE.alarm60]: 15,
  [CUE.alarm90]: 20,
  [CUE.win]: Object.freeze([12, 60, 12, 60, 12]),
  [CUE.lose]: Object.freeze([35, 90, 35]),
});

function defaultNavigator() {
  try {
    return globalThis.navigator ?? null;
  } catch {
    return null;
  }
}

export function vibrate(name, { enabled = true, navigatorRef = defaultNavigator() } = {}) {
  if (!enabled) return false;
  const pattern = HAPTIC_PATTERNS[name];
  if (pattern === undefined) return false;
  if (!navigatorRef || typeof navigatorRef.vibrate !== 'function') return false;
  try {
    return Boolean(navigatorRef.vibrate(pattern));
  } catch {
    return false;
  }
}

export function hapticCueForEvent(event) {
  if (!event) return null;
  switch (event.type) {
    case EVENT.MARK:
      return CUE.mark;
    case EVENT.CLEAR:
      return CUE.unmark;
    case EVENT.GUARD:
      return CUE.guard;
    case EVENT.CAMERA:
      return CUE.camera;
    case EVENT.KEY_FOUND:
      return CUE.key;
    case EVENT.PLAN_FOUND:
      return event.planType === PLAN_TYPE.GUARD ? CUE.enemyPlan : CUE.objectPlan;
    case EVENT.ARTIFACT:
      return event.keyUsed ? CUE.safeUnlock : CUE.artifact;
    case EVENT.SAFE_LOCKED:
      return CUE.lockedSafe;
    case EVENT.EXIT_FOUND:
      return event.ready ? CUE.exitActive : CUE.exitLockedFound;
    case EVENT.EXIT_LOCKED:
      return CUE.exitLockedTap;
    case EVENT.FLOOR_ADVANCE:
      return CUE.floor;
    case EVENT.WON:
      return CUE.win;
    case EVENT.LOST:
      return CUE.lose;
    default:
      return null;
  }
}

export function vibrateForEvent(
  event,
  { enabled = true, navigatorRef = defaultNavigator() } = {},
) {
  const name = hapticCueForEvent(event);
  if (!name) return false;
  return vibrate(name, { enabled, navigatorRef });
}
