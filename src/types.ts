export type ViewId =
  | 'home'
  | 'sos'
  | 'contacts'
  | 'location'
  | 'police'
  | 'history'
  | 'profile';

export type AuthView = 'welcome' | 'login' | 'register';

export type MotionSensitivity = 'low' | 'balanced' | 'high';

export interface User {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: 'user' | 'admin';
  isVerified: boolean;
  countdownSeconds: 3 | 5 | 10;
  soundAlert: boolean;
  shakeDetect: boolean;
  dropDetect: boolean;
  motionSensitivity: MotionSensitivity;
  createdAt: string;
  updatedAt: string;
}

export interface EmergencyContact {
  id: string;
  userId: string;
  name: string;
  phone: string;
  relationship: string;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationAttempt {
  contactName: string;
  contactPhone?: string;
  relationship: string;
  provider: 'twilio' | 'mock';
  status: 'sent' | 'failed';
  errorDetail?: string | null;
  attemptedAt: string;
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
