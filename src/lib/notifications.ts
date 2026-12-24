export interface MobileNotificationOptions {
  title: string;
  body: string;
  tag: string;
  urgent?: boolean;
  vibrate?: boolean;
  url?: string;
}

export async function showMobileNotification({
  title,
  body,
  tag,
  urgent = false,
  vibrate = true,
  url = '/?view=alerts',
}: MobileNotificationOptions): Promise<void> {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  const swOptions: NotificationOptions & {
    vibrate?: number[];
    renotify?: boolean;
    actions?: Array<{ action: string; title: string }>;
  } = {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag,
    renotify: true,
    requireInteraction: urgent,
    vibrate: vibrate ? (urgent ? [500, 150, 500, 150, 700] : [150, 80, 150]) : undefined,
    actions: [{ action: 'open_sos', title: 'Open SOS Details' }],
    data: { url },
  };

  // Android Chrome / installed PWAs require ServiceWorkerRegistration.showNotification()
  if ('serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, swOptions);
        return;
      }
    } catch {
      // Fall through to window Notification fallback
    }
  }

  try {
    new Notification(title, {
      body,
      icon: '/pwa-192x192.png',
      tag,
      requireInteraction: urgent,
    });
  } catch {
    // Ignore when browser forbids direct Notification construction
  }
}
