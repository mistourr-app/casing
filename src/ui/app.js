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
import { createAudio } from './audio.js';
import { createBoardView } from './board.js';
import { COPY } from './copy.js';
import {
  canFlash,
  feedbackFor,
  recentFlashes,
} from './alarm-feedback.js';
import { vibrate, vibrateForEvent } from './haptics.js';
import { createHud } from './hud.js';
import {
  addFlightCover,
  createFlightLayer,
  flyIcon,
  prefersReducedMotion,
  removeFlightLayer,
} from './motion.js';
import { createResultView } from './result.js';
import {
  loadSettings,
  saveSettings,
  setVolume,
  toggleSetting,
} from './settings.js';
import { CUE } from './sound-cues.js';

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
  const alarmTicks = new Set();
  let settings = loadSettings();
  const audio = createAudio({
    getSettings: () => settings,
    trackUrl: new URL('./assets/audio/moby/ana.mp3', document.baseURI).href,
    onStatus: () => syncMusicStatus(),
  });
  const settingButtons = [...root.querySelectorAll('.setting[data-setting]')];
  const volumeInputs = [...root.querySelectorAll('input[data-setting="volume"]')];

  root.addEventListener('pointerdown', () => audio.unlock(), { passive: true });
  root.addEventListener('keydown', () => audio.unlock());

  const resultView = createResultView(root, {
    onNew: () => {
      uiClick();
      newRun({ focusBoard: true });
    },
    onView: () => {
      audio.playCue(CUE.resultOpen);
      if (run) board.focusIndex(currentFloor(run).entryIndex);
      updateAmbient();
    },
  });
  const hud = createHud(root, {
    onSettings: () => {
      if (!animating) {
        audio.unlock();
        audio.playCue(CUE.settingsOpen);
        openDialog(gameSettings);
      }
    },
    onSlot: (slot) => {
      if (!run || animating) return;
      audio.unlock();
      audio.playCue(CUE.ui);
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
  setText(root, '#game-volume-label', COPY.volume);
  setText(root, '#home-volume-label', COPY.volume);
  setText(root, '#game-test-sound', COPY.testSound);
  setText(root, '#home-test-sound', COPY.testSound);
  setText(root, '#game-music-credit', COPY.musicCredit);
  setText(root, '#home-music-credit', COPY.musicCredit);
  setText(root, '#game-restart', COPY.restart);
  setText(root, '#game-exit', COPY.exit);
  setText(root, '#confirm-cancel', COPY.cancel);
  setText(root, '#footer-no-account', COPY.footerNoAccount);
  setText(root, '#footer-offline', COPY.footerOffline);
  setText(root, '#footer-saved', COPY.footerSaved);

  for (const button of settingButtons) {
    button.addEventListener('click', () => {
      togglePlayerSetting(button.dataset.setting);
    });
  }
  for (const input of volumeInputs) {
    input.addEventListener('input', () => {
      audio.unlock();
      settings = setVolume(settings, input.value);
      saveSettings(settings);
      syncSettingsUI();
      audio.applySettings(settings);
    });
    input.addEventListener('change', () => {
      audio.playCue(CUE.ui);
    });
  }
  syncSettingsUI();

  const buildMeta = root
    .querySelector('meta[name="app-build"]')
    ?.getAttribute('content');
  const build = buildMeta && !buildMeta.startsWith('__') ? buildMeta : 'dev';
  setText(root, '#footer-version', COPY.footerVersion(build));
  setText(root, '#game-footer-version', COPY.footerVersion(build));

  root.querySelector('#home-start').addEventListener('click', () => {
    audio.unlock();
    audio.playCue(CUE.start);
    vibrate(CUE.start, { enabled: settings.haptics, navigatorRef: navigator });
    startGame();
  });
  root.querySelector('#home-settings-open').addEventListener('click', () => {
    audio.unlock();
    audio.playCue(CUE.settingsOpen);
    openDialog(homeSettings);
  });
  root.querySelector('#home-settings-close').addEventListener('click', () => {
    audio.playCue(CUE.settingsClose);
    closeDialog(homeSettings);
  });
  root.querySelector('#game-settings-close').addEventListener('click', () => {
    audio.playCue(CUE.settingsClose);
    closeDialog(gameSettings);
  });
  root.querySelector('#game-restart').addEventListener('click', () => {
    audio.playCue(CUE.restartOpen);
    vibrate(CUE.restartOpen, { enabled: settings.haptics, navigatorRef: navigator });
    askConfirm('restart');
  });
  root.querySelector('#game-exit').addEventListener('click', () => {
    audio.playCue(CUE.ui);
    askConfirm('exit');
  });
  root.querySelector('#game-test-sound').addEventListener('click', playTestSound);
  root.querySelector('#home-test-sound').addEventListener('click', playTestSound);

  confirmCancel.addEventListener('click', () => {
    audio.playCue(CUE.settingsClose);
    closeDialog(confirmDialog);
  });
  confirmOk.addEventListener('click', () => {
    executeConfirm();
  });
  confirmDialog.addEventListener('close', () => {
    pendingConfirm = null;
    updateAmbient();
  });
  for (const dialog of [gameSettings, homeSettings, confirmDialog]) {
    dialog.addEventListener('close', updateAmbient);
  }
  root.querySelector('#result').addEventListener('close', updateAmbient);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) audio.setAmbientActive(false);
    else updateAmbient();
  });
  window.addEventListener('pagehide', () => audio.setAmbientActive(false));

  function openDialog(dialog) {
    if (!dialog.open) dialog.showModal();
    updateAmbient();
  }

  function closeDialog(dialog) {
    if (dialog.open) dialog.close();
    updateAmbient();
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
    if (action === 'restart') {
      audio.playCue(CUE.restartConfirm);
      vibrate(CUE.restartConfirm, {
        enabled: settings.haptics,
        navigatorRef: navigator,
      });
      closeDialog(confirmDialog);
      closeDialog(gameSettings);
      if (gameScreen.hidden) startGame();
      else newRun({ focusBoard: true });
    } else if (action === 'exit') {
      audio.playCue(CUE.exitHome);
      vibrate(CUE.exitHome, {
        enabled: settings.haptics,
        navigatorRef: navigator,
      });
      closeDialog(confirmDialog);
      closeDialog(gameSettings);
      exitToHome();
    } else {
      closeDialog(confirmDialog);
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
    updateAmbient();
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

    alarmTicks.clear();
    audio.setAlarm(0);
    board.update(run);
    hud.update(run);
    hud.say(COPY.intro);
    updateAmbient();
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

  function syncMusicStatus() {
    let text;
    if (!settings.music || !settings.sound) {
      text = COPY.musicStatus.off;
    } else {
      const trackStatus = audio.getState().track.status;
      if (trackStatus === 'ready') text = COPY.musicStatus.ready;
      else if (trackStatus === 'loading' || trackStatus === 'idle') {
        text = COPY.musicStatus.loading;
      } else {
        text = COPY.musicStatus.fallback;
      }
    }
    setText(root, '#game-music-status', text);
    setText(root, '#home-music-status', text);
  }

  function syncSettingsUI() {
    for (const button of settingButtons) {
      const key = button.dataset.setting;
      if (!key) continue;
      const on = Boolean(settings[key]);
      button.disabled = false;
      button.setAttribute('aria-checked', String(on));
      button.setAttribute('aria-label', `${COPY[key]}, ${on ? 'on' : 'off'}`);
    }
    for (const input of volumeInputs) {
      input.value = String(settings.volume);
      input.setAttribute('aria-label', COPY.volume);
      const output = root.querySelector(`#${input.id}-value`);
      if (output) output.textContent = String(settings.volume);
    }
    syncMusicStatus();
  }

  function togglePlayerSetting(key) {
    if (!key) return;
    audio.unlock();
    const next = !settings[key];
    const turningOffSound = key === 'sound' && !next;
    if (turningOffSound) audio.playCue(CUE.toggleOff);
    settings = toggleSetting(settings, key);
    saveSettings(settings);
    syncSettingsUI();
    audio.applySettings(settings);
    if (!turningOffSound && settings.sound) {
      audio.playCue(next ? CUE.toggleOn : CUE.toggleOff);
    }
    if (settings.haptics) {
      vibrate(next ? CUE.toggleOn : CUE.toggleOff, {
        enabled: true,
        navigatorRef: navigator,
      });
    }
  }

  function uiClick() {
    audio.unlock();
    audio.playCue(CUE.ui);
  }

  function playTestSound() {
    audio.unlock();
    audio.testSound();
  }

  function updateAmbient() {
    const playing = Boolean(
      run &&
        run.phase === PHASE.PLAYING &&
        !gameScreen.hidden &&
        !gameSettings.open &&
        !homeSettings.open &&
        !confirmDialog.open &&
        !resultView.isOpen(),
    );
    audio.setAmbientActive(playing);
    audio.setAlarm(run?.alarm ?? 0);
  }

  function checkAlarmThresholds(event) {
    if (!event || (event.type !== EVENT.GUARD && event.type !== EVENT.CAMERA)) {
      return;
    }
    for (const [level, cue] of [
      [90, CUE.alarm90],
      [60, CUE.alarm60],
      [30, CUE.alarm30],
    ]) {
      if (run.alarm < level || alarmTicks.has(level)) continue;
      alarmTicks.add(level);
      audio.playCue(cue, 0.22);
      vibrate(cue, { enabled: settings.haptics, navigatorRef: navigator });
    }
  }

  function eventFeedback(event) {
    if (!event) return;
    audio.playCues(event);
    vibrateForEvent(event, {
      enabled: settings.haptics,
      navigatorRef: navigator,
    });
    if (event.type === EVENT.FLOOR_ADVANCE) {
      audio.setAlarm(run.alarm);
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
    audio.setAlarm(run.alarm);

    if (outcome.event) {
      const message = messageFor(outcome.event);
      if (message) hud.say(message);
      if (outcome.event.type === EVENT.GUARD) alarmFeedback('guard');
      else if (outcome.event.type === EVENT.CAMERA) alarmFeedback('camera');
      else if (outcome.event.type === EVENT.LOST) {
        alarmFeedback(outcome.event.source === 'camera' ? 'camera' : 'guard');
      }
      eventFeedback(outcome.event);
      checkAlarmThresholds(outcome.event);
    }

    if (outcome.event?.type === EVENT.FLOOR_ADVANCE) {
      board.focusIndex(currentFloor(run).entryIndex);
    }

    if (wasPlaying && run.phase !== PHASE.PLAYING) {
      resultView.show(run);
      audio.playCue(CUE.resultOpen, run.phase === PHASE.WON ? 0.4 : 0.25);
      updateAmbient();
    } else {
      updateAmbient();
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

    audio.playCue(CUE.keyFlight);
    vibrate(CUE.keyFlight, {
      enabled: settings.haptics,
      navigatorRef: navigator,
    });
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
      audio.playCue(CUE.planFlight, delay / 1000);
      vibrate(CUE.planFlight, {
        enabled: settings.haptics,
        navigatorRef: navigator,
      });
      flights.push(
        flyIcon(layer, name, start, targetRect, { delay }).then(() => {
          cover.remove();
          hud.holdSlot(slot, false);
          audio.playCue(CUE.planApply);
          vibrate(CUE.planApply, {
            enabled: settings.haptics,
            navigatorRef: navigator,
          });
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
    audio.unlock();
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

    if (cell.type === CELL.ENTRY) {
      audio.playCue(CUE.entry);
      vibrate(CUE.entry, {
        enabled: settings.haptics,
        navigatorRef: navigator,
      });
      hud.say(COPY.cellDescription(cell, run));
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
    audio.unlock();
    apply(markCell(run, index));
  }

  function handleClear(index) {
    if (!run || animating) return;
    audio.unlock();
    apply(clearMark(run, index));
  }

  showHome();

  return {
    newRun,
    getRun: () => run,
    getSettings: () => ({ ...settings }),
    getAudioState: () => audio.getState(),
  };
}
