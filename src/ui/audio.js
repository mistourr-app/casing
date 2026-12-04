/**
 * Procedural WebAudio sound for the approved 41-cue sound map.
 * No samples, no network, no autoplay: the context starts from a gesture.
 */

import { CUE, soundCuesFor } from './sound-cues.js';

export const AUDIO_MIX = Object.freeze({
  sfx: 0.8,
  ambient: 0.2,
});

const COOLDOWNS = Object.freeze({
  [CUE.ui]: 0.04,
  [CUE.mark]: 0.06,
  [CUE.openZero]: 0.08,
  [CUE.openLow]: 0.08,
  [CUE.openHigh]: 0.08,
  [CUE.lockedSafe]: 0.8,
  [CUE.exitLockedTap]: 0.7,
  [CUE.invalid]: 0.5,
  [CUE.alarm30]: 0.5,
  [CUE.alarm60]: 0.5,
  [CUE.alarm90]: 0.5,
});

function audioContextCtor() {
  try {
    return globalThis.AudioContext ?? globalThis.webkitAudioContext ?? null;
  } catch {
    return null;
  }
}

function setParam(param, value, now, timeConstant = 0.01) {
  if (!param) return;
  if (typeof param.setTargetAtTime === 'function') {
    param.setTargetAtTime(value, now, timeConstant);
  } else {
    param.value = value;
  }
}

function envelope(param, start, peak, attack, duration) {
  if (!param) return;
  const safeAttack = Math.max(0.002, Math.min(attack, duration * 0.5));
  if (typeof param.cancelScheduledValues === 'function') {
    param.cancelScheduledValues(start);
  }
  if (typeof param.setValueAtTime === 'function') {
    param.setValueAtTime(0.0001, start);
    param.exponentialRampToValueAtTime(Math.max(0.0002, peak), start + safeAttack);
    param.exponentialRampToValueAtTime(0.0001, start + duration);
  } else {
    param.value = peak;
  }
}

