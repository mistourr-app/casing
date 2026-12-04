/**
 * Engine constants. No DOM, no storage, no clock.
 *
 * The field width is fixed per build (BRIEF open question). The engine accepts
 * 10-12 columns so the value can be changed with one constant without touching
 * generation or rules.
 */

export const DEFAULT_COLUMNS = 10;
export const COLUMNS_MIN = 10;
export const COLUMNS_MAX = 12;

export const DEFAULT_ROWS = 16;
export const ROWS_MIN = 4;
export const ROWS_MAX = 64;

/** Rows fitted to a measured grid box. */
export const MIN_FIT_ROWS = 8;
export const MAX_FIT_ROWS = 28;

export const FLOOR_COUNT = 3;
export const ARTIFACT_TARGET = 9;
export const ARTIFACTS_PER_FLOOR = 3;
export const LOCKED_ARTIFACTS_PER_FLOOR = 1;

export const ALARM_MAX = 100;
export const GUARD_ALARM = 30;
export const CAMERA_ALARM = 10;

/**
 * F1/F2 are fixed set-pieces. F3 uses the measured height and the configured
 * width (10 in the app).
 */
export const FIXED_FLOOR_DIMENSIONS = Object.freeze([
  Object.freeze({ cols: 6, rows: 6 }),
  Object.freeze({ cols: 8, rows: 12 }),
]);

export const FLOOR_THREATS = Object.freeze([
  Object.freeze({ guards: 2, cameras: 2 }),
  Object.freeze({ guards: 5, cameras: 5 }),
]);

export const CELL = Object.freeze({
  EMPTY: 'empty',
  ENTRY: 'entry',
  EXIT: 'exit',
  KEY: 'key',
  PLAN: 'plan',
  SAFE: 'safe',
  ARTIFACT: 'artifact',
  GUARD: 'guard',
  CAMERA: 'camera',
});

export const THREAT_TYPES = Object.freeze(new Set([CELL.GUARD, CELL.CAMERA]));

export const PLAN_TYPE = Object.freeze({
  FLOOR: 'floor',
  GUARD: 'guard',
});

export const PLAN_SLOT = Object.freeze({
  OBJECT: 'object',
  ENEMY: 'enemy',
});

export const PHASE = Object.freeze({
  PLAYING: 'playing',
  WON: 'won',
  LOST: 'lost',
});

export const EVENT = Object.freeze({
  MARK: 'mark',
  CLEAR: 'clear',
  OPEN_EMPTY: 'empty',
  GUARD: 'guard',
  CAMERA: 'camera',
  LOST: 'lost',
  KEY_FOUND: 'key-found',
  PLAN_FOUND: 'plan-found',
  SAFE_LOCKED: 'safe-locked',
  ARTIFACT: 'artifact',
  EXIT_FOUND: 'exit-found',
  EXIT_LOCKED: 'exit-locked',
  FLOOR_ADVANCE: 'floor-advance',
  WON: 'won',
  ALREADY_OPEN: 'already-open',
});

export function threatCountsFor(total, floorIndex) {
  if (floorIndex < FLOOR_THREATS.length) return { ...FLOOR_THREATS[floorIndex] };
  // F3: guards ~20% of cells, cameras ~5%.
  return {
    guards: Math.round(total * 0.2),
    cameras: Math.round(total * 0.05),
  };
}
