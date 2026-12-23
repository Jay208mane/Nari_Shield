import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Home,
  ShieldAlert,
  Bell,
  Users,
  MapPin,
  PhoneCall,
  History,
  UserRound,
  LogOut,
  CheckCircle2,
  AlertCircle,
  Info,
  X,
} from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ApiError, apiRequest, getAuthToken } from './lib/api';
import { getCurrentCoords } from './lib/geo';
import { useMotionTrigger, requestMotionPermission, type MotionTriggerKind } from './hooks/useMotionTrigger';
import { BrandMark } from './components/ui/BrandMark';
import { ConfirmDialog } from './components/ui/Modal';
import { PWAInstallButton } from './components/ui/PWAInstallButton';
import { OfflineIndicator } from './components/ui/OfflineIndicator';
import { AuthViews } from './components/AuthViews';
import { HomeView } from './components/HomeView';
import { SOSView } from './components/SOSView';
import { AlertsView } from './components/AlertsView';
import { ContactsView } from './components/ContactsView';
import { LocationView } from './components/LocationView';
import { PoliceView } from './components/PoliceView';
import { HistoryView } from './components/HistoryView';
import { ProfileView } from './components/ProfileView';
import type { AuthView, EmergencyContact, GeoCoords, InAppAlert, SosEvent, ToastMessage, ViewId } from './types';

const SIDEBAR_NAV: Array<{ id: ViewId; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'Dashboard', icon: Home },
  { id: 'sos', label: 'SOS Alert', icon: ShieldAlert },
  { id: 'alerts', label: 'Alerts', icon: Bell },
  { id: 'contacts', label: 'Contacts', icon: Users },
  { id: 'location', label: 'My Location', icon: MapPin },
  { id: 'police', label: 'Police', icon: PhoneCall },
  { id: 'history', label: 'History', icon: History },
  { id: 'profile', label: 'Profile', icon: UserRound },
];

const MOBILE_TABS: Array<{ id: ViewId; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'contacts', label: 'Contacts', icon: Users },
  { id: 'sos', label: 'SOS', icon: ShieldAlert },
  { id: 'police', label: 'Police', icon: PhoneCall },
  { id: 'history', label: 'History', icon: History },
];

