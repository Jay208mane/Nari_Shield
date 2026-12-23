import { useState, useEffect, useRef } from 'react';
import {
  MapPin,
  RefreshCw,
  Copy,
  Check,
  ExternalLink,
  Share2,
  Radio,
  Square,
  MessageSquare,
  Send,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatCoord } from '../lib/geo';
import { buildLocationMessage, buildSmsHref, buildWhatsAppHref } from '../lib/sms';
import type { EmergencyContact, GeoCoords } from '../types';

interface LocationViewProps {
  userName: string;
  contacts: EmergencyContact[];
  coords: GeoCoords | null;
  status: 'idle' | 'loading' | 'granted' | 'error';
  error: string;
  emailConfigured: boolean;
  telegramConfigured: boolean;
  onRefresh: () => void;
  onCoordsUpdate: (coords: GeoCoords) => void;
  onNotify: (tone: 'success' | 'error' | 'info', text: string) => void;
}

export function LocationView({
  userName,
  contacts,
  coords,
  status,
  error,
  emailConfigured,
  telegramConfigured,
  onRefresh,
  onCoordsUpdate,
  onNotify,
}: LocationViewProps) {
  const [copied, setCopied] = useState<'coords' | 'link' | null>(null);
  const [watching, setWatching] = useState(false);
  const [sendingInstant, setSendingInstant] = useState(false);
  const watchIdRef = useRef<number | null>(null);
  const instantContactCount = contacts.filter(
    (c) =>
      Boolean(c.inAppLinked) ||
      (emailConfigured && Boolean(c.email)) ||
      (telegramConfigured && c.telegramStatus === 'connected')
  ).length;

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  const toggleLiveWatch = () => {
    if (watching) {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      setWatching(false);
      onNotify('info', 'Live GPS tracking paused.');
      return;
    }

    if (!navigator.geolocation) {
      onNotify('error', 'Geolocation is not supported in this browser.');
      return;
    }

    const id = navigator.geolocation.watchPosition(
      (pos) => {
        onCoordsUpdate({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null,
          timestamp: pos.timestamp,
        });
      },
      () => {
        setWatching(false);
        onNotify('error', 'Unable to maintain live location stream.');
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }
    );
    watchIdRef.current = id;
    setWatching(true);
    onNotify('success', 'Live GPS updates enabled.');
  };

  const mapsUrl = coords
    ? `https://www.google.com/maps?q=${coords.latitude},${coords.longitude}`
    : '';

  const copyText = async (kind: 'coords' | 'link', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      onNotify('success', kind === 'coords' ? 'Coordinates copied.' : 'Share link copied.');
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      onNotify('error', 'Clipboard access was blocked by the browser.');
    }
  };

  const shareLocation = async () => {
    if (!coords) return;
    const message = `My current location (NariShield):\nLat: ${coords.latitude.toFixed(6)}, Lon: ${coords.longitude.toFixed(6)}\nMap: ${mapsUrl}`;

    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: 'My Location — NariShield', text: message, url: mapsUrl });
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
      }
    }
    await copyText('link', message);
  };

  const sendInstantShare = async () => {
    if (!coords || sendingInstant) return;
    setSendingInstant(true);
    try {
      const res = await apiRequest<{ success: boolean; message: string }>('/api/location/share', {
        method: 'POST',
        body: JSON.stringify({
          latitude: coords.latitude,
          longitude: coords.longitude,
          accuracy: coords.accuracy,
        }),
      });
      onNotify('success', res.message || 'Live location sent to trusted contacts.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not send live location.');
    } finally {
      setSendingInstant(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-medium text-muted">Live Positioning</p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-ink">
            My Location
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={toggleLiveWatch}
            className={`inline-flex min-h-[42px] items-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold transition-colors whitespace-nowrap ${
              watching
                ? 'border-signal bg-signal-soft text-signal'
                : 'border-line bg-surface text-ink hover:bg-subtle'
            }`}
          >
            {watching ? <Square className="h-3.5 w-3.5 fill-current" /> : <Radio className="h-4 w-4 text-plum" />}
            {watching ? 'Stop Live Updates' : 'Live Updates'}
          </button>
          <button
            type="button"
            onClick={onRefresh}
            disabled={status === 'loading'}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-plum px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-plum-hover disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw className={`h-4 w-4 ${status === 'loading' ? 'animate-spin' : ''}`} />
            Refresh GPS
          </button>
        </div>
      </div>

      {status === 'loading' && !coords && (
        <div className="flex min-h-[260px] flex-col items-center justify-center rounded-2xl border border-line bg-surface p-8 text-center">
          <div className="mb-4 h-9 w-9 animate-spin rounded-full border-4 border-line border-t-plum" />
          <p className="text-sm font-semibold text-ink">Locating your device...</p>
          <p className="mt-1 text-xs text-muted">Approve the browser location prompt if shown.</p>
        </div>
      )}

      {(status === 'error' || (status === 'idle' && !coords)) && (
        <div className="rounded-2xl border border-line bg-surface p-8 text-center sm:p-10">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-caution-soft text-caution">
            <MapPin className="h-7 w-7" />
          </div>
          <h2 className="font-display text-lg font-bold text-ink">Location access needed</h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted">
            {error || 'Enable location permissions in your browser to view and share your GPS coordinates.'}
          </p>
          <button
            type="button"
            onClick={onRefresh}
            className="mt-6 min-h-[44px] rounded-xl bg-plum px-6 py-2.5 text-sm font-semibold text-white hover:bg-plum-hover"
          >
            Request Location Access
          </button>
        </div>
      )}

      {coords && (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Coordinates + Actions */}
          <div className="space-y-5 rounded-3xl border border-line bg-surface p-6 sm:p-8 lg:col-span-7">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-base font-bold text-ink">Current coordinates</h2>
              <span className="text-xs font-medium text-safe">
                {watching ? 'Live tracking active' : 'Single fix'}
              </span>
            </div>

            <div className="grid gap-4 rounded-2xl bg-canvas p-5 sm:grid-cols-2">
              <div>
                <p className="text-xs font-medium text-muted">Latitude</p>
                <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-ink">
                  {coords.latitude.toFixed(6)}
                </p>
              </div>
              <div>
                <p className="text-xs font-medium text-muted">Longitude</p>
                <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-ink">
                  {coords.longitude.toFixed(6)}
                </p>
              </div>
            </div>

            <p className="text-xs text-muted">
              Accuracy:{' '}
              <span className="font-mono font-medium tabular-nums text-ink">
                {coords.accuracy != null ? `±${Math.round(coords.accuracy)} m` : 'Unknown'}
              </span>
              {' · '}
              Updated {new Date(coords.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </p>

            <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-2">
              {instantContactCount > 0 && (
                <button
                  type="button"
                  disabled={sendingInstant}
                  onClick={() => void sendInstantShare()}
                  className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-safe px-4 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-60 whitespace-nowrap sm:col-span-2"
                >
                  <Send className={`h-4 w-4 shrink-0 ${sendingInstant ? 'animate-pulse' : ''}`} />
                  {sendingInstant
                    ? 'Sending live location...'
                    : `Send Live Location (${instantContactCount})`}
                </button>
              )}
              <a
                href={buildSmsHref(
                  contacts.map((c) => c.phone),
                  buildLocationMessage(userName, coords)
                )}
                className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-plum px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-plum-hover whitespace-nowrap"
              >
                <MessageSquare className="h-4 w-4 shrink-0" />
                Send via SMS
              </a>
              <a
                href={buildWhatsAppHref(contacts[0]?.phone, buildLocationMessage(userName, coords))}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-safe/35 bg-safe-soft px-4 py-2.5 text-sm font-semibold text-safe transition-colors hover:bg-safe hover:text-white whitespace-nowrap"
              >
                <Send className="h-4 w-4 shrink-0" />
                Send on WhatsApp
              </a>
              <button
                type="button"
                onClick={shareLocation}
                className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-line bg-canvas px-4 py-2.5 text-sm font-semibold text-ink transition-colors hover:bg-subtle whitespace-nowrap"
              >
                <Share2 className="h-4 w-4 shrink-0" />
                Share Link
              </button>
              <button
                type="button"
                onClick={() => copyText('coords', `${formatCoord(coords.latitude)}, ${formatCoord(coords.longitude)}`)}
                className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-line px-4 py-2.5 text-sm font-semibold text-ink transition-colors hover:bg-subtle whitespace-nowrap"
              >
                {copied === 'coords' ? <Check className="h-4 w-4 text-safe shrink-0" /> : <Copy className="h-4 w-4 shrink-0" />}
                Copy GPS
              </button>
              <a
                href={mapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-line px-4 py-2.5 text-sm font-semibold text-ink transition-colors hover:bg-subtle whitespace-nowrap sm:col-span-2"
              >
                <ExternalLink className="h-4 w-4 shrink-0" />
                Open Map
              </a>
            </div>
            <p className="text-[11px] leading-snug text-muted">
              {contacts.length > 0
                ? `Send via SMS opens your phone's Messages app addressed to ${contacts.length} trusted contact${contacts.length === 1 ? '' : 's'} with your live map link.`
                : 'Send via SMS opens your phone’s Messages app with your live map link ready to send.'}
            </p>
          </div>

          {/* Crisp SVG Coordinate Grid Visual */}
          <div className="flex flex-col items-center justify-center rounded-3xl border border-line bg-[#261A22] p-8 text-center text-white lg:col-span-5">
            <svg viewBox="0 0 220 220" className="h-48 w-48" aria-hidden="true">
              <circle cx="110" cy="110" r="96" stroke="#FAF8F6" strokeOpacity="0.12" strokeWidth="1" fill="none" />
              <circle cx="110" cy="110" r="68" stroke="#FAF8F6" strokeOpacity="0.18" strokeWidth="1" fill="none" />
              <circle cx="110" cy="110" r="40" stroke="#8B1A4A" strokeOpacity="0.8" strokeWidth="1.5" fill="#8B1A4A" fillOpacity="0.2" />
              <line x1="14" y1="110" x2="206" y2="110" stroke="#FAF8F6" strokeOpacity="0.1" strokeWidth="1" />
              <line x1="110" y1="14" x2="110" y2="206" stroke="#FAF8F6" strokeOpacity="0.1" strokeWidth="1" />
              <circle cx="110" cy="110" r="10" fill="#FAF8F6" fillOpacity="0.25" />
              <circle cx="110" cy="110" r="5" fill="#FAF8F6" />
            </svg>
            <p className="mt-4 font-mono text-xs tabular-nums text-white/80">
              {formatCoord(coords.latitude)}° N · {formatCoord(coords.longitude)}° E
            </p>
            <p className="mt-1.5 text-xs text-white/60">
              {coords.accuracy != null && coords.accuracy > 150
                ? 'Coarse accuracy — Wi-Fi or outdoor GPS improves precision'
                : 'Ready to attach to SOS alerts and shared links'}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
