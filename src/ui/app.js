import { BRAND } from '../engine/brand.js';
import { CELL, DEFAULT_COLUMNS, EVENT, PHASE } from '../engine/constants.js';
import {
  clearMark,
  createRun,
  markCell,
  openCell,
  tapCell,
} from '../engine/game.js';
import { rowsForBox } from '../engine/geometry.js';
import { actionableFor, currentFloor } from '../engine/selectors.js';
import { createBoardView } from './board.js';
import { COPY } from './copy.js';
import {
  canFlash,
  feedbackFor,
  recentFlashes,
} from './alarm-feedback.js';
import { createHud } from './hud.js';
import {
  addFlightCover,
  createFlightLayer,
  flyIcon,
  prefersReducedMotion,
  removeFlightLayer,
} from './motion.js';
import { createResultView } from './result.js';

function randomSeed() {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.getRandomValues === 'function') {
    const values = new Uint32Array(1);
    cryptoApi.getRandomValues(values);
    return values[0] >>> 0;
  }
  return (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
}

function setText(root, selector, text) {
  const element = root.querySelector(selector);
  if (element) element.textContent = text;
}

export function createApp(root) {
  const homeScreen = root.querySelector('#home-screen');
  const gameScreen = root.querySelector('#game-screen');
  const gridMount = root.querySelector('#grid');
  const gameSettings = root.querySelector('#game-settings');
  const homeSettings = root.querySelector('#home-settings');
  const confirmDialog = root.querySelector('#confirm');
  const confirmTitle = root.querySelector('#confirm-title');
  const confirmText = root.querySelector('#confirm-text');
  const confirmOk = root.querySelector('#confirm-ok');
  const confirmCancel = root.querySelector('#confirm-cancel');

  let run = null;
  let pendingConfirm = null;
  let animating = false;
  let flashTimes = [];
  let fieldFlashTimer = null;

  const resultView = createResultView(root, {
    onNew: () => newRun({ focusBoard: true }),
    onView: () => {
      if (run) board.focusIndex(currentFloor(run).entryIndex);
    },
  });
  const hud = createHud(root, {
    onSettings: () => {
      if (!animating) openDialog(gameSettings);
    },
    onSlot: (slot) => {
      if (!run || animating) return;
      hud.say(COPY.slotDescription(slot, run));
    },
  });
  const board = createBoardView({
    mount: gridMount,
    boardLabel: COPY.boardLabel,
    onTap: handleTap,
    onMark: handleMark,
    onClear: handleClear,
  });

  document.title = BRAND;

  setText(root, '#home-brand', BRAND);
  setText(root, '#home-start', COPY.start);
  setText(root, '#home-settings-open', COPY.settings);
  setText(root, '#game-settings-title', COPY.settingsTitle);
  setText(root, '#home-settings-title', COPY.settingsTitle);
  setText(root, '#game-settings-close', COPY.close);
  setText(root, '#home-settings-close', COPY.close);
  setText(root, '#game-sound', COPY.sound);
  setText(root, '#game-music', COPY.music);
  setText(root, '#game-haptics', COPY.haptics);
  setText(root, '#home-sound', COPY.sound);
  setText(root, '#home-music', COPY.music);
  setText(root, '#home-haptics', COPY.haptics);
  setText(root, '#game-restart', COPY.restart);
  setText(root, '#game-exit', COPY.exit);
  setText(root, '#confirm-cancel', COPY.cancel);
  setText(root, '#footer-no-account', COPY.footerNoAccount);
  setText(root, '#footer-offline', COPY.footerOffline);
  setText(root, '#footer-saved', COPY.footerSaved);

  const buildMeta = root
    .querySelector('meta[name="app-build"]')
    ?.getAttribute('content');
  const build = buildMeta && !buildMeta.startsWith('__') ? buildMeta : 'dev';
  setText(root, '#footer-version', COPY.footerVersion(build));

  root.querySelector('#home-start').addEventListener('click', () => startGame());
  root
    .querySelector('#home-settings-open')
    .addEventListener('click', () => openDialog(homeSettings));
  root
    .querySelector('#home-settings-close')
    .addEventListener('click', () => closeDialog(homeSettings));
  root
    .querySelector('#game-settings-close')
    .addEventListener('click', () => closeDialog(gameSettings));
  root
    .querySelector('#game-restart')
    .addEventListener('click', () => askConfirm('restart'));
  root.querySelector('#game-exit').addEventListener('click', () => askConfirm('exit'));

  confirmCancel.addEventListener('click', () => closeDialog(confirmDialog));
  confirmOk.addEventListener('click', () => executeConfirm());
  confirmDialog.addEventListener('close', () => {
    pendingConfirm = null;
  });

  function openDialog(dialog) {
    if (!dialog.open) dialog.showModal();
  }

  function closeDialog(dialog) {
    if (dialog.open) dialog.close();
  }

  function askConfirm(kind) {
    const copy = kind === 'restart' ? COPY.confirmRestart : COPY.confirmExit;
    pendingConfirm = kind;
    confirmTitle.textContent = copy.title;
    confirmText.textContent = copy.text;
    confirmOk.textContent = copy.ok;
    openDialog(confirmDialog);
  }

  function executeConfirm() {
    const action = pendingConfirm;
    pendingConfirm = null;
    closeDialog(confirmDialog);
    if (action === 'restart') {
      closeDialog(gameSettings);
      if (gameScreen.hidden) startGame();
      else newRun({ focusBoard: true });
    } else if (action === 'exit') {
      closeDialog(gameSettings);
      exitToHome();
    }
  }

  function showHome() {
    closeDialog(gameSettings);
    closeDialog(homeSettings);
    closeDialog(confirmDialog);
    resultView.close();
    animating = false;
    run = null;
    gameScreen.hidden = true;
    homeScreen.hidden = false;
    root.querySelector('#app').dataset.screen = 'home';
    root.querySelector('#home-start').focus({ preventScroll: true });
  }

  function exitToHome() {
    showHome();
  }

  function startGame() {
    homeScreen.hidden = true;
    gameScreen.hidden = false;
    root.querySelector('#app').dataset.screen = 'game';
    newRun({ focusBoard: true });
  }

  function measureRows() {
    const field = gridMount.parentElement ?? gridMount;
    const rect = field.getBoundingClientRect();
    const width = rect.width > 0 ? rect.width : Math.min(430, window.innerWidth) - 20;
    const height =
      rect.height > 0 ? rect.height : Math.max(320, window.innerHeight - 160);
    return rowsForBox({ cols: DEFAULT_COLUMNS, width, height });
  }

  function newRun({ focusBoard = false } = {}) {
    resultView.close();
    animating = false;
    run = createRun({
      cols: DEFAULT_COLUMNS,
      rows: measureRows(),
      seed: randomSeed(),
    });

    board.update(run);
    hud.update(run);
    hud.say(COPY.intro);
    if (focusBoard) board.focusIndex(currentFloor(run).entryIndex);
  }

  function messageFor(event) {
    switch (event.type) {
      case EVENT.MARK:
        return COPY.mark;
      case EVENT.CLEAR:
        return COPY.clear;
      case EVENT.OPEN_EMPTY:
        return COPY.empty(event.adjacent);
      case EVENT.GUARD:
        return COPY.guard(event.alarm, run.alarmMax);
      case EVENT.CAMERA:
        return COPY.camera(event.alarm, run.alarmMax);
      case EVENT.LOST:
        return COPY.lost(run.alarmMax);
      case EVENT.KEY_FOUND:
        return COPY.keyFound;
      case EVENT.PLAN_FOUND:
        return COPY.planFound(event.planType);
      case EVENT.SAFE_LOCKED:
        return COPY.safeLocked;
      case EVENT.ARTIFACT:
        return COPY.artifact(event);
      case EVENT.EXIT_FOUND:
        return COPY.exitFound(event.floorArtifacts, event.floorArtifactTarget);
      case EVENT.EXIT_LOCKED:
        return COPY.exitLocked(event.floorArtifacts, event.floorArtifactTarget);
      case EVENT.FLOOR_ADVANCE:
        return COPY.floorAdvance(event.floor, event.floorCount, event.plansApplied);
      case EVENT.WON:
        return COPY.won;
      case EVENT.ALREADY_OPEN:
        return COPY.alreadyOpen;
      default:
        return null;
    }
  }

  function alarmFeedback(source) {
    const now = performance.now();
    flashTimes = recentFlashes(flashTimes, now);
    if (!canFlash(flashTimes, now)) return;
    flashTimes.push(now);

    const profile = feedbackFor(source);
    const field = gridMount.parentElement;
    if (field) {
      if (fieldFlashTimer !== null) clearTimeout(fieldFlashTimer);
      field.classList.remove('is-alarm-flash', 'is-alarm-strong', 'is-alarm-soft');
      void field.offsetWidth;
      field.classList.add('is-alarm-flash', profile.className);
      fieldFlashTimer = window.setTimeout(() => {
        field.classList.remove('is-alarm-flash', 'is-alarm-strong', 'is-alarm-soft');
        fieldFlashTimer = null;
      }, profile.duration + 20);
    }
    hud.pulseAlarm(source);
  }

  function apply(outcome) {
    const wasPlaying = run.phase === PHASE.PLAYING;
    run = outcome.run;
    board.update(run);
    hud.update(run);

    if (outcome.event) {
      const message = messageFor(outcome.event);
      if (message) hud.say(message);
      if (outcome.event.type === EVENT.GUARD) alarmFeedback('guard');
      else if (outcome.event.type === EVENT.CAMERA) alarmFeedback('camera');
      else if (outcome.event.type === EVENT.LOST) {
        alarmFeedback(outcome.event.source === 'camera' ? 'camera' : 'guard');
      }
    }

    if (outcome.event?.type === EVENT.FLOOR_ADVANCE) {
      board.focusIndex(currentFloor(run).entryIndex);
    }

    if (wasPlaying && run.phase !== PHASE.PLAYING) {
      resultView.show(run);
    }
  }

  function isKeyUse(cell) {
    return (
      cell.type === CELL.SAFE &&
      !cell.taken &&
      Boolean(run.inventory.key) &&
      (cell.revealed || cell.marked)
    );
  }

  function animateKeyUse(index) {
    const before = run;
    if (prefersReducedMotion()) {
      apply(openCell(before, index));
      return;
    }

    const slot = root.querySelector('#slot-key');
    const target = gridMount.querySelector(`.cell[data-index="${index}"]`);
    const from = slot?.getBoundingClientRect();
    const to = target?.getBoundingClientRect();
    if (!from || !to || from.width === 0 || to.width === 0) {
      apply(openCell(before, index));
      return;
    }

    animating = true;
    const layer = createFlightLayer();
    flyIcon(layer, 'key', from, to).then(() => {
      removeFlightLayer(layer);
      animating = false;
      if (run === before && !gameScreen.hidden) {
        apply(openCell(before, index));
      }
    });
  }

  function planTargets(before, after) {
    const nextIndex = after.floorIndex;
    const beforeFloor = before.floors[nextIndex];
    const afterFloor = after.floors[nextIndex];
    if (!beforeFloor || !afterFloor) return [];

    const targets = [];
    for (let index = 0; index < afterFloor.cells.length; index += 1) {
      const beforeCell = beforeFloor.cells[index];
      const afterCell = afterFloor.cells[index];
      if (beforeCell.revealed || !afterCell.revealed) continue;
      if (afterCell.type === CELL.KEY || afterCell.type === CELL.EXIT) {
        targets.push({ index, kind: 'object' });
      } else if (afterCell.type === CELL.GUARD || afterCell.type === CELL.CAMERA) {
        targets.push({ index, kind: 'enemy' });
      }
    }
    return targets;
  }

  function handleExit(index) {
    const before = run;
    const outcome = openCell(before, index);
    if (outcome.event?.type !== EVENT.FLOOR_ADVANCE || prefersReducedMotion()) {
      apply(outcome);
      return;
    }

    const plans = before.inventory;
    const targets = planTargets(before, outcome.run);
    const objectTarget = targets.find((target) => target.kind === 'object');
    const enemyTarget = targets.find((target) => target.kind === 'enemy');
    const startObject = plans.objectPlan
      ? root.querySelector('#slot-object')?.getBoundingClientRect()
      : null;
    const startEnemy = plans.enemyPlan
      ? root.querySelector('#slot-enemy')?.getBoundingClientRect()
      : null;
    const objectFlight = Boolean(objectTarget && startObject);
    const enemyFlight = Boolean(enemyTarget && startEnemy);

    if (!objectFlight && !enemyFlight) {
      apply(outcome);
      return;
    }

    animating = true;
    apply(outcome);
    if (objectFlight) hud.holdSlot('objectPlan', true);
    if (enemyFlight) hud.holdSlot('enemyPlan', true);

    const layer = createFlightLayer();
    const flights = [];

    const schedule = (target, start, name, slot, delay) => {
      if (!target || !start) {
        hud.holdSlot(slot, false);
        return;
      }
      const cell = gridMount.querySelector(`.cell[data-index="${target.index}"]`);
      const targetRect = cell?.getBoundingClientRect();
      if (!targetRect || targetRect.width === 0) {
        hud.holdSlot(slot, false);
        return;
      }
      const cover = addFlightCover(layer, targetRect);
      flights.push(
        flyIcon(layer, name, start, targetRect, { delay }).then(() => {
          cover.remove();
          hud.holdSlot(slot, false);
        }),
      );
    };

    schedule(objectTarget, startObject, 'objectPlan', 'objectPlan', 0);
    schedule(
      enemyTarget,
      startEnemy,
      'enemyPlan',
      'enemyPlan',
      objectFlight && enemyFlight ? 150 : 0,
    );

    Promise.all(flights).then(() => {
      if (objectFlight) hud.holdSlot('objectPlan', false);
      if (enemyFlight) hud.holdSlot('enemyPlan', false);
      removeFlightLayer(layer);
      animating = false;
    });
  }

  function handleTap(index) {
    if (!run || animating) return;
    const cell = currentFloor(run).cells[index];
    if (!cell) return;

    if (!cell.revealed) {
      if (isKeyUse(cell)) {
        animateKeyUse(index);
        return;
      }
      apply(tapCell(run, index));
      return;
    }

    if (
      (cell.type === CELL.GUARD || cell.type === CELL.CAMERA) &&
      !cell.triggered
    ) {
      apply(openCell(run, index));
      return;
    }

    if (actionableFor(run, index)) {
      if (cell.type === CELL.SAFE) {
        animateKeyUse(index);
        return;
      }
      if (cell.type === CELL.EXIT) {
        handleExit(index);
        return;
      }
      apply(openCell(run, index));
      return;
    }

    hud.say(COPY.cellDescription(cell, run));
  }

  function handleMark(index) {
    if (!run || animating) return;
    apply(markCell(run, index));
  }

  function handleClear(index) {
    if (!run || animating) return;
    apply(clearMark(run, index));
  }

  showHome();

  return {
    newRun,
    getRun: () => run,
  };
}
