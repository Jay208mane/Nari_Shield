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
        timeout: 10000,
        maximumAge: highAccuracy ? 0 : 15000,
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
 * Acquires the most accurate location available quickly for SOS alerts:
 * tries high-accuracy GPS first, and falls back to cached / network-assisted
 * location if high-accuracy times out or is unavailable indoors.
 */
export async function getBestAvailableCoords(): Promise<GeoCoords> {
  try {
    return await requestCoords({
      enableHighAccuracy: true,
      timeout: 4500,
      maximumAge: 30000,
    });
  } catch (err) {
    const code = (err as { code?: number })?.code;
    // If user explicitly denied permission, don't waste time retrying.
    if (code === 1) {
      throw new Error('Location permission was denied. Allow location access in your browser site settings.');
    }
    try {
      return await requestCoords({
        enableHighAccuracy: false,
        timeout: 4000,
        maximumAge: 180000,
      });
    } catch {
      throw new Error('Location signal is currently unavailable. Check device GPS settings.');
    }
  }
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
