/**
 * Pure run state and actions. No DOM, storage, timers or Math.random.
 *
 * A run is three floors. Each floor owns its board; alarm, artifacts and the
 * two-slot inventory live on the run. Actions return a new state plus an event
 * that the UI turns into copy and rendering.
 */

import {
  ALARM_MAX,
  ARTIFACT_TARGET,
  ARTIFACTS_PER_FLOOR,
  CELL,
  COLUMNS_MAX,
  COLUMNS_MIN,
  DEFAULT_COLUMNS,
  DEFAULT_ROWS,
  EVENT,
  FIXED_FLOOR_DIMENSIONS,
  FLOOR_COUNT,
  PHASE,
  PLAN_SLOT,
  PLAN_TYPE,
  ROWS_MAX,
  ROWS_MIN,
} from './constants.js';
import { countDanger, generateFloor, threatAlarm } from './floor.js';
import { hashSeed, mulberry32, nextInt } from './rng.js';

/**
 * @typedef {Object} Inventory
 * @property {boolean} key
 * @property {boolean} objectPlan
 * @property {boolean} enemyPlan
 */

/**
 * @typedef {Object} Run
 * @property {number} seed
 * @property {number} cols
 * @property {number} rows
 * @property {Object[]} floors
 * @property {number} floorIndex
 * @property {number} alarm
 * @property {number} alarmMax
 * @property {number} artifacts
 * @property {number} artifactTarget
 * @property {Inventory} inventory
 * @property {'playing'|'won'|'lost'} phase
 * @property {'guard'|'camera'|null} lossCause
 */

function assertInteger(value, name, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`${name} must be an integer from ${min} to ${max}.`);
  }
}

function floorOf(run) {
  return run.floors[run.floorIndex];
}

function isInBounds(run, index) {
  return Number.isInteger(index) && index >= 0 && index < floorOf(run).cells.length;
}

function noop(run, reason, event = null) {
  return { run, changed: false, reason, event };
}

function replaceFloor(run, floor) {
  const floors = run.floors.slice();
  floors[run.floorIndex] = floor;
  return { ...run, floors };
}

function updateCell(run, index, patch) {
  const floor = floorOf(run);
  const cells = floor.cells.slice();
  cells[index] = { ...cells[index], ...patch };
  return replaceFloor(run, { ...floor, cells });
}

function revealedPatch() {
  return { revealed: true, marked: false };
}

function exitLocked(run) {
  const floor = floorOf(run);
  return {
    run,
    changed: false,
    reason: 'exit-locked',
    event: {
      type: EVENT.EXIT_LOCKED,
      index: floor.exitIndex,
      artifacts: run.artifacts,
      artifactTarget: run.artifactTarget,
      floorArtifacts: floor.artifactsTaken,
      floorArtifactTarget: ARTIFACTS_PER_FLOOR,
      floor: run.floorIndex + 1,
    },
  };
}

function takeArtifact(run, index, { keyUsed = false } = {}) {
  const floor = floorOf(run);
  const cells = floor.cells.slice();
  cells[index] = {
    ...cells[index],
    ...revealedPatch(),
    taken: true,
  };
  const floorArtifacts = Math.min(ARTIFACTS_PER_FLOOR, floor.artifactsTaken + 1);
  const floors = run.floors.slice();
  floors[run.floorIndex] = { ...floor, cells, artifactsTaken: floorArtifacts };
  const artifacts = Math.min(run.artifactTarget, run.artifacts + 1);
  const inventory = keyUsed
    ? { ...run.inventory, key: false }
    : run.inventory;
  const next = {
    ...run,
    floors,
    artifacts,
    inventory,
  };

  return {
    run: next,
    changed: true,
    reason: null,
    event: {
      type: EVENT.ARTIFACT,
      index,
      artifacts,
      artifactTarget: run.artifactTarget,
      floorArtifacts,
      floorArtifactTarget: ARTIFACTS_PER_FLOOR,
      keyUsed,
      floorComplete: floorArtifacts >= ARTIFACTS_PER_FLOOR,
      allArtifacts: artifacts >= run.artifactTarget,
      floor: run.floorIndex + 1,
    },
  };
}

