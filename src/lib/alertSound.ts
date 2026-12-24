import type { PushTone } from '../types';

// Distinct audio alerts for trusted contacts receiving SOS vs live location shares.
// Intentionally distinct from the sender's soft 660Hz countdown beep in SOSView.

let sharedCtx: AudioContext | null = null;
let alarmIntervalId: number | null = null;
let alarmTimeoutId: number | null = null;
let alarmRinging = false;
const listeners = new Set<(ringing: boolean) => void>();

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCtx || sharedCtx.state === 'closed') {
    sharedCtx = new Ctor();
  }
  if (sharedCtx.state === 'suspended') {
    void sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

function notifyAlarmListeners() {
  for (const cb of listeners) {
    cb(alarmRinging);
  }
}

export function subscribeAlarmState(cb: (ringing: boolean) => void): () => void {
  listeners.add(cb);
  cb(alarmRinging);
  return () => {
    listeners.delete(cb);
  };
}

export function isSosAlarmRinging(): boolean {
  return alarmRinging;
}

export function unlockAlertAudio(): () => void {
  if (typeof window === 'undefined') return () => {};
  const unlock = () => {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  };
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('touchstart', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
  return () => {
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('touchstart', unlock);
    window.removeEventListener('keydown', unlock);
  };
}

// Plays one distinct emergency alert burst customized by user preference
export function playIncomingSosBurst(tone: PushTone = 'siren', vibrate = true) {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const base = ctx.currentTime + 0.02;
    const steps: Array<{ start: number; dur: number; freq: number; wave: OscillatorType; peak: number }> =
      tone === 'gentle'
        ? [
            { start: 0.0, dur: 0.24, freq: 587.33, wave: 'sine', peak: 0.12 },
            { start: 0.28, dur: 0.28, freq: 783.99, wave: 'sine', peak: 0.12 },
          ]
        : tone === 'urgent_chime'
          ? [
              { start: 0.0, dur: 0.18, freq: 880, wave: 'triangle', peak: 0.16 },
              { start: 0.2, dur: 0.18, freq: 1046.5, wave: 'triangle', peak: 0.16 },
              { start: 0.4, dur: 0.24, freq: 880, wave: 'triangle', peak: 0.16 },
            ]
          : [
              { start: 0.0, dur: 0.22, freq: 980, wave: 'sawtooth', peak: 0.18 },
              { start: 0.24, dur: 0.22, freq: 720, wave: 'sawtooth', peak: 0.18 },
              { start: 0.48, dur: 0.22, freq: 980, wave: 'sawtooth', peak: 0.18 },
              { start: 0.72, dur: 0.28, freq: 720, wave: 'sawtooth', peak: 0.18 },
            ];

    for (const step of steps) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = step.wave;
      osc.frequency.setValueAtTime(step.freq, base + step.start);
      gain.gain.setValueAtTime(0.001, base + step.start);
      gain.gain.exponentialRampToValueAtTime(step.peak, base + step.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, base + step.start + step.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(base + step.start);
      osc.stop(base + step.start + step.dur + 0.01);
    }
  } catch {
    // Ignore audio restriction errors
  }

  if (vibrate) {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(tone === 'gentle' ? [220, 100, 220] : [450, 120, 450, 120, 600]);
      }
    } catch {
      // Ignore vibration errors
    }
  }
}

export function startIncomingSosAlarm(tone: PushTone = 'siren', vibrate = true) {
  stopIncomingSosAlarm();
  alarmRinging = true;
  notifyAlarmListeners();

  playIncomingSosBurst(tone, vibrate);

  if (typeof window !== 'undefined') {
    alarmIntervalId = window.setInterval(() => {
      playIncomingSosBurst(tone, vibrate);
    }, 2400);

    // Auto-silence after 45 seconds so the phone does not ring indefinitely
    alarmTimeoutId = window.setTimeout(() => {
      stopIncomingSosAlarm();
    }, 45000);
  }
}

export function stopIncomingSosAlarm() {
  if (alarmIntervalId !== null && typeof window !== 'undefined') {
    window.clearInterval(alarmIntervalId);
    alarmIntervalId = null;
  }
  if (alarmTimeoutId !== null && typeof window !== 'undefined') {
    window.clearTimeout(alarmTimeoutId);
    alarmTimeoutId = null;
  }
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(0);
    }
  } catch {
    // Ignore
  }
  if (alarmRinging) {
    alarmRinging = false;
    notifyAlarmListeners();
  }
}

// Gentle two-note chime for non-emergency live location shares
export function playLocationShareTone() {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const base = ctx.currentTime + 0.02;
    const notes = [
      { start: 0.0, dur: 0.14, freq: 523.25 },
      { start: 0.16, dur: 0.2, freq: 659.25 },
    ];
    for (const n of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(n.freq, base + n.start);
      gain.gain.setValueAtTime(0.001, base + n.start);
      gain.gain.exponentialRampToValueAtTime(0.1, base + n.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, base + n.start + n.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(base + n.start);
      osc.stop(base + n.start + n.dur + 0.01);
    }
  } catch {
    // Ignore audio restriction errors
  }

  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([150, 80, 150]);
    }
  } catch {
    // Ignore
  }
}
