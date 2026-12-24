import { useState, useEffect, useCallback, type FormEvent } from 'react';
import { BellRing, Eye, EyeOff, LogOut, Smartphone, Trash2, Vibrate, Volume2, VolumeX } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import { playIncomingSosBurst } from '../lib/alertSound';
import { getInitials } from '../lib/geo';
import { showMobileNotification } from '../lib/notifications';
import {
  getStoredFcmToken,
  registerDeviceForPushNotifications,
  type PushRegistrationStatus,
} from '../lib/fcm';
import { ConfirmDialog } from './ui/Modal';
import { PWAInstallButton } from './ui/PWAInstallButton';
import type { MotionSensitivity, PushDeviceInfo, PushTone } from '../types';

interface ProfileViewProps {
  pushStatus?: PushRegistrationStatus | 'idle';
  fcmVapidConfigured?: boolean;
  fcmPermissionIssue?: boolean;
  onPushStatusChange?: (status: PushRegistrationStatus) => void;
  onNotify: (tone: 'success' | 'error' | 'info', text: string) => void;
}

export function ProfileView({
  pushStatus = 'idle',
  fcmVapidConfigured = false,
  fcmPermissionIssue = false,
  onPushStatusChange,
  onNotify,
}: ProfileViewProps) {
  const { user, updateProfile, changePassword, logout } = useAuth();
  const [logoutOpen, setLogoutOpen] = useState(false);

  const [name, setName] = useState(user?.name ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [countdown, setCountdown] = useState<3 | 5 | 10>(user?.countdownSeconds ?? 5);
  const [soundAlert, setSoundAlert] = useState(user?.soundAlert ?? true);
  const [shakeDetect, setShakeDetect] = useState(user?.shakeDetect ?? true);
  const [dropDetect, setDropDetect] = useState(user?.dropDetect ?? true);
  const [motionSensitivity, setMotionSensitivity] = useState<MotionSensitivity>(
    user?.motionSensitivity ?? 'balanced'
  );
  const [pushAlertsEnabled, setPushAlertsEnabled] = useState(user?.pushAlertsEnabled ?? true);
  const [pushTone, setPushTone] = useState<PushTone>(user?.pushTone ?? 'siren');
  const [pushVibrate, setPushVibrate] = useState(user?.pushVibrate ?? true);
  const [pushLockScreenDetails, setPushLockScreenDetails] = useState(user?.pushLockScreenDetails ?? true);
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileErr, setProfileErr] = useState('');

  const [devices, setDevices] = useState<PushDeviceInfo[]>([]);
  const [devicesLoading, setDevicesLoading] = useState(false);
  const [enablingPush, setEnablingPush] = useState(false);
  const [testingPush, setTestingPush] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [pwErr, setPwErr] = useState('');

  const loadDevices = useCallback(async () => {
    setDevicesLoading(true);
    try {
      const res = await apiRequest<{ success: boolean; devices: PushDeviceInfo[] }>('/api/notifications/devices');
      setDevices(res.devices ?? []);
    } catch {
      // Ignore quietly
    } finally {
      setDevicesLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user) {
      void loadDevices();
    }
  }, [user, loadDevices]);

  if (!user) return null;

  const hasPassword = user?.hasPassword !== false;
  const currentStoredToken = getStoredFcmToken();

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setProfileErr('');
    if (name.trim().length < 2) {
      setProfileErr('Full name must be at least 2 characters.');
      return;
    }
    const cleanPhone = phone.trim().replace(/[\s-]/g, '');
    const allowEmptyPhone = !user?.phone && cleanPhone === '';
    if (!allowEmptyPhone && !/^\+?[0-9]{7,15}$/.test(cleanPhone)) {
      setProfileErr('Enter a valid phone number (7–15 digits).');
      return;
    }
    setProfileBusy(true);
    try {
      await updateProfile({
        name: name.trim(),
        phone: cleanPhone,
        countdownSeconds: countdown,
        soundAlert,
        shakeDetect,
        dropDetect,
        motionSensitivity,
        pushAlertsEnabled,
        pushTone,
        pushVibrate,
        pushLockScreenDetails,
      });
      onNotify('success', 'Profile and safety preferences saved.');
    } catch (err) {
      setProfileErr(err instanceof Error ? err.message : 'Failed to save changes.');
    } finally {
      setProfileBusy(false);
    }
  };

  const handleRegisterCurrentDevice = async () => {
    setEnablingPush(true);
    try {
      const res = await registerDeviceForPushNotifications({ interactive: true });
      onPushStatusChange?.(res.status);
      if (res.status === 'registered') {
        onNotify('success', 'This device is now registered for background SOS push alerts.');
        await loadDevices();
      } else if (res.status === 'missing_vapid') {
        onNotify('info', 'Permission granted, but FIREBASE_VAPID_KEY must be added on the server for closed-app web push.');
      } else if (res.status === 'permission_denied') {
        onNotify('error', 'Notifications are blocked in your browser or OS settings.');
      } else {
        onNotify('info', 'Could not register background push on this browser.');
      }
    } finally {
      setEnablingPush(false);
    }
  };

  const handleRemoveDevice = async (deviceId: string) => {
    try {
      await apiRequest('/api/notifications/fcm-token', {
        method: 'DELETE',
        body: JSON.stringify({ deviceId }),
      });
      setDevices((prev) => prev.filter((d) => d.id !== deviceId));
      onNotify('info', 'Removed push registration for that device.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not remove device.');
    }
  };

  const handleTestPush = async () => {
    setTestingPush(true);
    playIncomingSosBurst(pushTone, pushVibrate);
    await showMobileNotification({
      title: pushLockScreenDetails ? 'Test Emergency Alert — NariShield' : 'NariShield Urgent Alert (Test)',
      body: pushLockScreenDetails
        ? 'High-priority emergency alert channel, sound, and vibration verified.'
        : 'Open NariShield securely to inspect alert details.',
      tag: `narishield-test-${Date.now()}`,
      urgent: true,
      vibrate: pushVibrate,
      url: '/?view=alerts',
    });

    try {
      const res = await apiRequest<{
        success: boolean;
        acceptedCount: number;
        message: string;
      }>('/api/notifications/test', { method: 'POST' });
      onNotify(res.acceptedCount > 0 ? 'success' : 'info', res.message);
      await loadDevices();
    } catch (err) {
      onNotify('info', err instanceof Error ? err.message : 'Played local emergency notification preview.');
    } finally {
      setTestingPush(false);
    }
  };

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setPwErr('');
    if (hasPassword && !currentPassword) {
      setPwErr('Enter both your current and new password.');
      return;
    }
    if (!newPassword) {
      setPwErr('Enter your new password.');
      return;
    }
    if (newPassword.length < 6) {
      setPwErr('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwErr('New passwords do not match.');
      return;
    }
    setPwBusy(true);
    try {
      await changePassword(hasPassword ? currentPassword : '', newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      onNotify('success', hasPassword ? 'Password updated.' : 'Backup password saved.');
    } catch (err) {
      setPwErr(err instanceof Error ? err.message : 'Could not update password.');
    } finally {
      setPwBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-medium text-muted">Account &amp; Safety Preferences</p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-ink">
            Profile &amp; Settings
          </h1>
        </div>
        <button
          type="button"
          onClick={() => setLogoutOpen(true)}
          className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-signal/35 px-4 py-2 text-sm font-semibold text-signal transition-colors hover:bg-signal-soft whitespace-nowrap"
        >
          <LogOut className="h-4 w-4" />
          Sign Out
        </button>
      </div>

      {/* User Summary */}
      <div className="flex items-center gap-4 rounded-2xl border border-line bg-surface p-6">
        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-plum-soft font-display text-lg font-bold text-plum">
          {getInitials(user.name)}
        </div>
        <div className="min-w-0">
          <h2 className="truncate font-display text-xl font-bold text-ink">{user.name}</h2>
          <p className="truncate text-sm text-muted">
            {user.email} · {user.googleLinked ? 'Google linked · ' : ''}Joined{' '}
            {new Date(user.createdAt).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}
          </p>
        </div>
      </div>

      {!user.phone && (
        <div className="rounded-2xl border border-caution/30 bg-caution-soft px-4 py-3 text-xs leading-relaxed text-ink">
          <strong className="font-semibold text-caution">Add your mobile number</strong> below so emergency contacts can reach you quickly after an SOS alert.
        </div>
      )}

      {/* Install PWA on Any Device */}
      <PWAInstallButton variant="card" />

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Profile & SOS Settings Form */}
        <form onSubmit={handleSaveProfile} className="space-y-5 rounded-2xl border border-line bg-surface p-6">
          <h2 className="font-display text-base font-bold text-ink">Personal details &amp; SOS timer</h2>

          <div>
            <label htmlFor="profile-name" className="mb-1.5 block text-xs font-semibold text-ink">
              Full name
            </label>
            <input
              id="profile-name"
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setProfileErr('');
              }}
              className="min-h-[44px] w-full rounded-xl border border-line bg-canvas px-4 text-sm text-ink focus:border-plum focus:bg-surface"
            />
          </div>

          <div>
            <label htmlFor="profile-phone" className="mb-1.5 block text-xs font-semibold text-ink">
              Phone number
            </label>
            <input
              id="profile-phone"
              type="tel"
              value={phone}
              onChange={(e) => {
                setPhone(e.target.value);
                setProfileErr('');
              }}
              className="min-h-[44px] w-full rounded-xl border border-line bg-canvas px-4 font-mono text-sm tabular-nums text-ink focus:border-plum focus:bg-surface"
            />
          </div>

          <div>
            <span className="mb-2 block text-xs font-semibold text-ink">SOS countdown duration</span>
            <div className="grid grid-cols-3 gap-2 rounded-xl bg-subtle p-1">
              {([3, 5, 10] as const).map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setCountdown(sec)}
                  className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors ${
                    countdown === sec ? 'bg-surface text-ink shadow-xs' : 'text-muted hover:text-ink'
                  }`}
                >
                  {sec} seconds
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setSoundAlert((v) => !v)}
            className="flex min-h-[50px] w-full items-center justify-between gap-3 rounded-xl border border-line bg-canvas px-4 py-3 text-left transition-colors hover:bg-subtle"
          >
            <div className="flex items-center gap-3">
              {soundAlert ? <Volume2 className="h-4 w-4 text-plum" /> : <VolumeX className="h-4 w-4 text-muted" />}
              <div>
                <p className="text-sm font-semibold text-ink">Countdown audio tone</p>
                <p className="text-xs text-muted">Play a soft beep each second during SOS countdown</p>
              </div>
            </div>
            <span className={`text-xs font-semibold ${soundAlert ? 'text-plum' : 'text-muted'}`}>
              {soundAlert ? 'On' : 'Off'}
            </span>
          </button>

          <div className="space-y-2.5 border-t border-line pt-4">
            <p className="text-xs font-semibold text-ink">Automatic motion triggers (always 5s countdown)</p>
            <button
              type="button"
              onClick={() => setShakeDetect((v) => !v)}
              className="flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl border border-line bg-canvas px-4 py-2.5 text-left transition-colors hover:bg-subtle"
            >
              <div className="flex items-center gap-3">
                <Smartphone className={`h-4 w-4 ${shakeDetect ? 'text-plum' : 'text-muted'}`} />
                <div>
                  <p className="text-sm font-semibold text-ink">Shake to trigger SOS</p>
                  <p className="text-xs text-muted">Detects rapid repeated shaking</p>
                </div>
              </div>
              <span className={`text-xs font-semibold ${shakeDetect ? 'text-plum' : 'text-muted'}`}>
                {shakeDetect ? 'On' : 'Off'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setDropDetect((v) => !v)}
              className="flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl border border-line bg-canvas px-4 py-2.5 text-left transition-colors hover:bg-subtle"
            >
              <div className="flex items-center gap-3">
                <Smartphone className={`h-4 w-4 ${dropDetect ? 'text-plum' : 'text-muted'}`} />
                <div>
                  <p className="text-sm font-semibold text-ink">Drop / impact to trigger SOS</p>
                  <p className="text-xs text-muted">Detects free-fall followed by a sudden impact</p>
                </div>
              </div>
              <span className={`text-xs font-semibold ${dropDetect ? 'text-plum' : 'text-muted'}`}>
                {dropDetect ? 'On' : 'Off'}
              </span>
            </button>

            <div className="grid grid-cols-3 gap-2 rounded-xl bg-subtle p-1">
              {(['low', 'balanced', 'high'] as const).map((level) => (
                <button
                  key={level}
                  type="button"
                  onClick={() => setMotionSensitivity(level)}
                  className={`min-h-[36px] rounded-lg text-xs font-semibold capitalize transition-colors ${
                    motionSensitivity === level ? 'bg-surface text-ink shadow-xs' : 'text-muted hover:text-ink'
                  }`}
                >
                  {level}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3 border-t border-line pt-4">
            <p className="text-xs font-semibold text-ink">Incoming SOS push behavior (when you receive alerts)</p>

            <button
              type="button"
              onClick={() => setPushAlertsEnabled((v) => !v)}
              className="flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl border border-line bg-canvas px-4 py-2.5 text-left transition-colors hover:bg-subtle"
            >
              <div className="flex items-center gap-3">
                <BellRing className={`h-4 w-4 ${pushAlertsEnabled ? 'text-signal' : 'text-muted'}`} />
                <div>
                  <p className="text-sm font-semibold text-ink">Receive background SOS pushes</p>
                  <p className="text-xs text-muted">Allow incoming alerts from contacts who trust you</p>
                </div>
              </div>
              <span className={`text-xs font-semibold ${pushAlertsEnabled ? 'text-plum' : 'text-muted'}`}>
                {pushAlertsEnabled ? 'On' : 'Paused'}
              </span>
            </button>

            <div>
              <span className="mb-1.5 block text-xs font-semibold text-ink">Emergency alert sound style</span>
              <div className="grid grid-cols-3 gap-2 rounded-xl bg-subtle p-1">
                {([
                  { id: 'siren', label: 'Siren' },
                  { id: 'urgent_chime', label: 'Urgent Chime' },
                  { id: 'gentle', label: 'Gentle' },
                ] as const).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setPushTone(opt.id);
                      playIncomingSosBurst(opt.id, pushVibrate);
                    }}
                    className={`min-h-[36px] rounded-lg px-2 text-xs font-semibold transition-colors ${
                      pushTone === opt.id ? 'bg-surface text-ink shadow-xs' : 'text-muted hover:text-ink'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setPushVibrate((v) => !v)}
              className="flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl border border-line bg-canvas px-4 py-2.5 text-left transition-colors hover:bg-subtle"
            >
              <div className="flex items-center gap-3">
                <Vibrate className={`h-4 w-4 ${pushVibrate ? 'text-plum' : 'text-muted'}`} />
                <div>
                  <p className="text-sm font-semibold text-ink">Emergency vibration pattern</p>
                  <p className="text-xs text-muted">Vibrate strongly on high-priority SOS notifications</p>
                </div>
              </div>
              <span className={`text-xs font-semibold ${pushVibrate ? 'text-plum' : 'text-muted'}`}>
                {pushVibrate ? 'On' : 'Off'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setPushLockScreenDetails((v) => !v)}
              className="flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl border border-line bg-canvas px-4 py-2.5 text-left transition-colors hover:bg-subtle"
            >
              <div className="flex items-center gap-3">
                {pushLockScreenDetails ? (
                  <Eye className="h-4 w-4 text-plum" />
                ) : (
                  <EyeOff className="h-4 w-4 text-muted" />
                )}
                <div>
                  <p className="text-sm font-semibold text-ink">Show sender &amp; location on lock screen</p>
                  <p className="text-xs text-muted">Turn off to hide private details until unlocked</p>
                </div>
              </div>
              <span className={`text-xs font-semibold ${pushLockScreenDetails ? 'text-plum' : 'text-muted'}`}>
                {pushLockScreenDetails ? 'Visible' : 'Hidden'}
              </span>
            </button>
          </div>

          {profileErr && <p className="text-xs font-medium text-signal">{profileErr}</p>}

          <button
            type="submit"
            disabled={profileBusy}
            className="min-h-[46px] w-full rounded-xl bg-plum px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-plum-hover disabled:opacity-60"
          >
            {profileBusy ? 'Saving...' : 'Save Preferences'}
          </button>
        </form>

        {/* Password Change / Set Backup Password Form */}
        <form onSubmit={handlePasswordSubmit} className="space-y-5 rounded-2xl border border-line bg-surface p-6">
          <div>
            <h2 className="font-display text-base font-bold text-ink">
              {hasPassword ? 'Change password' : 'Set a backup password'}
            </h2>
            {!hasPassword && (
              <p className="mt-1 text-xs leading-relaxed text-muted">
                You signed in with Google. Adding a backup password lets you sign in with email and password too.
              </p>
            )}
          </div>

          {hasPassword && (
            <div>
              <label htmlFor="pw-current" className="mb-1.5 block text-xs font-semibold text-ink">
                Current password
              </label>
              <input
                id="pw-current"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => {
                  setCurrentPassword(e.target.value);
                  setPwErr('');
                }}
                className="min-h-[44px] w-full rounded-xl border border-line bg-canvas px-4 text-sm text-ink focus:border-plum focus:bg-surface"
              />
            </div>
          )}

          <div>
            <label htmlFor="pw-new" className="mb-1.5 block text-xs font-semibold text-ink">
              {hasPassword ? 'New password' : 'Password'}
            </label>
            <input
              id="pw-new"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => {
                setNewPassword(e.target.value);
                setPwErr('');
              }}
              placeholder="Minimum 6 characters"
              className="min-h-[44px] w-full rounded-xl border border-line bg-canvas px-4 text-sm text-ink placeholder:text-muted/60 focus:border-plum focus:bg-surface"
            />
          </div>

          <div>
            <label htmlFor="pw-confirm" className="mb-1.5 block text-xs font-semibold text-ink">
              Confirm {hasPassword ? 'new ' : ''}password
            </label>
            <input
              id="pw-confirm"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                setPwErr('');
              }}
              className="min-h-[44px] w-full rounded-xl border border-line bg-canvas px-4 text-sm text-ink focus:border-plum focus:bg-surface"
            />
          </div>

          {pwErr && <p className="text-xs font-medium text-signal">{pwErr}</p>}

          <button
            type="submit"
            disabled={pwBusy}
            className="min-h-[46px] w-full rounded-xl border border-line bg-canvas px-5 py-2.5 text-sm font-semibold text-ink transition-colors hover:bg-subtle disabled:opacity-60"
          >
            {pwBusy ? 'Saving...' : hasPassword ? 'Update Password' : 'Save Backup Password'}
          </button>
        </form>
      </div>

      {/* Registered Push Devices & Diagnostics */}
      <div className="rounded-2xl border border-line bg-surface p-6 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-base font-bold text-ink">
              Registered Push Devices ({devices.length})
            </h2>
            <p className="text-xs text-muted">
              Each signed-in browser or Android phone registers its own encrypted FCM token so alerts arrive even when NariShield is closed.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {pushStatus !== 'registered' && (
              <button
                type="button"
                disabled={enablingPush}
                onClick={() => void handleRegisterCurrentDevice()}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-plum px-4 text-xs font-semibold text-white hover:bg-plum-hover disabled:opacity-60 whitespace-nowrap"
              >
                <BellRing className="h-3.5 w-3.5" />
                {enablingPush ? 'Enabling...' : 'Enable Push on This Device'}
              </button>
            )}
            <button
              type="button"
              disabled={testingPush}
              onClick={() => void handleTestPush()}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-line bg-canvas px-4 text-xs font-semibold text-ink hover:bg-subtle disabled:opacity-60 whitespace-nowrap"
            >
              <Volume2 className="h-3.5 w-3.5 text-signal" />
              {testingPush ? 'Testing...' : 'Test Emergency Notification'}
            </button>
          </div>
        </div>

        {(!fcmVapidConfigured || fcmPermissionIssue) && (
          <div className="rounded-xl border border-caution/30 bg-caution-soft px-4 py-3 text-xs leading-relaxed text-ink">
            {!fcmVapidConfigured
              ? 'Server Web Push certificate key (FIREBASE_VAPID_KEY) is not configured yet. Native Android tokens or browser permission previews still work.'
              : 'Server cloud messaging IAM permission needs to be enabled in Firebase Console / Google Cloud IAM for background FCM delivery.'}
          </div>
        )}

        {devicesLoading ? (
          <p className="text-xs text-muted">Loading registered devices...</p>
        ) : devices.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line px-4 py-4 text-xs text-muted">
            No active push devices registered yet for this account. Click &ldquo;Enable Push on This Device&rdquo; above to subscribe this phone or browser.
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {devices.map((dev) => {
              const isCurrent = Boolean(currentStoredToken && dev.tokenPreview === `...${currentStoredToken.slice(-8)}`);
              return (
                <div
                  key={dev.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-line bg-canvas px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink">
                      {dev.deviceLabel} {isCurrent ? '· This device' : ''}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-muted">
                      {dev.platform.toUpperCase()} · {dev.tokenPreview} · Last seen{' '}
                      {new Date(dev.lastSeenAt).toLocaleDateString()}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleRemoveDevice(dev.id)}
                    aria-label={`Remove ${dev.deviceLabel}`}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-signal-soft hover:text-signal"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={logoutOpen}
        title="Sign out of NariShield?"
        description="You will need to sign in again to manage trusted contacts or trigger synced SOS alerts."
        confirmLabel="Sign Out"
        tone="danger"
        onConfirm={logout}
        onClose={() => setLogoutOpen(false)}
      />
    </div>
  );
}
