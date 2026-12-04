/** Approved 41-cue sound map and game-event mapping. Pure; no audio objects. */

import { EVENT, PLAN_TYPE } from '../engine/constants.js';

export const CUE = Object.freeze({
  ui: 'ui',
  start: 'start',
  settingsOpen: 'settingsOpen',
  settingsClose: 'settingsClose',
  toggleOn: 'toggleOn',
  toggleOff: 'toggleOff',
  restartOpen: 'restartOpen',
  restartConfirm: 'restartConfirm',
  exitHome: 'exitHome',
  resultOpen: 'resultOpen',
  backToResult: 'backToResult',
  mark: 'mark',
  unmark: 'unmark',
  openZero: 'openZero',
  openLow: 'openLow',
  openHigh: 'openHigh',
  guard: 'guard',
  camera: 'camera',
  key: 'key',
  objectPlan: 'objectPlan',
  enemyPlan: 'enemyPlan',
  artifact: 'artifact',
  lockedSafe: 'lockedSafe',
  safeUnlock: 'safeUnlock',
  exitLockedFound: 'exitLockedFound',
  exitLockedTap: 'exitLockedTap',
  exitActive: 'exitActive',
  entry: 'entry',
  floor: 'floor',
  keyFlight: 'keyFlight',
  planFlight: 'planFlight',
  planApply: 'planApply',
  invalid: 'invalid',
  alarm30: 'alarm30',
  alarm60: 'alarm60',
  alarm90: 'alarm90',
  highAlarm: 'highAlarm',
  lose: 'lose',
  win: 'win',
  ambient: 'ambient',
  tension: 'tension',
});

export const CUE_IDS = Object.freeze({
  [CUE.ui]: 'S-01',
  [CUE.start]: 'S-02',
  [CUE.settingsOpen]: 'S-03',
  [CUE.settingsClose]: 'S-04',
  [CUE.toggleOn]: 'S-05',
  [CUE.toggleOff]: 'S-06',
  [CUE.restartOpen]: 'S-07',
  [CUE.restartConfirm]: 'S-08',
  [CUE.exitHome]: 'S-09',
  [CUE.resultOpen]: 'S-10',
  [CUE.backToResult]: 'S-11',
  [CUE.mark]: 'S-12',
  [CUE.unmark]: 'S-13',
  [CUE.openZero]: 'S-14',
  [CUE.openLow]: 'S-15',
  [CUE.openHigh]: 'S-16',
  [CUE.guard]: 'S-17',
  [CUE.camera]: 'S-18',
  [CUE.key]: 'S-19',
  [CUE.objectPlan]: 'S-20',
  [CUE.enemyPlan]: 'S-21',
  [CUE.artifact]: 'S-22',
  [CUE.lockedSafe]: 'S-23',
  [CUE.safeUnlock]: 'S-24',
  [CUE.exitLockedFound]: 'S-25',
  [CUE.exitLockedTap]: 'S-26',
  [CUE.exitActive]: 'S-27',
  [CUE.entry]: 'S-28',
  [CUE.floor]: 'S-29',
  [CUE.keyFlight]: 'S-30',
  [CUE.planFlight]: 'S-31',
  [CUE.planApply]: 'S-32',
  [CUE.invalid]: 'S-33',
  [CUE.alarm30]: 'S-34',
  [CUE.alarm60]: 'S-35',
  [CUE.alarm90]: 'S-36',
  [CUE.highAlarm]: 'S-37',
  [CUE.lose]: 'S-38',
  [CUE.win]: 'S-39',
  [CUE.ambient]: 'S-40',
  [CUE.tension]: 'S-41',
});

export const CUE_COUNT = Object.keys(CUE).length;

function cue(name, delay = 0) {
  return delay > 0 ? { name, delay } : { name };
}

export function openCueFor(adjacent) {
  if (adjacent <= 0) return CUE.openZero;
  if (adjacent <= 2) return CUE.openLow;
  return CUE.openHigh;
}

export function planCueFor(planType) {
  return planType === PLAN_TYPE.GUARD ? CUE.enemyPlan : CUE.objectPlan;
}

export function soundCuesFor(event) {
  if (!event) return [];

  switch (event.type) {
    case EVENT.MARK:
      return [cue(CUE.mark)];
    case EVENT.CLEAR:
      return [cue(CUE.unmark)];
    case EVENT.OPEN_EMPTY:
      return [cue(openCueFor(event.adjacent ?? 0))];
    case EVENT.GUARD:
      return [cue(CUE.guard)];
    case EVENT.CAMERA:
      return [cue(CUE.camera)];
    case EVENT.LOST:
      return [cue(CUE.lose)];
    case EVENT.KEY_FOUND:
      return [cue(CUE.key)];
    case EVENT.PLAN_FOUND:
      return [cue(planCueFor(event.planType))];
    case EVENT.SAFE_LOCKED:
      return [cue(CUE.lockedSafe)];
    case EVENT.ARTIFACT:
      return [
        cue(event.keyUsed ? CUE.safeUnlock : CUE.artifact),
        ...(event.floorComplete
          ? [cue(CUE.exitActive, event.keyUsed ? 0.5 : 0.25)]
          : []),
      ];
    case EVENT.EXIT_FOUND:
      return [cue(event.ready ? CUE.exitActive : CUE.exitLockedFound)];
    case EVENT.EXIT_LOCKED:
      return [cue(CUE.exitLockedTap)];
    case EVENT.FLOOR_ADVANCE:
      return [cue(CUE.floor)];
    case EVENT.WON:
      return [cue(CUE.win)];
    default:
      return [];
  }
}
