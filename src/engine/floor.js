/**
 * Floor generation and geometry. Pure functions, seeded, no DOM.
 *
 * Placement rules:
 * - ENTRY is a perimeter cell (not a corner).
 * - EXIT is hidden and may be anywhere except the entry and its 3x3 block.
 * - KEY/SAFE/PLAN are interior cells and never collide.
 * - Threats never replace a special cell or the entry/exit.
 * - F1 has no threats in the entry 3x3 (safe landing).
 */

import {
  ARTIFACTS_PER_FLOOR,
  CAMERA_ALARM,
  CELL,
  GUARD_ALARM,
  LOCKED_ARTIFACTS_PER_FLOOR,
  PLAN_TYPE,
  THREAT_TYPES,
  threatCountsFor,
} from './constants.js';
import { colOf, indexOf, neighbors, rowOf } from './geometry.js';
import { hashSeed, mulberry32, nextInt, shuffle } from './rng.js';

const NUMBERED_TYPES = new Set([
  CELL.EMPTY,
  CELL.ENTRY,
  CELL.EXIT,
  CELL.KEY,
  CELL.ARTIFACT,
  CELL.SAFE,
  CELL.PLAN,
]);

/**
 * @typedef {Object} Cell
 * @property {string} type
 * @property {boolean} revealed
 * @property {boolean} marked
 * @property {number} adjacent
 * @property {string|null} planType
 * @property {boolean} taken
 * @property {boolean} triggered
 * @property {boolean} revealedByPlan
 */

export function makeCell(type = CELL.EMPTY) {
  return {
    type,
    revealed: false,
    marked: false,
    adjacent: 0,
    planType: null,
    taken: false,
    triggered: false,
    revealedByPlan: false,
  };
}

export function chebyshev(a, b, cols) {
  return Math.max(
    Math.abs(rowOf(a, cols) - rowOf(b, cols)),
    Math.abs(colOf(a, cols) - colOf(b, cols)),
  );
}

export function isPerimeter(index, cols, rows) {
  const row = rowOf(index, cols);
  const col = colOf(index, cols);
  return row === 0 || row === rows - 1 || col === 0 || col === cols - 1;
}

/** Number of guards and cameras in the eight cells around `index`. */
export function countDanger(cells, index, cols, rows) {
  return neighbors(index, cols, rows).reduce(
    (count, neighbour) => count + (THREAT_TYPES.has(cells[neighbour].type) ? 1 : 0),
    0,
  );
}

export function threatAlarm(type) {
  if (type === CELL.GUARD) return GUARD_ALARM;
  if (type === CELL.CAMERA) return CAMERA_ALARM;
  return 0;
}

function allIndexes(cols, rows) {
  return Array.from({ length: cols * rows }, (_, index) => index);
}

function perimeterCandidates(cols, rows, { corners = false } = {}) {
  return allIndexes(cols, rows).filter((index) => {
    if (!isPerimeter(index, cols, rows)) return false;
    if (corners) return true;
    const row = rowOf(index, cols);
    const col = colOf(index, cols);
    const onTopBottom = row === 0 || row === rows - 1;
    const onLeftRight = col === 0 || col === cols - 1;
    return !(onTopBottom && onLeftRight);
  });
}

function interiorCandidates(cols, rows) {
  const out = [];
  for (let row = 1; row < rows - 1; row += 1) {
    for (let col = 1; col < cols - 1; col += 1) {
      out.push(indexOf(row, col, cols));
    }
  }
  return out;
}

function pick(rng, items) {
  if (items.length === 0) return null;
  return items[nextInt(rng, items.length)];
}

function chooseEntry(rng, cols, rows) {
  const candidates = perimeterCandidates(cols, rows);
  if (candidates.length > 0) return pick(rng, candidates);
  return pick(rng, perimeterCandidates(cols, rows, { corners: true }));
}

function chooseExit(rng, cols, rows, entryIndex) {
  const candidates = allIndexes(cols, rows).filter(
    (index) => index !== entryIndex && chebyshev(index, entryIndex, cols) > 1,
  );
  if (candidates.length > 0) return pick(rng, candidates);
  return allIndexes(cols, rows).find((index) => index !== entryIndex) ?? 0;
}

function chooseKey(rng, cols, rows, excluded) {
  const candidates = interiorCandidates(cols, rows).filter(
    (index) => !excluded.has(index),
  );
  return pick(rng, candidates) ?? pick(rng, allIndexes(cols, rows).filter((i) => !excluded.has(i)));
}

function chooseSafe(rng, cols, rows, keyIndex, excluded) {
  const strict = interiorCandidates(cols, rows).filter(
    (index) => !excluded.has(index) && chebyshev(index, keyIndex, cols) >= 2,
  );
  if (strict.length > 0) return pick(rng, strict);
  const relaxed = interiorCandidates(cols, rows).filter(
    (index) => !excluded.has(index) && index !== keyIndex,
  );
  return pick(rng, relaxed) ?? pick(rng, allIndexes(cols, rows).filter((i) => !excluded.has(i)));
}

