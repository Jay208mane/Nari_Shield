import { useState, useMemo } from 'react';
import { RefreshCw, MapPin, Bell, ExternalLink, History, MessageSquare, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatCoord } from '../lib/geo';
import { buildSmsHref, buildSosMessage, getEventContactPhones } from '../lib/sms';
import { ConfirmDialog, Modal } from './ui/Modal';
import type { EmergencyContact, SosEvent, SosStatus } from '../types';

interface HistoryViewProps {
  userName: string;
  contacts: EmergencyContact[];
  events: SosEvent[];
  loading: boolean;
  error: string;
  onRefresh: () => void;
  onNotify: (tone: 'success' | 'error' | 'info', text: string) => void;
}

const STATUS_META: Record<SosStatus, { label: string; textClass: string }> = {
  active: { label: 'Active', textClass: 'text-signal' },
  resolved: { label: 'Resolved', textClass: 'text-safe' },
  false_alarm: { label: 'False alarm', textClass: 'text-caution' },
  cancelled: { label: 'Cancelled', textClass: 'text-muted' },
};

const FILTERS: Array<{ id: 'all' | SosStatus; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Active' },
  { id: 'resolved', label: 'Resolved' },
  { id: 'false_alarm', label: 'False Alarm' },
  { id: 'cancelled', label: 'Cancelled' },
];

