/**
 * Grid geometry. Pure arithmetic: no DOM measurement and no game rules.
 */

import { MAX_FIT_ROWS, MIN_FIT_ROWS } from './constants.js';

export function rowOf(index, cols) {
  return Math.floor(index / cols);
}

export function colOf(index, cols) {
  return index % cols;
}

export function indexOf(row, col, cols) {
  return row * cols + col;
}

/** All eight in-bounds neighbour indexes, row-major order. */
export function neighbors(index, cols, rows) {
  if (!Number.isInteger(index) || index < 0 || index >= cols * rows) return [];
  const row = rowOf(index, cols);
  const col = colOf(index, cols);
  const out = [];
  for (let dr = -1; dr <= 1; dr += 1) {
    for (let dc = -1; dc <= 1; dc += 1) {
      if (dr === 0 && dc === 0) continue;
      const nextRow = row + dr;
      const nextCol = col + dc;
      if (nextRow < 0 || nextRow >= rows || nextCol < 0 || nextCol >= cols) continue;
      out.push(indexOf(nextRow, nextCol, cols));
    }
  }
  return out;
}

/**
 * How many rows fit a measured grid box when cells are roughly square.
 * The CSS grid then stretches those rows to fill the exact height.
 */
export function rowsForBox({
  cols,
  width,
  height,
  gap = 1,
  border = 1,
  minRows = MIN_FIT_ROWS,
  maxRows = MAX_FIT_ROWS,
} = {}) {
  if (!Number.isInteger(cols) || cols <= 0) {
    throw new RangeError('rowsForBox expects a positive integer column count.');
  }
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return minRows;
  }

  const innerWidth = width - border * 2;
  const innerHeight = height - border * 2;
  if (innerWidth <= 0 || innerHeight <= 0) return minRows;

  const cellWidth = (innerWidth - gap * (cols - 1)) / cols;
  if (!(cellWidth > 0)) return minRows;

  const fitted = Math.floor((innerHeight + gap) / (cellWidth + gap));
  return Math.max(minRows, Math.min(maxRows, fitted));
}
