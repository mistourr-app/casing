/**
 * Player-facing copy in one module. Sentence case throughout; the brand name
 * is passed in by the composition root.
 */

import { ARTIFACTS_PER_FLOOR, CELL, PLAN_TYPE } from '../engine/constants.js';

export const VERSION = '0.1.0';

function threatWord(count) {
  return count === 1 ? 'threat' : 'threats';
}

function nearby(count) {
  return count === 0 ? 'No threats nearby.' : `${count} ${threatWord(count)} nearby.`;
}

function threatsNearby(count) {
  return `${count} threats nearby`;
}

export function planName(type) {
  return type === PLAN_TYPE.GUARD ? 'enemy plan' : 'object plan';
}

export function slotLabel(slot) {
  if (slot === 'key') return 'Key';
  if (slot === 'objectPlan') return 'Object plan';
  return 'Enemy plan';
}

export const COPY = Object.freeze({
  boardLabel: 'Floor',
  start: 'Start',
  settings: 'Settings',

  floorLabel: 'Floor',
  floorValue: (floor, total) => `${floor}/${total}`,
  alarmLabel: 'Alarm',
  alarmValue: (alarm, max) => `${alarm}/${max}`,
  artifactLabel: 'Artifacts',
  artifactAria: (count) => `Artifacts ${count} of ${ARTIFACTS_PER_FLOOR}`,
  inventoryLabel: 'Inventory',
  settingsLabel: 'Settings',

  slotLabels: {
    key: 'Key',
    objectPlan: 'Object plan',
    enemyPlan: 'Enemy plan',
  },

  intro: 'Find the key, open the vault, find the exit. Hold to clear.',
  mark: 'Marked. Tap again to open. Hold to clear.',
  clear: 'Mark cleared.',
  alreadyOpen: 'Already open.',
  empty: (count) => nearby(count),

  guard: (alarm, max) => `Guard. +30 alarm. Alarm ${alarm}/${max}.`,
  camera: (alarm, max) => `Camera. +10 alarm. Alarm ${alarm}/${max}.`,
  lost: (max) => `Caught. Alarm ${max}/${max}.`,
  keyFound: 'Key found. It opens the locked safe on this floor.',
  planFound: (type) =>
    type === PLAN_TYPE.GUARD
      ? 'Enemy plan found. It applies on the next floor.'
      : 'Object plan found. It applies on the next floor.',
  safeLocked: 'Locked safe. Find the key on this floor.',
  artifact: (event) => {
    const prefix = event.keyUsed ? 'Key used. ' : '';
    const base = `${prefix}Artifact ${event.floorArtifacts}/${event.floorArtifactTarget}. ${event.artifacts}/${event.artifactTarget} total.`;
    return event.floorComplete ? `${base} Exit ready.` : base;
  },
  exitLocked: (floorArtifacts, target) =>
    `Exit locked. ${floorArtifacts}/${target} artifacts.`,
  exitFound: (floorArtifacts, target) =>
    floorArtifacts >= target
      ? 'Exit found. Tap again to leave.'
      : `Exit found. Locked until ${target}/${target} artifacts.`,
  floorAdvance: (floor, total, plans) => {
    const parts = [];
    if (plans?.object && plans?.enemy) parts.push('Object and enemy plans applied.');
    else if (plans?.object) parts.push('Object plan applied.');
    else if (plans?.enemy) parts.push('Enemy plan applied.');
    return [`Floor ${floor}/${total}.`, ...parts].join(' ');
  },
  won: 'Clean getaway.',

  resultWon: (run) => ({
    kicker: 'Heist complete',
    title: 'Clean getaway',
    text: `${run.artifacts}/${run.artifactTarget} artifacts · Alarm ${run.alarm}/${run.alarmMax} · 3 floors`,
  }),
  resultLost: (run) => {
    const source = run.lossCause === 'camera' ? 'a camera' : 'a guard';
    return {
      kicker: 'Heist failed',
      title: 'Caught',
      text: `Floor ${run.floorIndex + 1}/3 · ${run.artifacts}/${run.artifactTarget} artifacts · Alarm ${run.alarm}/${run.alarmMax}`,
      reason: `A ${source} on floor ${run.floorIndex + 1}.`,
    };
  },
  newHeist: 'New heist',
  newHeistLabel: 'Start a new heist',
  viewBoard: 'View board',
  bootError: 'Could not start the heist.',

  slotDescription: (slot, run) => {
    if (slot === 'key') {
      return run.inventory.key
        ? 'Key. It opens the locked safe on this floor.'
        : 'Key slot. Find the key on this floor.';
    }
    if (slot === 'objectPlan') {
      return run.inventory.objectPlan
        ? 'Object plan. On the next floor it opens the key or the exit.'
        : 'Object plan slot. Find the floor plan on this floor.';
    }
    return run.inventory.enemyPlan
      ? 'Enemy plan. Reveals one guard or camera on the next floor.'
      : 'Enemy plan slot. Find the guard plan on this floor.';
  },

  cellDescription: (cell, run) => {
    const floor = run.floors[run.floorIndex];
    if (cell.type === CELL.EMPTY) return nearby(cell.adjacent);

    if (cell.type === CELL.GUARD) return 'Guard. Already triggered.';
    if (cell.type === CELL.CAMERA) return 'Camera. Already triggered.';
    if (cell.type === CELL.KEY) {
      return cell.taken ? 'Key collected. It opens the locked safe on this floor.' : 'Key.';
    }
    if (cell.type === CELL.PLAN) {
      return cell.planType === PLAN_TYPE.GUARD
        ? 'Enemy plan. It applies on the next floor.'
        : 'Object plan. It applies on the next floor.';
    }
    if (cell.type === CELL.ARTIFACT) {
      return `Artifact collected. ${floor.artifactsTaken}/${ARTIFACTS_PER_FLOOR} this floor.`;
    }
    if (cell.type === CELL.SAFE) {
      if (cell.taken) return 'Empty safe.';
      return run.inventory.key
        ? 'Safe. Tap to open it and take the artifact.'
        : 'Locked safe. Find the key on this floor.';
    }
    if (cell.type === CELL.ENTRY) return 'Floor entrance.';
    if (cell.type === CELL.EXIT) {
      return floor.artifactsTaken >= ARTIFACTS_PER_FLOOR
        ? 'Exit ready. Tap to leave.'
        : `Exit locked. ${floor.artifactsTaken}/${ARTIFACTS_PER_FLOOR} artifacts.`;
    }
    return '';
  },

  cellLabel: ({ row, col, cell, run, actionable }) => {
    const base = `Row ${row + 1}, column ${col + 1}`;
    if (!cell.revealed) {
      return `${base}, hidden${cell.marked ? ', marked' : ''}`;
    }
    if (cell.type === CELL.EMPTY) {
      return `${base}, open, ${cell.adjacent} threats nearby`;
    }
    if (cell.type === CELL.GUARD) {
      const planned = cell.revealedByPlan
        ? `, ${threatsNearby(cell.adjacent)}`
        : '';
      return `${base}, guard${cell.triggered ? ', already triggered' : ', active'}${planned}`;
    }
    if (cell.type === CELL.CAMERA) {
      const planned = cell.revealedByPlan
        ? `, ${threatsNearby(cell.adjacent)}`
        : '';
      return `${base}, camera${cell.triggered ? ', already triggered' : ', active'}${planned}`;
    }
    if (cell.type === CELL.KEY) {
      return `${base}, key, ${threatsNearby(cell.adjacent)}`;
    }
    if (cell.type === CELL.PLAN) {
      return `${base}, ${planName(cell.planType)}, ${threatsNearby(cell.adjacent)}`;
    }
    if (cell.type === CELL.ARTIFACT) {
      return `${base}, artifact collected, ${threatsNearby(cell.adjacent)}`;
    }
    if (cell.type === CELL.SAFE) {
      if (cell.taken) {
        return `${base}, safe, empty, ${threatsNearby(cell.adjacent)}`;
      }
      return actionable
        ? `${base}, safe, ready to open, ${threatsNearby(cell.adjacent)}`
        : `${base}, locked safe, key required, ${threatsNearby(cell.adjacent)}`;
    }
    if (cell.type === CELL.ENTRY) return `${base}, entry`;
    if (cell.type === CELL.EXIT) {
      return `${base}, exit, ${actionable ? 'ready to leave' : 'locked'}`;
    }
    return base;
  },

  settingsTitle: 'Settings',
  close: 'Close',
  sound: 'Sound',
  music: 'Music',
  haptics: 'Haptics',
  volume: 'Volume',
  testSound: 'Test sound: tick / thud / chime',
  musicCredit: 'Ambient music: "Ana" provided by mobygratis.',
  musicStatus: {
    off: 'Music off',
    loading: 'Ana loading',
    ready: 'Ana ready',
    fallback: 'Fallback (silent)',
  },
  restart: 'Restart',
  exit: 'Exit',
  confirmRestart: {
    title: 'Restart this heist?',
    text: 'Current progress will be lost.',
    ok: 'Restart',
  },
  confirmExit: {
    title: 'Leave to home?',
    text: 'Current progress will be lost.',
    ok: 'Exit',
  },
  cancel: 'Cancel',
  footerNoAccount: 'No account. No ads. No analytics.',
  footerOffline: 'Works offline after the first load.',
  footerVersion: (build) => `Version ${VERSION}+${build}`,
  footerSaved: 'Settings are saved on this device.',
});
