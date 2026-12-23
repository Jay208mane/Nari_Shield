import { useEffect, useRef, useState, useCallback } from 'react';
import type { MotionSensitivity } from '../types';

export type MotionTriggerKind = 'shake' | 'drop';

interface UseMotionTriggerOptions {
  enabled: boolean;
  shakeEnabled: boolean;
  dropEnabled: boolean;
  sensitivity: MotionSensitivity;
  onTrigger: (kind: MotionTriggerKind) => void;
}

interface DeviceMotionConstructorWithPermission {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

const THRESHOLDS: Record<
  MotionSensitivity,
  { shakeDelta: number; shakeSpikes: number; freeFallMax: number; impactMin: number }
> = {
  low: { shakeDelta: 25, shakeSpikes: 3, freeFallMax: 2.1, impactMin: 24 },
  balanced: { shakeDelta: 19, shakeSpikes: 2, freeFallMax: 2.8, impactMin: 19 },
  high: { shakeDelta: 14, shakeSpikes: 2, freeFallMax: 3.6, impactMin: 15 },
};

export function isMotionPermissionRequired(): boolean {
  if (typeof window === 'undefined' || !('DeviceMotionEvent' in window)) return false;
  const ctor = window.DeviceMotionEvent as unknown as DeviceMotionConstructorWithPermission;
  return typeof ctor.requestPermission === 'function';
}

export async function requestMotionPermission(): Promise<'granted' | 'denied' | 'unsupported'> {
  if (typeof window === 'undefined' || !('DeviceMotionEvent' in window)) {
    return 'unsupported';
  }
  const ctor = window.DeviceMotionEvent as unknown as DeviceMotionConstructorWithPermission;
  if (typeof ctor.requestPermission !== 'function') {
    return 'granted';
  }
  try {
    return await ctor.requestPermission();
  } catch {
    return 'denied';
  }
}

/**
 * Listens to the device accelerometer for:
 *  - Shake: repeated sharp acceleration spikes within 900ms
 *  - Drop: brief free-fall dip (< freeFallMax m/s²) followed by an impact spike (> impactMin m/s²) within 700ms
 */
export function useMotionTrigger({
  enabled,
  shakeEnabled,
  dropEnabled,
  sensitivity,
  onTrigger,
}: UseMotionTriggerOptions) {
  const [supported] = useState(() => typeof window !== 'undefined' && 'DeviceMotionEvent' in window);
  const [listening, setListening] = useState(false);

  const onTriggerRef = useRef(onTrigger);
  onTriggerRef.current = onTrigger;

  const cooldownRef = useRef(0);
  const lastMagRef = useRef<number | null>(null);
  const spikeTimesRef = useRef<number[]>([]);
  const freeFallAtRef = useRef<number | null>(null);

  const fire = useCallback((kind: MotionTriggerKind) => {
    const now = Date.now();
    if (now - cooldownRef.current < 8000) return;
    cooldownRef.current = now;
    spikeTimesRef.current = [];
    freeFallAtRef.current = null;
    onTriggerRef.current(kind);
  }, []);

  useEffect(() => {
    if (!supported || !enabled || (!shakeEnabled && !dropEnabled)) {
      setListening(false);
      return;
    }

    const cfg = THRESHOLDS[sensitivity];

    const handleMotion = (event: DeviceMotionEvent) => {
      const acc = event.accelerationIncludingGravity;
      if (!acc || acc.x == null || acc.y == null || acc.z == null) return;

      const mag = Math.sqrt(acc.x * acc.x + acc.y * acc.y + acc.z * acc.z);
      const now = Date.now();

      // 1) Drop / free-fall + impact detection
      if (dropEnabled) {
        if (mag < cfg.freeFallMax) {
          if (freeFallAtRef.current === null) {
            freeFallAtRef.current = now;
          }
        } else if (freeFallAtRef.current !== null) {
          const fallElapsed = now - freeFallAtRef.current;
          if (fallElapsed > 700) {
            freeFallAtRef.current = null;
          } else if (fallElapsed >= 60 && mag > cfg.impactMin) {
            fire('drop');
            return;
          }
        }
      }

      // 2) Shake detection (delta spikes)
      if (shakeEnabled && lastMagRef.current !== null) {
        const delta = Math.abs(mag - lastMagRef.current);
        if (delta > cfg.shakeDelta) {
          const recent = spikeTimesRef.current.filter((t) => now - t < 900);
          recent.push(now);
          spikeTimesRef.current = recent;
          if (recent.length >= cfg.shakeSpikes) {
            fire('shake');
            return;
          }
        }
      }

      lastMagRef.current = mag;
    };

    window.addEventListener('devicemotion', handleMotion, { passive: true });
    setListening(true);

    return () => {
      window.removeEventListener('devicemotion', handleMotion);
      setListening(false);
    };
  }, [supported, enabled, shakeEnabled, dropEnabled, sensitivity, fire]);

  return { supported, listening };
}