function ToastStack({
  toasts,
  onDismiss,
}: {
  toasts: ToastMessage[];
  onDismiss: (id: number) => void;
}) {
  if (toasts.length === 0) return null;
  return (
    <div
      className="fixed bottom-20 right-4 left-4 z-50 flex flex-col gap-2 sm:bottom-6 sm:left-auto sm:w-80"
      aria-live="polite"
    >
      {toasts.map((t) => {
        const Icon = t.tone === 'success' ? CheckCircle2 : t.tone === 'error' ? AlertCircle : Info;
        const iconColor = t.tone === 'success' ? 'text-safe' : t.tone === 'error' ? 'text-signal' : 'text-plum';
        return (
          <div
            key={t.id}
            className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-sm text-ink shadow-lg"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Icon className={`h-4 w-4 shrink-0 ${iconColor}`} />
              <span className="truncate font-medium">{t.text}</span>
            </div>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              aria-label="Dismiss notification"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-subtle hover:text-ink"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

function NariShieldShell() {
  const { user, logout } = useAuth();
  const [resetToken, setResetToken] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('resetToken')?.trim() ?? '';
  });
  const [authView, setAuthView] = useState<AuthView>(() => {
    if (typeof window === 'undefined') return 'welcome';
    return new URLSearchParams(window.location.search).get('resetToken') ? 'reset' : 'welcome';
  });
  const [activeView, setActiveView] = useState<ViewId>(() => {
    if (typeof window === 'undefined') return 'home';
    return new URLSearchParams(window.location.search).get('action') === 'sos' ? 'sos' : 'home';
  });
  const [logoutConfirm, setLogoutConfirm] = useState(false);

  const [contacts, setContacts] = useState<EmergencyContact[]>([]);
  const [contactsLoading, setContactsLoading] = useState(false);
  const [contactsError, setContactsError] = useState('');

  const [events, setEvents] = useState<SosEvent[]>([]);
  const [eventsLoading, setEventsLoading] = useState(false);
  const [eventsError, setEventsError] = useState('');

  const [incomingAlerts, setIncomingAlerts] = useState<InAppAlert[]>([]);
  const [incomingLoading, setIncomingLoading] = useState(false);
  const seenIncomingIdsRef = useRef<Set<string>>(new Set());
  const initialIncomingLoadedRef = useRef(false);

  const [coords, setCoords] = useState<GeoCoords | null>(null);
  const [locStatus, setLocStatus] = useState<'idle' | 'loading' | 'granted' | 'error'>('idle');
  const [locError, setLocError] = useState('');

  const [emailConfigured, setEmailConfigured] = useState(false);
  const [smsConfigured, setSmsConfigured] = useState(false);
  const [telegramConfigured, setTelegramConfigured] = useState(false);
  const [motionArmed, setMotionArmed] = useState(true);
  const [autoTrigger, setAutoTrigger] = useState<MotionTriggerKind | null>(null);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const toastIdRef = useRef(1);

  const notify = useCallback((tone: ToastMessage['tone'], text: string) => {
    const id = toastIdRef.current++;
    setToasts((prev) => [...prev.slice(-2), { id, tone, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const loadContacts = useCallback(async () => {
    setContactsLoading(true);
    setContactsError('');
    try {
      const res = await apiRequest<{ success: boolean; contacts: EmergencyContact[] }>('/api/contacts');
      setContacts(res.contacts);
    } catch (err) {
      setContactsError(err instanceof Error ? err.message : 'Failed to load contacts.');
    } finally {
      setContactsLoading(false);
    }
  }, []);

  const loadEvents = useCallback(async () => {
    setEventsLoading(true);
    setEventsError('');
    try {
      const res = await apiRequest<{ success: boolean; events: SosEvent[] }>('/api/sos/history');
      setEvents(res.events);
    } catch (err) {
      setEventsError(err instanceof Error ? err.message : 'Failed to load SOS history.');
    } finally {
      setEventsLoading(false);
    }
  }, []);

  const refreshLocation = useCallback(async () => {
    setLocStatus('loading');
    setLocError('');
    try {
      const c = await getCurrentCoords(false);
      setCoords(c);
      setLocStatus('granted');
    } catch (err) {
      setLocStatus('error');
      setLocError(err instanceof Error ? err.message : 'Location access unavailable.');
    }
  }, []);

  const triggerAutoSos = useCallback(
    (kind: MotionTriggerKind) => {
      if (activeView === 'sos') return;
      setAutoTrigger(kind);
      setActiveView('sos');
      notify('error', kind === 'drop' ? 'Drop detected — 5s SOS countdown started.' : 'Shake detected — 5s SOS countdown started.');
    },
    [activeView, notify]
  );

  const { listening: motionListening } = useMotionTrigger({
    enabled: Boolean(user) && motionArmed && activeView !== 'sos',
    shakeEnabled: Boolean(user?.shakeDetect),
    dropEnabled: Boolean(user?.dropDetect),
    sensitivity: user?.motionSensitivity ?? 'balanced',
    onTrigger: triggerAutoSos,
  });

  const handleEnableMotion = useCallback(async () => {
    const result = await requestMotionPermission();
    if (result === 'granted') {
      setMotionArmed(true);
      notify('success', 'Shake and drop detection armed.');
    } else if (result === 'unsupported') {
      notify('info', 'This device has no motion sensor — use Test Shake / Test Drop.');
    } else {
      notify('error', 'Motion sensor permission was denied in browser settings.');
    }
  }, [notify]);

  const handleEventUpdated = useCallback((updated: SosEvent) => {
    setEvents((prev) => prev.map((ev) => (ev.id === updated.id ? updated : ev)));
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.has('resetToken')) {
      params.delete('resetToken');
      const nextSearch = params.toString();
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', nextUrl);
    }
  }, []);

  const loadIncomingAlerts = useCallback(
    async (silent = false) => {
      if (!getAuthToken()) return;
      if (!silent) setIncomingLoading(true);
      try {
        const res = await apiRequest<{ success: boolean; alerts: InAppAlert[] }>('/api/alerts/incoming');
        if (!getAuthToken()) return;
        const next = res.alerts ?? [];
        setIncomingAlerts(next);

        if (initialIncomingLoadedRef.current) {
          for (const a of next) {
            if (!a.read && !seenIncomingIdsRef.current.has(a.id)) {
              const title =
                a.kind === 'sos'
                  ? `URGENT SOS from ${a.senderName}!`
                  : `Live location shared by ${a.senderName}`;
              notify(a.kind === 'sos' ? 'error' : 'info', title);
              if (
                typeof window !== 'undefined' &&
                'Notification' in window &&
                Notification.permission === 'granted'
              ) {
                try {
                  new Notification(title, {
                    body: a.note || `Tap NariShield Alerts to view ${a.senderName}'s location.`,
                  });
                } catch {
                  // Ignore notification display restrictions
                }
              }
            }
          }
        }
        seenIncomingIdsRef.current = new Set(next.map((a) => a.id));
        initialIncomingLoadedRef.current = true;
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          logout();
          notify('error', 'Your session expired. Please sign in again.');
        }
      } finally {
        if (!silent) setIncomingLoading(false);
      }
    },
    [notify, logout]
  );

  useEffect(() => {
    if (!user) {
      setContacts([]);
      setEvents([]);
      setIncomingAlerts([]);
      seenIncomingIdsRef.current = new Set();
      initialIncomingLoadedRef.current = false;
      setAutoTrigger(null);
      setActiveView('home');
      return;
    }
    void loadContacts();
    void loadEvents();
    void loadIncomingAlerts(false);
    void refreshLocation();
    void apiRequest<{ emailConfigured?: boolean; smsConfigured?: boolean; telegramConfigured?: boolean }>('/api/health')
      .then((h) => {
        setEmailConfigured(Boolean(h.emailConfigured));
        setSmsConfigured(Boolean(h.smsConfigured));
        setTelegramConfigured(Boolean(h.telegramConfigured));
      })
      .catch(() => {});

    const timer = window.setInterval(() => {
      void loadIncomingAlerts(true);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [user, loadContacts, loadEvents, loadIncomingAlerts, refreshLocation]);

  const unreadIncomingCount = incomingAlerts.filter((a) => !a.read).length;
  const activeIncomingSosCount = incomingAlerts.filter((a) => a.kind === 'sos' && a.status === 'active').length;

  if (!user) {
    return (
      <>
        <AuthViews
          view={authView}
          onChangeView={setAuthView}
          resetToken={resetToken}
          onResetTokenConsumed={() => setResetToken('')}
          onNotify={notify}
        />
        <OfflineIndicator />
        <ToastStack toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-canvas text-ink lg:flex">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-64 lg:shrink-0 lg:flex-col lg:justify-between lg:overflow-y-auto lg:scrollbar-none lg:border-r lg:border-line lg:bg-surface lg:p-5">
        <div>
          <button
            type="button"
            onClick={() => setActiveView('home')}
            className="mb-8 flex items-center gap-2.5 px-2 font-display text-lg font-bold tracking-tight text-ink"
          >
            <BrandMark className="h-7 w-7" />
            NariShield
          </button>

          <nav className="space-y-1" aria-label="Primary navigation">
            {SIDEBAR_NAV.map((item) => {
              const Icon = item.icon;
              const isActive = activeView === item.id;
              const isSos = item.id === 'sos';
              const isAlerts = item.id === 'alerts';
              const badgeCount = isAlerts ? unreadIncomingCount : 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveView(item.id)}
                  className={`flex min-h-[44px] w-full items-center justify-between gap-3 rounded-xl px-3.5 text-sm font-semibold transition-colors whitespace-nowrap ${
                    isActive
                      ? isSos
                        ? 'bg-signal text-white'
                        : 'bg-plum-soft text-plum'
                      : isSos
                        ? 'text-signal hover:bg-signal-soft'
                        : 'text-muted hover:bg-subtle hover:text-ink'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="h-4.5 w-4.5 shrink-0" />
                    {item.label}
                  </span>
                  {badgeCount > 0 && (
                    <span
                      className={`inline-flex min-w-[20px] items-center justify-center rounded-md px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
                        activeIncomingSosCount > 0 ? 'bg-signal text-white' : 'bg-plum text-white'
                      }`}
                    >
                      {badgeCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="border-t border-line pt-4">
          <div className="mb-3 px-2">
            <p className="truncate text-sm font-semibold text-ink">{user.name}</p>
            <p className="truncate text-xs text-muted">{user.email}</p>
          </div>
          <PWAInstallButton variant="sidebar" />
          <button
            type="button"
            onClick={() => setLogoutConfirm(true)}
            className="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 text-sm font-medium text-muted transition-colors hover:bg-signal-soft hover:text-signal"
          >
            <LogOut className="h-4 w-4" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Compact Header (56px) */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-line bg-surface/95 px-4 backdrop-blur-md lg:hidden">
        <button
          type="button"
          onClick={() => setActiveView('home')}
          className="flex items-center gap-2 font-display text-base font-bold text-ink whitespace-nowrap"
        >
          <BrandMark className="h-6 w-6" />
          NariShield
        </button>
        <div className="flex items-center gap-1">
          <PWAInstallButton variant="header-icon" />
          <button
            type="button"
            onClick={() => setActiveView('alerts')}
            aria-label="Incoming Alerts"
            className={`relative flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${
              activeView === 'alerts' ? 'bg-plum-soft text-plum' : 'text-muted hover:bg-subtle'
            }`}
          >
            <Bell className="h-5 w-5" />
            {unreadIncomingCount > 0 && (
              <span
                className={`absolute top-1.5 right-1.5 h-2.5 w-2.5 rounded-full ${
                  activeIncomingSosCount > 0 ? 'bg-signal animate-pulse' : 'bg-plum'
                }`}
              />
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveView('location')}
            aria-label="My Location"
            className={`flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${
              activeView === 'location' ? 'bg-plum-soft text-plum' : 'text-muted hover:bg-subtle'
            }`}
          >
            <MapPin className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => setActiveView('profile')}
            aria-label="Profile and Settings"
            className={`flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${
              activeView === 'profile' ? 'bg-plum-soft text-plum' : 'text-muted hover:bg-subtle'
            }`}
          >
            <UserRound className="h-5 w-5" />
          </button>
        </div>
      </header>

      {/* Main Content Canvas */}
      <main className="mx-auto w-full min-w-0 max-w-6xl flex-1 px-4 pb-24 pt-5 sm:px-6 sm:pt-6 lg:px-10 lg:pb-12 lg:pt-10">
        {activeView === 'home' && (
          <HomeView
            user={user}
            coords={coords}
            locStatus={locStatus}
            locError={locError}
            contacts={contacts}
            events={events}
            incomingAlerts={incomingAlerts}
            motionListening={motionListening}
            smsConfigured={smsConfigured}
            telegramConfigured={telegramConfigured}
            onEnableMotion={() => void handleEnableMotion()}
            onSimulateMotion={triggerAutoSos}
            onRefreshLocation={() => void refreshLocation()}
            onNavigate={setActiveView}
          />
        )}
        {activeView === 'sos' && (
          <SOSView
            user={user}
            contacts={contacts}
            initialCoords={coords}
            smsConfigured={smsConfigured}
            telegramConfigured={telegramConfigured}
            autoTrigger={autoTrigger}
            onAutoTriggerConsumed={() => setAutoTrigger(null)}
            onEventCreated={(ev) => setEvents((prev) => [ev, ...prev])}
            onEventUpdated={handleEventUpdated}
            onNavigate={setActiveView}
            onNotify={notify}
          />
        )}
        {activeView === 'alerts' && (
          <AlertsView
            alerts={incomingAlerts}
            loading={incomingLoading}
            onRefresh={() => void loadIncomingAlerts(false)}
            onAlertsChanged={setIncomingAlerts}
            onNotify={notify}
          />
        )}
        {activeView === 'contacts' && (
          <ContactsView
            userName={user.name}
            coords={coords}
            contacts={contacts}
            loading={contactsLoading}
            error={contactsError}
            emailConfigured={emailConfigured}
            telegramConfigured={telegramConfigured}
            onRefresh={() => void loadContacts()}
            onNotify={notify}
          />
        )}
        {activeView === 'location' && (
          <LocationView
            userName={user.name}
            contacts={contacts}
            coords={coords}
            status={locStatus}
            error={locError}
            emailConfigured={emailConfigured}
            telegramConfigured={telegramConfigured}
            onRefresh={() => void refreshLocation()}
            onCoordsUpdate={(c) => {
              setCoords(c);
              setLocStatus('granted');
              setLocError('');
            }}
            onNotify={notify}
          />
        )}
        {activeView === 'police' && <PoliceView initialCoords={coords} />}
        {activeView === 'history' && (
          <HistoryView
            userName={user.name}
            contacts={contacts}
            events={events}
            loading={eventsLoading}
            error={eventsError}
            onRefresh={() => void loadEvents()}
            onNotify={notify}
          />
        )}
        {activeView === 'profile' && <ProfileView onNotify={notify} />}
      </main>

      {/* Mobile Fixed Bottom Thumb-Zone Tab Bar (64px) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 backdrop-blur-md pb-safe lg:hidden"
      >
        <div className="grid h-16 grid-cols-5 items-center">
          {MOBILE_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeView === tab.id;
            const isSos = tab.id === 'sos';
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveView(tab.id)}
                className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors ${
                  isSos
                    ? active
                      ? 'text-signal'
                      : 'text-signal/85'
                    : active
                      ? 'text-plum'
                      : 'text-muted'
                }`}
              >
                <Icon className={`h-5 w-5 ${isSos && active ? 'scale-110' : ''}`} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <OfflineIndicator />
      <ToastStack toasts={toasts} onDismiss={dismissToast} />

      <ConfirmDialog
        open={logoutConfirm}
        title="Sign out of NariShield?"
        description="You will need to sign in again to manage trusted contacts or view SOS history."
        confirmLabel="Sign Out"
        tone="danger"
        onConfirm={() => {
          setLogoutConfirm(false);
          logout();
          notify('info', 'Signed out.');
        }}
        onClose={() => setLogoutConfirm(false)}
      />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <NariShieldShell />
    </AuthProvider>
  );
}
