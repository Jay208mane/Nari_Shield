import { useState, useEffect, useRef, useCallback } from 'react';
import {
  ShieldAlert,
  CheckCircle2,
  MapPin,
  PhoneCall,
  ArrowLeft,
  AlertTriangle,
  History,
  MessageSquare,
  Send,
  Copy,
  Check,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatCoord, getBestAvailableCoords } from '../lib/geo';
import { buildSmsHref, buildSosMessage, buildWhatsAppHref, getEventContactPhones } from '../lib/sms';
import type { EmergencyContact, GeoCoords, SosEvent, User, ViewId } from '../types';

interface SOSViewProps {
  user: User;
  contacts: EmergencyContact[];
  initialCoords?: GeoCoords | null;
  smsConfigured: boolean;
  telegramConfigured: boolean;
  autoTrigger?: 'shake' | 'drop' | null;
  onAutoTriggerConsumed?: () => void;
  onEventCreated: (event: SosEvent) => void;
  onEventUpdated: (event: SosEvent) => void;
  onNavigate: (view: ViewId) => void;
  onNotify: (tone: 'success' | 'error' | 'info', text: string) => void;
}

type SosPhase = 'confirm' | 'countdown' | 'submitting' | 'success' | 'error';

function playBeep() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.12);
  } catch {
    // Ignore audio context blocks in restricted environments
  }
}

