import { CELL, PHASE, PLAN_TYPE } from '../engine/constants.js';
import { actionableFor, currentFloor } from '../engine/selectors.js';
import { COPY } from './copy.js';
import { createIcon } from './icons.js';

const LONG_PRESS_MS = 500;
const MOVE_TOLERANCE = 8;
const SUPPRESS_CLICK_MS = 700;
const GRID_GAP = 1;
const GRID_BORDER = 1;

const ICON_FOR_TYPE = {
  [CELL.GUARD]: 'guard',
  [CELL.CAMERA]: 'camera',
  [CELL.KEY]: 'key',
  [CELL.ARTIFACT]: 'artifact',
  [CELL.ENTRY]: 'entry',
  [CELL.EXIT]: 'exit',
  [CELL.SAFE]: 'safe',
};

const CORNER_NUMBER_TYPES = new Set([
  CELL.ENTRY,
  CELL.EXIT,
  CELL.KEY,
  CELL.ARTIFACT,
  CELL.SAFE,
  CELL.PLAN,
]);

function showsCornerNumber(cell) {
  if (CORNER_NUMBER_TYPES.has(cell.type)) return true;
  return (
    (cell.type === CELL.GUARD || cell.type === CELL.CAMERA) &&
    cell.revealedByPlan
  );
}

function iconForCell(cell) {
  if (cell.type === CELL.PLAN) {
    return cell.planType === PLAN_TYPE.GUARD ? 'enemyPlan' : 'objectPlan';
  }
  return ICON_FOR_TYPE[cell.type] ?? null;
}

/**
 * DOM board. Renders action state (passive paper / active ochre) and type as a
 * Phosphor fill icon. Numbers stay numbers; no type letters on cells.
 */
