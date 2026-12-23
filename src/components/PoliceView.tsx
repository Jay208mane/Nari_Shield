import { useState, useEffect, useCallback } from 'react';
import { PhoneCall, RefreshCw, MapPin, Navigation, ExternalLink, Shield } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { distanceKm, getCurrentCoords } from '../lib/geo';
import type { GeoCoords, PoliceStation } from '../types';

interface PoliceViewProps {
  initialCoords: GeoCoords | null;
}

type PolicePhase = 'idle' | 'locating' | 'loading' | 'results' | 'unconfigured' | 'error';

export function PoliceView({ initialCoords }: PoliceViewProps) {
  const [phase, setPhase] = useState<PolicePhase>('idle');
  const [coords, setCoords] = useState<GeoCoords | null>(initialCoords);
  const [stations, setStations] = useState<PoliceStation[]>([]);
  const [message, setMessage] = useState('');

  const search = useCallback(async (forceLocate = false) => {
    setMessage('');
    let activeCoords = forceLocate ? null : coords;

    if (!activeCoords) {
      setPhase('locating');
      try {
        activeCoords = await getCurrentCoords(false);
        setCoords(activeCoords);
      } catch (err) {
        setPhase('error');
        setMessage(err instanceof Error ? err.message : 'Unable to determine your location.');
        return;
      }
    }

    setPhase('loading');
    try {
      const res = await apiRequest<{
        success: boolean;
        configured: boolean;
        stations: PoliceStation[];
        message?: string;
      }>(`/api/police/nearby?lat=${activeCoords.latitude}&lng=${activeCoords.longitude}&radius=5000`);

      if (!res.configured) {
        setPhase('unconfigured');
        setMessage(res.message || 'Automatic station lookup requires a Google Maps API key on the server.');
        return;
      }

      const sorted = [...(res.stations || [])].sort((a, b) => {
        const da = parseFloat(distanceKm(activeCoords!.latitude, activeCoords!.longitude, a.lat, a.lng));
        const db = parseFloat(distanceKm(activeCoords!.latitude, activeCoords!.longitude, b.lat, b.lng));
        return da - db;
      });
      setStations(sorted);
      setPhase('results');
    } catch (err) {
      setPhase('error');
      setMessage(err instanceof Error ? err.message : 'Failed to fetch nearby police stations.');
    }
  }, [coords]);

  useEffect(() => {
    void search(false);
    // Run once on mount; manual Refresh button triggers re-search.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const searchMapsUrl = coords
    ? `https://www.google.com/maps/search/police+station/@${coords.latitude},${coords.longitude},14z`
    : 'https://www.google.com/maps/search/police+station+near+me';

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-medium text-muted">Emergency Response</p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-ink">
            Police Assistance
          </h1>
        </div>
        <button
          type="button"
          onClick={() => void search(true)}
          disabled={phase === 'locating' || phase === 'loading'}
          className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-plum px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-plum-hover disabled:opacity-60 whitespace-nowrap"
        >
          <RefreshCw className={`h-4 w-4 ${phase === 'locating' || phase === 'loading' ? 'animate-spin' : ''}`} />
          Refresh Nearby
        </button>
      </div>

      {/* Always-accessible emergency dial bar */}
      <div className="grid gap-3 rounded-2xl border border-signal/25 bg-signal-soft p-4 sm:grid-cols-3">
        {[
          { number: '112', label: 'National Emergency' },
          { number: '1091', label: 'Women Helpline' },
          { number: '100', label: 'Police Control Room' },
        ].map((line) => (
          <a
            key={line.number}
            href={`tel:${line.number}`}
            className="flex min-h-[54px] items-center justify-between gap-3 rounded-xl bg-surface px-4 py-3 border border-signal/15 transition-colors hover:border-signal/50"
          >
            <div className="flex items-center gap-2.5">
              <PhoneCall className="h-4 w-4 text-signal shrink-0" />
              <span className="text-xs font-semibold text-ink">{line.label}</span>
            </div>
            <span className="font-mono text-base font-bold tabular-nums text-signal">{line.number}</span>
          </a>
        ))}
      </div>

      {(phase === 'locating' || phase === 'loading') && (
        <div className="flex min-h-[220px] flex-col items-center justify-center rounded-2xl border border-line bg-surface p-8 text-center">
          <div className="mb-4 h-9 w-9 animate-spin rounded-full border-4 border-line border-t-plum" />
          <p className="text-sm font-semibold text-ink">
            {phase === 'locating' ? 'Getting your location...' : 'Searching within 5 km...'}
          </p>
        </div>
      )}

      {phase === 'unconfigured' && (
        <div className="rounded-2xl border border-line bg-surface p-6 sm:p-8">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
            <div className="max-w-xl space-y-2">
              <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-xl bg-caution-soft text-caution">
                <Shield className="h-5 w-5" />
              </div>
              <h2 className="font-display text-lg font-bold text-ink">
                Direct map search ready
              </h2>
              <p className="text-sm leading-relaxed text-muted">
                {message} Until an API key is added, open Google Maps directly to view police stations near your current position.
              </p>
              {coords && (
                <p className="pt-1 font-mono text-xs tabular-nums text-muted">
                  Search center: {coords.latitude.toFixed(5)}, {coords.longitude.toFixed(5)}
                </p>
              )}
            </div>
            <a
              href={searchMapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[46px] shrink-0 items-center justify-center gap-2 rounded-xl bg-plum px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-plum-hover whitespace-nowrap"
            >
              <ExternalLink className="h-4 w-4" />
              Search on Google Maps
            </a>
          </div>
        </div>
      )}

      {phase === 'error' && (
        <div className="rounded-2xl border border-line bg-surface p-8 text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-signal-soft text-signal">
            <MapPin className="h-6 w-6" />
          </div>
          <h2 className="font-display text-lg font-bold text-ink">Could not search automatically</h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-muted">{message}</p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => void search(true)}
              className="min-h-[44px] rounded-xl bg-plum px-5 py-2.5 text-sm font-semibold text-white hover:bg-plum-hover"
            >
              Retry
            </button>
            <a
              href={searchMapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-line px-5 py-2.5 text-sm font-semibold text-ink hover:bg-subtle"
            >
              <ExternalLink className="h-4 w-4" />
              Open Google Maps
            </a>
          </div>
        </div>
      )}

      {phase === 'results' && (
        stations.length === 0 ? (
          <div className="rounded-2xl border border-line bg-surface p-8 text-center">
            <p className="text-sm font-semibold text-ink">No police stations returned within 5 km.</p>
            <a
              href={searchMapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-4 inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-plum px-5 py-2 text-sm font-semibold text-white hover:bg-plum-hover"
            >
              <ExternalLink className="h-4 w-4" />
              Expand Search on Google Maps
            </a>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-xs font-medium text-muted">
              {stations.length} station{stations.length === 1 ? '' : 's'} within 5 km · sorted by straight-line distance
            </p>
            <div className="grid gap-4 md:grid-cols-2">
              {stations.map((station) => {
                const dist = coords ? distanceKm(coords.latitude, coords.longitude, station.lat, station.lng) : null;
                const dirUrl = `https://www.google.com/maps/dir/?api=1&destination=${station.lat},${station.lng}&travelmode=driving`;
                return (
                  <div
                    key={station.id}
                    className="flex flex-col justify-between gap-4 rounded-2xl border border-line bg-surface p-5"
                  >
                    <div>
                      <h2 className="font-display text-base font-semibold text-ink">{station.name}</h2>
                      {station.address && <p className="mt-1 text-xs text-muted">{station.address}</p>}
                      <p className="mt-2 text-xs text-muted">
                        {dist ? <span className="font-mono font-medium tabular-nums text-plum">{dist} km away</span> : null}
                        {station.open !== null && (
                          <>
                            {' · '}
                            <span className={station.open ? 'text-safe' : 'text-signal'}>
                              {station.open ? 'Open now' : 'Closed'}
                            </span>
                          </>
                        )}
                        {station.rating != null && (
                          <>
                            {' · '}
                            <span className="font-mono tabular-nums">{station.rating.toFixed(1)} rating</span>
                          </>
                        )}
                      </p>
                    </div>
                    <a
                      href={dirUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-line bg-canvas px-4 py-2 text-xs font-semibold text-ink transition-colors hover:border-plum hover:text-plum"
                    >
                      <Navigation className="h-3.5 w-3.5" />
                      Get Directions
                    </a>
                  </div>
                );
              })}
            </div>
          </div>
        )
      )}
    </div>
  );
}
