/**
 * Procedural WebAudio sound for the approved 41-cue sound map.
 * No samples, no network, no autoplay: the context starts from a gesture.
 */

import { CUE, soundCuesFor } from './sound-cues.js';

export const AUDIO_MIX = Object.freeze({
  sfx: 0.8,
  ambient: 0.2,
});

/** Fixed output trim calibrated so the loudest SFX land near -6 dBFS. */
export const OUTPUT_TRIM = 3;

export const TRACK_CACHE = 'casing-audio-v1';
const TRACK_FADE_IN = 1.8;
const TRACK_FADE_OUT = 1.5;
const TRACK_TARGET_RMS_DB = -19.5;
const TRACK_RETRY_MS = 10000;
const TRACK_FALLBACK_MS = 4000;
const SFX_LOUDNESS = 1.8;
const SFX_BODY_GAIN_DB = 4;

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

// Per-cue calibration for the synth recipes. Peak targets are roughly:
// P1 guard/camera/exit/floor -6..-9, P2 items -12..-17, UI -19..-22.
const CUE_LEVEL = Object.freeze({
  [CUE.ui]: 30,
  [CUE.start]: 10,
  [CUE.settingsOpen]: 25,
  [CUE.settingsClose]: 25,
  [CUE.toggleOn]: 22,
  [CUE.toggleOff]: 24,
  [CUE.restartOpen]: 10,
  [CUE.restartConfirm]: 6.5,
  [CUE.exitHome]: 3,
  [CUE.resultOpen]: 12,
  [CUE.backToResult]: 33,
  [CUE.mark]: 30,
  [CUE.unmark]: 24,
  [CUE.openZero]: 40,
  [CUE.openLow]: 17,
  [CUE.openHigh]: 17,
  [CUE.guard]: 4.5,
  [CUE.camera]: 36,
  [CUE.key]: 28,
  [CUE.objectPlan]: 16,
  [CUE.enemyPlan]: 12,
  [CUE.artifact]: 7.5,
  [CUE.lockedSafe]: 7.7,
  [CUE.safeUnlock]: 2.8,
  [CUE.exitLockedFound]: 2.1,
  [CUE.exitLockedTap]: 32,
  [CUE.exitActive]: 2.5,
  [CUE.entry]: 3.5,
  [CUE.floor]: 3,
  [CUE.keyFlight]: 5,
  [CUE.planFlight]: 58,
  [CUE.planApply]: 4.2,
  [CUE.invalid]: 25,
  [CUE.alarm30]: 3.1,
  [CUE.alarm60]: 3.2,
  [CUE.alarm90]: 2.3,
  [CUE.lose]: 1.9,
  [CUE.win]: 1.65,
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
  trackUrl = null,
  onStatus = null,
} = {}) {
  let ctx = null;
  let sfxBus = null;
  let sfxBody = null;
  let ambientBus = null;
  let masterGain = null;
  let compressor = null;
  let limiter = null;
  let noiseBuffer = null;
  let airBuffer = null;
  let ambientNodes = null;
  let tensionGain = null;
  let pulseGate = null;
  let trackGain = null;
  let trackAudio = null;
  let trackSource = null;
  let trackStatus = trackUrl ? 'idle' : 'unavailable';
  let trackPromise = null;
  let trackBlobUrl = null;
  let trackGainTarget = 0;
  let trackRms = 0;
  let trackPeak = 0;
  let trackCached = false;
  let trackRetryAt = 0;
  let trackPauseTimer = null;
  let fallbackTimer = null;
  let fallbackSilent = false;
  let unlocked = false;
  let failed = false;
  let ambientWanted = false;
  let alarmLevel = 0;
  let cueCount = 0;
  let lastCue = null;
  let activeCueLevel = 1;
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

  function getAirBuffer() {
    if (airBuffer || !ctx) return airBuffer;
    const seconds = 2;
    const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let smooth = 0;
    for (let index = 0; index < length; index += 1) {
      const white = Math.random() * 2 - 1;
      smooth = smooth * 0.35 + white * 0.65;
      data[index] = Math.max(-1, Math.min(1, smooth * 0.62));
    }
    airBuffer = buffer;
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
    droneFilter.frequency.value = 320;
    droneFilter.Q.value = 0.7;
    drone.gain.value = 0.046;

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
    lfoDepth.gain.value = 0.012;
    lfo.connect(lfoDepth);
    lfoDepth.connect(drone.gain);

    const room = ctx.createBufferSource();
    room.buffer = getNoiseBuffer();
    room.loop = true;
    const roomFilter = ctx.createBiquadFilter();
    roomFilter.type = 'lowpass';
    roomFilter.frequency.value = 420;
    roomFilter.Q.value = 0.5;
    const roomGain = ctx.createGain();
    roomGain.gain.value = 0.033;
    room.connect(roomFilter);
    roomFilter.connect(roomGain);
    roomGain.connect(ambientBus);

    // Mid air is the layer that survives a phone speaker: band-limited noise
    // around 300-1500 Hz plus two quiet, slowly breathing tones.
    const air = ctx.createBufferSource();
    air.buffer = getAirBuffer();
    air.loop = true;
    const airFilter = ctx.createBiquadFilter();
    airFilter.type = 'bandpass';
    airFilter.frequency.value = 720;
    airFilter.Q.value = 0.55;
    const airGain = ctx.createGain();
    airGain.gain.value = 0.95;
    air.connect(airFilter);
    airFilter.connect(airGain);
    airGain.connect(ambientBus);

    const airLfo = ctx.createOscillator();
    const airDepth = ctx.createGain();
    airLfo.type = 'sine';
    airLfo.frequency.value = 0.05;
    airDepth.gain.value = 0.12;
    airLfo.connect(airDepth);
    airDepth.connect(airGain.gain);

    const midFilter = ctx.createBiquadFilter();
    midFilter.type = 'lowpass';
    midFilter.frequency.value = 1500;
    midFilter.Q.value = 0.5;
    const midToneGain = ctx.createGain();
    midToneGain.gain.value = 0.04;
    midFilter.connect(midToneGain);
    midToneGain.connect(ambientBus);
    const midOscillators = [330, 495].map((frequency, index) => {
      const oscillator = ctx.createOscillator();
      oscillator.type = index === 0 ? 'triangle' : 'sine';
      oscillator.frequency.value = frequency;
      oscillator.detune.value = index === 0 ? -3 : 4;
      oscillator.connect(midFilter);
      return oscillator;
    });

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
      ...midOscillators,
      ...tensionOscillators,
      ...pulseOscillators,
      lfo,
      airLfo,
      pulseLfo,
      room,
      air,
      tensionNoise,
    ];
    for (const node of all) node.start();
    ambientNodes = all;
    tensionGain = tension;
    pulseGate = pulseGateNode;
    updateTension();
  }

  function measureBuffer(buffer) {
    let sum = 0;
    let count = 0;
    let peak = 0;
    for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
      const data = buffer.getChannelData(channel);
      for (let index = 0; index < data.length; index += 1) {
        const value = data[index];
        sum += value * value;
        count += 1;
        if (Math.abs(value) > peak) peak = Math.abs(value);
      }
    }
    return {
      rms: count > 0 ? Math.sqrt(sum / count) : 0,
      peak,
    };
  }

  function setTrackGain(value, duration) {
    if (!ctx || !trackGain) return;
    const now = ctx.currentTime;
    const gain = trackGain.gain;
    if (typeof gain.cancelScheduledValues === 'function') {
      gain.cancelScheduledValues(now);
    }
    if (typeof gain.setValueAtTime === 'function') {
      gain.setValueAtTime(gain.value, now);
      gain.linearRampToValueAtTime(value, now + duration);
    } else {
      gain.value = value;
    }
  }

  function cancelTrackPause() {
    if (trackPauseTimer !== null) {
      clearTimeout(trackPauseTimer);
      trackPauseTimer = null;
    }
  }

  function pauseTrackAfter(seconds) {
    if (!trackAudio) return;
    cancelTrackPause();
    trackPauseTimer = window.setTimeout(() => {
      trackPauseTimer = null;
      if (trackAudio) trackAudio.pause();
      notifyStatus();
    }, seconds * 1000);
  }

  function notifyStatus() {
    if (onStatus) onStatus();
  }

  function clearFallbackTimer() {
    if (fallbackTimer !== null) {
      clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
  }

  function playTrack() {
    if (
      !trackAudio ||
      trackStatus !== 'ready' ||
      !settings().music ||
      !settings().sound ||
      !ambientWanted
    ) {
      return;
    }
    cancelTrackPause();
    resumeContext();
    if (trackAudio.paused) {
      const result = trackAudio.play();
      if (result && typeof result.catch === 'function') {
        result.catch(() => {
          // Autoplay can still be blocked after an async load; the next
          // gesture calls updateAmbient() and retries.
        });
      }
      notifyStatus();
    }
  }

  function ensureTrackGraph() {
    if (!ctx || !trackGain || typeof document === 'undefined') return false;
    if (!trackAudio) {
      trackAudio = document.createElement('audio');
      trackAudio.loop = true;
      trackAudio.preload = 'auto';
      trackAudio.playsInline = true;
      trackAudio.setAttribute('aria-hidden', 'true');
      trackAudio.style.display = 'none';
      document.body.appendChild(trackAudio);
      trackAudio.addEventListener('error', () => {
        if (trackStatus === 'ready') {
          trackStatus = 'error';
          trackRetryAt = Date.now() + TRACK_RETRY_MS;
          syncMusic();
        }
      });
    }
    if (!trackSource) {
      if (typeof ctx.createMediaElementSource !== 'function') {
        throw new Error('MediaElementAudioSourceNode is unavailable.');
      }
      trackSource = ctx.createMediaElementSource(trackAudio);
      trackSource.connect(trackGain);
    }
    return true;
  }

  function loadTrack() {
    if (!trackUrl || !ctx || typeof fetch !== 'function') {
      clearFallbackTimer();
      fallbackSilent = true;
      trackStatus = 'unavailable';
      notifyStatus();
      syncMusic();
      return false;
    }
    if (trackStatus === 'ready') {
      syncMusic();
      return true;
    }
    if (trackStatus === 'loading') return trackPromise;
    if (Date.now() < trackRetryAt) {
      syncMusic();
      return false;
    }

    clearFallbackTimer();
    fallbackSilent = false;
    trackStatus = 'loading';
    notifyStatus();
    trackPromise = (async () => {
      try {
        if (!ensureTrackGraph()) throw new Error('Track graph is unavailable.');
        let cache = null;
        let blob = null;
        let cached = false;
        try {
          if (typeof caches !== 'undefined') {
            cache = await caches.open(TRACK_CACHE);
            const hit = await cache.match(trackUrl);
            if (hit) {
              blob = await hit.blob();
              cached = true;
            }
          }
        } catch {
          // Runtime cache is optional; network fallback still works.
        }

        if (!blob) {
          const response = await fetch(trackUrl, { cache: 'no-store' });
          if (!response.ok) throw new Error(`Track HTTP ${response.status}.`);
          if (cache) {
            try {
              await cache.put(trackUrl, response.clone());
              cached = true;
            } catch {
              // Quota/private mode must not block playback.
            }
          }
          blob = await response.blob();
        }

        const arrayBuffer = await blob.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
        const stats = measureBuffer(decoded);
        if (!stats.rms) throw new Error('Track is silent.');
        const target = 10 ** (TRACK_TARGET_RMS_DB / 20);
        trackRms = stats.rms;
        trackPeak = stats.peak;
        trackGainTarget = Math.min(
          2,
          Math.max(0.005, target / (stats.rms * OUTPUT_TRIM)),
        );
        trackCached = cached;
        if (trackBlobUrl) URL.revokeObjectURL(trackBlobUrl);
        // GitHub Pages serves .mp3 as audio/mp3; normalize for the media element.
        trackBlobUrl = URL.createObjectURL(
          new Blob([arrayBuffer], { type: 'audio/mpeg' }),
        );
        trackAudio.src = trackBlobUrl;
        trackAudio.load();
        clearFallbackTimer();
        fallbackSilent = false;
        trackStatus = 'ready';
        trackRetryAt = 0;
        trackPromise = null;
        notifyStatus();
        syncMusic();
        return true;
      } catch {
        clearFallbackTimer();
        fallbackSilent = true;
        trackStatus = 'error';
        trackRetryAt = Date.now() + TRACK_RETRY_MS;
        trackPromise = null;
        notifyStatus();
        syncMusic();
        return false;
      }
    })();
    return trackPromise;
  }

  function syncMusic() {
    if (!ctx || !ambientBus) return;
    const audible = Boolean(
      settings().music && settings().sound && ambientWanted,
    );
    if (!audible) {
      clearFallbackTimer();
      fallbackSilent = false;
      fadeAmbient(0, 0.6);
      setTrackGain(0, TRACK_FADE_OUT);
      pauseTrackAfter(TRACK_FADE_OUT);
      return;
    }

    if (trackStatus === 'ready') {
      clearFallbackTimer();
      fallbackSilent = false;
      cancelTrackPause();
      fadeAmbient(0, 0.8);
      setTrackGain(trackGainTarget, TRACK_FADE_IN);
      playTrack();
      return;
    }

    if (
      (trackStatus === 'idle' || trackStatus === 'error') &&
      Date.now() >= trackRetryAt
    ) {
      loadTrack();
    }

    // Ana has not arrived: stay silent. Only show fallback after a timeout or
    // a hard missing/error state; no procedural noise at Start.
    if (trackStatus === 'error' || trackStatus === 'unavailable') {
      clearFallbackTimer();
      fallbackSilent = true;
    } else if (!fallbackSilent && fallbackTimer === null) {
      fallbackTimer = window.setTimeout(() => {
        fallbackTimer = null;
        if (
          trackStatus !== 'ready' &&
          ambientWanted &&
          settings().music &&
          settings().sound
        ) {
          fallbackSilent = true;
          notifyStatus();
          syncMusic();
        }
      }, TRACK_FALLBACK_MS);
    }
    fadeAmbient(0, 0.6);
    setTrackGain(0, 0.6);
  }

  function updateAmbient() {
    if (!ctx || !ambientBus) return;
    const audible = Boolean(
      settings().music && settings().sound && ambientWanted,
    );
    if (!audible) {
      clearFallbackTimer();
      fallbackSilent = false;
      fadeAmbient(0, 0.6);
      setTrackGain(0, TRACK_FADE_OUT);
      pauseTrackAfter(TRACK_FADE_OUT);
      updateTension();
      return;
    }
    resumeContext();
    syncMusic();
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
    trackGain = ctx.createGain();
    masterGain = ctx.createGain();
    sfxBus.gain.value = AUDIO_MIX.sfx;
    ambientBus.gain.value = 0;
    trackGain.gain.value = 0;
    masterGain.gain.value = masterLevel(settings());

    if (typeof ctx.createBiquadFilter === 'function') {
      sfxBody = ctx.createBiquadFilter();
      sfxBody.type = 'peaking';
      sfxBody.frequency.value = 450;
      sfxBody.Q.value = 0.8;
      sfxBody.gain.value = SFX_BODY_GAIN_DB;
      sfxBus.connect(sfxBody);
      sfxBody.connect(masterGain);
    } else {
      sfxBus.connect(masterGain);
    }
    ambientBus.connect(masterGain);
    trackGain.connect(masterGain);

    let tail = masterGain;
    if (typeof ctx.createDynamicsCompressor === 'function') {
      compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -8;
      compressor.knee.value = 8;
      compressor.ratio.value = 2.5;
      compressor.attack.value = 0.005;
      compressor.release.value = 0.18;
      tail.connect(compressor);
      tail = compressor;

      limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -1;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.001;
      limiter.release.value = 0.05;
      tail.connect(limiter);
      tail = limiter;
    }
    tail.connect(ctx.destination);
    return ctx;
  }

  function masterLevel(current) {
    const volume = Math.max(0, Math.min(100, Number(current.volume ?? 100)));
    return current.sound === false ? 0 : (volume / 100) * OUTPUT_TRIM;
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
    const now = ctx.currentTime;
    setParam(sfxBus.gain, AUDIO_MIX.sfx, now, 0.01);
    notifyStatus();
    const master = masterGain.gain;
    if (typeof master.cancelScheduledValues === 'function') {
      master.cancelScheduledValues(now);
    }
    if (typeof master.linearRampToValueAtTime === 'function') {
      master.setValueAtTime(master.value, now);
      master.linearRampToValueAtTime(masterLevel(nextSettings), now + 0.03);
    } else {
      master.value = masterLevel(nextSettings);
    }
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
    if (ambientWanted) updateAmbient();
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
    envelope(level.gain, start, gain * activeCueLevel, attack, duration);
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
    source.buffer = getAirBuffer();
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
    envelope(level.gain, start, gain * activeCueLevel, attack, duration);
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
    const previousCueLevel = activeCueLevel;
    activeCueLevel = (CUE_LEVEL[name] ?? 1) * SFX_LOUDNESS;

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
        activeCueLevel = previousCueLevel;
        return false;
    }
    activeCueLevel = previousCueLevel;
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

  function testSound() {
    if (!ctx || !sfxBus || !settings().sound) return false;
    const previousCueLevel = activeCueLevel;
    activeCueLevel = SFX_LOUDNESS * 0.65;
    // Short paper tick, felt thud and warm chime; 60-120 ms bodies.
    noise({ at: 0, duration: 0.05, gain: 0.03, freq: 1800, q: 1 });
    tone({
      at: 0,
      type: 'triangle',
      freq: 420,
      to: 380,
      duration: 0.08,
      gain: 0.16,
      attack: 0.003,
    });
    noise({ at: 0.14, duration: 0.06, gain: 0.02, type: 'lowpass', freq: 600 });
    tone({
      at: 0.14,
      type: 'sine',
      freq: 240,
      to: 180,
      duration: 0.11,
      gain: 0.2,
      attack: 0.004,
    });
    tone({
      at: 0.32,
      type: 'sine',
      freq: 660,
      duration: 0.1,
      gain: 0.08,
      attack: 0.006,
    });
    tone({
      at: 0.33,
      type: 'sine',
      freq: 990,
      duration: 0.1,
      gain: 0.05,
      attack: 0.006,
    });
    activeCueLevel = previousCueLevel;
    cueCount += 1;
    lastCue = 'test';
    return true;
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
      sound: Boolean(current.sound),
      music: Boolean(current.music),
      volume: Number(current.volume ?? 100),
      masterGain: masterGain?.gain.value ?? null,
      mix: { ...AUDIO_MIX },
      track: {
        status:
          fallbackSilent && trackStatus !== 'ready' ? 'fallback' : trackStatus,
        cached: trackCached,
        playing: Boolean(trackAudio && !trackAudio.paused),
        gain: trackGainTarget,
        rms: trackRms,
        peak: trackPeak,
      },
      cues: cueCount,
      lastCue,
    };
  }

  return {
    unlock,
    playCue,
    playCues,
    testSound,
    applySettings,
    setAmbientActive,
    setAlarm,
    getState,
  };
}
