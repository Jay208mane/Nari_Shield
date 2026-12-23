import type { EmergencyContact, GeoCoords, SosEvent } from '../types';

function sanitizePhone(phone: string): string {
  const cleaned = phone.trim().replace(/[^\d+]/g, '');
  return /^\+?[0-9]{7,15}$/.test(cleaned) ? cleaned : '';
}

function isAppleMobile(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iPhone|iPad|iPod/i.test(navigator.userAgent);
}

/**
 * Builds a cross-platform `sms:` URI that opens the device's default Messages app
 * with recipient number(s) and message text pre-filled in the compose box.
 */
export function buildSmsHref(phones: string | string[], body: string): string {
  const list = (Array.isArray(phones) ? phones : [phones])
    .map(sanitizePhone)
    .filter(Boolean);

  const unique = Array.from(new Set(list));
  const encodedBody = encodeURIComponent(body);
  const sep = isAppleMobile() ? '&' : '?';

  if (unique.length === 0) {
    return `sms:${sep}body=${encodedBody}`;
  }
  return `sms:${unique.join(',')}${sep}body=${encodedBody}`;
}

/**
 * Builds a free WhatsApp deep link (`https://wa.me/...`) with a pre-filled emergency message.
 */
export function buildWhatsAppHref(phone: string | undefined, body: string): string {
  const encodedBody = encodeURIComponent(body);
  const digits = (phone || '').replace(/\D/g, '');
  if (digits.length >= 10 && digits.length <= 15) {
    return `https://wa.me/${digits}?text=${encodedBody}`;
  }
  return `https://wa.me/?text=${encodedBody}`;
}

export function buildSosMessage(params: {
  userName: string;
  note?: string;
  location?: {
    available: boolean;
    latitude: number | null;
    longitude: number | null;
    accuracy?: number | null;
  };
}): string {
  const lines = [`SOS ALERT from ${params.userName.trim() || 'NariShield User'}! I need immediate help.`];

  if (params.note?.trim()) {
    lines.push(`Note: ${params.note.trim()}`);
  }

  if (params.location?.available && params.location.latitude != null && params.location.longitude != null) {
    const lat = params.location.latitude.toFixed(6);
    const lng = params.location.longitude.toFixed(6);
    lines.push(`Location: https://www.google.com/maps?q=${lat},${lng}`);
    lines.push(`Coordinates: ${lat}, ${lng}`);
  } else {
    lines.push('Location: Unavailable right now — please call me immediately.');
  }

  lines.push('Sent via NariShield.');
  return lines.join('\n');
}

export function buildLocationMessage(userName: string, coords: GeoCoords): string {
  const lat = coords.latitude.toFixed(6);
  const lng = coords.longitude.toFixed(6);
  const acc = coords.accuracy != null ? ` (±${Math.round(coords.accuracy)}m)` : '';
  return [
    `My live location from ${userName.trim() || 'NariShield User'}:`,
    `https://www.google.com/maps?q=${lat},${lng}`,
    `Coordinates: ${lat}, ${lng}${acc}`,
  ].join('\n');
}

export function getEventContactPhones(event: SosEvent, fallbackContacts: EmergencyContact[]): string[] {
  const fromEvent = event.notificationAttempts
    .map((a) => a.contactPhone)
    .filter((p): p is string => Boolean(p));
  if (fromEvent.length > 0) return fromEvent;
  return fallbackContacts.map((c) => c.phone);
}
