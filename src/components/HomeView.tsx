import {
  ShieldAlert,
  Users,
  MapPin,
  PhoneCall,
  History,
  ChevronRight,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  MessageSquare,
  Smartphone,
} from 'lucide-react';
import { formatCoord, getInitials } from '../lib/geo';
import { buildSmsHref, buildSosMessage, getEventContactPhones } from '../lib/sms';
import type { EmergencyContact, GeoCoords, InAppAlert, SosEvent, User, ViewId } from '../types';

interface HomeViewProps {
  user: User;
  coords: GeoCoords | null;
  locStatus: 'idle' | 'loading' | 'granted' | 'error';
  locError: string;
  contacts: EmergencyContact[];
  events: SosEvent[];
  incomingAlerts?: InAppAlert[];
  motionListening: boolean;
  smsConfigured: boolean;
  telegramConfigured: boolean;
  onEnableMotion: () => void;
  onSimulateMotion: (kind: 'shake' | 'drop') => void;
  onRefreshLocation: () => void;
  onNavigate: (view: ViewId) => void;
}

const HELPLINES = [
  { number: '112', label: 'National Emergency', note: 'Police, fire & ambulance' },
  { number: '1091', label: 'Women Helpline', note: '24/7 police support' },
  { number: '181', label: 'Women Distress', note: 'Crisis & counselling' },
];

