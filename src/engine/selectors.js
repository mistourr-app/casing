/**
 * Read-only selectors for the UI and tests. No mutations, no DOM.
 */

import { ARTIFACTS_PER_FLOOR, CELL, PHASE } from './constants.js';
import { colOf, rowOf } from './geometry.js';

export function currentFloor(run) {
  return run.floors[run.floorIndex];
}

export function status(run) {
  const floor = currentFloor(run);
  const floorArtifacts = floor.artifactsTaken;
  let marked = 0;
  let opened = 0;
  for (const cell of floor.cells) {
    if (cell.marked) marked += 1;
    if (cell.revealed) opened += 1;
  }
  return {
    phase: run.phase,
    over: run.phase !== PHASE.PLAYING,
    floor: run.floorIndex + 1,
    floorCount: run.floors.length,
    alarm: run.alarm,
    alarmMax: run.alarmMax,
    artifacts: run.artifacts,
    artifactTarget: run.artifactTarget,
    floorArtifacts,
    floorArtifactTarget: ARTIFACTS_PER_FLOOR,
    inventory: { ...run.inventory },
    exitReady: floorArtifacts >= ARTIFACTS_PER_FLOOR,
    exitFound: floor.cells[floor.exitIndex].revealed,
    keyFound: run.inventory.key,
    objectPlanFound: run.inventory.objectPlan,
    enemyPlanFound: run.inventory.enemyPlan,
    lossCause: run.lossCause,
    marked,
    opened,
  };
}

/** True only when an already-open cell would perform an action on tap. */
export function actionableFor(run, index) {
  if (run.phase !== PHASE.PLAYING) return false;
  const floor = currentFloor(run);
  const cell = floor.cells[index];
  if (!cell || !cell.revealed) return false;
  if (cell.type === CELL.SAFE) return !cell.taken && run.inventory.key;
  if (cell.type === CELL.EXIT) return floor.artifactsTaken >= ARTIFACTS_PER_FLOOR;
  return false;
}

export function countType(floor, type) {
  return floor.cells.reduce((count, cell) => count + (cell.type === type ? 1 : 0), 0);
}

export function cellView(run, index) {
  const floor = currentFloor(run);
  const cell = floor.cells[index];
  if (!cell) return null;
  return {
    index,
    row: rowOf(index, floor.cols),
    col: colOf(index, floor.cols),
    type: cell.type,
    revealed: cell.revealed,
    marked: cell.marked,
    planType: cell.planType,
    taken: cell.taken,
    triggered: cell.triggered,
    revealedByPlan: cell.revealedByPlan,
    adjacent: cell.adjacent,
    actionable: actionableFor(run, index),
    number:
      cell.revealed &&
      (cell.type === CELL.EMPTY ||
        cell.type === CELL.ENTRY ||
        cell.type === CELL.EXIT ||
        cell.type === CELL.KEY ||
        cell.type === CELL.ARTIFACT ||
        cell.type === CELL.SAFE ||
        cell.type === CELL.PLAN)
        ? cell.adjacent
        : null,
  };
}

export function exitNumber(run) {
  const floor = currentFloor(run);
  return floor.cells[floor.exitIndex].adjacent;
}