export function createAudio({
  getSettings = () => ({ sound: true, music: true, haptics: true }),
  createContext = null,
} = {}) {
  let ctx = null;
  let sfxBus = null;
  let ambientBus = null;
  let noiseBuffer = null;
  let ambientNodes = null;
  let tensionGain = null;
  let pulseGate = null;
  let unlocked = false;
  let failed = false;
  let ambientWanted = false;
  let alarmLevel = 0;
  let cueCount = 0;
  let lastCue = null;
  const lastPlayed = new Map();

  function settings() {
    return getSettings() ?? {};
  }

  function getNoiseBuffer() {
    if (noiseBuffer || !ctx) return noiseBuffer;
    const seconds = 2;
    const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let index = 0; index < length; index += 1) {
      const white = Math.random() * 2 - 1;
      last = (last + white * 0.02) / 1.02;
      data[index] = Math.max(-1, Math.min(1, last * 3.2));
    }
    noiseBuffer = buffer;
    return buffer;
  }

  function fadeAmbient(target, duration = 0.6) {
    if (!ctx || !ambientBus) return;
    const now = ctx.currentTime;
    const gain = ambientBus.gain;
    if (typeof gain.cancelScheduledValues === 'function') {
      gain.cancelScheduledValues(now);
    }
    if (typeof gain.setValueAtTime === 'function') {
      gain.setValueAtTime(gain.value, now);
      gain.linearRampToValueAtTime(target, now + duration);
    } else {
      gain.value = target;
    }
  }

  function updateTension() {
    if (!ctx || !tensionGain || !pulseGate) return;
    const now = ctx.currentTime;
    const tension =
      alarmLevel < 60
        ? 0
        : Math.min(0.06, 0.02 + ((Math.min(90, alarmLevel) - 60) / 30) * 0.04);
    setParam(tensionGain.gain, tension, now, 0.8);
    setParam(pulseGate.gain, alarmLevel >= 90 ? 1 : 0, now, 1.2);
  }

  function startAmbient() {
    if (!ctx || !ambientBus || ambientNodes) {
      updateTension();
      return;
    }

    const drone = ctx.createGain();
    const droneFilter = ctx.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.value = 240;
    droneFilter.Q.value = 0.7;
    drone.gain.value = 0.012;

    const droneOscillators = [55, 55.06, 82.5, 110, 165].map((frequency, index) => {
      const oscillator = ctx.createOscillator();
      oscillator.type = index % 2 === 0 ? 'sine' : 'triangle';
      oscillator.frequency.value = frequency;
      oscillator.connect(droneFilter);
      return oscillator;
    });
    droneFilter.connect(drone);
    drone.connect(ambientBus);

    const lfo = ctx.createOscillator();
    const lfoDepth = ctx.createGain();
    lfo.type = 'sine';
    lfo.frequency.value = 0.03;
    lfoDepth.gain.value = 0.004;
    lfo.connect(lfoDepth);
    lfoDepth.connect(drone.gain);

    const room = ctx.createBufferSource();
    room.buffer = getNoiseBuffer();
    room.loop = true;
    const roomFilter = ctx.createBiquadFilter();
    roomFilter.type = 'lowpass';
    roomFilter.frequency.value = 320;
    roomFilter.Q.value = 0.5;
    const roomGain = ctx.createGain();
    roomGain.gain.value = 0.012;
    room.connect(roomFilter);
    roomFilter.connect(roomGain);
    roomGain.connect(ambientBus);

    const tension = ctx.createGain();
    tension.gain.value = 0;
    const tensionFilter = ctx.createBiquadFilter();
    tensionFilter.type = 'lowpass';
    tensionFilter.frequency.value = 300;
    const tensionOscillators = [58, 87].map((frequency) => {
      const oscillator = ctx.createOscillator();
      oscillator.type = 'sine';
      oscillator.frequency.value = frequency;
      oscillator.detune.value = frequency === 58 ? -4 : 5;
      oscillator.connect(tensionFilter);
      return oscillator;
    });
    const tensionNoise = ctx.createBufferSource();
    tensionNoise.buffer = getNoiseBuffer();
    tensionNoise.loop = true;
    const tensionNoiseFilter = ctx.createBiquadFilter();
    tensionNoiseFilter.type = 'lowpass';
    tensionNoiseFilter.frequency.value = 240;
    const tensionNoiseGain = ctx.createGain();
    tensionNoiseGain.gain.value = 0.35;
    tensionNoise.connect(tensionNoiseFilter);
    tensionNoiseFilter.connect(tensionNoiseGain);
    tensionNoiseGain.connect(tensionFilter);
    tensionFilter.connect(tension);
    tension.connect(ambientBus);

    const pulseGateNode = ctx.createGain();
    pulseGateNode.gain.value = 0;
    const pulseTone = ctx.createGain();
    pulseTone.gain.value = 0.08;
    const pulseFilter = ctx.createBiquadFilter();
    pulseFilter.type = 'lowpass';
    pulseFilter.frequency.value = 180;
    const pulseOscillators = [55, 58].map((frequency) => {
      const oscillator = ctx.createOscillator();
      oscillator.type = 'sine';
      oscillator.frequency.value = frequency;
      oscillator.connect(pulseFilter);
      return oscillator;
    });
    const pulseLfo = ctx.createOscillator();
    const pulseDepth = ctx.createGain();
    pulseLfo.type = 'sine';
    pulseLfo.frequency.value = 0.45;
    pulseDepth.gain.value = 0.03;
    pulseLfo.connect(pulseDepth);
    pulseDepth.connect(pulseTone.gain);
    pulseFilter.connect(pulseTone);
    pulseTone.connect(pulseGateNode);
    pulseGateNode.connect(ambientBus);

    const all = [
      ...droneOscillators,
      ...tensionOscillators,
      ...pulseOscillators,
      lfo,
      pulseLfo,
      room,
      tensionNoise,
    ];
    for (const node of all) node.start();
    ambientNodes = all;
    tensionGain = tension;
    pulseGate = pulseGateNode;
    updateTension();
  }

  function updateAmbient() {
    if (!ctx || !ambientBus) return;
    const audible = Boolean(
      settings().music && settings().sound && ambientWanted,
    );
    const target = audible ? AUDIO_MIX.ambient : 0;
    if (audible) startAmbient();
    fadeAmbient(target, audible ? 1.5 : 0.6);
    updateTension();
  }

  function makeContext() {
    if (ctx || failed) return ctx;
    const factory = createContext;
    const ContextCtor = factory ?? audioContextCtor();
    if (!ContextCtor) {
      failed = true;
      return null;
    }
    try {
      ctx = factory ? factory() : new ContextCtor();
    } catch {
      failed = true;
      return null;
    }
    if (!ctx) {
      failed = true;
      return null;
    }

    sfxBus = ctx.createGain();
    ambientBus = ctx.createGain();
    sfxBus.gain.value = AUDIO_MIX.sfx;
    ambientBus.gain.value = 0;
    sfxBus.connect(ctx.destination);
    ambientBus.connect(ctx.destination);
    return ctx;
  }

  function resumeContext() {
    if (!ctx || typeof ctx.resume !== 'function') return;
    if (ctx.state === 'running') return;
    try {
      const result = ctx.resume();
      if (result && typeof result.catch === 'function') result.catch(() => {});
    } catch {
      // A suspended/blocked context is silent, never fatal.
    }
  }

  function applySettings(nextSettings = settings()) {
    if (!ctx) return;
    setParam(
      sfxBus.gain,
      nextSettings.sound ? AUDIO_MIX.sfx : 0,
      ctx.currentTime,
      0.01,
    );
    updateAmbient();
  }

  function unlock() {
    if (!unlocked) {
      unlocked = true;
      const context = makeContext();
      if (!context) return false;
      resumeContext();
      applySettings(settings());
      return true;
    }
    resumeContext();
    return Boolean(ctx);
  }

  function setAmbientActive(active) {
    ambientWanted = Boolean(active);
    updateAmbient();
  }

  function setAlarm(alarm) {
    alarmLevel = Math.max(0, Math.min(100, Number(alarm) || 0));
    updateTension();
  }

  function tone({
    at = 0,
    type = 'sine',
    freq = 440,
    to = null,
    duration = 0.12,
    gain = 0.04,
    attack = 0.006,
  } = {}) {
    if (!ctx || !sfxBus) return;
    const start = ctx.currentTime + at;
    const oscillator = ctx.createOscillator();
    const level = ctx.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(Math.max(1, freq), start);
    if (to !== null && to !== freq) {
      oscillator.frequency.exponentialRampToValueAtTime(
        Math.max(1, to),
        start + duration,
      );
    }
    envelope(level.gain, start, gain, attack, duration);
    oscillator.connect(level);
    level.connect(sfxBus);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.04);
  }

  function noise({
    at = 0,
    duration = 0.05,
    gain = 0.03,
    type = 'bandpass',
    freq = 1200,
    to = null,
    q = 0.8,
    attack = 0.002,
  } = {}) {
    if (!ctx || !sfxBus) return;
    const start = ctx.currentTime + at;
    const source = ctx.createBufferSource();
    source.buffer = getNoiseBuffer();
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(Math.max(20, freq), start);
    if (to !== null && to !== freq) {
      filter.frequency.exponentialRampToValueAtTime(
        Math.max(20, to),
        start + duration,
      );
    }
    filter.Q.value = q;
    const level = ctx.createGain();
    envelope(level.gain, start, gain, attack, duration);
    source.connect(filter);
    filter.connect(level);
    level.connect(sfxBus);
    source.start(start);
    source.stop(start + duration + 0.04);
  }

  function playCue(name, delay = 0) {
    if (!ctx || !sfxBus || !settings().sound) return false;
    const now = ctx.currentTime;
    const cooldown = COOLDOWNS[name] ?? 0;
    if (cooldown > 0 && lastPlayed.has(name) && now - lastPlayed.get(name) < cooldown) {
      return false;
    }
    lastPlayed.set(name, now);
    const at = delay;

    switch (name) {
      case CUE.ui:
        noise({ at, duration: 0.035, gain: 0.018, freq: 1700, q: 0.9 });
        tone({ at, type: 'sine', freq: 190, to: 170, duration: 0.025, gain: 0.01 });
        break;
      case CUE.start:
        noise({ at, duration: 0.22, gain: 0.035, freq: 900, to: 1800, q: 0.7, attack: 0.03 });
        tone({ at, type: 'triangle', freq: 110, to: 98, duration: 0.26, gain: 0.03, attack: 0.02 });
        break;
      case CUE.settingsOpen:
        noise({ at, duration: 0.14, gain: 0.02, freq: 1200, to: 1900, q: 0.8, attack: 0.015 });
        tone({ at, type: 'sine', freq: 220, duration: 0.07, gain: 0.008 });
        break;
      case CUE.settingsClose:
        noise({ at, duration: 0.12, gain: 0.02, freq: 1900, to: 1100, q: 0.8, attack: 0.01 });
        tone({ at, type: 'sine', freq: 180, to: 160, duration: 0.08, gain: 0.008 });
        break;
      case CUE.toggleOn:
        noise({ at, duration: 0.02, gain: 0.025, freq: 1500, q: 1.2 });
        tone({ at, type: 'sine', freq: 220, to: 262, duration: 0.06, gain: 0.015, attack: 0.004 });
        break;
      case CUE.toggleOff:
        noise({ at, duration: 0.02, gain: 0.022, freq: 1300, q: 1.2 });
        tone({ at, type: 'sine', freq: 262, to: 196, duration: 0.06, gain: 0.014, attack: 0.004 });
        break;
      case CUE.restartOpen:
        noise({ at, duration: 0.18, gain: 0.03, freq: 1100, to: 1600, q: 0.8, attack: 0.025 });
        tone({ at, type: 'sine', freq: 120, duration: 0.16, gain: 0.02, attack: 0.01 });
        break;
      case CUE.restartConfirm:
        tone({ at, type: 'sine', freq: 96, to: 78, duration: 0.24, gain: 0.12 });
        noise({ at, duration: 0.04, gain: 0.03, type: 'lowpass', freq: 600 });
        tone({ at, type: 'triangle', freq: 150, duration: 0.02, gain: 0.02 });
        break;
      case CUE.exitHome:
        tone({ at, type: 'sine', freq: 82, to: 62, duration: 0.35, gain: 0.09, attack: 0.02 });
        noise({ at, duration: 0.3, gain: 0.03, type: 'lowpass', freq: 700, to: 350, attack: 0.01 });
        break;
      case CUE.resultOpen:
        noise({ at, duration: 0.2, gain: 0.025, freq: 1000, to: 1800, q: 0.7, attack: 0.02 });
        tone({ at, type: 'sine', freq: 140, duration: 0.18, gain: 0.012 });
        break;
      case CUE.backToResult:
        noise({ at, duration: 0.16, gain: 0.02, freq: 1800, to: 1000, q: 0.7, attack: 0.015 });
        break;
      case CUE.mark:
        noise({ at, duration: 0.035, gain: 0.03, freq: 1900, q: 1.4 });
        tone({ at, type: 'sine', freq: 330, duration: 0.025, gain: 0.012 });
        break;
      case CUE.unmark:
        noise({ at, duration: 0.04, gain: 0.022, freq: 1300, q: 1.0, attack: 0.004 });
        tone({ at, type: 'sine', freq: 240, to: 200, duration: 0.03, gain: 0.01 });
        break;
      case CUE.openZero:
        noise({ at, duration: 0.09, gain: 0.02, type: 'lowpass', freq: 1100, to: 700, attack: 0.015 });
        break;
      case CUE.openLow:
        noise({ at, duration: 0.11, gain: 0.025, freq: 1300, to: 1000, q: 0.8, attack: 0.008 });
        tone({ at, type: 'sine', freq: 150, duration: 0.08, gain: 0.015 });
        break;
      case CUE.openHigh:
        noise({ at, duration: 0.13, gain: 0.028, freq: 1100, to: 850, q: 0.8, attack: 0.01 });
        tone({ at, type: 'triangle', freq: 110, duration: 0.12, gain: 0.018 });
        break;
      case CUE.guard:
        tone({ at, type: 'sine', freq: 78, to: 62, duration: 0.32, gain: 0.13, attack: 0.008 });
        tone({ at: at + 0.01, type: 'triangle', freq: 130, to: 108, duration: 0.24, gain: 0.045 });
        noise({ at, duration: 0.08, gain: 0.04, type: 'lowpass', freq: 300 });
        break;
      case CUE.camera:
        noise({ at, duration: 0.03, gain: 0.05, freq: 2200, q: 1.8, attack: 0.001 });
        noise({ at: at + 0.055, duration: 0.025, gain: 0.035, freq: 2600, q: 1.8, attack: 0.001 });
        tone({ at, type: 'sine', freq: 900, to: 700, duration: 0.04, gain: 0.02 });
        break;
      case CUE.key:
        noise({ at, duration: 0.03, gain: 0.02, freq: 2000, q: 3 });
        tone({ at, type: 'sine', freq: 660, to: 620, duration: 0.05, gain: 0.02 });
        tone({ at, type: 'triangle', freq: 330, duration: 0.04, gain: 0.012 });
        break;
      case CUE.objectPlan:
        noise({ at, duration: 0.2, gain: 0.025, freq: 1500, q: 0.8, attack: 0.02 });
        tone({ at, type: 'sine', freq: 140, duration: 0.18, gain: 0.012 });
        break;
      case CUE.enemyPlan:
        noise({ at, duration: 0.18, gain: 0.025, freq: 1100, q: 0.8, attack: 0.02 });
        tone({ at, type: 'sine', freq: 110, duration: 0.16, gain: 0.018 });
        tone({ at, type: 'triangle', freq: 165, duration: 0.12, gain: 0.015 });
        break;
      case CUE.artifact:
        tone({ at, type: 'sine', freq: 392, duration: 0.25, gain: 0.028, attack: 0.02 });
        tone({ at, type: 'sine', freq: 587, duration: 0.25, gain: 0.02, attack: 0.02 });
        noise({ at, duration: 0.12, gain: 0.01, freq: 1600, q: 0.8, attack: 0.01 });
        break;
      case CUE.lockedSafe:
        tone({ at, type: 'sine', freq: 95, to: 85, duration: 0.14, gain: 0.08 });
        noise({ at, duration: 0.06, gain: 0.02, freq: 500, q: 1.2 });
        break;
      case CUE.safeUnlock:
        noise({ at, duration: 0.02, gain: 0.02, freq: 2000, q: 3 });
        tone({ at: at + 0.06, type: 'sine', freq: 110, to: 90, duration: 0.06, gain: 0.08 });
        noise({ at: at + 0.06, duration: 0.18, gain: 0.03, freq: 800, to: 1200, q: 0.8 });
        break;
      case CUE.exitLockedFound:
        tone({ at, type: 'sine', freq: 98, duration: 0.26, gain: 0.06, attack: 0.03 });
        tone({ at, type: 'sine', freq: 147, duration: 0.26, gain: 0.04, attack: 0.03 });
        noise({ at, duration: 0.2, gain: 0.025, freq: 700, q: 0.7, attack: 0.02 });
        break;
      case CUE.exitLockedTap:
        noise({ at, duration: 0.09, gain: 0.02, type: 'lowpass', freq: 700 });
        tone({ at, type: 'sine', freq: 120, to: 105, duration: 0.08, gain: 0.012 });
        break;
      case CUE.exitActive:
        tone({ at, type: 'sine', freq: 73, duration: 0.42, gain: 0.1, attack: 0.03 });
        tone({ at, type: 'sine', freq: 110, duration: 0.42, gain: 0.05, attack: 0.03 });
        noise({ at, duration: 0.3, gain: 0.03, freq: 600, to: 900, q: 0.6, attack: 0.02 });
        break;
      case CUE.entry:
        tone({ at, type: 'sine', freq: 90, duration: 0.18, gain: 0.04, attack: 0.02 });
        noise({ at, duration: 0.15, gain: 0.015, type: 'lowpass', freq: 500, attack: 0.015 });
        break;
      case CUE.floor:
        noise({ at, duration: 0.6, gain: 0.04, freq: 300, to: 900, q: 0.6, attack: 0.06 });
        tone({ at, type: 'sine', freq: 70, to: 55, duration: 0.7, gain: 0.08, attack: 0.04 });
        tone({ at: at + 0.5, type: 'sine', freq: 130, duration: 0.2, gain: 0.02 });
        break;
      case CUE.keyFlight:
        noise({ at, duration: 0.28, gain: 0.02, freq: 600, to: 1400, q: 0.8, attack: 0.03 });
        tone({ at: at + 0.28, type: 'sine', freq: 880, duration: 0.025, gain: 0.012 });
        break;
      case CUE.planFlight:
        noise({ at, duration: 0.13, gain: 0.02, freq: 1000, to: 1600, q: 0.9, attack: 0.01 });
        break;
      case CUE.planApply:
        tone({ at, type: 'sine', freq: 100, to: 85, duration: 0.24, gain: 0.07 });
        noise({ at, duration: 0.2, gain: 0.02, freq: 700, q: 0.8, attack: 0.02 });
        break;
      case CUE.invalid:
        noise({ at, duration: 0.06, gain: 0.012, type: 'lowpass', freq: 500 });
        break;
      case CUE.alarm30:
        tone({ at, type: 'sine', freq: 110, duration: 0.2, gain: 0.06, attack: 0.008 });
        tone({ at, type: 'sine', freq: 165, duration: 0.2, gain: 0.04, attack: 0.008 });
        noise({ at, duration: 0.04, gain: 0.015, type: 'lowpass', freq: 500 });
        break;
      case CUE.alarm60:
        tone({ at, type: 'sine', freq: 92, duration: 0.24, gain: 0.07, attack: 0.008 });
        tone({ at, type: 'sine', freq: 138, duration: 0.24, gain: 0.04, attack: 0.008 });
        tone({ at: at + 0.08, type: 'sine', freq: 92, duration: 0.16, gain: 0.03 });
        noise({ at, duration: 0.04, gain: 0.015, type: 'lowpass', freq: 500 });
        break;
      case CUE.alarm90:
        tone({ at, type: 'sine', freq: 70, duration: 0.4, gain: 0.09, attack: 0.012 });
        tone({ at, type: 'sine', freq: 105, duration: 0.4, gain: 0.05, attack: 0.012 });
        tone({ at: at + 0.18, type: 'sine', freq: 70, duration: 0.24, gain: 0.03 });
        noise({ at, duration: 0.2, gain: 0.02, type: 'lowpass', freq: 250 });
        break;
      case CUE.lose:
        tone({ at, type: 'sine', freq: 65, to: 48, duration: 1.2, gain: 0.13, attack: 0.015 });
        tone({ at, type: 'triangle', freq: 98, to: 82, duration: 0.8, gain: 0.04, attack: 0.01 });
        noise({ at, duration: 0.9, gain: 0.035, type: 'lowpass', freq: 400, to: 200, attack: 0.02 });
        break;
      case CUE.win:
        tone({ at, type: 'sine', freq: 73.4, duration: 1.6, gain: 0.06, attack: 0.08 });
        tone({ at, type: 'sine', freq: 110, duration: 1.6, gain: 0.04, attack: 0.08 });
        tone({ at, type: 'sine', freq: 146.8, duration: 1.6, gain: 0.03, attack: 0.08 });
        noise({ at, duration: 1.2, gain: 0.02, freq: 500, to: 350, q: 0.6, attack: 0.06 });
        break;
      default:
        return false;
    }
    cueCount += 1;
    lastCue = name;
    return true;
  }

  function playCues(event) {
    let played = false;
    for (const cue of soundCuesFor(event)) {
      played = playCue(cue.name, cue.delay ?? 0) || played;
    }
    return played;
  }

  function getState() {
    const current = settings();
    return {
      unlocked,
      supported: !failed,
      context: ctx?.state ?? null,
      ambient: Boolean(ambientNodes),
      ambientActive: Boolean(ambientWanted && current.music && current.sound),
      alarm: alarmLevel,
      sound: Boolean(settings().sound),
      music: Boolean(settings().music),
      mix: { ...AUDIO_MIX },
      cues: cueCount,
      lastCue,
    };
  }

  return {
    unlock,
    playCue,
    playCues,
    applySettings,
    setAmbientActive,
    setAlarm,
    getState,
  };
}