export function HomeView({
  user,
  coords,
  locStatus,
  locError,
  contacts,
  events,
  incomingAlerts = [],
  motionListening,
  smsConfigured,
  telegramConfigured,
  onEnableMotion,
  onSimulateMotion,
  onRefreshLocation,
  onNavigate,
}: HomeViewProps) {
  const firstName = user.name.trim().split(/\s+/)[0] || 'there';
  const activeEvent = events.find((e) => e.status === 'active');
  const activeIncomingSos = incomingAlerts.find((a) => a.kind === 'sos' && a.status === 'active');
  const telegramLinkedCount = contacts.filter((c) => c.telegramStatus === 'connected').length;

  return (
    <div className="space-y-8">
      {/* Greeting & GPS Readiness */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-medium text-muted">Personal Safety Dashboard</p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-ink">
            Hello, {firstName}
          </h1>
        </div>

        <div className="flex max-w-full min-w-0 items-center gap-3 rounded-xl border border-line bg-surface px-4 py-2.5 text-xs">
          <MapPin
            className={`h-4 w-4 shrink-0 ${
              locStatus === 'granted' ? 'text-safe' : locStatus === 'error' ? 'text-signal' : 'text-caution'
            }`}
          />
          <div className="min-w-0 flex-1 truncate">
            {locStatus === 'loading' && <span className="text-muted">Checking location...</span>}
            {locStatus === 'granted' && coords && (
              <span className="font-mono font-medium tabular-nums text-ink">
                {formatCoord(coords.latitude)}, {formatCoord(coords.longitude)}
              </span>
            )}
            {locStatus === 'error' && (
              <span className="text-signal" title={locError}>
                Location unavailable
              </span>
            )}
            {locStatus === 'idle' && <span className="text-muted">Location not checked</span>}
          </div>
          <button
            type="button"
            onClick={onRefreshLocation}
            disabled={locStatus === 'loading'}
            aria-label="Refresh GPS location"
            className="ml-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-plum transition-colors hover:bg-plum-soft disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${locStatus === 'loading' ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Incoming Active SOS Banner from someone who added you */}
      {activeIncomingSos && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-2xl border border-signal bg-signal text-white p-5 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
            <div>
              <p className="text-sm font-bold">
                URGENT: {activeIncomingSos.senderName} triggered an SOS!
              </p>
              <p className="mt-0.5 text-xs text-white/90">
                Listed as {activeIncomingSos.relationship}
                {activeIncomingSos.location.available &&
                activeIncomingSos.location.latitude != null &&
                activeIncomingSos.location.longitude != null
                  ? ` · ${formatCoord(activeIncomingSos.location.latitude)}, ${formatCoord(activeIncomingSos.location.longitude)}`
                  : ' · Location pending'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {activeIncomingSos.location.available &&
              activeIncomingSos.location.latitude != null &&
              activeIncomingSos.location.longitude != null && (
                <a
                  href={`https://www.google.com/maps?q=${activeIncomingSos.location.latitude},${activeIncomingSos.location.longitude}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[38px] items-center rounded-xl bg-white px-4 text-xs font-bold text-signal hover:bg-white/90 whitespace-nowrap"
                >
                  Open Live Map
                </a>
              )}
            <button
              type="button"
              onClick={() => onNavigate('alerts')}
              className="inline-flex min-h-[38px] items-center rounded-xl border border-white/40 px-4 text-xs font-semibold text-white hover:bg-white/10 whitespace-nowrap"
            >
              View Alerts
            </button>
          </div>
        </div>
      )}

      {/* Active SOS Alert Banner (only shown when a real active event exists) */}
      {activeEvent && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-2xl border border-signal/35 bg-signal-soft p-5 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-signal" />
            <div>
              <p className="text-sm font-semibold text-signal">Active SOS alert recorded</p>
              <p className="mt-0.5 text-xs text-ink/80">
                Started {new Date(activeEvent.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                {' · '}
                {activeEvent.notificationAttempts.length} contact(s) alerted
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={buildSmsHref(
                getEventContactPhones(activeEvent, contacts),
                buildSosMessage({
                  userName: user.name,
                  note: activeEvent.note,
                  location: activeEvent.location,
                })
              )}
              className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border border-signal/35 bg-surface px-4 py-2 text-xs font-semibold text-signal transition-colors hover:bg-signal-soft whitespace-nowrap"
            >
              <MessageSquare className="h-3.5 w-3.5" />
              Send Alert SMS
            </a>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="min-h-[40px] shrink-0 rounded-xl bg-signal px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-signal-hover whitespace-nowrap"
            >
              Manage Alert
            </button>
          </div>
        </div>
      )}

      {/* Primary Hero Grid: Dominant SOS Anchor + Quick Helplines */}
      <div className="grid items-stretch gap-6 lg:grid-cols-12">
        <div className="flex flex-col justify-between rounded-3xl bg-signal p-7 text-white sm:p-8 lg:col-span-7">
          <div>
            <p className="text-xs font-medium text-white/80">
              Emergency Dispatch · {user.countdownSeconds}-second cancelable countdown
            </p>
            <h2 className="mt-2 font-display text-2xl font-bold tracking-tight sm:text-3xl">
              Need immediate help?
            </h2>
            <p className="mt-2 max-w-md text-sm leading-relaxed text-white/85">
              Trigger an SOS alert to record an emergency incident, attach your current GPS coordinates,
              and alert your {contacts.length} trusted contact{contacts.length === 1 ? '' : 's'}.
            </p>
          </div>

          <div className="mt-8 flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => onNavigate('sos')}
              className="inline-flex min-h-[54px] items-center gap-3 rounded-2xl bg-white px-7 py-3.5 font-display text-base font-bold text-signal transition-transform hover:bg-white/95 active:scale-[0.98] whitespace-nowrap"
            >
              <ShieldAlert className="h-5 w-5" />
              Trigger SOS Alert
            </button>
            <button
              type="button"
              onClick={() => onNavigate('location')}
              className="inline-flex min-h-[54px] items-center gap-2 rounded-2xl border border-white/30 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-white/10 whitespace-nowrap"
            >
              <MapPin className="h-4 w-4" />
              Share Location
            </button>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-3xl border border-line bg-surface p-6 lg:col-span-5">
          <div>
            <h2 className="font-display text-base font-bold text-ink">Emergency helplines</h2>
            <p className="mt-1 text-xs text-muted">Direct voice dial — works even without internet.</p>
          </div>
          <div className="mt-5 divide-y divide-line">
            {HELPLINES.map((line) => (
              <a
                key={line.number}
                href={`tel:${line.number}`}
                className="group flex min-h-[58px] items-center justify-between gap-4 py-3 transition-colors hover:text-plum"
              >
                <div>
                  <p className="text-sm font-semibold text-ink group-hover:text-plum">{line.label}</p>
                  <p className="text-xs text-muted">{line.note}</p>
                </div>
                <span className="inline-flex items-center gap-2 font-mono text-lg font-semibold tabular-nums text-signal">
                  <PhoneCall className="h-4 w-4" />
                  {line.number}
                </span>
              </a>
            ))}
          </div>
        </div>
      </div>

      {/* Shake & Drop Automatic SOS Guard */}
      <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-plum-soft text-plum">
              <Smartphone className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold text-ink">
                Shake &amp; drop auto-SOS
              </h2>
              <p className="mt-0.5 text-xs leading-relaxed text-muted">
                {user.shakeDetect || user.dropDetect
                  ? `${user.shakeDetect ? 'Shake' : ''}${user.shakeDetect && user.dropDetect ? ' & ' : ''}${user.dropDetect ? 'Drop' : ''} detection starts a 5-second countdown automatically (${motionListening ? 'active on this device' : 'tap Enable on mobile sensors'}).`
                  : 'Both shake and drop detection are currently turned off in Profile settings.'}
                {' · '}
                {telegramConfigured
                  ? telegramLinkedCount > 0
                    ? `Free Telegram alerts ready (${telegramLinkedCount}/${contacts.length} linked)`
                    : 'Telegram bot ready (link contact Chat IDs)'
                  : smsConfigured
                    ? 'Direct Twilio SMS ready'
                    : 'SMS & WhatsApp fallback active (set Telegram bot for free auto-alerts)'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!motionListening && (user.shakeDetect || user.dropDetect) && (
              <button
                type="button"
                onClick={onEnableMotion}
                className="min-h-[40px] rounded-xl bg-plum px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-plum-hover whitespace-nowrap"
              >
                Enable Sensors
              </button>
            )}
            <button
              type="button"
              onClick={() => onSimulateMotion('shake')}
              className="min-h-[40px] rounded-xl border border-line bg-canvas px-3.5 py-2 text-xs font-semibold text-ink transition-colors hover:bg-subtle whitespace-nowrap"
            >
              Test Shake
            </button>
            <button
              type="button"
              onClick={() => onSimulateMotion('drop')}
              className="min-h-[40px] rounded-xl border border-line bg-canvas px-3.5 py-2 text-xs font-semibold text-ink transition-colors hover:bg-subtle whitespace-nowrap"
            >
              Test Drop
            </button>
          </div>
        </div>
      </section>

      {/* Quick Actions Grid */}
      <section aria-labelledby="tools-heading">
        <h2 id="tools-heading" className="mb-4 font-display text-base font-bold text-ink">
          Safety tools
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              id: 'contacts' as ViewId,
              icon: Users,
              title: 'Trusted Contacts',
              meta: `${contacts.length} saved`,
              desc: 'Add or edit people notified during an SOS.',
            },
            {
              id: 'location' as ViewId,
              icon: MapPin,
              title: 'Share Location',
              meta: coords ? 'GPS ready' : 'Check access',
              desc: 'View coordinates, accuracy, and map links.',
            },
            {
              id: 'police' as ViewId,
              icon: PhoneCall,
              title: 'Police Assistance',
              meta: 'Within 5 km',
              desc: 'Find nearby police stations and directions.',
            },
            {
              id: 'history' as ViewId,
              icon: History,
              title: 'SOS History',
              meta: `${events.length} recorded`,
              desc: 'Review or resolve past emergency events.',
            },
          ].map((tool) => {
            const Icon = tool.icon;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => onNavigate(tool.id)}
                className="group flex flex-col justify-between rounded-2xl border border-line bg-surface p-5 text-left transition-colors hover:border-plum/45 hover:bg-plum-soft/30"
              >
                <div>
                  <div className="mb-4 flex items-center justify-between">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-subtle text-plum transition-colors group-hover:bg-plum group-hover:text-white">
                      <Icon className="h-5 w-5" />
                    </div>
                    <ChevronRight className="h-4 w-4 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-plum" />
                  </div>
                  <p className="text-xs font-medium text-muted">{tool.meta}</p>
                  <h3 className="mt-1 font-display text-base font-semibold text-ink">{tool.title}</h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-muted">{tool.desc}</p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Bottom 2-column Summary: Trusted Circle & Readiness */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-line bg-surface p-6">
          <div className="mb-4 flex items-center justify-between gap-4">
            <h2 className="font-display text-base font-bold text-ink">Trusted circle</h2>
            <button
              type="button"
              onClick={() => onNavigate('contacts')}
              className="text-xs font-semibold text-plum hover:underline whitespace-nowrap"
            >
              Manage all
            </button>
          </div>
          {contacts.length === 0 ? (
            <div className="rounded-xl bg-subtle/70 p-5 text-center">
              <p className="text-sm font-medium text-ink">No emergency contacts yet</p>
              <p className="mt-1 text-xs text-muted">
                Add at least one trusted person so alerts reach someone immediately.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('contacts')}
                className="mt-4 min-h-[40px] rounded-xl bg-plum px-4 py-2 text-xs font-semibold text-white hover:bg-plum-hover"
              >
                Add Contact
              </button>
            </div>
          ) : (
            <div className="divide-y divide-line">
              {contacts.slice(0, 4).map((c) => (
                <div key={c.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-plum-soft text-xs font-bold text-plum">
                      {getInitials(c.name)}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-ink">{c.name}</p>
                      <p className="truncate text-xs text-muted">
                        {c.relationship} · <span className="font-mono tabular-nums">{c.phone}</span>
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <a
                      href={buildSmsHref(
                        c.phone,
                        buildSosMessage({
                          userName: user.name,
                          location: coords
                            ? { available: true, latitude: coords.latitude, longitude: coords.longitude, accuracy: coords.accuracy }
                            : { available: false, latitude: null, longitude: null },
                        })
                      )}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line text-plum transition-colors hover:bg-plum-soft"
                      aria-label={`Send SMS to ${c.name}`}
                      title="Open SMS in Messages app"
                    >
                      <MessageSquare className="h-4 w-4" />
                    </a>
                    <a
                      href={`tel:${c.phone}`}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line text-muted transition-colors hover:border-plum hover:text-plum"
                      aria-label={`Call ${c.name}`}
                    >
                      <PhoneCall className="h-4 w-4" />
                    </a>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-line bg-surface p-6">
          <h2 className="mb-4 font-display text-base font-bold text-ink">Safety readiness</h2>
          <div className="space-y-3.5 text-sm">
            {[
              {
                done: contacts.length > 0,
                label: 'Trusted contact saved',
                hint: contacts.length > 0 ? `${contacts.length} ready to notify` : 'Add a contact in Trusted Contacts',
              },
              {
                done: locStatus === 'granted',
                label: 'Browser location access enabled',
                hint: locStatus === 'granted' ? 'Coordinates attach automatically to SOS' : 'Click refresh above to allow GPS',
              },
              {
                done: Boolean(user.phone),
                label: 'Profile phone number on file',
                hint: user.phone,
              },
            ].map((item) => (
              <div key={item.label} className="flex items-start gap-3">
                <CheckCircle2
                  className={`mt-0.5 h-5 w-5 shrink-0 ${item.done ? 'text-safe' : 'text-line'}`}
                />
                <div>
                  <p className="font-medium text-ink">{item.label}</p>
                  <p className="text-xs text-muted">{item.hint}</p>
                </div>
              </div>
            ))}
          </div>
          <p className="mt-5 border-t border-line pt-4 text-xs leading-relaxed text-muted">
            When traveling alone, share your live Google Maps link with a trusted contact and keep
            your emergency list current.
          </p>
        </div>
      </div>
    </div>
  );
}
