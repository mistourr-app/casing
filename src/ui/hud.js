import { feedbackFor } from './alarm-feedback.js';
import { COPY } from './copy.js';
import { createIcon } from './icons.js';

/**
 * Compact header: floor, alarm, artifacts, settings; then three inventory
 * stamps and one status line. No brand and no bottom bar.
 */
export function createHud(root, { onSettings, onSlot } = {}) {
  const refs = {
    floorLabel: root.querySelector('#floor-label'),
    floor: root.querySelector('#floor-value'),
    alarmLabel: root.querySelector('#alarm-label'),
    alarm: root.querySelector('#alarm-value'),
    artifactStat: root.querySelector('#artifact-stat'),
    artifactLabel: root.querySelector('#artifact-label'),
    artifactPips: [...root.querySelectorAll('#artifact-pips span')],
    settings: root.querySelector('#game-settings-open'),
    notice: root.querySelector('#notice'),
    slots: {
      key: root.querySelector('#slot-key'),
      objectPlan: root.querySelector('#slot-object'),
      enemyPlan: root.querySelector('#slot-enemy'),
    },
    icons: {
      key: root.querySelector('#slot-key-icon'),
      objectPlan: root.querySelector('#slot-object-icon'),
      enemyPlan: root.querySelector('#slot-enemy-icon'),
    },
    labels: {
      key: root.querySelector('#slot-key-label'),
      objectPlan: root.querySelector('#slot-object-label'),
      enemyPlan: root.querySelector('#slot-enemy-label'),
    },
  };

  const slots = ['key', 'objectPlan', 'enemyPlan'];
  for (const slot of slots) {
    refs.labels[slot].textContent = COPY.slotLabels[slot];
    const icon = createIcon(slot === 'objectPlan' ? 'objectPlan' : slot === 'enemyPlan' ? 'enemyPlan' : 'key', 'slot__icon');
    if (icon) refs.icons[slot].appendChild(icon);
    refs.slots[slot].addEventListener('click', () => onSlot?.(slot));
  }

  refs.settings.setAttribute('aria-label', COPY.settingsLabel);
  refs.settings.addEventListener('click', () => onSettings?.());
  refs.floorLabel.textContent = COPY.floorLabel;
  refs.alarmLabel.textContent = COPY.alarmLabel;
  refs.artifactLabel.textContent = COPY.artifactLabel;
  refs.notice.textContent = COPY.intro;

  const timers = new Map();
  let alarmPulseTimer = null;
  let previousSeed = null;
  let previous = { key: false, objectPlan: false, enemyPlan: false };

  function pulse(slot) {
    const element = refs.slots[slot];
    element.classList.remove('is-spent');
    void element.offsetWidth;
    element.classList.add('is-spent');
    if (timers.has(slot)) clearTimeout(timers.get(slot));
    timers.set(
      slot,
      window.setTimeout(() => {
        element.classList.remove('is-spent');
        timers.delete(slot);
      }, 220),
    );
  }

  function update(run) {
    const sameRun = previousSeed === run.seed;
    const floor = run.floors[run.floorIndex];
    refs.floor.textContent = COPY.floorValue(
      run.floorIndex + 1,
      run.floors.length,
    );
    refs.alarm.textContent = COPY.alarmValue(run.alarm, run.alarmMax);
    refs.artifactStat.setAttribute(
      'aria-label',
      COPY.artifactAria(floor.artifactsTaken),
    );
    refs.artifactPips.forEach((pip, index) => {
      pip.classList.toggle('is-filled', index < floor.artifactsTaken);
    });

    for (const slot of slots) {
      const filled = Boolean(run.inventory[slot]);
      refs.slots[slot].classList.toggle('is-filled', filled);
      refs.slots[slot].setAttribute(
        'aria-label',
        `${COPY.slotLabels[slot]}, ${filled ? 'filled' : 'empty'}`,
      );
      if (sameRun && previous[slot] && !filled) pulse(slot);
    }

    previousSeed = run.seed;
    previous = {
      key: Boolean(run.inventory.key),
      objectPlan: Boolean(run.inventory.objectPlan),
      enemyPlan: Boolean(run.inventory.enemyPlan),
    };
  }

  function say(text) {
    refs.notice.textContent = text;
  }

  function holdSlot(slot, filled) {
    refs.slots[slot].classList.toggle('is-filled', filled);
  }

  function pulseAlarm(source) {
    const profile = feedbackFor(source);
    if (alarmPulseTimer !== null) clearTimeout(alarmPulseTimer);
    refs.alarm.classList.remove('is-alarm-strong', 'is-alarm-soft');
    refs.notice.classList.remove('is-alarm');
    void refs.alarm.offsetWidth;
    refs.alarm.classList.add(profile.className);
    refs.notice.classList.add('is-alarm');
    alarmPulseTimer = window.setTimeout(() => {
      refs.alarm.classList.remove('is-alarm-strong', 'is-alarm-soft');
      refs.notice.classList.remove('is-alarm');
      alarmPulseTimer = null;
    }, profile.duration + 20);
  }

  return { update, say, holdSlot, pulseAlarm };
}