export function HistoryView({ userName, contacts, events, loading, error, onRefresh, onNotify }: HistoryViewProps) {
  const [filter, setFilter] = useState<'all' | SosStatus>('all');
  const [target, setTarget] = useState<SosEvent | null>(null);
  const [busy, setBusy] = useState(false);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<SosEvent | null>(null);
  const [deletingOne, setDeletingOne] = useState(false);

  const filtered = useMemo(() => {
    if (filter === 'all') return events;
    return events.filter((e) => e.status === filter);
  }, [events, filter]);

  const updateStatus = async (status: 'resolved' | 'false_alarm' | 'cancelled') => {
    if (!target) return;
    setBusy(true);
    try {
      await apiRequest(`/api/sos/${target.id}/resolve`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      onNotify('success', `Alert marked as ${STATUS_META[status].label.toLowerCase()}.`);
      setTarget(null);
      onRefresh();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to update event status.');
    } finally {
      setBusy(false);
    }
  };

  const clearAllHistory = async () => {
    setClearingAll(true);
    try {
      const res = await apiRequest<{ message?: string }>('/api/sos/history', {
        method: 'DELETE',
      });
      onNotify('success', res.message || 'SOS history cleared.');
      setClearConfirmOpen(false);
      setFilter('all');
      onRefresh();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to clear SOS history.');
    } finally {
      setClearingAll(false);
    }
  };

  const deleteSingleEvent = async () => {
    if (!deleteTarget) return;
    setDeletingOne(true);
    try {
      await apiRequest(`/api/sos/${encodeURIComponent(deleteTarget.id)}`, {
        method: 'DELETE',
      });
      onNotify('success', 'SOS event deleted.');
      setDeleteTarget(null);
      onRefresh();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to delete SOS event.');
    } finally {
      setDeletingOne(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-medium text-muted">Incident Log</p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-ink">
            SOS History
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {events.length > 0 && (
            <button
              type="button"
              onClick={() => setClearConfirmOpen(true)}
              disabled={loading || clearingAll}
              className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-signal/30 bg-signal-soft px-4 py-2 text-sm font-semibold text-signal transition-colors hover:bg-signal hover:text-white disabled:opacity-60 whitespace-nowrap"
            >
              <Trash2 className="h-4 w-4" />
              Clear History
            </button>
          )}
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-subtle disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {events.length > 0 && (
        <div className="flex max-w-full items-center gap-1 overflow-x-auto scrollbar-none rounded-xl bg-subtle p-1 sm:w-fit">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`min-h-[34px] shrink-0 rounded-lg px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                filter === f.id ? 'bg-surface text-ink shadow-xs' : 'text-muted hover:text-ink'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      )}

      {loading ? (
        <div className="flex min-h-[240px] items-center justify-center rounded-2xl border border-line bg-surface">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-line border-t-plum" />
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-signal/30 bg-signal-soft p-6 text-center">
          <p className="text-sm font-medium text-signal">{error}</p>
          <button
            type="button"
            onClick={onRefresh}
            className="mt-4 min-h-[40px] rounded-xl border border-line bg-surface px-4 py-2 text-xs font-semibold text-ink"
          >
            Retry
          </button>
        </div>
      ) : events.length === 0 ? (
        <div className="rounded-2xl border border-line bg-surface p-10 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-subtle text-muted">
            <History className="h-7 w-7" />
          </div>
          <h2 className="font-display text-lg font-bold text-ink">No SOS events recorded</h2>
          <p className="mx-auto mt-1.5 max-w-sm text-sm text-muted">
            Any emergency alerts triggered from your dashboard will appear here with timestamps and location records.
          </p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-line bg-surface p-8 text-center">
          <p className="text-sm text-muted">No incidents match the selected status filter.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((event) => {
            const meta = STATUS_META[event.status];
            const created = new Date(event.createdAt);
            const dateStr = created.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
            const timeStr = created.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
            const mapLink =
              event.location.available && event.location.latitude != null && event.location.longitude != null
                ? `https://www.google.com/maps?q=${event.location.latitude},${event.location.longitude}`
                : null;

            return (
              <div key={event.id} className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className={`font-semibold ${meta.textClass}`}>{meta.label}</span>
                      <span aria-hidden="true" className="text-line">·</span>
                      <span className="font-mono tabular-nums text-muted">
                        {dateStr} at {timeStr}
                      </span>
                      {event.triggerSource && event.triggerSource !== 'manual' && (
                        <>
                          <span aria-hidden="true" className="text-line">·</span>
                          <span className="font-medium text-plum">
                            {event.triggerSource === 'drop' ? 'Drop trigger' : 'Shake trigger'}
                          </span>
                        </>
                      )}
                    </div>

                    {event.note && <p className="text-sm font-medium text-ink">{event.note}</p>}

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-1 text-xs text-muted">
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 shrink-0" />
                        {event.location.available &&
                        event.location.latitude != null &&
                        event.location.longitude != null ? (
                          <span className="font-mono tabular-nums">
                            {formatCoord(event.location.latitude)}, {formatCoord(event.location.longitude)}
                            {event.location.accuracy != null ? ` (±${event.location.accuracy}m)` : ''}
                          </span>
                        ) : (
                          'Location not available'
                        )}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Bell className="h-3.5 w-3.5 shrink-0" />
                        {(() => {
                          const realActive = event.notificationAttempts.filter(
                            (a) =>
                              a.provider !== 'mock' &&
                              (a.status === 'sent' ||
                                a.status === 'accepted' ||
                                a.status === 'delivered' ||
                                a.status === 'opened')
                          ).length;
                          const failed = event.notificationAttempts.filter((a) => a.status === 'failed').length;
                          if (realActive > 0 && failed > 0) return `${realActive} active · ${failed} unavailable`;
                          if (realActive > 0) return `${realActive} channel${realActive === 1 ? '' : 's'} dispatched`;
                          if (failed > 0) return 'Manual SMS / WhatsApp recommended';
                          return `${event.notificationAttempts.length} contact${event.notificationAttempts.length === 1 ? '' : 's'} (manual SMS/WA)`;
                        })()}
                      </span>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <a
                      href={buildSmsHref(
                        getEventContactPhones(event, contacts),
                        buildSosMessage({ userName, note: event.note, location: event.location })
                      )}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-plum/30 bg-plum-soft px-3.5 text-xs font-semibold text-plum transition-colors hover:bg-plum hover:text-white whitespace-nowrap"
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                      Send SMS
                    </a>
                    {mapLink && (
                      <a
                        href={mapLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-line px-3.5 text-xs font-semibold text-ink transition-colors hover:bg-subtle whitespace-nowrap"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Map
                      </a>
                    )}
                    {event.status === 'active' && (
                      <button
                        type="button"
                        onClick={() => setTarget(event)}
                        className="min-h-[38px] rounded-xl bg-plum px-4 text-xs font-semibold text-white transition-colors hover:bg-plum-hover whitespace-nowrap"
                      >
                        Update Status
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(event)}
                      aria-label="Delete SOS event"
                      title="Delete SOS event"
                      className="inline-flex h-[38px] w-[38px] items-center justify-center rounded-xl border border-line text-muted transition-colors hover:border-signal/30 hover:bg-signal-soft hover:text-signal"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {event.notificationAttempts.length > 0 && (
                  <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 border-t border-line pt-3 text-xs text-muted">
                    {event.notificationAttempts.map((a, idx) => {
                      const channel =
                        a.provider === 'inapp'
                          ? 'In-App'
                          : a.provider === 'fcm'
                            ? a.deviceLabel
                              ? `Push (${a.deviceLabel})`
                              : 'Push'
                            : a.provider === 'email'
                              ? 'Email'
                              : a.provider === 'telegram'
                                ? 'Telegram'
                                : a.provider === 'twilio'
                                  ? 'SMS'
                                  : 'Manual';
                      const statusWord =
                        a.status === 'failed'
                          ? 'unavailable'
                          : a.provider === 'mock'
                            ? 'manual SMS/WA'
                            : a.status === 'opened'
                              ? 'opened'
                              : a.status === 'delivered'
                                ? 'delivered'
                                : a.status === 'accepted'
                                  ? 'accepted'
                                  : 'sent';
                      const label = `${a.contactName} (${channel} ${statusWord})`;
                      const tone =
                        a.status === 'failed'
                          ? 'text-signal'
                          : a.provider === 'mock' || a.status === 'accepted'
                            ? 'text-caution'
                            : 'text-safe';
                      return (
                        <span key={`${a.contactName}-${a.provider}-${idx}`} className={`font-medium ${tone}`}>
                          {label}
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Status Resolution Modal (replaces React Native Alert.alert) */}
      <Modal
        open={Boolean(target)}
        title="Update SOS alert status"
        onClose={() => setTarget(null)}
      >
        <p className="mb-5 text-sm leading-relaxed text-muted">
          Choose how to close this active alert. You can mark it as resolved once you are safe.
        </p>
        <div className="space-y-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => void updateStatus('resolved')}
            className="min-h-[46px] w-full rounded-xl bg-safe px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:opacity-90 disabled:opacity-60"
          >
            Mark as Resolved (I&apos;m Safe)
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void updateStatus('false_alarm')}
            className="min-h-[46px] w-full rounded-xl border border-line bg-caution-soft px-5 py-2.5 text-sm font-semibold text-caution transition-colors hover:opacity-90 disabled:opacity-60"
          >
            Mark as False Alarm
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void updateStatus('cancelled')}
            className="min-h-[46px] w-full rounded-xl border border-line px-5 py-2.5 text-sm font-semibold text-ink transition-colors hover:bg-subtle disabled:opacity-60"
          >
            Cancel Alert
          </button>
        </div>
      </Modal>

      <ConfirmDialog
        open={clearConfirmOpen}
        title="Clear all SOS history?"
        description={
          events.some((e) => e.status === 'active')
            ? `This will permanently delete all ${events.length} recorded SOS event${events.length === 1 ? '' : 's'} (including active alert${events.filter((e) => e.status === 'active').length === 1 ? '' : 's'}) and remove their synced incoming alerts from recipients' inboxes. This cannot be undone.`
            : `This will permanently delete all ${events.length} recorded SOS event${events.length === 1 ? '' : 's'} and remove their synced incoming alerts from recipients' inboxes. This cannot be undone.`
        }
        confirmLabel="Clear History"
        tone="danger"
        busy={clearingAll}
        onConfirm={() => void clearAllHistory()}
        onClose={() => {
          if (!clearingAll) setClearConfirmOpen(false);
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete SOS event?"
        description={
          deleteTarget?.status === 'active'
            ? "This alert is still active. Deleting it will permanently remove this record and its synced incoming alert from recipients' inboxes. This cannot be undone."
            : "This will permanently remove this SOS record and its synced incoming alert from recipients' inboxes. This cannot be undone."
        }
        confirmLabel="Delete"
        tone="danger"
        busy={deletingOne}
        onConfirm={() => void deleteSingleEvent()}
        onClose={() => {
          if (!deletingOne) setDeleteTarget(null);
        }}
      />
    </div>
  );
}
