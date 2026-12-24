export type ViewId =
  | 'home'
  | 'sos'
  | 'alerts'
  | 'contacts'
  | 'location'
  | 'police'
  | 'history'
  | 'profile';

export type AuthView = 'welcome' | 'login' | 'register' | 'forgot' | 'reset';

export type MotionSensitivity = 'low' | 'balanced' | 'high';
export type PushTone = 'siren' | 'urgent_chime' | 'gentle';
export type DeliveryStatus = 'accepted' | 'sent' | 'delivered' | 'opened' | 'failed';

export interface User {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: 'user' | 'admin';
  isVerified: boolean;
  authProvider?: 'local' | 'google';
  hasPassword?: boolean;
  googleLinked?: boolean;
  countdownSeconds: 3 | 5 | 10;
  soundAlert: boolean;
  shakeDetect: boolean;
  dropDetect: boolean;
  motionSensitivity: MotionSensitivity;
  pushAlertsEnabled?: boolean;
  pushTone?: PushTone;
  pushVibrate?: boolean;
  pushLockScreenDetails?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PushDeviceInfo {
  id: string;
  platform: 'web' | 'android';
  deviceLabel: string;
  tokenPreview?: string;
  active: boolean;
  lastSeenAt: string;
  createdAt: string;
}

export type TelegramConnectionStatus = 'not_connected' | 'waiting' | 'connected' | 'failed';

export interface EmergencyContact {
  id: string;
  userId: string;
  name: string;
  phone: string;
  email?: string | null;
  inAppLinked?: boolean;
  relationship: string;
  telegramStatus: TelegramConnectionStatus;
  telegramDisplayName?: string | null;
  telegramUsername?: string | null;
  telegramConnectedAt?: string | null;
  telegramLinkExpiresAt?: string | null;
  telegramError?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TelegramLinkResponse {
  success: boolean;
  contact: EmergencyContact;
  deepLink: string;
  botUsername: string;
  expiresAt: string;
  mode: 'webhook' | 'polling';
}

export interface NotificationAttempt {
  contactName: string;
  contactPhone?: string;
  contactEmail?: string | null;
  relationship: string;
  provider: 'inapp' | 'fcm' | 'email' | 'telegram' | 'twilio' | 'mock';
  status: DeliveryStatus;
  errorDetail?: string | null;
  alertId?: string | null;
  tokenId?: string | null;
  deviceLabel?: string | null;
  acceptedAt?: string | null;
  deliveredAt?: string | null;
  openedAt?: string | null;
  attemptedAt: string;
}

export interface InAppAlert {
  id: string;
  senderName: string;
  relationship: string;
  kind: 'sos' | 'location';
  sosEventId?: string | null;
  status: 'active' | 'resolved';
  triggerSource: 'manual' | 'shake' | 'drop';
  note: string;
  location: {
    latitude: number | null;
    longitude: number | null;
    accuracy: number | null;
    available: boolean;
    updatedAt?: string;
  };
  read: boolean;
  deliveredAt?: string | null;
  openedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TelegramStatusInfo {
  configured: boolean;
  tokenValid: boolean;
  botUsername: string | null;
  botName: string | null;
  webhookConfigured: boolean;
  webhookActive: boolean;
  webhookUrl?: string | null;
  webhookLastError?: string | null;
  pendingUpdateCount?: number;
  error: string | null;
}

export type SosStatus = 'active' | 'resolved' | 'cancelled' | 'false_alarm';

export interface SosEvent {
  id: string;
  userId: string;
  status: SosStatus;
  triggerSource?: 'manual' | 'shake' | 'drop';
  location: {
    latitude: number | null;
    longitude: number | null;
    accuracy: number | null;
    available: boolean;
    updatedAt?: string;
  };
  note: string;
  notificationAttempts: NotificationAttempt[];
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PoliceStation {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  open: boolean | null;
  rating: number | null;
}

export interface GeoCoords {
  latitude: number;
  longitude: number;
  accuracy: number | null;
  timestamp: number;
}

export interface ToastMessage {
  id: number;
  tone: 'success' | 'error' | 'info';
  text: string;
}