export function SOSView({
  user,
  contacts,
  initialCoords = null,
  smsConfigured,
  telegramConfigured,
  autoTrigger,
  onAutoTriggerConsumed,
  onEventCreated,
  onEventUpdated,
  onNavigate,
  onNotify,
}: SOSViewProps) {
  const contactCount = contacts.length;
  const [phase, setPhase] = useState<SosPhase>('confirm');
  const [triggerSource, setTriggerSource] = useState<'manual' | 'shake' | 'drop'>('manual');
  const [duration, setDuration] = useState<number>(user.countdownSeconds);
  const [secondsLeft, setSecondsLeft] = useState<number>(user.countdownSeconds);
  const [note, setNote] = useState('');
  const [liveCoords, setLiveCoords] = useState<GeoCoords | null>(initialCoords);
  const [locHint, setLocHint] = useState(
    initialCoords
      ? `Last GPS locked (±${initialCoords.accuracy != null ? Math.round(initialCoords.accuracy) : '?'}m) — refreshing...`
      : 'Acquiring GPS coordinates...'
  );
  const [createdEvent, setCreatedEvent] = useState<SosEvent | null>(null);
  const [liveSyncing, setLiveSyncing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedSms, setCopiedSms] = useState(false);
  const [serverSmsReady, setServerSmsReady] = useState(smsConfigured);
  const [serverTelegramReady, setServerTelegramReady] = useState(telegramConfigured);

  const coordsRef = useRef<GeoCoords | null>(initialCoords);
  const locPromiseRef = useRef<Promise<GeoCoords | null> | null>(null);
  const noteRef = useRef('');
  const triggerRef = useRef<'manual' | 'shake' | 'drop'>('manual');
  const activeRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const watchIdRef = useRef<number | null>(null);
  const submittingRef = useRef(false);

  noteRef.current = note;
  triggerRef.current = triggerSource;

  const stopTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const stopLiveWatch = useCallback(() => {
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setLiveSyncing(false);
  }, []);

  const acquireLocation = useCallback((): Promise<GeoCoords | null> => {
    const p = getBestAvailableCoords((refined) => {
      if (activeRef.current) {
        coordsRef.current = refined;
        setLiveCoords(refined);
        setLocHint(`Coordinates locked (±${refined.accuracy != null ? Math.round(refined.accuracy) : '?'}m)`);
      }
    })
      .then((c) => {
        if (activeRef.current) {
          coordsRef.current = c;
          setLiveCoords(c);
          setLocHint(`Coordinates locked (±${c.accuracy != null ? Math.round(c.accuracy) : '?'}m)`);
        }
        return c;
      })
      .catch((err) => {
        if (activeRef.current && !coordsRef.current) {
          const msg = err instanceof Error ? err.message : 'Location unavailable';
          setLocHint(`${msg} — alert will send without coordinates`);
        }
        return coordsRef.current;
      });
    locPromiseRef.current = p;
    return p;
  }, []);

  useEffect(() => {
    activeRef.current = true;
    // Pre-acquire GPS as soon as SOS view opens so coordinates are ready before countdown hits 0
    void acquireLocation();
    return () => {
      activeRef.current = false;
      stopTimer();
      stopLiveWatch();
    };
  }, [stopTimer, stopLiveWatch, acquireLocation]);

  const startLiveLocationStream = useCallback(
    (eventId: string) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) return;
      stopLiveWatch();
      let lastSent = 0;

      watchIdRef.current = navigator.geolocation.watchPosition(
        (pos) => {
          if (!activeRef.current) return;
          const now = Date.now();
          if (now - lastSent < 5000) return;
          lastSent = now;
          const nextCoords: GeoCoords = {
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracy: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null,
            timestamp: pos.timestamp,
          };
          setLiveCoords(nextCoords);
          void apiRequest<{ success: boolean; event: SosEvent }>(`/api/sos/${eventId}/location`, {
            method: 'PATCH',
            body: JSON.stringify({
              latitude: nextCoords.latitude,
              longitude: nextCoords.longitude,
              accuracy: nextCoords.accuracy,
            }),
          })
            .then((res) => {
              if (!activeRef.current) return;
              setCreatedEvent(res.event);
              onEventUpdated(res.event);
            })
            .catch(() => {
              // Silent retry on next GPS fix
            });
        },
        () => {
          if (activeRef.current) setLiveSyncing(false);
        },
        { enableHighAccuracy: true, maximumAge: 2000, timeout: 8000 }
      );
      setLiveSyncing(true);
    },
    [stopLiveWatch, onEventUpdated]
  );

  const submitSOS = useCallback(async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setPhase('submitting');

    try {
      let c = coordsRef.current;
      if (!c) {
        const pending = locPromiseRef.current ?? acquireLocation();
        c = await Promise.race([
          pending,
          new Promise<GeoCoords | null>((resolve) => window.setTimeout(() => resolve(coordsRef.current), 1200)),
        ]);
        if (c) {
          coordsRef.current = c;
          if (activeRef.current) setLiveCoords(c);
        }
      }
      const body: Record<string, unknown> = {
        note: noteRef.current.trim(),
        triggerSource: triggerRef.current,
      };
      if (c) {
        body.latitude = c.latitude;
        body.longitude = c.longitude;
        if (c.accuracy != null) body.accuracy = c.accuracy;
      }

      const res = await apiRequest<{
        success: boolean;
        smsConfigured?: boolean;
        telegramConfigured?: boolean;
        event: SosEvent;
      }>('/api/sos', {
        method: 'POST',
        body: JSON.stringify(body),
      });

      if (!activeRef.current) return;
      if (typeof res.smsConfigured === 'boolean') {
        setServerSmsReady(res.smsConfigured);
      }
      if (typeof res.telegramConfigured === 'boolean') {
        setServerTelegramReady(res.telegramConfigured);
      }
      setCreatedEvent(res.event);
      onEventCreated(res.event);
      setPhase('success');
      startLiveLocationStream(res.event.id);
    } catch (err) {
      if (!activeRef.current) return;
      setErrorMsg(err instanceof Error ? err.message : 'Failed to submit SOS alert.');
      setPhase('error');
    } finally {
      submittingRef.current = false;
    }
  }, [onEventCreated, startLiveLocationStream]);

  const startCountdown = useCallback(
    (source: 'manual' | 'shake' | 'drop' = 'manual') => {
      if (submittingRef.current) return;
      stopTimer();
      stopLiveWatch();
      const targetSeconds = source === 'manual' ? user.countdownSeconds : 5;
      setTriggerSource(source);
      triggerRef.current = source;
      setDuration(targetSeconds);
      if (coordsRef.current) {
        setLiveCoords(coordsRef.current);
        setLocHint(
          `Coordinates locked (±${coordsRef.current.accuracy != null ? Math.round(coordsRef.current.accuracy) : '?'}m) — refreshing...`
        );
      } else {
        setLiveCoords(null);
        setLocHint('Acquiring GPS coordinates...');
      }
      setSecondsLeft(targetSeconds);
      setErrorMsg('');
      setPhase('countdown');

      void acquireLocation();

      if (user.soundAlert) playBeep();

      let remaining = targetSeconds;
      timerRef.current = window.setInterval(() => {
        remaining -= 1;
        if (!activeRef.current) {
          stopTimer();
          return;
        }
        if (remaining <= 0) {
          stopTimer();
          setSecondsLeft(0);
          void submitSOS();
        } else {
          setSecondsLeft(remaining);
          if (user.soundAlert) playBeep();
        }
      }, 1000);
    },
    [stopTimer, stopLiveWatch, submitSOS, acquireLocation, user.countdownSeconds, user.soundAlert]
  );

  // Immediately start 5-second countdown when triggered by shake or drop detection
  useEffect(() => {
    if (!autoTrigger) return;
    onAutoTriggerConsumed?.();
    startCountdown(autoTrigger);
  }, [autoTrigger, onAutoTriggerConsumed, startCountdown]);

  const cancelSOS = () => {
    stopTimer();
    stopLiveWatch();
    submittingRef.current = false;
    onNavigate('home');
  };

  const radius = 64;
  const circumference = 2 * Math.PI * radius;
  const progress = duration > 0 ? secondsLeft / duration : 0;
  const dashOffset = circumference * (1 - progress);

  return (
    <div className="mx-auto max-w-xl">
      <div className="mb-6 flex items-center justify-between">
        <button
          type="button"
          onClick={cancelSOS}
          className="inline-flex min-h-[40px] items-center gap-2 text-sm font-medium text-muted transition-colors hover:text-ink"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to dashboard
        </button>
        <span className="text-xs font-medium text-muted">Emergency Mode</span>
      </div>

      <div className="rounded-3xl border border-line bg-surface p-6 text-center sm:p-10">
        {phase === 'confirm' && (
          <div className="space-y-6">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-signal-soft text-signal">
              <ShieldAlert className="h-8 w-8" />
            </div>
            <div className="space-y-2">
              <h1 className="font-display text-2xl font-bold tracking-tight text-ink sm:text-3xl">
                Send SOS alert?
              </h1>
              <p className="mx-auto max-w-sm text-sm leading-relaxed text-muted">
                Starts a cancelable {duration}-second countdown, records an emergency event for{' '}
                <strong className="font-semibold text-ink">{user.name}</strong>, and notifies{' '}
                {contactCount} trusted contact{contactCount === 1 ? '' : 's'}.
              </p>
            </div>

            <div className="text-left">
              <label htmlFor="sos-note" className="mb-1.5 block text-xs font-semibold text-ink">
                Optional note (location clue or situation)
              </label>
              <textarea
                id="sos-note"
                rows={2}
                maxLength={240}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. Near metro gate 2, wearing a blue jacket"
                className="w-full rounded-xl border border-line bg-canvas px-4 py-3 text-sm text-ink placeholder:text-muted/60 focus:border-signal focus:bg-surface"
              />
            </div>

            <div className="space-y-3 pt-2">
              <button
                type="button"
                onClick={() => startCountdown('manual')}
                className="min-h-[54px] w-full rounded-2xl bg-signal px-6 py-3.5 font-display text-base font-bold text-white transition-colors hover:bg-signal-hover"
              >
                Start {user.countdownSeconds}s SOS Countdown
              </button>
              <button
                type="button"
                onClick={cancelSOS}
                className="min-h-[48px] w-full rounded-2xl border border-line px-6 py-3 text-sm font-semibold text-ink transition-colors hover:bg-subtle"
              >
                Cancel — I&apos;m Safe
              </button>
            </div>
          </div>
        )}

        {phase === 'countdown' && (
          <div className="space-y-6 py-2">
            <div>
              {triggerSource !== 'manual' && (
                <p className="mb-1 text-xs font-semibold text-signal">
                  {triggerSource === 'drop' ? 'Sudden drop detected' : 'Phone shake detected'}
                </p>
              )}
              <p className="text-sm font-medium text-muted">
                Sending live location automatically in
              </p>
            </div>

            <div className="relative mx-auto flex h-44 w-44 items-center justify-center">
              <svg className="h-44 w-44 -rotate-90" viewBox="0 0 160 160" aria-hidden="true">
                <circle cx="80" cy="80" r={radius} fill="none" stroke="#F3EEE9" strokeWidth="10" />
                <circle
                  cx="80"
                  cy="80"
                  r={radius}
                  fill="none"
                  stroke="#C62828"
                  strokeWidth="10"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                  className="transition-[stroke-dashoffset] duration-700 ease-linear"
                />
              </svg>
              <span className="absolute font-mono text-6xl font-bold tabular-nums text-signal">
                {secondsLeft}
              </span>
            </div>

            <div className="inline-flex items-center gap-2 text-xs text-muted">
              <MapPin className="h-4 w-4 shrink-0 text-plum" />
              <span>
                {liveCoords
                  ? `${formatCoord(liveCoords.latitude)}, ${formatCoord(liveCoords.longitude)} · ${locHint}`
                  : locHint}
              </span>
            </div>

            <button
              type="button"
              onClick={cancelSOS}
              className="min-h-[52px] w-full rounded-2xl border border-line bg-canvas px-6 py-3 text-sm font-semibold text-ink transition-colors hover:bg-subtle"
            >
              Cancel Alert — I&apos;m Safe
            </button>
          </div>
        )}

        {phase === 'submitting' && (
          <div className="space-y-4 py-12">
            <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-line border-t-signal" />
            <p className="text-base font-semibold text-ink">Recording SOS event...</p>
            <p className="text-xs text-muted">Attaching location and notifying trusted contacts</p>
          </div>
        )}

        {phase === 'success' && createdEvent && (() => {
          const smsBody = buildSosMessage({
            userName: user.name,
            note: createdEvent.note,
            location: createdEvent.location,
          });
          const recipientPhones = getEventContactPhones(createdEvent, contacts);
          const smsAllHref = buildSmsHref(recipientPhones, smsBody);

          const copySms = async () => {
            try {
              await navigator.clipboard.writeText(smsBody);
              setCopiedSms(true);
              onNotify('success', 'SOS SMS message copied.');
              window.setTimeout(() => setCopiedSms(false), 2000);
            } catch {
              onNotify('error', 'Clipboard access was blocked by the browser.');
            }
          };

          const deliveredOrSentAttempts = createdEvent.notificationAttempts.filter(
            (a) =>
              a.provider !== 'mock' &&
              (a.status === 'sent' || a.status === 'delivered' || a.status === 'opened')
          );
          const acceptedPushAttempts = createdEvent.notificationAttempts.filter(
            (a) => a.provider === 'fcm' && a.status === 'accepted'
          );
          const failedAttempts = createdEvent.notificationAttempts.filter((a) => a.status === 'failed');
          const manualOnlyAttempts = createdEvent.notificationAttempts.filter((a) => a.provider === 'mock');
          const anyActiveChannel = deliveredOrSentAttempts.length > 0 || acceptedPushAttempts.length > 0;
          const anyFailed = failedAttempts.length > 0;
          const anyNeedsManual =
            manualOnlyAttempts.length > 0 || (!serverSmsReady && !serverTelegramReady) || anyFailed;

          const formatProviderName = (p: string) =>
            p === 'inapp'
              ? 'In-App'
              : p === 'fcm'
                ? 'Background Push'
                : p === 'email'
                  ? 'Email'
                  : p === 'telegram'
                    ? 'Telegram'
                    : p === 'twilio'
                      ? 'Twilio SMS'
                      : 'Manual';

          const activeChannelsSummary = Array.from(
            new Set([...deliveredOrSentAttempts, ...acceptedPushAttempts].map((a) => formatProviderName(a.provider)))
          ).join(' + ');

          const safeFailureText = (raw?: string | null) => {
            if (!raw || /\bHTTP\s*\d{3}\b|rejected request|stack|exception|validation_error/i.test(raw)) {
              return 'Could not deliver automatically — use WhatsApp or SMS below';
            }
            return raw;
          };

          return (
            <div className="space-y-5">
              <div
                className={`mx-auto flex h-14 w-14 items-center justify-center rounded-2xl sm:h-16 sm:w-16 ${
                  anyActiveChannel ? 'bg-safe-soft text-safe' : 'bg-caution-soft text-caution'
                }`}
              >
                {anyActiveChannel ? (
                  <CheckCircle2 className="h-7 w-7 sm:h-8 sm:w-8" />
                ) : (
                  <AlertTriangle className="h-7 w-7 sm:h-8 sm:w-8" />
                )}
              </div>
              <div>
                <h1 className="font-display text-2xl font-bold text-ink">
                  {anyActiveChannel && !anyFailed
                    ? 'SOS alert active'
                    : anyFailed || anyNeedsManual
                      ? 'SOS alert is being processed'
                      : 'SOS alert recorded'}
                </h1>
                <p className="mt-1.5 text-sm text-muted">
                  {createdEvent.location.available && createdEvent.location.latitude != null && createdEvent.location.longitude != null
                    ? `Live location attached: ${formatCoord(createdEvent.location.latitude)}, ${formatCoord(createdEvent.location.longitude)}`
                    : 'Location was unavailable when this alert was recorded.'}
                  {liveSyncing ? ' · Streaming updates' : ''}
                </p>
                {createdEvent.triggerSource && createdEvent.triggerSource !== 'manual' && (
                  <p className="mt-1 text-xs font-medium text-plum">
                    Triggered automatically by {createdEvent.triggerSource === 'drop' ? 'drop detection' : 'shake detection'}
                  </p>
                )}
              </div>

              {/* Delivery Summary & Reliable SMS / WhatsApp Backup */}
              <div
                className={`rounded-2xl border p-4 text-left ${
                  anyFailed
                    ? 'border-caution/35 bg-caution-soft/60'
                    : anyActiveChannel
                      ? 'border-safe/35 bg-safe-soft'
                      : 'border-plum/30 bg-plum-soft'
                }`}
              >
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <p
                    className={`text-xs font-semibold ${
                      anyFailed ? 'text-caution' : anyActiveChannel ? 'text-safe' : 'text-plum'
                    }`}
                  >
                    {anyFailed
                      ? 'Your SOS alert is being processed. You can also notify your trusted contacts using WhatsApp or SMS.'
                      : anyActiveChannel
                        ? `Dispatched via ${activeChannelsSummary} (${deliveredOrSentAttempts.length + acceptedPushAttempts.length})`
                        : serverTelegramReady
                          ? 'Your SOS alert is being processed. You can also notify your trusted contacts using WhatsApp or SMS.'
                          : 'Your SOS alert is being processed. You can also notify your trusted contacts using WhatsApp or SMS.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => void copySms()}
                    className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-xs font-semibold text-ink hover:bg-canvas whitespace-nowrap"
                  >
                    {copiedSms ? <Check className="h-3.5 w-3.5 text-safe" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedSms ? 'Copied' : 'Copy text'}
                  </button>
                </div>
                {anyActiveChannel && anyFailed && (
                  <p className="mb-2.5 text-xs leading-relaxed text-ink/80">
                    Active channels ({activeChannelsSummary}) continued without interruption.
                  </p>
                )}
                <pre className="whitespace-pre-wrap break-words rounded-xl border border-line bg-surface p-3 font-sans text-xs leading-relaxed text-ink">
                  {smsBody}
                </pre>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <a
                    href={smsAllHref}
                    className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-plum px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-plum-hover"
                  >
                    <MessageSquare className="h-4 w-4 shrink-0" />
                    {recipientPhones.length > 0
                      ? `Open Messages (${recipientPhones.length})`
                      : 'Open Messages'}
                  </a>
                  <a
                    href={buildWhatsAppHref(recipientPhones[0], smsBody)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-safe/35 bg-surface px-4 py-2.5 text-sm font-semibold text-safe transition-colors hover:bg-safe hover:text-white"
                  >
                    <Send className="h-4 w-4 shrink-0" />
                    Send on WhatsApp
                  </a>
                </div>
                {anyNeedsManual && !serverTelegramReady && !serverSmsReady && (
                  <p className="mt-2 text-[11px] leading-snug text-muted">
                    Messages and WhatsApp open pre-filled via your phone plan alongside instant NariShield alerts.
                  </p>
                )}
              </div>

              <div className="rounded-2xl border border-line bg-canvas p-4 text-left">
                <p className="mb-2.5 text-xs font-semibold text-ink">
                  Channel delivery status ({createdEvent.notificationAttempts.length})
                </p>
                {createdEvent.notificationAttempts.length === 0 ? (
                  <p className="text-xs text-muted">
                    No emergency contacts saved yet. Add contacts so future alerts reach them automatically.
                  </p>
                ) : (
                  <ul className="divide-y divide-line text-xs">
                    {createdEvent.notificationAttempts.map((a, idx) => {
                      const deviceSuffix = a.deviceLabel ? ` · ${a.deviceLabel}` : '';
                      let statusLabel = '';
                      if (a.provider === 'inapp') {
                        statusLabel =
                          a.status === 'opened'
                            ? 'In-App: Opened by contact'
                            : a.status === 'delivered'
                              ? 'In-App: Delivered to device'
                              : 'In-App: Sent to NariShield inbox';
                      } else if (a.provider === 'fcm') {
                        statusLabel =
                          a.status === 'opened'
                            ? `Push${deviceSuffix}: Opened`
                            : a.status === 'delivered'
                              ? `Push${deviceSuffix}: Delivered to device`
                              : a.status === 'accepted'
                                ? `Push${deviceSuffix}: Accepted by push service`
                                : `Push${deviceSuffix}: ${safeFailureText(a.errorDetail)}`;
                      } else if (a.provider === 'email') {
                        statusLabel =
                          a.status === 'sent' || a.status === 'delivered'
                            ? `Email: Sent${a.contactEmail ? ` (${a.contactEmail})` : ''}`
                            : `Email: ${safeFailureText(a.errorDetail)}`;
                      } else if (a.provider === 'telegram') {
                        statusLabel =
                          a.status === 'sent' || a.status === 'delivered'
                            ? 'Telegram: Sent (with GPS pin)'
                            : `Telegram: ${safeFailureText(a.errorDetail)}`;
                      } else if (a.provider === 'twilio') {
                        statusLabel =
                          a.status === 'sent'
                            ? 'SMS: Accepted by carrier'
                            : `SMS: ${safeFailureText(a.errorDetail)}`;
                      } else {
                        statusLabel = safeFailureText(a.errorDetail) || 'Manual SMS / WhatsApp ready';
                      }

                      const statusColor =
                        a.status === 'failed'
                          ? 'text-signal'
                          : a.provider === 'mock' || a.status === 'accepted'
                            ? 'text-caution'
                            : 'text-safe';

                      return (
                        <li key={`${a.contactName}-${a.provider}-${idx}`} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-ink">
                              {a.contactName} <span className="font-normal text-muted">({a.relationship})</span>
                            </p>
                            <p className={`text-[11px] ${statusColor}`}>{statusLabel}</p>
                          </div>
                          {a.contactPhone && (
                            <div className="flex shrink-0 items-center gap-1.5">
                              <a
                                href={buildSmsHref(a.contactPhone, smsBody)}
                                className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 font-semibold text-ink transition-colors hover:border-plum hover:text-plum whitespace-nowrap"
                              >
                                <MessageSquare className="h-3.5 w-3.5" />
                                SMS
                              </a>
                              <a
                                href={buildWhatsAppHref(a.contactPhone, smsBody)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-safe/30 bg-safe-soft px-2.5 font-semibold text-safe transition-colors hover:bg-safe hover:text-white whitespace-nowrap"
                              >
                                <Send className="h-3.5 w-3.5" />
                                WA
                              </a>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              <div className="rounded-2xl border border-signal/25 bg-signal-soft p-4 text-sm">
                <p className="font-semibold text-signal">If you are in immediate danger, call directly</p>
                <div className="mt-3 flex flex-wrap justify-center gap-3">
                  <a
                    href="tel:112"
                    className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-signal px-4 py-2 text-xs font-semibold text-white hover:bg-signal-hover whitespace-nowrap"
                  >
                    <PhoneCall className="h-3.5 w-3.5" />
                    Call 112
                  </a>
                  <a
                    href="tel:1091"
                    className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-signal/35 bg-surface px-4 py-2 text-xs font-semibold text-signal hover:bg-signal-soft whitespace-nowrap"
                  >
                    <PhoneCall className="h-3.5 w-3.5" />
                    Call 1091
                  </a>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => onNavigate('history')}
                  className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-line bg-canvas px-5 py-2.5 text-sm font-semibold text-ink hover:bg-subtle"
                >
                  <History className="h-4 w-4" />
                  View History
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('home')}
                  className="min-h-[46px] rounded-xl border border-line px-5 py-2.5 text-sm font-semibold text-ink hover:bg-subtle"
                >
                  Back to Dashboard
                </button>
              </div>
            </div>
          );
        })()}

        {phase === 'error' && (
          <div className="space-y-6">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-caution-soft text-caution">
              <AlertTriangle className="h-8 w-8" />
            </div>
            <div>
              <h1 className="font-display text-2xl font-bold text-ink">Unable to send SOS</h1>
              <p className="mt-2 text-sm text-muted">{errorMsg}</p>
            </div>
            <div className="flex flex-wrap justify-center gap-3">
              <a
                href="tel:112"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-signal px-5 py-2.5 text-sm font-semibold text-white hover:bg-signal-hover"
              >
                <PhoneCall className="h-4 w-4" />
                Call 112 Now
              </a>
              <a
                href="tel:1091"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-line px-5 py-2.5 text-sm font-semibold text-ink hover:bg-subtle"
              >
                <PhoneCall className="h-4 w-4" />
                Call 1091
              </a>
            </div>
            <div className="grid gap-3 border-t border-line pt-4 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setPhase('confirm')}
                className="min-h-[44px] rounded-xl bg-plum px-5 py-2.5 text-sm font-semibold text-white hover:bg-plum-hover"
              >
                Try Again
              </button>
              <button
                type="button"
                onClick={() => onNavigate('history')}
                className="min-h-[44px] rounded-xl border border-line px-5 py-2.5 text-sm font-semibold text-ink hover:bg-subtle"
              >
                Open SOS History
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