function revealAllCurrent(run) {
  const floor = floorOf(run);
  const cells = floor.cells.map((cell) => ({
    ...cell,
    revealed: true,
    marked: false,
  }));
  return replaceFloor(run, { ...floor, cells });
}

function applyThreat(run, index, type) {
  let next = updateCell(run, index, { ...revealedPatch(), triggered: true });
  const alarm = Math.min(run.alarmMax, run.alarm + threatAlarm(type));
  if (alarm >= run.alarmMax) {
    next = revealAllCurrent(next);
    return {
      run: {
        ...next,
        alarm,
        phase: PHASE.LOST,
        lossCause: type === CELL.CAMERA ? 'camera' : 'guard',
      },
      changed: true,
      reason: null,
      event: {
        type: EVENT.LOST,
        index,
        source: type,
        alarm,
        floor: run.floorIndex + 1,
      },
    };
  }

  return {
    run: { ...next, alarm },
    changed: true,
    reason: null,
    event: {
      type: type === CELL.CAMERA ? EVENT.CAMERA : EVENT.GUARD,
      index,
      alarm,
      floor: run.floorIndex + 1,
    },
  };
}

function revealPlannedCell(cells, index, patch = {}) {
  cells[index] = {
    ...cells[index],
    revealed: true,
    marked: false,
    ...patch,
  };
}

function applyPlansToFloor(floor, inventory, seed, fromFloorIndex) {
  const cells = floor.cells.map((cell) => ({ ...cell }));
  let key = false;

  if (inventory.objectPlan) {
    const rng = mulberry32(
      hashSeed(`casing:object-plan:${seed >>> 0}:${fromFloorIndex}:${floor.index}`),
    );
    const target = nextInt(rng, 2) === 0 ? floor.keyIndex : floor.exitIndex;
    key = target === floor.keyIndex;
    revealPlannedCell(cells, target, {
      revealedByPlan: true,
      ...(key ? { taken: true } : {}),
    });
  }

  if (inventory.enemyPlan) {
    const rng = mulberry32(
      hashSeed(`casing:enemy-plan:${seed >>> 0}:${fromFloorIndex}:${floor.index}`),
    );
    const threats = [];
    for (let index = 0; index < cells.length; index += 1) {
      const type = cells[index].type;
      if (type === CELL.GUARD || type === CELL.CAMERA) threats.push(index);
    }
    if (threats.length > 0) {
      const target = threats[nextInt(rng, threats.length)];
      revealPlannedCell(cells, target, {
        revealedByPlan: true,
        adjacent: countDanger(cells, target, floor.cols, floor.rows),
      });
    }
  }

  return { floor: { ...floor, cells }, key };
}

/** Build a new three-floor run. */
export function createRun({ cols = DEFAULT_COLUMNS, rows = DEFAULT_ROWS, seed = 1 } = {}) {
  assertInteger(cols, 'cols', COLUMNS_MIN, COLUMNS_MAX);
  assertInteger(rows, 'rows', ROWS_MIN, ROWS_MAX);
  if (!Number.isFinite(seed) || !Number.isInteger(seed)) {
    throw new TypeError('seed must be an integer.');
  }

  const dimensions = [
    ...FIXED_FLOOR_DIMENSIONS,
    { cols, rows },
  ];
  const floors = Array.from({ length: FLOOR_COUNT }, (_, floorIndex) =>
    generateFloor({
      cols: dimensions[floorIndex].cols,
      rows: dimensions[floorIndex].rows,
      seed,
      floorIndex,
    }),
  );

  return {
    seed: seed >>> 0,
    floors,
    floorIndex: 0,
    alarm: 0,
    alarmMax: ALARM_MAX,
    artifacts: 0,
    artifactTarget: ARTIFACT_TARGET,
    inventory: { key: false, objectPlan: false, enemyPlan: false },
    phase: PHASE.PLAYING,
    lossCause: null,
  };
}

