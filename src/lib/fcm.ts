import { getMessaging, getToken, onMessage, isSupported, type Unsubscribe } from 'firebase/messaging';
import { apiRequest, getAuthToken } from './api';
import { resolveRuntimeFirebaseApp } from './firebase';
import { isNativeCapacitorAndroid, registerNativeAndroidPush } from './nativePush';

const STORED_FCM_TOKEN_KEY = 'narishield_fcm_token';

function detectDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Web Device';
  if (isNativeCapacitorAndroid()) return 'NariShield Android App';
  const ua = navigator.userAgent || '';
  const os = /Android/i.test(ua)
    ? 'Android'
    : /iPhone|iPad|iPod/i.test(ua)
      ? 'iOS'
      : /Windows/i.test(ua)
        ? 'Windows'
        : /Mac OS X/i.test(ua)
          ? 'macOS'
          : /Linux/i.test(ua)
            ? 'Linux'
            : 'Device';
  const browser = /Edg\//i.test(ua)
    ? 'Edge'
    : /Firefox\//i.test(ua)
      ? 'Firefox'
      : /Chrome\//i.test(ua)
        ? 'Chrome'
        : /Safari\//i.test(ua)
          ? 'Safari'
          : 'Browser';
  return `${browser} on ${os}`;
}

export function getStoredFcmToken(): string | null {
  try {
    return window.localStorage.getItem(STORED_FCM_TOKEN_KEY);
  } catch {
    return null;
  }
}

function saveStoredFcmToken(token: string | null) {
  try {
    if (token) window.localStorage.setItem(STORED_FCM_TOKEN_KEY, token);
    else window.localStorage.removeItem(STORED_FCM_TOKEN_KEY);
  } catch {
    // Ignore storage errors
  }
}

export type PushRegistrationStatus =
  | 'registered'
  | 'permission_default'
  | 'permission_denied'
  | 'missing_vapid'
  | 'unsupported'
  | 'error';

export async function registerDeviceForPushNotifications(options?: {
  interactive?: boolean;
  onAlertOpened?: (alertId: string) => void;
  onForegroundPush?: (payload: Record<string, unknown>) => void;
}): Promise<{ status: PushRegistrationStatus; registered: boolean }> {
  if (typeof window === 'undefined') {
    return { status: 'unsupported', registered: false };
  }

  if (isNativeCapacitorAndroid()) {
    const res = await registerNativeAndroidPush({
      interactive: options?.interactive,
      onToken: async (token) => {
        saveStoredFcmToken(token);
        await apiRequest('/api/notifications/fcm-token', {
          method: 'POST',
          body: JSON.stringify({
            token,
            platform: 'android',
            deviceLabel: detectDeviceLabel(),
          }),
        });
      },
      onForegroundPush: options?.onForegroundPush,
      onAlertOpened: options?.onAlertOpened,
    });
    if (res.registered) return { status: 'registered', registered: true };
    if (res.permission === 'denied') return { status: 'permission_denied', registered: false };
    if (res.permission === 'default') return { status: 'permission_default', registered: false };
    return { status: 'unsupported', registered: false };
  }

  if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    return { status: 'unsupported', registered: false };
  }

  let perm = Notification.permission;
  if (perm === 'default' && options?.interactive) {
    perm = await Notification.requestPermission();
  }
  if (perm === 'denied') {
    return { status: 'permission_denied', registered: false };
  }
  if (perm !== 'granted') {
    return { status: 'permission_default', registered: false };
  }

  try {
    const supported = await isSupported().catch(() => false);
    if (!supported) {
      return { status: 'unsupported', registered: false };
    }

    const fb = await resolveRuntimeFirebaseApp();
    if (!fb.vapidKey) {
      return { status: 'missing_vapid', registered: false };
    }

    const swReg = await Promise.race<ServiceWorkerRegistration | null>([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 6000)),
    ]);

    if (!swReg) {
      return { status: 'error', registered: false };
    }

    const messaging = getMessaging(fb.app);
    const token = await getToken(messaging, {
      vapidKey: fb.vapidKey,
      serviceWorkerRegistration: swReg,
    });

    if (!token) {
      return { status: 'error', registered: false };
    }

    saveStoredFcmToken(token);
    await apiRequest('/api/notifications/fcm-token', {
      method: 'POST',
      body: JSON.stringify({
        token,
        platform: 'web',
        deviceLabel: detectDeviceLabel(),
      }),
    });

    return { status: 'registered', registered: true };
  } catch {
    return { status: 'error', registered: false };
  }
}

export async function subscribeForegroundFcmMessages(
  callback: (data: Record<string, string>) => void
): Promise<Unsubscribe | null> {
  if (typeof window === 'undefined' || isNativeCapacitorAndroid()) return null;
  try {
    const supported = await isSupported().catch(() => false);
    if (!supported) return null;
    const fb = await resolveRuntimeFirebaseApp();
    if (!fb.vapidKey) return null;
    const messaging = getMessaging(fb.app);
    return onMessage(messaging, (payload) => {
      const data = (payload.data ?? {}) as Record<string, string>;
      callback(data);
    });
  } catch {
    return null;
  }
}

export async function unregisterCurrentDevicePushToken(): Promise<void> {
  const token = getStoredFcmToken();
  saveStoredFcmToken(null);
  if (!token || !getAuthToken()) return;
  try {
    await apiRequest('/api/notifications/fcm-token', {
      method: 'DELETE',
      body: JSON.stringify({ token }),
    });
  } catch {
    // Non-fatal on logout
  }
}
