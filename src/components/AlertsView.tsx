import { useState } from 'react';
import {
  Bell,
  BellRing,
  CheckCheck,
  ExternalLink,
  MapPin,
  PhoneCall,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatCoord } from '../lib/geo';
import type { InAppAlert } from '../types';

interface AlertsViewProps {
  alerts: InAppAlert[];
  loading: boolean;
  onRefresh: () => void;
  onAlertsChanged: (next: InAppAlert[]) => void;
  onNotify: (tone: 'success' | 'error' | 'info', text: string) => void;
}

export function AlertsView({
  alerts,
  loading,
  onRefresh,
  onAlertsChanged,
  onNotify,
}: AlertsViewProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [markAllBusy, setMarkAllBusy] = useState(false);
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | 'unsupported'>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return Notification.permission;
  });

  const unreadCount = alerts.filter((a) => !a.read).length;

  const enableBrowserAlerts = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      onNotify('info', 'Browser notifications are not supported on this device.');
      return;
    }
    try {
      const result = await Notification.requestPermission();
      setNotifPerm(result);
      if (result === 'granted') {
        onNotify('success', 'Instant alert notifications enabled.');
      } else {
        onNotify('info', 'Browser notifications remain blocked — alerts will still appear here live.');
      }
    } catch {
      onNotify('error', 'Could not enable browser notifications.');
    }
  };

  const markRead = async (id: string) => {
    setBusyId(id);
    try {
      await apiRequest(`/api/alerts/incoming/${encodeURIComponent(id)}/read`, { method: 'PATCH' });
      onAlertsChanged(alerts.map((a) => (a.id === id ? { ...a, read: true } : a)));
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not update alert.');
    } finally {
      setBusyId(null);
    }
  };

  const markAllRead = async () => {
    setMarkAllBusy(true);
    try {
      await apiRequest('/api/alerts/incoming/read-all', { method: 'POST' });
      onAlertsChanged(alerts.map((a) => ({ ...a, read: true })));
      onNotify('success', 'All alerts marked as read.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not mark alerts read.');
    } finally {
      setMarkAllBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-medium text-muted">Trusted Circle</p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-ink">
            Incoming Alerts
          </h1>
          <p className="mt-1 text-sm text-muted">
            Private SOS alerts and live locations shared by people who added your email or phone.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {notifPerm === 'default' && (
            <button
              type="button"
              onClick={() => void enableBrowserAlerts()}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-plum/30 bg-plum-soft px-3.5 text-xs font-semibold text-plum hover:bg-plum hover:text-white transition-colors whitespace-nowrap"
            >
              <BellRing className="h-3.5 w-3.5" />
              Enable Alerts
            </button>
          )}
          {unreadCount > 0 && (
            <button
              type="button"
              disabled={markAllBusy}
              onClick={() => void markAllRead()}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-line bg-surface px-3.5 text-xs font-semibold text-ink hover:bg-subtle disabled:opacity-60 whitespace-nowrap"
            >
              <CheckCheck className="h-3.5 w-3.5" />
              Mark All Read
            </button>
          )}
          <button
            type="button"
            disabled={loading}
            onClick={onRefresh}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-line bg-surface px-3.5 text-xs font-semibold text-ink hover:bg-subtle disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      <div className="flex items-start gap-3 rounded-2xl border border-line bg-surface px-4 py-3 text-xs text-muted">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-safe" />
        <p className="leading-relaxed">
          <strong className="font-semibold text-ink">Strict privacy:</strong> you only see alerts and live locations from accounts that explicitly added your email address or phone number as a trusted contact. No Telegram linking is required.
        </p>
      </div>

      {alerts.length === 0 ? (
        <div className="rounded-2xl border border-line bg-surface p-10 text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-subtle text-muted">
            <Bell className="h-6 w-6" />
          </div>
          <h2 className="font-display text-lg font-bold text-ink">No incoming alerts yet</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted">
            Whenever someone adds your NariShield email or phone number to their trusted contacts and sends an SOS or live location, it appears here automatically.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {alerts.map((alert) => {
            const isActiveSos = alert.kind === 'sos' && alert.status === 'active';
            const mapUrl =
              alert.location.available &&
              alert.location.latitude != null &&
              alert.location.longitude != null
                ? `https://www.google.com/maps?q=${alert.location.latitude},${alert.location.longitude}`
                : null;
            const timeLabel = new Date(alert.updatedAt || alert.createdAt).toLocaleString([], {
              month: 'short',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            });

            return (
              <div
                key={alert.id}
                className={`rounded-2xl border p-5 transition-colors ${
                  isActiveSos
                    ? 'border-signal/40 bg-signal-soft/60'
                    : !alert.read
                      ? 'border-plum/35 bg-surface'
                      : 'border-line bg-surface'
                }`}
              >
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {alert.kind === 'sos' ? (
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                            isActiveSos ? 'bg-signal text-white' : 'bg-safe-soft text-safe'
                          }`}
                        >
                          <ShieldAlert className="h-3.5 w-3.5" />
                          {isActiveSos ? 'Active SOS' : 'Resolved SOS'}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 rounded-lg bg-plum-soft px-2.5 py-1 text-xs font-semibold text-plum">
                          <MapPin className="h-3.5 w-3.5" />
                          Live Location
                        </span>
                      )}
                      {!alert.read && (
                        <span className="text-[11px] font-semibold text-plum">New</span>
                      )}
                      <span className="text-xs text-muted">{timeLabel}</span>
                    </div>

                    <h2 className="font-display text-lg font-bold text-ink">
                      {alert.senderName}{' '}
                      <span className="text-sm font-normal text-muted">
                        (you are listed as {alert.relationship})
                      </span>
                    </h2>

                    {alert.note && (
                      <p className="text-sm text-ink/90">&ldquo;{alert.note}&rdquo;</p>
                    )}

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 shrink-0 text-plum" />
                        {alert.location.available &&
                        alert.location.latitude != null &&
                        alert.location.longitude != null ? (
                          <span className="font-mono tabular-nums text-ink">
                            {formatCoord(alert.location.latitude)}, {formatCoord(alert.location.longitude)}
                            {alert.location.accuracy != null ? ` (±${Math.round(alert.location.accuracy)} m)` : ''}
                          </span>
                        ) : (
                          <span>Location unavailable</span>
                        )}
                      </span>
                      {alert.kind === 'sos' && alert.triggerSource !== 'manual' && (
                        <span className="font-medium text-signal">
                          {alert.triggerSource === 'drop' ? 'Drop detected' : 'Shake detected'}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {mapUrl && (
                      <a
                        href={mapUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 text-xs font-semibold transition-colors whitespace-nowrap ${
                          isActiveSos
                            ? 'bg-signal text-white hover:bg-signal-hover'
                            : 'bg-plum text-white hover:bg-plum-hover'
                        }`}
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Open Map
                      </a>
                    )}
                    {isActiveSos && (
                      <a
                        href="tel:112"
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-signal/35 bg-surface px-3.5 text-xs font-semibold text-signal hover:bg-signal-soft whitespace-nowrap"
                      >
                        <PhoneCall className="h-3.5 w-3.5" />
                        Call 112
                      </a>
                    )}
                    {!alert.read && (
                      <button
                        type="button"
                        disabled={busyId === alert.id}
                        onClick={() => void markRead(alert.id)}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 text-xs font-semibold text-ink hover:bg-subtle disabled:opacity-50 whitespace-nowrap"
                      >
                        Mark Read
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
