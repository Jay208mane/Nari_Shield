// Runtime Capacitor Android PushNotifications bridge.
// Operates cleanly when packaged via Capacitor Android without requiring native SDK imports in web builds.

interface CapacitorPushPlugin {
  checkPermissions?: () => Promise<{ receive: 'prompt' | 'prompt-with-rationale' | 'granted' | 'denied' }>;
  requestPermissions?: () => Promise<{ receive: 'prompt' | 'prompt-with-rationale' | 'granted' | 'denied' }>;
  register?: () => Promise<void>;
  createChannel?: (channel: {
    id: string;
    name: string;
    description?: string;
    importance: 1 | 2 | 3 | 4 | 5;
    visibility?: -1 | 0 | 1;
    sound?: string;
    vibration?: boolean;
    lights?: boolean;
    lightColor?: string;
  }) => Promise<void>;
  addListener?: (
    eventName: string,
    cb: (data: any) => void
  ) => Promise<{ remove: () => Promise<void> }>;
}

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: {
    PushNotifications?: CapacitorPushPlugin;
  };
}

function getCapacitor(): CapacitorGlobal | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
  return cap ?? null;
}

export function isNativeCapacitorAndroid(): boolean {
  const cap = getCapacitor();
  return Boolean(cap?.isNativePlatform?.() && cap.getPlatform?.() === 'android');
}

export async function registerNativeAndroidPush(params: {
  interactive?: boolean;
  onToken: (token: string) => Promise<void>;
  onForegroundPush?: (payload: Record<string, unknown>) => void;
  onAlertOpened?: (alertId: string) => void;
}): Promise<{
  registered: boolean;
  permission: 'granted' | 'denied' | 'default' | 'unsupported';
}> {
  const cap = getCapacitor();
  const plugin = cap?.Plugins?.PushNotifications;
  if (!isNativeCapacitorAndroid() || !plugin) {
    return { registered: false, permission: 'unsupported' };
  }

  try {
    // Configure high-importance emergency notification channel on Android 8+ (API 26+)
    if (typeof plugin.createChannel === 'function') {
      await plugin.createChannel({
        id: 'narishield_sos_urgent',
        name: 'Emergency SOS Alerts',
        description: 'Urgent SOS emergency alerts from trusted NariShield contacts',
        importance: 5, // IMPORTANCE_HIGH
        visibility: 1, // VISIBILITY_PUBLIC (shown on lock screen unless user hides details)
        sound: 'narishield_sos',
        vibration: true,
        lights: true,
        lightColor: '#C62828',
      });
      await plugin.createChannel({
        id: 'narishield_updates',
        name: 'Live Location Updates',
        description: 'Live location shares from trusted contacts',
        importance: 4,
        visibility: 0,
        vibration: true,
      });
    }

    let perm = await plugin.checkPermissions?.();
    if (perm?.receive !== 'granted') {
      if (!params.interactive) {
        return {
          registered: false,
          permission: perm?.receive === 'denied' ? 'denied' : 'default',
        };
      }
      perm = await plugin.requestPermissions?.();
    }

    if (perm?.receive !== 'granted') {
      return {
        registered: false,
        permission: perm?.receive === 'denied' ? 'denied' : 'default',
      };
    }

    if (typeof plugin.addListener === 'function') {
      await plugin.addListener('registration', (ev: { value?: string }) => {
        if (ev?.value) {
          void params.onToken(ev.value);
        }
      });
      await plugin.addListener('pushNotificationReceived', (notif: { data?: Record<string, unknown> }) => {
        params.onForegroundPush?.(notif?.data || {});
      });
      await plugin.addListener(
        'pushNotificationActionPerformed',
        (action: { notification?: { data?: { alertId?: string } } }) => {
          const alertId = action?.notification?.data?.alertId;
          if (alertId) params.onAlertOpened?.(alertId);
        }
      );
    }

    await plugin.register?.();
    return { registered: true, permission: 'granted' };
  } catch {
    return { registered: false, permission: 'default' };
  }
}