/** First tap: mark a hidden cell. Marks cost nothing. */
export function markCell(run, index) {
  if (run.phase !== PHASE.PLAYING) return noop(run, 'phase');
  if (!isInBounds(run, index)) return noop(run, 'bounds');

  const cell = floorOf(run).cells[index];
  if (cell.revealed) return noop(run, 'revealed');
  if (cell.marked) return noop(run, 'marked');

  const next = updateCell(run, index, { marked: true });
  return {
    run: next,
    changed: true,
    reason: null,
    event: { type: EVENT.MARK, index },
  };
}

/** Long-press or right-click: remove a mark. Also costs nothing. */
export function clearMark(run, index) {
  if (run.phase !== PHASE.PLAYING) return noop(run, 'phase');
  if (!isInBounds(run, index)) return noop(run, 'bounds');

  const cell = floorOf(run).cells[index];
  if (!cell.marked) return noop(run, 'marked');

  const next = updateCell(run, index, { marked: false });
  return {
    run: next,
    changed: true,
    reason: null,
    event: { type: EVENT.CLEAR, index },
  };
}

/** Advance to the next floor. Requires the current floor artifact. */
export function nextFloor(run) {
  if (run.phase !== PHASE.PLAYING) return noop(run, 'phase');
  const current = floorOf(run);
  if (current.artifactsTaken < ARTIFACTS_PER_FLOOR) return exitLocked(run);
  if (run.floorIndex >= run.floors.length - 1) return noop(run, 'last-floor');

  const objectPlan = run.inventory.objectPlan;
  const enemyPlan = run.inventory.enemyPlan;
  const nextIndex = run.floorIndex + 1;
  const floors = run.floors.slice();
  const planned = applyPlansToFloor(
    floors[nextIndex],
    run.inventory,
    run.seed,
    run.floorIndex,
  );
  floors[nextIndex] = planned.floor;

  return {
    run: {
      ...run,
      floors,
      floorIndex: nextIndex,
      inventory: {
        key: planned.key,
        objectPlan: false,
        enemyPlan: false,
      },
    },
    changed: true,
    reason: null,
    event: {
      type: EVENT.FLOOR_ADVANCE,
      floor: nextIndex + 1,
      floorCount: run.floors.length,
      plansApplied: { object: objectPlan, enemy: enemyPlan },
    },
  };
}

/** Tap the known EXIT: transition on F1/F2, win on F3. */
export function tryExit(run) {
  if (run.phase !== PHASE.PLAYING) return noop(run, 'phase');
  const floor = floorOf(run);
  if (floor.artifactsTaken < ARTIFACTS_PER_FLOOR) return exitLocked(run);

  if (run.floorIndex < run.floors.length - 1) return nextFloor(run);
  if (run.artifacts < run.artifactTarget) return exitLocked(run);

  return {
    run: { ...run, phase: PHASE.WON },
    changed: true,
    reason: null,
    event: {
      type: EVENT.WON,
      floor: run.floorIndex + 1,
      artifacts: run.artifacts,
      alarm: run.alarm,
    },
  };
}