export function createBoardView({ mount, boardLabel, onTap, onMark, onClear }) {
  let run = null;
  let buttons = [];
  let suppressClick = false;
  let suppressTimer = null;
  let press = null;
  let pressTimer = null;
  let longPressFired = false;

  mount.setAttribute('aria-label', boardLabel);

  function cancelPress() {
    if (pressTimer !== null) {
      clearTimeout(pressTimer);
      pressTimer = null;
    }
    press = null;
  }

  function suppressNextClick() {
    suppressClick = true;
    if (suppressTimer !== null) clearTimeout(suppressTimer);
    suppressTimer = window.setTimeout(() => {
      suppressClick = false;
      suppressTimer = null;
    }, SUPPRESS_CLICK_MS);
  }

  function indexFromEvent(event) {
    const button = event.target?.closest?.('.cell');
    if (!button || !mount.contains(button)) return -1;
    const index = Number(button.dataset.index);
    return Number.isInteger(index) ? index : -1;
  }

  function setRoving(index) {
    for (let i = 0; i < buttons.length; i += 1) {
      buttons[i].tabIndex = i === index ? 0 : -1;
    }
  }

  function focusAt(index) {
    const button = buttons[index];
    if (!button) return;
    button.focus({ preventScroll: true });
    setRoving(index);
  }

  function build(next) {
    cancelPress();
    buttons = [];
    const fragment = document.createDocumentFragment();

    for (let index = 0; index < next.cells.length; index += 1) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'cell is-hidden';
      button.dataset.index = String(index);
      button.dataset.icon = '';
      button.tabIndex = index === 0 ? 0 : -1;

      const value = document.createElement('span');
      value.className = 'cell__value';
      value.hidden = true;

      const corner = document.createElement('span');
      corner.className = 'cell__corner';
      corner.hidden = true;

      button.append(value, corner);
      fragment.appendChild(button);
      buttons.push(button);
    }

    mount.replaceChildren(fragment);
    mount.style.setProperty('--cols', String(next.cols));
    mount.style.setProperty('--rows', String(next.rows));
    mount.dataset.cols = String(next.cols);
    mount.dataset.rows = String(next.rows);
  }

  function setIcon(button, value, name) {
    if (button.dataset.icon === (name ?? '')) return;
    value.replaceChildren();
    button.dataset.icon = name ?? '';
    if (name) {
      const icon = createIcon(name, 'cell__icon');
      if (icon) value.appendChild(icon);
    }
  }

  function updateCell(button, cell, index) {
    const floor = currentFloor(run);
    const open = cell.revealed;
    const actionable = open && actionableFor(run, index);
    const value = button.children[0];
    const corner = button.children[1];

    button.className = open ? 'cell is-open' : 'cell is-hidden';
    button.classList.toggle('is-marked', cell.marked);
    value.className = 'cell__value';
    corner.textContent = '';
    corner.hidden = true;

    if (open) {
      button.classList.add(`is-${cell.type}`);
      if (cell.type === CELL.EMPTY) {
        setIcon(button, value, null);
        value.textContent = String(cell.adjacent);
        value.hidden = false;
        button.classList.add('is-empty');
        button.classList.toggle('is-zero', cell.adjacent === 0);
        button.classList.toggle('is-heavy', cell.adjacent >= 3);
      } else {
        button.classList.add(actionable ? 'is-active' : 'is-passive');
        setIcon(button, value, iconForCell(cell));
        value.hidden = false;
        if (showsCornerNumber(cell)) {
          button.classList.add('has-corner');
          corner.textContent = String(cell.adjacent);
          corner.hidden = false;
        }
      }
    } else {
      setIcon(button, value, null);
      value.hidden = true;
    }

    button.setAttribute(
      'aria-label',
      COPY.cellLabel({
        row: Math.floor(index / floor.cols),
        col: index % floor.cols,
        cell,
        run,
        actionable,
      }),
    );
  }

  function syncSize() {
    if (!run) return;
    const floor = currentFloor(run);
    const field = mount.parentElement;
    if (!field) return;
    if (floor.index === 2) {
      mount.dataset.layout = 'fill';
      mount.style.width = '';
      mount.style.height = '';
      mount.style.removeProperty('--cell-size');
      return;
    }

    const width = field.clientWidth;
    const height = field.clientHeight;
    const cellWidth =
      (width - GRID_BORDER * 2 - (floor.cols - 1) * GRID_GAP) / floor.cols;
    const cellHeight =
      (height - GRID_BORDER * 2 - (floor.rows - 1) * GRID_GAP) / floor.rows;
    const cell = Math.max(0, Math.min(cellWidth, cellHeight));
    mount.dataset.layout = 'boxed';
    mount.style.width = `${
      GRID_BORDER * 2 + floor.cols * cell + (floor.cols - 1) * GRID_GAP
    }px`;
    mount.style.height = `${
      GRID_BORDER * 2 + floor.rows * cell + (floor.rows - 1) * GRID_GAP
    }px`;
    mount.style.setProperty('--cell-size', `${cell}px`);
  }

  function update(next) {
    run = next;
    const floor = currentFloor(run);
    if (
      buttons.length !== floor.cells.length ||
      mount.dataset.cols !== String(floor.cols) ||
      mount.dataset.rows !== String(floor.rows)
    ) {
      build({ cols: floor.cols, rows: floor.rows, cells: floor.cells });
    }

    mount.style.setProperty('--cols', String(floor.cols));
    mount.style.setProperty('--rows', String(floor.rows));
    mount.dataset.floor = String(run.floorIndex + 1);
    mount.dataset.phase = run.phase;
    syncSize();

    for (let index = 0; index < floor.cells.length; index += 1) {
      updateCell(buttons[index], floor.cells[index], index);
    }
  }

  function onPointerDown(event) {
    if (event.button !== 0 || !run || run.phase !== PHASE.PLAYING) return;
    const index = indexFromEvent(event);
    if (index < 0) return;
    const cell = currentFloor(run).cells[index];
    if (!cell || cell.revealed || !cell.marked) return;

    cancelPress();
    longPressFired = false;
    press = { index, pointerId: event.pointerId, x: event.clientX, y: event.clientY };
    pressTimer = window.setTimeout(() => {
      pressTimer = null;
      press = null;
      if (!run || run.phase !== PHASE.PLAYING) return;
      const live = currentFloor(run).cells[index];
      if (!live || live.revealed || !live.marked) return;
      longPressFired = true;
      suppressClick = true;
      if (suppressTimer !== null) {
        clearTimeout(suppressTimer);
        suppressTimer = null;
      }
      onClear(index);
    }, LONG_PRESS_MS);
  }

  function onPointerMove(event) {
    if (!press || event.pointerId !== press.pointerId) return;
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > MOVE_TOLERANCE) {
      cancelPress();
    }
  }

  function onPointerEnd(event) {
    if (longPressFired) {
      longPressFired = false;
      if (suppressTimer !== null) clearTimeout(suppressTimer);
      suppressTimer = window.setTimeout(() => {
        suppressClick = false;
        suppressTimer = null;
      }, SUPPRESS_CLICK_MS);
    }
    if (!press || event.pointerId === press.pointerId) cancelPress();
  }

  function onContextMenu(event) {
    const index = indexFromEvent(event);
    if (index < 0) return;
    event.preventDefault();
    longPressFired = false;
    cancelPress();
    suppressNextClick();
    if (!run || run.phase !== PHASE.PLAYING) return;
    const cell = currentFloor(run).cells[index];
    if (!cell || cell.revealed || !cell.marked) return;
    onClear(index);
  }

  function onClick(event) {
    const index = indexFromEvent(event);
    if (index < 0) return;
    setRoving(index);

    if (suppressClick) {
      suppressClick = false;
      longPressFired = false;
      if (suppressTimer !== null) {
        clearTimeout(suppressTimer);
        suppressTimer = null;
      }
      return;
    }
    if (!run || run.phase !== PHASE.PLAYING) return;
    onTap(index);
  }

  function onKeyDown(event) {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    if (!run) return;
    const index = indexFromEvent(event);
    if (index < 0) return;

    const floor = currentFloor(run);
    const row = Math.floor(index / floor.cols);
    const col = index % floor.cols;
    let target = null;

    switch (event.key) {
      case 'ArrowLeft':
        if (col > 0) target = index - 1;
        break;
      case 'ArrowRight':
        if (col < floor.cols - 1) target = index + 1;
        break;
      case 'ArrowUp':
        if (row > 0) target = index - floor.cols;
        break;
      case 'ArrowDown':
        if (row < floor.rows - 1) target = index + floor.cols;
        break;
      case 'Home':
        target = row * floor.cols;
        break;
      case 'End':
        target = row * floor.cols + floor.cols - 1;
        break;
      case 'm':
      case 'M':
        event.preventDefault();
        onMark(index);
        return;
      case 'Backspace':
      case 'Delete':
        event.preventDefault();
        onClear(index);
        return;
      default:
        return;
    }

    if (target !== null) {
      event.preventDefault();
      focusAt(target);
    }
  }

  function onWindowBlur() {
    cancelPress();
  }

  mount.addEventListener('pointerdown', onPointerDown);
  mount.addEventListener('click', onClick);
  mount.addEventListener('contextmenu', onContextMenu);
  mount.addEventListener('keydown', onKeyDown);
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('pointerup', onPointerEnd);
  window.addEventListener('pointercancel', onPointerEnd);
  window.addEventListener('blur', onWindowBlur);
  window.addEventListener('resize', syncSize);

  return {
    update,
    focusIndex(index) {
      focusAt(index);
    },
    destroy() {
      cancelPress();
      if (suppressTimer !== null) clearTimeout(suppressTimer);
      mount.removeEventListener('pointerdown', onPointerDown);
      mount.removeEventListener('click', onClick);
      mount.removeEventListener('contextmenu', onContextMenu);
      mount.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerEnd);
      window.removeEventListener('pointercancel', onPointerEnd);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('resize', syncSize);
    },
  };
}