function choosePlan(rng, cols, rows, excluded) {
  const candidates = interiorCandidates(cols, rows).filter(
    (index) => !excluded.has(index),
  );
  if (candidates.length > 0) return pick(rng, candidates);
  return pick(rng, allIndexes(cols, rows).filter((i) => !excluded.has(i)));
}

/**
 * Build one floor. F1/F2 carry both an object plan and an enemy plan; F3 has
 * neither. The same seed/floorIndex always produces the same floor.
 */
export function generateFloor({
  cols,
  rows,
  seed,
  floorIndex,
  hasPlans = floorIndex < 2,
}) {
  const total = cols * rows;
  const rng = mulberry32(hashSeed(`casing:${cols}x${rows}:${seed >>> 0}:f${floorIndex}`));
  const cells = Array.from({ length: total }, () => makeCell());

  const entryIndex = chooseEntry(rng, cols, rows);
  const exitIndex = chooseExit(rng, cols, rows, entryIndex);

  const excluded = new Set([entryIndex, exitIndex]);
  const keyIndex = chooseKey(rng, cols, rows, excluded);
  excluded.add(keyIndex);
  const safeIndex = chooseSafe(rng, cols, rows, keyIndex, excluded);
  excluded.add(safeIndex);

  let objectPlanIndex = null;
  let enemyPlanIndex = null;
  if (hasPlans) {
    objectPlanIndex = choosePlan(rng, cols, rows, excluded);
    if (objectPlanIndex !== null) excluded.add(objectPlanIndex);
    enemyPlanIndex = choosePlan(rng, cols, rows, excluded);
    if (enemyPlanIndex !== null) excluded.add(enemyPlanIndex);
  }

  const artifactIndexes = [];
  const normalArtifacts = ARTIFACTS_PER_FLOOR - LOCKED_ARTIFACTS_PER_FLOOR;
  for (let i = 0; i < normalArtifacts; i += 1) {
    const interior = interiorCandidates(cols, rows).filter(
      (index) => !excluded.has(index),
    );
    let chosen = pick(rng, interior);
    if (chosen === null) {
      chosen = pick(rng, allIndexes(cols, rows).filter((index) => !excluded.has(index)));
    }
    artifactIndexes.push(chosen);
    excluded.add(chosen);
  }

  cells[entryIndex] = makeCell(CELL.ENTRY);
  cells[entryIndex].revealed = true;
  cells[exitIndex] = makeCell(CELL.EXIT);
  cells[keyIndex] = makeCell(CELL.KEY);
  cells[safeIndex] = makeCell(CELL.SAFE);
  for (const index of artifactIndexes) cells[index] = makeCell(CELL.ARTIFACT);
  if (objectPlanIndex !== null) {
    cells[objectPlanIndex] = makeCell(CELL.PLAN);
    cells[objectPlanIndex].planType = PLAN_TYPE.FLOOR;
  }
  if (enemyPlanIndex !== null) {
    cells[enemyPlanIndex] = makeCell(CELL.PLAN);
    cells[enemyPlanIndex].planType = PLAN_TYPE.GUARD;
  }

  const wanted = threatCountsFor(total, floorIndex);
  const baseCandidates = allIndexes(cols, rows).filter(
    (index) => !excluded.has(index),
  );
  let safeLanding = floorIndex === 0 ? '3x3' : floorIndex === 1 ? 'entry' : null;
  let threatCandidates = baseCandidates;
  if (floorIndex === 0) {
    const strict = baseCandidates.filter(
      (index) => chebyshev(index, entryIndex, cols) > 1,
    );
    if (strict.length >= wanted.guards + wanted.cameras) {
      threatCandidates = strict;
    } else {
      safeLanding = 'cell';
    }
  }
  const shuffled = shuffle(rng, threatCandidates);
  const maxThreats = shuffled.length;
  const guardCount = Math.min(wanted.guards, maxThreats);
  const cameraCount = Math.min(wanted.cameras, Math.max(0, maxThreats - guardCount));

  let cursor = 0;
  for (let i = 0; i < guardCount; i += 1) {
    cells[shuffled[cursor]].type = CELL.GUARD;
    cursor += 1;
  }
  for (let i = 0; i < cameraCount; i += 1) {
    cells[shuffled[cursor]].type = CELL.CAMERA;
    cursor += 1;
  }

  for (let index = 0; index < total; index += 1) {
    const cell = cells[index];
    if (NUMBERED_TYPES.has(cell.type)) {
      cell.adjacent = countDanger(cells, index, cols, rows);
    }
  }

  return {
    index: floorIndex,
    cols,
    rows,
    cells,
    safeLanding,
    entryIndex,
    exitIndex,
    keyIndex,
    safeIndex,
    artifactIndexes,
    objectPlanIndex,
    enemyPlanIndex,
    guards: guardCount,
    cameras: cameraCount,
    artifactsTaken: 0,
  };
}

export { CAMERA_ALARM, GUARD_ALARM, PLAN_TYPE };