/** Open a hidden cell, or resolve a tap on an already-open cell. */
export function openCell(run, index) {
  if (run.phase !== PHASE.PLAYING) return noop(run, 'phase');
  if (!isInBounds(run, index)) return noop(run, 'bounds');

  const floor = floorOf(run);
  const cell = floor.cells[index];

  if (cell.type === CELL.ENTRY) {
    return {
      run,
      changed: false,
      reason: 'entry',
      event: { type: EVENT.ALREADY_OPEN, index },
    };
  }

  if (cell.type === CELL.EXIT) {
    if (!cell.revealed) {
      const revealed = updateCell(run, index, revealedPatch());
      return {
        run: revealed,
        changed: true,
        reason: null,
        event: {
          type: EVENT.EXIT_FOUND,
          index,
          floor: run.floorIndex + 1,
          floorArtifacts: floor.artifactsTaken,
          floorArtifactTarget: ARTIFACTS_PER_FLOOR,
          ready: floor.artifactsTaken >= ARTIFACTS_PER_FLOOR,
        },
      };
    }
    return tryExit(run);
  }

  if (cell.type === CELL.SAFE) {
    if (cell.taken) {
      return {
        run,
        changed: false,
        reason: 'taken',
        event: { type: EVENT.ALREADY_OPEN, index },
      };
    }
    if (cell.revealed) {
      if (run.inventory.key) return takeArtifact(run, index, { keyUsed: true });
      return {
        run,
        changed: false,
        reason: 'safe-locked',
        event: {
          type: EVENT.SAFE_LOCKED,
          index,
          artifacts: run.artifacts,
          artifactTarget: run.artifactTarget,
          floorArtifacts: floor.artifactsTaken,
          floorArtifactTarget: ARTIFACTS_PER_FLOOR,
        },
      };
    }

    const revealed = updateCell(run, index, revealedPatch());
    if (run.inventory.key) return takeArtifact(revealed, index, { keyUsed: true });
    return {
      run: revealed,
      changed: true,
      reason: null,
      event: {
        type: EVENT.SAFE_LOCKED,
        index,
        artifacts: run.artifacts,
        artifactTarget: run.artifactTarget,
        floorArtifacts: floor.artifactsTaken,
        floorArtifactTarget: ARTIFACTS_PER_FLOOR,
      },
    };
  }

  if (cell.type === CELL.ARTIFACT) {
    if (cell.taken || cell.revealed) {
      return {
        run,
        changed: false,
        reason: 'taken',
        event: { type: EVENT.ALREADY_OPEN, index },
      };
    }
    return takeArtifact(run, index, { keyUsed: false });
  }

  if (cell.type === CELL.KEY) {
    if (cell.taken) {
      return {
        run,
        changed: false,
        reason: 'taken',
        event: { type: EVENT.ALREADY_OPEN, index },
      };
    }
    const next = updateCell(run, index, { ...revealedPatch(), taken: true });
    return {
      run: {
        ...next,
        inventory: { ...next.inventory, key: true },
      },
      changed: true,
      reason: null,
      event: { type: EVENT.KEY_FOUND, index, floor: run.floorIndex + 1 },
    };
  }

  if (cell.type === CELL.GUARD || cell.type === CELL.CAMERA) {
    if (cell.revealed && cell.triggered) {
      return {
        run,
        changed: false,
        reason: 'revealed',
        event: { type: EVENT.ALREADY_OPEN, index },
      };
    }
    return applyThreat(run, index, cell.type);
  }

  if (cell.revealed) {
    return {
      run,
      changed: false,
      reason: 'revealed',
      event: { type: EVENT.ALREADY_OPEN, index },
    };
  }

  if (cell.type === CELL.PLAN) {
    const next = updateCell(run, index, revealedPatch());
    const slot =
      cell.planType === PLAN_TYPE.FLOOR ? PLAN_SLOT.OBJECT : PLAN_SLOT.ENEMY;
    return {
      run: {
        ...next,
        inventory: {
          ...next.inventory,
          [slot === PLAN_SLOT.OBJECT ? 'objectPlan' : 'enemyPlan']: true,
        },
      },
      changed: true,
      reason: null,
      event: {
        type: EVENT.PLAN_FOUND,
        index,
        planType: cell.planType,
        slot,
        floor: run.floorIndex + 1,
      },
    };
  }

  const next = updateCell(run, index, revealedPatch());
  return {
    run: next,
    changed: true,
    reason: null,
    event: {
      type: EVENT.OPEN_EMPTY,
      index,
      adjacent: cell.adjacent,
      floor: run.floorIndex + 1,
    },
  };
}

/**
 * Two-tap contract: hidden+unmarked -> mark; hidden+marked or open -> open.
 */
export function tapCell(run, index) {
  if (run.phase !== PHASE.PLAYING) return noop(run, 'phase');
  if (!isInBounds(run, index)) return noop(run, 'bounds');

  const cell = floorOf(run).cells[index];
  if (cell.revealed || cell.marked) return openCell(run, index);
  return markCell(run, index);
}
