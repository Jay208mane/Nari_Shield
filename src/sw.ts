import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst, NetworkOnly } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';

interface SwNotificationAction {
  action: string;
  title: string;
}

interface SwExtendedNotificationOptions extends NotificationOptions {
  vibrate?: number[];
  renotify?: boolean;
  actions?: SwNotificationAction[];
}

interface SwWindowClient {
  url: string;
  focused?: boolean;
  focus: () => Promise<SwWindowClient>;
  postMessage: (message: unknown) => void;
}

interface SwExtendableEvent extends Event {
  waitUntil: (promise: Promise<unknown>) => void;
}

interface SwPushEvent extends SwExtendableEvent {
  data?: {
    json: () => unknown;
    text: () => string;
  } | null;
}

interface SwNotificationEvent extends SwExtendableEvent {
  action: string;
  notification: Notification & {
    data?: Record<string, unknown>;
    close: () => void;
  };
}

interface SwGlobalScope {
  __WB_MANIFEST?: Array<{ url: string; revision: string | null }>;
  location: Location;
  skipWaiting: () => Promise<void>;
  clients: {
    claim: () => Promise<void>;
    matchAll: (opts: { type: 'window'; includeUncontrolled: boolean }) => Promise<SwWindowClient[]>;
    openWindow: (url: string) => Promise<SwWindowClient | null>;
  };
  registration: {
    showNotification: (title: string, options?: SwExtendedNotificationOptions) => Promise<void>;
  };
  addEventListener: (type: string, listener: (event: any) => void) => void;
}

declare global {
  interface Window {
    __WB_MANIFEST?: Array<{ url: string; revision: string | null }>;
  }
}

const sw = self as unknown as SwGlobalScope;

// Workbox PWA precaching + runtime caching (single Workbox injection point below)
const manifestEntries = self.__WB_MANIFEST ?? [];
cleanupOutdatedCaches();
if (manifestEntries.length > 0) {
  precacheAndRoute(manifestEntries);
  try {
    registerRoute(
      new NavigationRoute(createHandlerBoundToURL('/index.html'), {
        denylist: [/^\/api\//],
      })
    );
  } catch {
    // Fallback cleanly when index.html is not in dev precache manifest
  }
}

registerRoute(/^\/api\/.*/i, new NetworkOnly());
registerRoute(
  /^https:\/\/fonts\.googleapis\.com\/.*/i,
  new CacheFirst({
    cacheName: 'google-fonts-cache',
    plugins: [
      new ExpirationPlugin({ maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  })
);
registerRoute(
  /^https:\/\/fonts\.gstatic\.com\/.*/i,
  new CacheFirst({
    cacheName: 'gstatic-fonts-cache',
    plugins: [
      new ExpirationPlugin({ maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  })
);

sw.addEventListener('install', () => {
  void sw.skipWaiting();
});

sw.addEventListener('activate', (event: SwExtendableEvent) => {
  event.waitUntil(sw.clients.claim());
});

interface ParsedPushPayload {
  title: string;
  body: string;
  alertId: string;
  ackToken: string;
  kind: string;
  senderName: string;
  url: string;
  mapUrl: string;
  tone: string;
  urgent: boolean;
  vibrate: boolean;
  time: string;
}

function parseFcmPushPayload(raw: unknown): ParsedPushPayload {
  const obj = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const data =
    typeof obj.data === 'object' && obj.data !== null
      ? (obj.data as Record<string, unknown>)
      : obj;
  const notif =
    typeof obj.notification === 'object' && obj.notification !== null
      ? (obj.notification as Record<string, unknown>)
      : {};

  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const kind = str(data.kind) || 'sos';
  const senderName = str(data.senderName) || 'Trusted contact';
  const alertId = str(data.alertId);
  const ackToken = str(data.ackToken);
  const url = str(data.url) || (alertId ? `/?view=alerts&alertId=${encodeURIComponent(alertId)}` : '/?view=alerts');
  const mapUrl = str(data.mapUrl);
  const tone = str(data.tone) || 'siren';
  const urgent = str(data.urgent) !== '0' && (kind === 'sos' || kind === 'test');
  const vibrate = str(data.vibrate) !== '0';
  const time = str(data.time);

  const title =
    str(data.title) ||
    str(notif.title) ||
    (urgent ? `URGENT SOS from ${senderName}` : `Alert from ${senderName}`);
  const body =
    str(data.body) ||
    str(notif.body) ||
    'Tap to open NariShield SOS details and available location.';

  return { title, body, alertId, ackToken, kind, senderName, url, mapUrl, tone, urgent, vibrate, time };
}

async function sendAckStage(ackToken: string, stage: 'delivered' | 'opened'): Promise<void> {
  if (!ackToken) return;
  try {
    await fetch('/api/alerts/push-ack', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ackToken, stage }),
      keepalive: true,
    });
  } catch {
    // Ignore transient offline ack failure
  }
}

sw.addEventListener('push', (event: SwPushEvent) => {
  if (!event.data) return;

  let rawJson: unknown = {};
  try {
    rawJson = event.data.json();
  } catch {
    rawJson = { data: { body: event.data.text() } };
  }

  const parsed = parseFcmPushPayload(rawJson);
  const actions: SwNotificationAction[] = [{ action: 'open_sos', title: 'Open SOS Details' }];
  if (parsed.urgent) {
    actions.push({ action: 'call_112', title: 'Call 112' });
  }

  const options: SwExtendedNotificationOptions = {
    body: parsed.body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: parsed.alertId ? `narishield-${parsed.kind}-${parsed.alertId}` : 'narishield-sos',
    renotify: true,
    requireInteraction: parsed.urgent,
    vibrate: parsed.vibrate
      ? parsed.urgent
        ? [500, 150, 500, 150, 700, 150, 500]
        : [180, 90, 180]
      : undefined,
    actions,
    data: {
      url: parsed.url,
      alertId: parsed.alertId,
      ackToken: parsed.ackToken,
      mapUrl: parsed.mapUrl,
      kind: parsed.kind,
    },
  };

  event.waitUntil(
    Promise.all([
      sw.registration.showNotification(parsed.title, options),
      sendAckStage(parsed.ackToken, 'delivered'),
      sw.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
        for (const client of clients) {
          client.postMessage({
            type: 'NARISHIELD_PUSH_RECEIVED',
            alertId: parsed.alertId,
            kind: parsed.kind,
            senderName: parsed.senderName,
            tone: parsed.tone,
            time: parsed.time,
          });
        }
      }),
    ])
  );
});

sw.addEventListener('notificationclick', (event: SwNotificationEvent) => {
  event.notification.close();
  const data = event.notification.data || {};
  const ackToken = typeof data.ackToken === 'string' ? data.ackToken : '';
  const alertId = typeof data.alertId === 'string' ? data.alertId : '';
  const url = typeof data.url === 'string' && data.url ? data.url : '/?view=alerts';

  if (event.action === 'call_112') {
    event.waitUntil(
      Promise.all([
        sendAckStage(ackToken, 'opened'),
        sw.clients.openWindow('tel:112').catch(() => null),
      ])
    );
    return;
  }

  const targetFullUrl = new URL(url, sw.location.origin).toString();
  event.waitUntil(
    Promise.all([
      sendAckStage(ackToken, 'opened'),
      sw.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clients) => {
        for (const client of clients) {
          if (client.url.startsWith(sw.location.origin)) {
            await client.focus();
            client.postMessage({
              type: 'NARISHIELD_OPEN_ALERT',
              alertId,
              url,
            });
            return;
          }
        }
        await sw.clients.openWindow(targetFullUrl);
      }),
    ])
  );
});
