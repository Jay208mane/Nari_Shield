import type { GeoCoords } from '../types';

export function getCurrentCoords(highAccuracy = false): Promise<GeoCoords> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Geolocation is not supported by this browser.'));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null,
          timestamp: pos.timestamp,
        });
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          reject(new Error('Location permission was denied. Allow location access in your browser site settings.'));
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          reject(new Error('Location signal is currently unavailable. Check device GPS settings.'));
        } else if (err.code === err.TIMEOUT) {
          reject(new Error('Location request timed out. Try again outdoors or with a stronger signal.'));
        } else {
          reject(new Error('Could not determine your current location.'));
        }
      },
      {
        enableHighAccuracy: highAccuracy,
        timeout: highAccuracy ? 8000 : 6000,
        maximumAge: highAccuracy ? 5000 : 30000,
      }
    );
  });
}

function requestCoords(options: PositionOptions): Promise<GeoCoords> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Geolocation is not supported by this browser.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null,
          timestamp: pos.timestamp,
        });
      },
      (err) => reject(err),
      options
    );
  });
}

/**
 * Acquires location as fast as possible for SOS alerts and Telegram sharing:
 * races a fast network/cached fix and a high-accuracy GPS fix in parallel,
 * resolving immediately with whichever arrives first. If the network fix wins
 * first and high-accuracy GPS later produces a sharper fix, `onRefined` fires.
 */
export function getBestAvailableCoords(
  onRefined?: (coords: GeoCoords) => void
): Promise<GeoCoords> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Geolocation is not supported by this browser.'));
      return;
    }

    let settled = false;
    let failures = 0;
    let firstCoords: GeoCoords | null = null;

    const handleFailure = (err: unknown) => {
      const code = (err as { code?: number })?.code;
      if (code === 1) {
        if (!settled) {
          settled = true;
          reject(new Error('Location permission was denied. Allow location access in your browser site settings.'));
        }
        return;
      }
      failures += 1;
      if (failures >= 2 && !settled) {
        settled = true;
        reject(new Error('Location signal is currently unavailable. Check device GPS settings.'));
      }
    };

    const fastFix = requestCoords({
      enableHighAccuracy: false,
      timeout: 2500,
      maximumAge: 120000,
    });

    const preciseFix = requestCoords({
      enableHighAccuracy: true,
      timeout: 5000,
      maximumAge: 30000,
    });

    fastFix
      .then((c) => {
        if (!settled) {
          settled = true;
          firstCoords = c;
          resolve(c);
        }
      })
      .catch(handleFailure);

    preciseFix
      .then((c) => {
        if (!settled) {
          settled = true;
          firstCoords = c;
          resolve(c);
        } else if (
          onRefined &&
          firstCoords &&
          (c.accuracy == null || firstCoords.accuracy == null || c.accuracy < firstCoords.accuracy * 0.85)
        ) {
          onRefined(c);
        }
      })
      .catch(handleFailure);
  });
}

export function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): string {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return (R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))).toFixed(1);
}

export function formatCoord(val: number): string {
  return val.toFixed(5);
}

export function getInitials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '?';
  const parts = trimmed.split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}
