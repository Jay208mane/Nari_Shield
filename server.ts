import 'dotenv/config';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { initializeApp as initAdminApp, getApps as getAdminApps } from 'firebase-admin/app';
import { getAuth as getAdminAuth, type Auth as FirebaseAdminAuth } from 'firebase-admin/auth';
import { getMessaging, type Messaging, type Message as FcmMessage } from 'firebase-admin/messaging';
import { MongoClient, type Collection, type Db } from 'mongodb';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function cleanEnv(name: string): string {
  const raw = process.env[name];
  if (!raw) return '';
  let trimmed = raw.replace(/[\u200B-\u200D\uFEFF\u00A0]/g, '').trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

const PORT = Number(process.env.PORT) || 3000;
let JWT_SECRET = cleanEnv('JWT_SECRET');
const ENV_JWT_CONFIGURED = Boolean(JWT_SECRET);
const SESSION_COOKIE_NAME = 'ns_session';
const SESSION_MAX_AGE_MS = 400 * 24 * 60 * 60 * 1000;
const SOS_COOLDOWN_MS = 2 * 60 * 1000;
const RESET_TOKEN_TTL_MS = 15 * 60 * 1000;
const RESET_TOKEN_RE = /^[A-Za-z0-9_-]{32,128}$/;

interface ResolvedFirebaseClientConfig {
  projectId: string;
  apiKey: string;
  authDomain: string;
  appId: string;
  storageBucket: string;
  messagingSenderId: string;
  vapidKey: string;
  requestedProjectId: string;
  pendingWebConfig: boolean;
}

function extractSenderIdFromAppId(appId: string): string {
  const m = appId.match(/^1:([0-9]+):/);
  return m ? m[1] : '';
}

function resolveFirebaseClientConfig(): ResolvedFirebaseClientConfig {
  let fileCfg: Partial<ResolvedFirebaseClientConfig> = {};
  try {
    const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      fileCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as Partial<ResolvedFirebaseClientConfig>;
    }
  } catch {
    fileCfg = {};
  }

  const fileProjectId =
    typeof fileCfg.projectId === 'string' && fileCfg.projectId.trim() !== 'remixed-project-id'
      ? fileCfg.projectId.trim()
      : '';
  const envProjectId = cleanEnv('FIREBASE_PROJECT_ID');
  const envApiKey = cleanEnv('FIREBASE_API_KEY');
  const envAppId = cleanEnv('FIREBASE_APP_ID');
  const envAuthDomain = cleanEnv('FIREBASE_AUTH_DOMAIN');
  const envSenderId = cleanEnv('FIREBASE_MESSAGING_SENDER_ID') || extractSenderIdFromAppId(envAppId);
  const envVapidKey = cleanEnv('FIREBASE_VAPID_KEY');

  if (
    envProjectId &&
    envProjectId !== 'remixed-project-id' &&
    envApiKey &&
    envAppId
  ) {
    return {
      projectId: envProjectId,
      apiKey: envApiKey,
      authDomain: envAuthDomain || `${envProjectId}.firebaseapp.com`,
      appId: envAppId,
      storageBucket: `${envProjectId}.firebasestorage.app`,
      messagingSenderId: envSenderId,
      vapidKey: envVapidKey,
      requestedProjectId: envProjectId,
      pendingWebConfig: false,
    };
  }

  const activeProjectId =
    fileProjectId || (envProjectId && envProjectId !== 'remixed-project-id' ? envProjectId : '');
  const pendingWebConfig = Boolean(
    envProjectId &&
      envProjectId !== 'remixed-project-id' &&
      fileProjectId &&
      envProjectId !== fileProjectId
  );
  const fileAppId = typeof fileCfg.appId === 'string' ? fileCfg.appId.trim() : '';

  return {
    projectId: activeProjectId,
    apiKey: typeof fileCfg.apiKey === 'string' ? fileCfg.apiKey.trim() : '',
    authDomain: typeof fileCfg.authDomain === 'string' ? fileCfg.authDomain.trim() : '',
    appId: fileAppId,
    storageBucket: typeof fileCfg.storageBucket === 'string' ? fileCfg.storageBucket.trim() : '',
    messagingSenderId:
      cleanEnv('FIREBASE_MESSAGING_SENDER_ID') ||
      (typeof fileCfg.messagingSenderId === 'string' ? fileCfg.messagingSenderId.trim() : '') ||
      extractSenderIdFromAppId(fileAppId),
    vapidKey: envVapidKey,
    requestedProjectId: envProjectId || activeProjectId,
    pendingWebConfig,
  };
}

// Initialize Firebase Admin with projectId (ADC handles FCM when IAM role is granted; verifyIdToken works immediately).
function initFirebaseAdminServices(): {
  auth: FirebaseAdminAuth | null;
  messaging: Messaging | null;
  projectId: string;
} {
  try {
    const cfg = resolveFirebaseClientConfig();
    if (!cfg.projectId) {
      return { auth: null, messaging: null, projectId: '' };
    }
    const existing = getAdminApps().find((a) => a.name === 'narishield-auth-verifier');
    const adminApp = existing ?? initAdminApp({ projectId: cfg.projectId }, 'narishield-auth-verifier');
    let messaging: Messaging | null = null;
    try {
      messaging = getMessaging(adminApp);
    } catch {
      messaging = null;
    }
    return { auth: getAdminAuth(adminApp), messaging, projectId: cfg.projectId };
  } catch {
    return { auth: null, messaging: null, projectId: '' };
  }
}

const {
  auth: firebaseAdminAuth,
  messaging: firebaseAdminMessaging,
  projectId: firebaseProjectId,
} = initFirebaseAdminServices();
let fcmPermissionIssue = false;

let googleCertCache: { certs: Record<string, string>; expiresAt: number } | null = null;

async function fetchGoogleSecureTokenCerts(): Promise<Record<string, string>> {
  if (googleCertCache && googleCertCache.expiresAt > Date.now()) {
    return googleCertCache.certs;
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(
      'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
      { signal: controller.signal }
    );
    if (!res.ok) {
      throw new Error(`Certificate fetch failed (HTTP ${res.status})`);
    }
    const certs = (await res.json()) as Record<string, string>;
    const cacheControl = res.headers.get('cache-control') || '';
    const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
    const ttlMs = maxAgeMatch ? Math.min(Number(maxAgeMatch[1]) * 1000, 6 * 60 * 60 * 1000) : 60 * 60 * 1000;
    googleCertCache = { certs, expiresAt: Date.now() + Math.max(ttlMs, 60 * 1000) };
    return certs;
  } finally {
    clearTimeout(timeout);
  }
}

interface VerifiedFirebaseIdentity {
  uid: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
}

/**
 * Cryptographic RS256 fallback verifier used when firebase-admin rejects a fresh
 * token solely because the container clock lags a few seconds behind Google's `iat`.
 * Still strictly verifies signature against Google's official x509 certs, aud, iss, and exp.
 */
async function verifyFirebaseIdTokenWithCerts(
  idToken: string,
  expectedProjectId: string
): Promise<VerifiedFirebaseIdentity> {
  const parts = idToken.split('.');
  if (parts.length !== 3) throw new Error('Malformed JWT');

  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw new Error('Invalid JWT header');
  }

  const certs = await fetchGoogleSecureTokenCerts();
  const pem = certs[header.kid];
  if (!pem) {
    throw new Error('Unknown signing key');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const sigBuf = Buffer.from(sigB64, 'base64url');
  if (!verifier.verify(pem, sigBuf)) {
    throw new Error('Invalid JWT signature');
  }

  const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
    iss?: string;
    aud?: string;
    sub?: string;
    iat?: number;
    exp?: number;
    email?: string;
    email_verified?: boolean;
    name?: string;
  };

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== expectedProjectId) {
    throw new Error('Audience mismatch');
  }
  if (payload.iss !== `https://securetoken.google.com/${expectedProjectId}`) {
    throw new Error('Issuer mismatch');
  }
  if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 128) {
    throw new Error('Invalid subject');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Token expired');
  }
  // Allow up to 60 seconds of server-vs-Google clock skew on issued-at time
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 60) {
    throw new Error('Token issued in the future');
  }

  return {
    uid: payload.sub,
    email: payload.email,
    email_verified: payload.email_verified,
    name: payload.name,
  };
}

type UserRole = 'user' | 'admin';
type SosStatus = 'active' | 'resolved' | 'cancelled' | 'false_alarm';

type MotionSensitivity = 'low' | 'balanced' | 'high';
type TriggerSource = 'manual' | 'shake' | 'drop';
type PushTone = 'siren' | 'urgent_chime' | 'gentle';
type DeliveryStatus = 'accepted' | 'sent' | 'delivered' | 'opened' | 'failed';

interface UserRecord {
  id: string;
  name: string;
  email: string;
  phone: string;
  passwordHash: string;
  authProvider?: 'local' | 'google';
  googleId?: string | null;
  tokenVersion?: number;
  resetPasswordTokenHash?: string | null;
  resetPasswordExpiresAt?: string | null;
  role: UserRole;
  isVerified: boolean;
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

type TelegramConnectionStatus = 'not_connected' | 'waiting' | 'connected' | 'failed';

interface ContactRecord {
  id: string;
  userId: string;
  name: string;
  phone: string;
  email?: string | null;
  relationship: string;
  telegramChatId?: string;
  telegramStatus?: TelegramConnectionStatus;
  telegramDisplayName?: string | null;
  telegramUsername?: string | null;
  telegramConnectedAt?: string | null;
  telegramLinkTokenHash?: string | null;
  telegramLinkExpiresAt?: string | null;
  telegramError?: string | null;
  createdAt: string;
  updatedAt: string;
}

interface NotificationAttempt {
  contactName: string;
  contactPhone: string;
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

interface InAppAlertRecord {
  id: string;
  recipientUserId: string;
  senderUserId: string;
  senderName: string;
  relationship: string;
  kind: 'sos' | 'location';
  sosEventId?: string | null;
  status: 'active' | 'resolved';
  triggerSource: TriggerSource;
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

interface FcmTokenRecord {
  id: string;
  userId: string;
  token: string;
  platform: 'web' | 'android';
  deviceLabel: string;
  userAgent: string;
  active: boolean;
  lastSeenAt: string;
  lastError?: string | null;
  createdAt: string;
  updatedAt: string;
}

interface SosEventRecord {
  id: string;
  userId: string;
  status: SosStatus;
  triggerSource: TriggerSource;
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

interface AuthRequest extends Request {
  user?: UserRecord;
}

// ── Persistent store (MongoDB primary when MONGO_URI is reachable, JSON fallback otherwise) ──
const DATA_FILE = path.resolve(__dirname, '.narishield-data.json');
const usersById = new Map<string, UserRecord>();
const usersByEmail = new Map<string, string>();
const contactsById = new Map<string, ContactRecord>();
const sosEventsById = new Map<string, SosEventRecord>();
const inAppAlertsById = new Map<string, InAppAlertRecord>();
const fcmTokensById = new Map<string, FcmTokenRecord>();
const fcmTokenIdByValue = new Map<string, string>();
let lastTelegramUpdateId = 0;

interface AppStateDoc {
  id: string;
  lastTelegramUpdateId: number;
}

let mongoClient: MongoClient | null = null;
let mongoDb: Db | null = null;
let mongoUsersCol: Collection<UserRecord> | null = null;
let mongoContactsCol: Collection<ContactRecord> | null = null;
let mongoSosCol: Collection<SosEventRecord> | null = null;
let mongoAlertsCol: Collection<InAppAlertRecord> | null = null;
let mongoFcmTokensCol: Collection<FcmTokenRecord> | null = null;
let mongoStateCol: Collection<AppStateDoc> | null = null;
let mongoConnected = false;
let mongoLastError: string | null = null;

function extractMongoFailureText(err: unknown): string {
  const parts: string[] = [];
  if (err instanceof Error) {
    if (err.message) parts.push(err.message);
    const anyErr = err as Error & {
      code?: unknown;
      cause?: unknown;
      reason?: { servers?: Map<string, { error?: { message?: string } }> };
    };
    if (anyErr.code) parts.push(`code=${String(anyErr.code)}`);
    if (anyErr.cause instanceof Error && anyErr.cause.message) {
      parts.push(anyErr.cause.message);
    }
    if (anyErr.reason?.servers && typeof anyErr.reason.servers.values === 'function') {
      for (const srv of anyErr.reason.servers.values()) {
        if (srv?.error?.message) parts.push(srv.error.message);
      }
    }
  } else {
    parts.push(String(err || ''));
  }
  return parts
    .join(' | ')
    .replace(/mongodb(?:\+srv)?:\/\/[^\s]+/gi, '[redacted-uri]')
    .replace(/\/\/[^/\s@]+@/g, '//[credentials]@')
    .replace(/[a-z0-9.-]+\.mongodb\.net(?::\d+)?/gi, '[atlas-host]');
}

function sanitizeMongoError(err: unknown): string {
  const scrubbed = extractMongoFailureText(err);
  if (/whitelist|allowlist|not authorized.*ip|tlsv1 alert internal error|alert internal error/i.test(scrubbed)) {
    return `MongoDB Atlas rejected TLS handshake (${scrubbed.slice(0, 140)}). Confirm Atlas Network Access has 0.0.0.0/0 active and the cluster is not paused.`;
  }
  if (/bad auth|authentication failed|auth failed/i.test(scrubbed)) {
    return 'MongoDB authentication failed — double-check the username and password in MONGO_URI.';
  }
  if (/enotfound|querySrv/i.test(scrubbed)) {
    return 'MongoDB host could not be resolved — check the cluster hostname in MONGO_URI.';
  }
  if (/timed out|server selection timed out|etimedout|econnrefused|ehostunreach|enetunreach/i.test(scrubbed)) {
    return `Could not reach MongoDB server (${scrubbed.slice(0, 140)}). Confirm Atlas Network Access allows 0.0.0.0/0.`;
  }
  if (/ssl|tls|certificate/i.test(scrubbed)) {
    return `MongoDB TLS handshake failed (${scrubbed.slice(0, 160)}).`;
  }
  return scrubbed.slice(0, 180) || 'MongoDB connection failed.';
}

interface PersistedSnapshot {
  jwtSecret?: string;
  users: UserRecord[];
  contacts: ContactRecord[];
  sosEvents: SosEventRecord[];
  inAppAlerts?: InAppAlertRecord[];
  fcmTokens?: FcmTokenRecord[];
  lastTelegramUpdateId?: number;
}

function loadStore() {
  try {
    if (!fs.existsSync(DATA_FILE)) return;
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedSnapshot>;
    if (!JWT_SECRET && typeof parsed.jwtSecret === 'string' && parsed.jwtSecret.length >= 32) {
      JWT_SECRET = parsed.jwtSecret;
    }
    for (const u of parsed.users ?? []) {
      if (u && typeof u.id === 'string' && typeof u.email === 'string' && typeof u.passwordHash === 'string') {
        if (!u.authProvider) {
          u.authProvider = u.googleId ? 'google' : 'local';
        }
        usersById.set(u.id, u);
        usersByEmail.set(u.email.toLowerCase(), u.id);
      }
    }
    for (const c of parsed.contacts ?? []) {
      if (c && typeof c.id === 'string' && typeof c.userId === 'string') {
        if (!c.telegramStatus) {
          c.telegramStatus = c.telegramChatId ? 'connected' : 'not_connected';
        }
        contactsById.set(c.id, c);
      }
    }
    for (const e of parsed.sosEvents ?? []) {
      if (e && typeof e.id === 'string' && typeof e.userId === 'string') {
        sosEventsById.set(e.id, e);
      }
    }
    for (const a of parsed.inAppAlerts ?? []) {
      if (a && typeof a.id === 'string' && typeof a.recipientUserId === 'string' && typeof a.senderUserId === 'string') {
        inAppAlertsById.set(a.id, a);
      }
    }
    for (const t of parsed.fcmTokens ?? []) {
      if (t && typeof t.id === 'string' && typeof t.userId === 'string' && typeof t.token === 'string') {
        fcmTokensById.set(t.id, t);
        fcmTokenIdByValue.set(t.token, t.id);
      }
    }
    if (typeof parsed.lastTelegramUpdateId === 'number' && Number.isFinite(parsed.lastTelegramUpdateId) && parsed.lastTelegramUpdateId > 0) {
      lastTelegramUpdateId = parsed.lastTelegramUpdateId;
    }
  } catch {
    console.warn('Could not load local store — starting with empty state.');
  }
}

function saveStore() {
  if (mongoConnected) return;
  try {
    const payload: PersistedSnapshot = {
      ...(ENV_JWT_CONFIGURED ? {} : { jwtSecret: JWT_SECRET }),
      users: Array.from(usersById.values()),
      contacts: Array.from(contactsById.values()),
      sosEvents: Array.from(sosEventsById.values()),
      inAppAlerts: Array.from(inAppAlertsById.values()).slice(-500),
      fcmTokens: Array.from(fcmTokensById.values()),
      lastTelegramUpdateId,
    };
    const tmpFile = `${DATA_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(payload), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpFile, DATA_FILE);
  } catch {
    console.warn('Could not persist local store.');
  }
}

let mongoReconnectInFlight: Promise<void> | null = null;

async function initMongoStore(): Promise<void> {
  if (mongoConnected) return;
  if (mongoReconnectInFlight) return mongoReconnectInFlight;

  mongoReconnectInFlight = (async () => {
    const mongoUri = cleanEnv('MONGO_URI');
    if (!mongoUri) {
      mongoConnected = false;
      mongoLastError = null;
      return;
    }
    if (!/^mongodb(?:\+srv)?:\/\//i.test(mongoUri)) {
      mongoConnected = false;
      mongoLastError = 'Invalid MONGO_URI format (expected mongodb:// or mongodb+srv://).';
      console.warn(mongoLastError);
      return;
    }

  let client: MongoClient | null = null;
  try {
    client = new MongoClient(mongoUri, {
      serverSelectionTimeoutMS: 6000,
      connectTimeoutMS: 6000,
    });
    await client.connect();
    const hasExplicitDb = /mongodb(?:\+srv)?:\/\/[^/]+\/[^/?]+/i.test(mongoUri);
    const db = hasExplicitDb ? client.db() : client.db('narishield');
    await db.command({ ping: 1 });

    const usersCol = db.collection<UserRecord>('users');
    const contactsCol = db.collection<ContactRecord>('contacts');
    const sosCol = db.collection<SosEventRecord>('sos_events');
    const alertsCol = db.collection<InAppAlertRecord>('in_app_alerts');
    const fcmTokensCol = db.collection<FcmTokenRecord>('fcm_tokens');
    const stateCol = db.collection<AppStateDoc>('app_state');

    await Promise.all([
      usersCol.createIndex({ id: 1 }, { unique: true }),
      usersCol.createIndex({ email: 1 }, { unique: true }),
      contactsCol.createIndex({ id: 1 }, { unique: true }),
      contactsCol.createIndex({ userId: 1 }),
      sosCol.createIndex({ id: 1 }, { unique: true }),
      sosCol.createIndex({ userId: 1, createdAt: -1 }),
      alertsCol.createIndex({ id: 1 }, { unique: true }),
      alertsCol.createIndex({ recipientUserId: 1, updatedAt: -1 }),
      alertsCol.createIndex({ sosEventId: 1 }),
      fcmTokensCol.createIndex({ id: 1 }, { unique: true }),
      fcmTokensCol.createIndex({ token: 1 }, { unique: true }),
      fcmTokensCol.createIndex({ userId: 1, active: 1 }),
      stateCol.createIndex({ id: 1 }, { unique: true }),
    ]);

    const [mongoUsers, mongoContacts, mongoSos, mongoAlerts, mongoFcmTokens, stateDoc] = await Promise.all([
      usersCol.find({}, { projection: { _id: 0 } }).toArray(),
      contactsCol.find({}, { projection: { _id: 0 } }).toArray(),
      sosCol.find({}, { projection: { _id: 0 } }).toArray(),
      alertsCol.find({}, { projection: { _id: 0 } }).toArray(),
      fcmTokensCol.find({}, { projection: { _id: 0 } }).toArray(),
      stateCol.findOne({ id: 'singleton' }, { projection: { _id: 0 } }),
    ]);

    const mongoHasRecords =
      mongoUsers.length > 0 ||
      mongoContacts.length > 0 ||
      mongoSos.length > 0 ||
      mongoAlerts.length > 0 ||
      mongoFcmTokens.length > 0;

    if (mongoHasRecords) {
      usersById.clear();
      usersByEmail.clear();
      contactsById.clear();
      sosEventsById.clear();
      inAppAlertsById.clear();
      fcmTokensById.clear();
      fcmTokenIdByValue.clear();

      for (const u of mongoUsers) {
        if (u && typeof u.id === 'string' && typeof u.email === 'string') {
          if (!u.authProvider) u.authProvider = u.googleId ? 'google' : 'local';
          usersById.set(u.id, u);
          usersByEmail.set(u.email.toLowerCase(), u.id);
        }
      }
      for (const c of mongoContacts) {
        if (c && typeof c.id === 'string' && typeof c.userId === 'string') {
          if (!c.telegramStatus) c.telegramStatus = c.telegramChatId ? 'connected' : 'not_connected';
          contactsById.set(c.id, c);
        }
      }
      for (const e of mongoSos) {
        if (e && typeof e.id === 'string' && typeof e.userId === 'string') {
          sosEventsById.set(e.id, e);
        }
      }
      for (const a of mongoAlerts) {
        if (a && typeof a.id === 'string' && typeof a.recipientUserId === 'string') {
          inAppAlertsById.set(a.id, a);
        }
      }
      for (const t of mongoFcmTokens) {
        if (t && typeof t.id === 'string' && typeof t.userId === 'string' && typeof t.token === 'string') {
          fcmTokensById.set(t.id, t);
          fcmTokenIdByValue.set(t.token, t.id);
        }
      }
      if (stateDoc && typeof stateDoc.lastTelegramUpdateId === 'number') {
        lastTelegramUpdateId = stateDoc.lastTelegramUpdateId;
      }
    } else if (
      usersById.size > 0 ||
      contactsById.size > 0 ||
      sosEventsById.size > 0 ||
      inAppAlertsById.size > 0 ||
      fcmTokensById.size > 0
    ) {
      // Seed any prior local records into MongoDB once on initial cutover
      await Promise.all([
        usersById.size > 0 ? usersCol.insertMany(Array.from(usersById.values())) : Promise.resolve(),
        contactsById.size > 0 ? contactsCol.insertMany(Array.from(contactsById.values())) : Promise.resolve(),
        sosEventsById.size > 0 ? sosCol.insertMany(Array.from(sosEventsById.values())) : Promise.resolve(),
        inAppAlertsById.size > 0 ? alertsCol.insertMany(Array.from(inAppAlertsById.values())) : Promise.resolve(),
        fcmTokensById.size > 0 ? fcmTokensCol.insertMany(Array.from(fcmTokensById.values())) : Promise.resolve(),
        lastTelegramUpdateId > 0
          ? stateCol.replaceOne({ id: 'singleton' }, { id: 'singleton', lastTelegramUpdateId }, { upsert: true })
          : Promise.resolve(),
      ]);
    }

    mongoClient = client;
    mongoDb = db;
    mongoUsersCol = usersCol;
    mongoContactsCol = contactsCol;
    mongoSosCol = sosCol;
    mongoAlertsCol = alertsCol;
    mongoFcmTokensCol = fcmTokensCol;
    mongoStateCol = stateCol;
    mongoConnected = true;
    mongoLastError = null;
    console.log(`Connected to MongoDB database "${db.databaseName}" (${usersById.size} users, ${fcmTokensById.size} push devices hydrated).`);
  } catch (err) {
    if (client) {
      await client.close().catch(() => {});
    }
    mongoConnected = false;
    mongoLastError = sanitizeMongoError(err);
    console.warn(`MongoDB unavailable (${mongoLastError}) — falling back to local file store.`);
  }
  })().finally(() => {
    mongoReconnectInFlight = null;
  });

  return mongoReconnectInFlight;
}

async function persistUser(user: UserRecord): Promise<void> {
  if (mongoConnected && mongoUsersCol) {
    await mongoUsersCol.replaceOne({ id: String(user.id) }, { ...user }, { upsert: true });
    return;
  }
  saveStore();
}

async function persistContact(contact: ContactRecord): Promise<void> {
  if (mongoConnected && mongoContactsCol) {
    await mongoContactsCol.replaceOne({ id: String(contact.id) }, { ...contact }, { upsert: true });
    return;
  }
  saveStore();
}

async function deleteContactDoc(id: string): Promise<void> {
  if (mongoConnected && mongoContactsCol) {
    await mongoContactsCol.deleteOne({ id: String(id) });
    return;
  }
  saveStore();
}

async function persistSosEvent(event: SosEventRecord): Promise<void> {
  if (mongoConnected && mongoSosCol) {
    await mongoSosCol.replaceOne({ id: String(event.id) }, { ...event }, { upsert: true });
    return;
  }
  saveStore();
}

async function deleteSosEventDoc(id: string): Promise<void> {
  if (mongoConnected && mongoSosCol) {
    await mongoSosCol.deleteOne({ id: String(id) });
    return;
  }
  saveStore();
}

async function deleteSosEventsByUser(userId: string): Promise<void> {
  if (mongoConnected && mongoSosCol) {
    await mongoSosCol.deleteMany({ userId: String(userId) });
    return;
  }
  saveStore();
}

async function persistInAppAlert(alert: InAppAlertRecord): Promise<void> {
  if (mongoConnected && mongoAlertsCol) {
    await mongoAlertsCol.replaceOne({ id: String(alert.id) }, { ...alert }, { upsert: true });
    return;
  }
  saveStore();
}

async function persistFcmToken(record: FcmTokenRecord): Promise<void> {
  if (mongoConnected && mongoFcmTokensCol) {
    await mongoFcmTokensCol.replaceOne({ id: String(record.id) }, { ...record }, { upsert: true });
    return;
  }
  saveStore();
}

async function deleteFcmTokenDoc(id: string): Promise<void> {
  if (mongoConnected && mongoFcmTokensCol) {
    await mongoFcmTokensCol.deleteOne({ id: String(id) });
    return;
  }
  saveStore();
}

async function deleteInAppAlertsBySosIds(senderUserId: string, sosIds: string[]): Promise<void> {
  if (sosIds.length === 0) return;
  if (mongoConnected && mongoAlertsCol) {
    await mongoAlertsCol.deleteMany({
      senderUserId: String(senderUserId),
      sosEventId: { $in: sosIds.map(String) },
    });
    return;
  }
  saveStore();
}

async function persistAppState(): Promise<void> {
  if (mongoConnected && mongoStateCol) {
    await mongoStateCol.replaceOne(
      { id: 'singleton' },
      { id: 'singleton', lastTelegramUpdateId },
      { upsert: true }
    );
    return;
  }
  saveStore();
}

loadStore();
if (!JWT_SECRET) {
  JWT_SECRET = crypto.randomBytes(32).toString('hex');
  if (!cleanEnv('MONGO_URI')) {
    saveStore();
  }
}

const EMAIL_RE = /^\S+@\S+\.\S+$/;
const PHONE_RE = /^\+?[0-9]{7,15}$/;

function sanitizeUser(u: UserRecord) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    phone: u.phone,
    role: u.role,
    isVerified: u.isVerified,
    authProvider: u.authProvider ?? (u.googleId ? 'google' : 'local'),
    hasPassword: Boolean(u.passwordHash),
    googleLinked: Boolean(u.googleId),
    countdownSeconds: u.countdownSeconds,
    soundAlert: u.soundAlert,
    shakeDetect: u.shakeDetect,
    dropDetect: u.dropDetect,
    motionSensitivity: u.motionSensitivity,
    pushAlertsEnabled: u.pushAlertsEnabled !== false,
    pushTone: u.pushTone ?? 'siren',
    pushVibrate: u.pushVibrate !== false,
    pushLockScreenDetails: u.pushLockScreenDetails !== false,
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
  };
}

function isEmailConfigured(): boolean {
  return Boolean(cleanEnv('RESEND_API_KEY') && cleanEnv('EMAIL_FROM'));
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isAllowedAppHost(host: string): boolean {
  const hostname = host.split(':')[0].toLowerCase();
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname.endsWith('.run.app');
}

function resolveAppOrigin(req: Request): string {
  const configured = cleanEnv('APP_URL');
  if (configured) {
    try {
      const parsed = new URL(configured);
      if (parsed.protocol === 'https:' || parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
        return parsed.origin;
      }
    } catch {
      // Fall through to validated host header
    }
  }
  const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
  const hostHeader = String(req.headers.host || '').split(',')[0].trim();
  const candidate =
    /^[a-zA-Z0-9.-]+(?::[0-9]{1,5})?$/.test(forwardedHost) && isAllowedAppHost(forwardedHost)
      ? forwardedHost
      : /^[a-zA-Z0-9.-]+(?::[0-9]{1,5})?$/.test(hostHeader) && isAllowedAppHost(hostHeader)
        ? hostHeader
        : `localhost:${PORT}`;
  const isLocal = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(candidate);
  return `${isLocal ? 'http' : 'https'}://${candidate}`;
}

function scrubProviderSecrets(raw: string): string {
  return raw
    .replace(/\bre_[A-Za-z0-9_-]{8,}\b/g, '[redacted-key]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 320);
}

function extractEmailDomain(addr: string): string {
  const angle = addr.match(/<([^>]+)>/);
  const emailOnly = (angle ? angle[1] : addr).trim();
  const atIdx = emailOnly.indexOf('@');
  return atIdx >= 0 ? emailOnly.slice(atIdx + 1).toLowerCase() : 'invalid-format';
}

function normalizeEmailFrom(raw: string): string {
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  // Allow "Name <email@domain>" or plain "email@domain"
  const angleMatch = cleaned.match(/^(.*?)<\s*([^\s<>@]+@[^\s<>@]+\.[^\s<>@]+)\s*>$/);
  if (angleMatch) {
    const label = angleMatch[1].replace(/["<>]/g, '').trim();
    const addr = angleMatch[2].trim();
    return label ? `${label} <${addr}>` : addr;
  }
  return cleaned;
}

const sentEmailDispatchKeys = new Map<string, number>();

function rememberEmailDispatched(key: string) {
  sentEmailDispatchKeys.set(key, Date.now());
  if (sentEmailDispatchKeys.size > 2000) {
    const oldest = sentEmailDispatchKeys.keys().next().value;
    if (oldest) sentEmailDispatchKeys.delete(oldest);
  }
}

function isRetryableResendStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

async function sendResendWithRetry(params: {
  context: string;
  toEmail: string;
  subject: string;
  text: string;
  html: string;
  idempotencyKey?: string;
}): Promise<{ ok: boolean; duplicateSkipped?: boolean; errorDetail?: string }> {
  const apiKey = cleanEnv('RESEND_API_KEY');
  const rawFrom = cleanEnv('EMAIL_FROM');
  const from = normalizeEmailFrom(rawFrom);
  if (!apiKey || !from) {
    console.warn(`[Resend Email] ${params.context} skipped: RESEND_API_KEY or EMAIL_FROM is missing.`);
    return { ok: false, errorDetail: 'Email provider configuration missing (RESEND_API_KEY or EMAIL_FROM).' };
  }

  if (params.idempotencyKey && sentEmailDispatchKeys.has(params.idempotencyKey)) {
    return { ok: true, duplicateSkipped: true };
  }

  const toDomain = extractEmailDomain(params.toEmail);
  if (toDomain === 'example.com' || toDomain === 'test.com' || toDomain === 'invalid.com') {
    console.debug(`[Resend Email] ${params.context} skipped for sandbox test domain "${toDomain}".`);
    return { ok: false, errorDetail: 'Email provider rejection: Sandbox test domains cannot receive live emails.' };
  }

  const fromDomain = extractEmailDomain(from);
  const maxAttempts = 3;
  let lastErrorDetail = 'Email provider rejection: Delivery request was not accepted.';

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    try {
      const headers: Record<string, string> = {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      };
      if (params.idempotencyKey) {
        headers['Idempotency-Key'] = params.idempotencyKey.slice(0, 250);
      }

      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          from,
          to: [params.toEmail],
          subject: params.subject,
          text: params.text,
          html: params.html,
        }),
        signal: controller.signal,
      });

      if (res.ok) {
        if (params.idempotencyKey) rememberEmailDispatched(params.idempotencyKey);
        return { ok: true };
      }

      const rawBody = await res.text().catch(() => '');
      let providerName = '';
      let providerMsg = '';
      try {
        const errJson = JSON.parse(rawBody) as { name?: string; message?: string };
        providerName = typeof errJson.name === 'string' ? errJson.name : '';
        providerMsg = typeof errJson.message === 'string' ? errJson.message : '';
      } catch {
        providerMsg = rawBody;
      }

      if (res.status === 403) {
        lastErrorDetail = 'Email provider rejection: Sender domain not verified or recipient not allowed in sandbox.';
      } else if (res.status === 422) {
        lastErrorDetail = `Email provider rejection: ${scrubProviderSecrets(providerMsg) || 'Invalid recipient or domain.'}`;
      } else if (res.status === 401) {
        lastErrorDetail = 'Email provider rejection: Invalid API key credentials.';
      } else if (res.status === 429) {
        lastErrorDetail = 'Email provider rejection: Rate limit exceeded.';
      } else {
        lastErrorDetail = `Email provider rejection (${res.status}): ${scrubProviderSecrets(providerMsg || 'Request failed')}`;
      }

      console.warn(
        `[Resend Email] ${params.context} rejected (attempt ${attempt}/${maxAttempts}): status=${res.status} name=${scrubProviderSecrets(providerName || 'unknown')} fromDomain=${fromDomain} toDomain=${toDomain} reason="${scrubProviderSecrets(providerMsg)}"`
      );

      if (!isRetryableResendStatus(res.status) || attempt === maxAttempts) {
        return { ok: false, errorDetail: lastErrorDetail };
      }

      const retryAfterSec = Number(res.headers.get('retry-after'));
      const backoffMs =
        Number.isFinite(retryAfterSec) && retryAfterSec > 0
          ? Math.min(retryAfterSec * 1000, 1500)
          : 350 * attempt;
      await new Promise((r) => setTimeout(r, backoffMs));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      lastErrorDetail = `Email provider transport failure: ${scrubProviderSecrets(msg)}`;
      console.warn(
        `[Resend Email] ${params.context} transport error (attempt ${attempt}/${maxAttempts}): fromDomain=${fromDomain} toDomain=${toDomain} reason="${scrubProviderSecrets(msg)}"`
      );
      if (attempt === maxAttempts) {
        return { ok: false, errorDetail: lastErrorDetail };
      }
      await new Promise((r) => setTimeout(r, 350 * attempt));
    } finally {
      clearTimeout(timeout);
    }
  }

  return { ok: false, errorDetail: lastErrorDetail };
}

async function sendPasswordResetEmail(
  toEmail: string,
  userName: string,
  resetUrl: string
): Promise<{ sent: boolean; error?: string }> {
  if (!isEmailConfigured()) {
    return { sent: false, error: 'Email delivery is not configured yet.' };
  }

  const safeName = escapeHtml(userName || 'there');
  const safeUrl = escapeHtml(resetUrl);
  const res = await sendResendWithRetry({
    context: 'password-reset',
    toEmail,
    subject: 'Reset your NariShield password',
    text: [
      `Hello ${userName || 'there'},`,
      '',
      'We received a request to reset your NariShield password.',
      'Open this link within 15 minutes to choose a new password:',
      resetUrl,
      '',
      'If you did not request this, you can safely ignore this email.',
    ].join('\n'),
    html: [
      `<div style="font-family:system-ui,-apple-system,sans-serif;line-height:1.5;color:#1F181D;max-width:480px;margin:0 auto;padding:24px;">`,
      `<h2 style="margin:0 0 12px;color:#8B1A4A;">Reset your NariShield password</h2>`,
      `<p>Hello ${safeName},</p>`,
      `<p>We received a request to reset your NariShield password. This link expires in 15 minutes.</p>`,
      `<p style="margin:24px 0;"><a href="${safeUrl}" style="display:inline-block;background:#8B1A4A;color:#FFFFFF;text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:600;">Reset Password</a></p>`,
      `<p style="font-size:13px;color:#655A62;">If you did not request this change, you can safely ignore this email.</p>`,
      `</div>`,
    ].join(''),
  });

  if (!res.ok) {
    return { sent: false, error: 'Could not send reset email automatically right now.' };
  }
  return { sent: true };
}

function normalizePhoneDigits(raw?: string | null): string {
  if (!raw) return '';
  return raw.replace(/\D/g, '');
}

function phonesMatch(aRaw?: string | null, bRaw?: string | null): boolean {
  const a = normalizePhoneDigits(aRaw);
  const b = normalizePhoneDigits(bRaw);
  if (a.length < 7 || b.length < 7) return false;
  if (a === b) return true;
  if (a.length >= 10 && b.length >= 10) {
    return a.slice(-10) === b.slice(-10);
  }
  return false;
}

function contactMatchesUser(contact: ContactRecord, user: UserRecord): boolean {
  if (contact.userId === user.id) return false;
  const cEmail = typeof contact.email === 'string' ? contact.email.trim().toLowerCase() : '';
  const uEmail = user.email.trim().toLowerCase();
  if (cEmail && uEmail && cEmail === uEmail) return true;
  return phonesMatch(contact.phone, user.phone);
}

function findMatchingUserForContact(contact: ContactRecord): UserRecord | null {
  const cEmail = typeof contact.email === 'string' ? contact.email.trim().toLowerCase() : '';
  if (cEmail) {
    const uid = usersByEmail.get(cEmail);
    if (uid && uid !== contact.userId) {
      const found = usersById.get(uid);
      if (found) return found;
    }
  }
  for (const candidate of usersById.values()) {
    if (candidate.id === contact.userId) continue;
    if (phonesMatch(contact.phone, candidate.phone)) {
      return candidate;
    }
  }
  return null;
}

function sanitizeInAppAlert(a: InAppAlertRecord) {
  return {
    id: a.id,
    senderName: a.senderName,
    relationship: a.relationship,
    kind: a.kind,
    sosEventId: a.sosEventId ?? null,
    status: a.status,
    triggerSource: a.triggerSource,
    note: a.note,
    location: a.location,
    read: a.read,
    deliveredAt: a.deliveredAt ?? null,
    openedAt: a.openedAt ?? null,
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
  };
}

async function sendAlertEmail(params: {
  toEmail: string;
  contactName: string;
  senderName: string;
  kind: 'sos' | 'location' | 'location_update';
  triggerSource?: TriggerSource;
  note?: string;
  location: SosEventRecord['location'];
  dedupeKey?: string;
}): Promise<{ status: 'sent' | 'failed'; errorDetail: string | null }> {
  if (!isEmailConfigured()) {
    return { status: 'failed', errorDetail: 'Email alerts are not set up yet.' };
  }
  if (!EMAIL_RE.test(params.toEmail)) {
    return { status: 'failed', errorDetail: 'Invalid recipient email address.' };
  }

  const { senderName, contactName, kind, location } = params;
  const note = params.note?.trim() ?? '';
  const hasCoords = location.available && location.latitude != null && location.longitude != null;
  const latFixed = hasCoords ? location.latitude!.toFixed(6) : '';
  const lngFixed = hasCoords ? location.longitude!.toFixed(6) : '';
  const accSuffix = hasCoords && location.accuracy != null ? ` (±${Math.round(location.accuracy)}m)` : '';
  const mapUrl = hasCoords ? `https://www.google.com/maps?q=${latFixed},${lngFixed}` : '';

  const subject =
    kind === 'sos'
      ? `URGENT SOS ALERT from ${senderName} — NariShield`
      : kind === 'location_update'
        ? `Location Update for Active SOS from ${senderName}`
        : `Live Location from ${senderName} — NariShield`;

  const triggerLabel =
    kind === 'sos' && params.triggerSource === 'drop'
      ? ' (triggered by sudden drop detection)'
      : kind === 'sos' && params.triggerSource === 'shake'
        ? ' (triggered by phone shake detection)'
        : '';

  const heading =
    kind === 'sos'
      ? `Emergency SOS Alert from ${senderName}${triggerLabel}`
      : kind === 'location_update'
        ? `Updated Location for ${senderName}'s Active SOS`
        : `${senderName} shared their live location`;

  const textLines = [
    `Hi ${contactName},`,
    '',
    kind === 'sos'
      ? `SOS ALERT from ${senderName}${triggerLabel}! I need immediate help.`
      : kind === 'location_update'
        ? `Updated coordinates for the active SOS alert from ${senderName}:`
        : `${senderName} shared their current live location with you via NariShield:`,
  ];
  if (note) textLines.push(`Note: ${note}`);
  if (hasCoords) {
    textLines.push(`Live map: ${mapUrl}`);
    textLines.push(`Coordinates: ${latFixed}, ${lngFixed}${accSuffix}`);
  } else {
    textLines.push('Location was unavailable — please call immediately.');
  }
  if (kind === 'sos') {
    textLines.push('', 'Emergency helplines (India): 112 (Emergency), 1091 (Women Helpline).');
  }
  textLines.push('', 'Sent automatically via NariShield.');

  const safeHeading = escapeHtml(heading);
  const safeContactName = escapeHtml(contactName);
  const safeNote = escapeHtml(note);
  const safeMapUrl = escapeHtml(mapUrl);
  const accent = kind === 'sos' ? '#C62828' : '#8B1A4A';

  const html = [
    `<div style="font-family:system-ui,-apple-system,sans-serif;line-height:1.5;color:#1F181D;max-width:520px;margin:0 auto;padding:24px;border:1px solid #E9E2DC;border-radius:16px;">`,
    `<h2 style="margin:0 0 12px;color:${accent};font-size:20px;">${safeHeading}</h2>`,
    `<p style="margin:0 0 12px;">Hi ${safeContactName},</p>`,
    note ? `<p style="margin:0 0 12px;padding:12px;background:#FAF8F6;border-radius:10px;"><strong>Note:</strong> ${safeNote}</p>` : '',
    hasCoords
      ? `<p style="margin:16px 0;"><a href="${safeMapUrl}" style="display:inline-block;background:${accent};color:#FFFFFF;text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:600;">Open Live Location in Maps</a></p><p style="font-size:13px;color:#655A62;">Coordinates: ${escapeHtml(`${latFixed}, ${lngFixed}${accSuffix}`)}</p>`
      : `<p style="font-size:14px;color:#C62828;font-weight:600;">GPS location was unavailable — please call immediately.</p>`,
    kind === 'sos'
      ? `<p style="font-size:13px;color:#655A62;margin-top:16px;">If immediate help is needed, call <strong>112</strong> (National Emergency) or <strong>1091</strong> (Women Helpline).</p>`
      : '',
    `<p style="font-size:12px;color:#8A7E87;margin-top:20px;border-top:1px solid #E9E2DC;padding-top:12px;">Sent privately via NariShield to an explicitly added trusted contact.</p>`,
    `</div>`,
  ].join('');

  const outcome = await sendResendWithRetry({
    context: `alert-${kind}`,
    toEmail: params.toEmail,
    subject,
    text: textLines.join('\n'),
    html,
    idempotencyKey: params.dedupeKey,
  });

  if (!outcome.ok) {
    return {
      status: 'failed',
      errorDetail: outcome.errorDetail || 'Email provider rejection — use WhatsApp or SMS below.',
    };
  }
  return { status: 'sent', errorDetail: null };
}

// ── FCM Push Notification Engine ────────────────────────────────────────────
const dispatchedFcmKeys = new Map<string, number>();

function rememberFcmDispatched(key: string) {
  dispatchedFcmKeys.set(key, Date.now());
  if (dispatchedFcmKeys.size > 4000) {
    const oldest = dispatchedFcmKeys.keys().next().value;
    if (oldest) dispatchedFcmKeys.delete(oldest);
  }
}

function createPushAckToken(alertId: string, recipientUserId: string): string {
  const payload = `${alertId}:${recipientUserId}`;
  const sig = crypto.createHmac('sha256', JWT_SECRET).update(payload).digest('base64url');
  return `${alertId}.${recipientUserId}.${sig}`;
}

function verifyPushAckToken(token: string): { alertId: string; recipientUserId: string } | null {
  if (!isString(token)) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [alertId, recipientUserId, sig] = parts;
  if (!alertId || !recipientUserId || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', JWT_SECRET)
    .update(`${alertId}:${recipientUserId}`)
    .digest('base64url');
  if (!safeEqualString(sig, expectedSig)) return null;
  return { alertId, recipientUserId };
}

function isPermanentInvalidFcmTokenError(code: string, message = ''): boolean {
  return (
    code === 'messaging/registration-token-not-registered' ||
    code === 'messaging/invalid-registration-token' ||
    code === 'messaging/invalid-argument' ||
    code === 'messaging/invalid-registration-argument' ||
    /not a valid FCM registration token/i.test(message)
  );
}

function isTransientFcmError(code: string): boolean {
  return (
    code === 'messaging/internal-error' ||
    code === 'messaging/server-unavailable' ||
    code === 'messaging/unavailable' ||
    code === 'messaging/quota-exceeded'
  );
}

function getActiveFcmTokensForUser(userId: string): FcmTokenRecord[] {
  const list: FcmTokenRecord[] = [];
  for (const t of fcmTokensById.values()) {
    if (t.userId === userId && t.active) {
      list.push(t);
    }
  }
  return list.sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt));
}

async function sendSingleFcmWithRetry(params: {
  tokenRecord: FcmTokenRecord;
  message: FcmMessage;
  dedupeKey?: string;
}): Promise<{ accepted: boolean; expired: boolean; errorDetail: string | null }> {
  if (!firebaseAdminMessaging) {
    return {
      accepted: false,
      expired: false,
      errorDetail: 'Push notification service is not initialized.',
    };
  }
  if (params.dedupeKey && dispatchedFcmKeys.has(params.dedupeKey)) {
    return { accepted: true, expired: false, errorDetail: null };
  }

  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await firebaseAdminMessaging.send(params.message);
      if (params.dedupeKey) rememberFcmDispatched(params.dedupeKey);
      fcmPermissionIssue = false;
      return { accepted: true, expired: false, errorDetail: null };
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code: unknown }).code)
          : '';
      const rawMsg = err instanceof Error ? err.message : String(err);

      if (
        code === 'messaging/mismatched-credential' ||
        /PERMISSION_DENIED|cloudmessaging\.messages\.create/i.test(rawMsg)
      ) {
        fcmPermissionIssue = true;
        console.debug(
          `[FCM Push] IAM permission note on project "${firebaseProjectId}" (grant Cloud Messaging Admin in GCP IAM to enable closed-app push): ${scrubProviderSecrets(rawMsg)}`
        );
        return {
          accepted: false,
          expired: false,
          errorDetail: 'Backend IAM authorization failure: Cloud messaging permission is not activated on the Firebase project.',
        };
      }

      if (isPermanentInvalidFcmTokenError(code, rawMsg)) {
        params.tokenRecord.active = false;
        params.tokenRecord.lastError = code;
        params.tokenRecord.updatedAt = new Date().toISOString();
        await persistFcmToken(params.tokenRecord);
        console.info(
          `[FCM Push] Deactivated expired/invalid device token (${params.tokenRecord.deviceLabel}): ${code}`
        );
        return {
          accepted: false,
          expired: true,
          errorDetail: 'Missing or invalid FCM token: Device registration expired or was invalid (cleaned up).',
        };
      }

      console.warn(
        `[FCM Push] Send failed (attempt ${attempt}/${maxAttempts}, device=${params.tokenRecord.deviceLabel}, code=${code || 'unknown'}): ${scrubProviderSecrets(rawMsg)}`
      );

      if (!isTransientFcmError(code) || attempt === maxAttempts) {
        return {
          accepted: false,
          expired: false,
          errorDetail: 'Push notification could not be sent to this device right now.',
        };
      }
      await new Promise((r) => setTimeout(r, 350 * attempt));
    }
  }

  return {
    accepted: false,
    expired: false,
    errorDetail: 'Push notification could not be sent right now.',
  };
}

async function dispatchEmergencyFcmToUser(params: {
  recipientUser: UserRecord;
  contactName: string;
  contactPhone: string;
  contactEmail?: string | null;
  relationship: string;
  senderName: string;
  kind: 'sos' | 'location' | 'test';
  alertId: string;
  triggerSource?: TriggerSource;
  note?: string;
  location?: SosEventRecord['location'] | null;
  dedupeScope: string;
  isTest?: boolean;
}): Promise<NotificationAttempt[]> {
  const now = new Date().toISOString();

  if (params.recipientUser.pushAlertsEnabled === false && !params.isTest) {
    return [
      {
        contactName: params.contactName,
        contactPhone: params.contactPhone,
        contactEmail: params.contactEmail ?? null,
        relationship: params.relationship,
        provider: 'fcm',
        status: 'failed',
        errorDetail: 'Browser/device notification permission paused by recipient.',
        alertId: params.alertId,
        attemptedAt: now,
      },
    ];
  }

  const tokens = getActiveFcmTokensForUser(params.recipientUser.id);
  if (tokens.length === 0) {
    return [
      {
        contactName: params.contactName,
        contactPhone: params.contactPhone,
        contactEmail: params.contactEmail ?? null,
        relationship: params.relationship,
        provider: 'fcm',
        status: 'failed',
        errorDetail: 'Missing FCM token: Recipient has not enabled notifications on their device.',
        alertId: params.alertId,
        attemptedAt: now,
      },
    ];
  }

  const isSos = params.kind === 'sos' || params.kind === 'test';
  const hideDetails = params.recipientUser.pushLockScreenDetails === false && !params.isTest;
  const loc = params.location;
  const hasCoords = Boolean(loc?.available && loc.latitude != null && loc.longitude != null);
  const latStr = hasCoords ? loc!.latitude!.toFixed(5) : '';
  const lngStr = hasCoords ? loc!.longitude!.toFixed(5) : '';
  const mapUrl = hasCoords ? `https://www.google.com/maps?q=${loc!.latitude!.toFixed(6)},${loc!.longitude!.toFixed(6)}` : '';
  const timeShort = new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  const title =
    params.kind === 'test'
      ? 'TEST SOS ALERT — NariShield'
      : params.kind === 'sos'
        ? hideDetails
          ? 'URGENT SOS ALERT — NariShield'
          : `URGENT SOS from ${params.senderName}`
        : hideDetails
          ? 'Safety Update — NariShield'
          : `Live location from ${params.senderName}`;

  let body: string;
  if (params.kind === 'test') {
    body = `Background emergency push is working on your device (${timeShort}). No action needed.`;
  } else if (hideDetails) {
    body = 'A trusted contact sent an emergency alert. Unlock and open NariShield to view details.';
  } else {
    const parts: string[] = [];
    if (params.note?.trim()) parts.push(params.note.trim().slice(0, 100));
    if (hasCoords) parts.push(`GPS: ${latStr}, ${lngStr}`);
    else if (isSos) parts.push('Location pending — tap to open SOS details');
    parts.push(`Sent ${timeShort}`);
    body = parts.join(' · ');
  }

  const deepUrl = `/?view=alerts&alertId=${encodeURIComponent(params.alertId)}`;
  const ackToken = createPushAckToken(params.alertId, params.recipientUser.id);
  const tone = params.recipientUser.pushTone ?? 'siren';
  const vibrate = params.recipientUser.pushVibrate !== false;

  return Promise.all(
    tokens.map(async (tok): Promise<NotificationAttempt> => {
      const dedupeKey = `${params.dedupeScope}:${params.recipientUser.id}:${tok.id}`;
      const dataPayload: Record<string, string> = {
        alertId: params.alertId,
        ackToken,
        kind: params.kind,
        title,
        body,
        senderName: hideDetails ? 'Trusted contact' : params.senderName,
        relationship: params.relationship,
        time: now,
        url: deepUrl,
        mapUrl: hideDetails ? '' : mapUrl,
        tone,
        vibrate: vibrate ? '1' : '0',
        urgent: isSos ? '1' : '0',
        hideDetails: hideDetails ? '1' : '0',
      };

      const message: FcmMessage =
        tok.platform === 'android'
          ? {
              token: tok.token,
              notification: { title, body },
              data: dataPayload,
              android: {
                priority: 'high',
                ttl: isSos ? 300 * 1000 : 120 * 1000,
                notification: {
                  channelId: isSos ? 'narishield_sos_urgent' : 'narishield_updates',
                  sound: isSos ? 'narishield_sos' : 'default',
                  visibility: hideDetails ? 'private' : 'public',
                  priority: isSos ? 'max' : 'high',
                  defaultVibrateTimings: false,
                  vibrateTimingsMillis: vibrate
                    ? isSos
                      ? [0, 500, 150, 500, 150, 700]
                      : [0, 180, 90, 180]
                    : [0],
                  clickAction: 'OPEN_SOS_ALERT',
                  tag: `narishield-${params.kind}-${params.alertId}`,
                },
              },
            }
          : {
              // WebPush uses data-only payload so our Service Worker always builds
              // rich notifications (actions, vibration, requireInteraction) and triggers delivered ACK.
              token: tok.token,
              data: dataPayload,
              webpush: {
                headers: {
                  Urgency: 'high',
                  TTL: isSos ? '300' : '120',
                },
                fcmOptions: {
                  link: deepUrl,
                },
              },
            };

      const outcome = await sendSingleFcmWithRetry({
        tokenRecord: tok,
        message,
        dedupeKey,
      });

      const ts = new Date().toISOString();
      return {
        contactName: params.contactName,
        contactPhone: params.contactPhone,
        contactEmail: params.contactEmail ?? null,
        relationship: params.relationship,
        provider: 'fcm',
        status: outcome.accepted ? 'accepted' : 'failed',
        errorDetail: outcome.errorDetail,
        alertId: params.alertId,
        tokenId: tok.id,
        deviceLabel: tok.deviceLabel,
        acceptedAt: outcome.accepted ? ts : null,
        deliveredAt: null,
        openedAt: null,
        attemptedAt: ts,
      };
    })
  );
}

// In-memory sliding-window rate limiter for authentication routes
const authAttempts = new Map<string, number[]>();
function isRateLimited(bucket: string, key: string, maxRequests: number, windowMs: number): boolean {
  const fullKey = `${bucket}:${key}`;
  const now = Date.now();
  const cutoff = now - windowMs;
  const recent = (authAttempts.get(fullKey) ?? []).filter((ts) => ts > cutoff);
  if (recent.length >= maxRequests) {
    authAttempts.set(fullKey, recent);
    return true;
  }
  recent.push(now);
  authAttempts.set(fullKey, recent);
  if (authAttempts.size > 2000) {
    const oldestKey = authAttempts.keys().next().value;
    if (oldestKey) authAttempts.delete(oldestKey);
  }
  return false;
}

function getClientIp(req: Request): string {
  return String(req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);
}

function cleanFromNumber(): string {
  return cleanEnv('TWILIO_FROM_NUMBER').replace(/[\s()-]/g, '');
}

function isValidTwilioSid(sid: string): boolean {
  return /^AC[a-fA-F0-9]{32}$/.test(sid);
}

function isValidFromNumber(from: string): boolean {
  return /^\+[1-9][0-9]{6,14}$/.test(from);
}

function isTwilioConfigured(): boolean {
  return Boolean(
    cleanEnv('TWILIO_ACCOUNT_SID') &&
      cleanEnv('TWILIO_AUTH_TOKEN') &&
      cleanFromNumber()
  );
}

const TELEGRAM_CHAT_ID_RE = /^-?[0-9]{5,20}$/;
const TELEGRAM_TOKEN_RE = /^[0-9]{6,12}:[A-Za-z0-9_-]{25,60}$/;
const TELEGRAM_LINK_TOKEN_RE = /^[A-Za-z0-9_-]{16,64}$/;
const TELEGRAM_LINK_TTL_MS = 10 * 60 * 1000;

function isTelegramConfigured(): boolean {
  return Boolean(cleanEnv('TELEGRAM_BOT_TOKEN'));
}

function isValidTelegramToken(token: string): boolean {
  return TELEGRAM_TOKEN_RE.test(token);
}

function isValidTelegramChatId(chatId: string): boolean {
  return TELEGRAM_CHAT_ID_RE.test(chatId);
}

function isTelegramWebhookSecretConfigured(): boolean {
  return cleanEnv('TELEGRAM_WEBHOOK_SECRET').length >= 16;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function safeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function sanitizeContact(c: ContactRecord) {
  let status: TelegramConnectionStatus = c.telegramStatus ?? (c.telegramChatId ? 'connected' : 'not_connected');
  let error = c.telegramError ?? null;
  if (
    status === 'waiting' &&
    c.telegramLinkExpiresAt &&
    new Date(c.telegramLinkExpiresAt).getTime() <= Date.now()
  ) {
    status = 'failed';
    error = 'Connection link expired. Click Reconnect Telegram to generate a new link.';
  }
  return {
    id: c.id,
    userId: c.userId,
    name: c.name,
    phone: c.phone,
    email: c.email ?? null,
    inAppLinked: Boolean(findMatchingUserForContact(c)),
    relationship: c.relationship,
    telegramStatus: status,
    telegramDisplayName: c.telegramDisplayName ?? null,
    telegramUsername: c.telegramUsername ?? null,
    telegramConnectedAt: c.telegramConnectedAt ?? null,
    telegramLinkExpiresAt: status === 'waiting' ? (c.telegramLinkExpiresAt ?? null) : null,
    telegramError: error,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
}

function sanitizeTelegramText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/\b\d{6,12}:[A-Za-z0-9_-]{20,}\b/g, '[token]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);
}

function describeTelegramError(status: number, description?: string): string {
  const safe = sanitizeTelegramText(description);
  if (status === 401 || /unauthorized/i.test(safe)) {
    return 'Telegram bot token rejected (HTTP 401). Confirm TELEGRAM_BOT_TOKEN matches the token from @BotFather.';
  }
  if (status === 403 || /bot was blocked|can't initiate/i.test(safe)) {
    return 'This contact has not started the Telegram bot yet or blocked it. Click Reconnect Telegram and tap Start.';
  }
  if (status === 400 && /chat not found/i.test(safe)) {
    return 'Telegram chat is no longer reachable. Click Reconnect Telegram to relink this contact.';
  }
  if (status === 429) {
    return 'Telegram rate limit reached. Please retry in a few seconds.';
  }
  return safe
    ? `Telegram rejected delivery (HTTP ${status}): ${safe}`
    : `Telegram API rejected delivery (HTTP ${status}).`;
}

let botInfoCache: {
  tokenFingerprint: string;
  expiresAt: number;
  data: {
    botUsername: string | null;
    botName: string | null;
    webhookActive: boolean;
    webhookUrl: string | null;
    webhookLastError: string | null;
    pendingUpdateCount: number;
    error: string | null;
  };
} | null = null;

async function fetchTelegramBotInfo(forceRefresh = false): Promise<{
  configured: boolean;
  tokenValid: boolean;
  botUsername: string | null;
  botName: string | null;
  webhookConfigured: boolean;
  webhookActive: boolean;
  webhookUrl: string | null;
  webhookLastError: string | null;
  pendingUpdateCount: number;
  error: string | null;
}> {
  const webhookConfigured = isTelegramWebhookSecretConfigured();
  const token = cleanEnv('TELEGRAM_BOT_TOKEN');
  if (!token) {
    return {
      configured: false,
      tokenValid: false,
      botUsername: null,
      botName: null,
      webhookConfigured,
      webhookActive: false,
      webhookUrl: null,
      webhookLastError: null,
      pendingUpdateCount: 0,
      error: null,
    };
  }
  if (!isValidTelegramToken(token)) {
    return {
      configured: true,
      tokenValid: false,
      botUsername: null,
      botName: null,
      webhookConfigured,
      webhookActive: false,
      webhookUrl: null,
      webhookLastError: null,
      pendingUpdateCount: 0,
      error: 'TELEGRAM_BOT_TOKEN format looks invalid. Copy the exact token from @BotFather (digits, colon, and key).',
    };
  }

  const fingerprint = sha256Hex(token).slice(0, 12);
  if (!forceRefresh && botInfoCache && botInfoCache.tokenFingerprint === fingerprint && botInfoCache.expiresAt > Date.now()) {
    return { configured: true, tokenValid: true, webhookConfigured, ...botInfoCache.data };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const [meRes, whRes] = await Promise.all([
      fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/getMe`, { signal: controller.signal }),
      fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/getWebhookInfo`, { signal: controller.signal }).catch(() => null),
    ]);
    const meJson = (await meRes.json().catch(() => ({}))) as {
      ok?: boolean;
      result?: { username?: string; first_name?: string };
      description?: string;
    };
    if (!meRes.ok || !meJson.ok || !meJson.result) {
      return {
        configured: true,
        tokenValid: false,
        botUsername: null,
        botName: null,
        webhookConfigured,
        webhookActive: false,
        webhookUrl: null,
        webhookLastError: null,
        pendingUpdateCount: 0,
        error: describeTelegramError(meRes.status, meJson.description),
      };
    }
    let webhookActive = false;
    let webhookUrl: string | null = null;
    let webhookLastError: string | null = null;
    let pendingUpdateCount = 0;
    if (whRes && whRes.ok) {
      const whJson = (await whRes.json().catch(() => ({}))) as {
        ok?: boolean;
        result?: { url?: string; last_error_message?: string; pending_update_count?: number };
      };
      if (whJson.ok && whJson.result) {
        const rawUrl = typeof whJson.result.url === 'string' ? whJson.result.url.trim() : '';
        webhookActive = Boolean(rawUrl);
        webhookUrl = rawUrl || null;
        webhookLastError =
          typeof whJson.result.last_error_message === 'string' && whJson.result.last_error_message.trim()
            ? sanitizeTelegramText(whJson.result.last_error_message)
            : null;
        pendingUpdateCount =
          typeof whJson.result.pending_update_count === 'number' ? whJson.result.pending_update_count : 0;

        // Auto-clear unreachable AI Studio preview webhooks or webhooks failing with 302/401/403 auth redirects
        // so polling mode connects reliably right away (keeping pending /start updates intact).
        const isPreviewUrl = /^https:\/\/ais-(dev|pre)-[^/]+\.run\.app\b/i.test(rawUrl);
        const isRedirectOrAuthFailure =
          Boolean(webhookLastError) && /\b(301|302|307|308|401|403)\b/.test(webhookLastError!);
        if (webhookActive && (isPreviewUrl || isRedirectOrAuthFailure)) {
          try {
            const delRes = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/deleteWebhook`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ drop_pending_updates: false }),
              signal: controller.signal,
            });
            const delJson = (await delRes.json().catch(() => ({}))) as { ok?: boolean };
            if (delRes.ok && delJson.ok) {
              webhookActive = false;
              webhookUrl = null;
              webhookLastError = null;
              lastTelegramPollError = null;
            }
          } catch {
            // Leave existing status visible if cleanup request fails transiently
          }
        }
      }
    }
    const data = {
      botUsername: typeof meJson.result.username === 'string' ? meJson.result.username : null,
      botName: typeof meJson.result.first_name === 'string' ? meJson.result.first_name : null,
      webhookActive,
      webhookUrl,
      webhookLastError,
      pendingUpdateCount,
      error: null,
    };
    botInfoCache = { tokenFingerprint: fingerprint, expiresAt: Date.now() + 30 * 1000, data };
    return { configured: true, tokenValid: true, webhookConfigured, ...data };
  } catch {
    return {
      configured: true,
      tokenValid: true,
      botUsername: null,
      botName: null,
      webhookConfigured,
      webhookActive: false,
      webhookUrl: null,
      webhookLastError: null,
      pendingUpdateCount: 0,
      error: 'Could not reach api.telegram.org. Check network access and try again.',
    };
  } finally {
    clearTimeout(timeout);
  }
}

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const lastLivePinPushByEvent = new Map<string, number>();
const lastTelegramLocationByUser = new Map<string, number>();

async function postTelegramLocation(
  token: string,
  chatId: string,
  latitude: number,
  longitude: number,
  timeoutMs = 5000
): Promise<boolean> {
  const locController = new AbortController();
  const locTimeout = setTimeout(() => locController.abort(), timeoutMs);
  try {
    const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/sendLocation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        latitude,
        longitude,
      }),
      signal: locController.signal,
    });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean };
    return res.ok && Boolean(json.ok);
  } catch {
    return false;
  } finally {
    clearTimeout(locTimeout);
  }
}

async function dispatchTelegramLocationOnly(
  chatId: string,
  coords: { latitude: number; longitude: number }
): Promise<boolean> {
  const token = cleanEnv('TELEGRAM_BOT_TOKEN');
  if (!token || !isValidTelegramToken(token) || !isValidTelegramChatId(chatId)) return false;
  if (!Number.isFinite(coords.latitude) || !Number.isFinite(coords.longitude)) return false;
  return postTelegramLocation(token, chatId, coords.latitude, coords.longitude, 5000);
}

async function dispatchTelegramMessage(
  chatId: string,
  text: string,
  coords?: { available: boolean; latitude: number | null; longitude: number | null }
): Promise<{ status: 'sent' | 'failed'; errorDetail: string | null }> {
  const token = cleanEnv('TELEGRAM_BOT_TOKEN');
  if (!token) {
    return { status: 'failed', errorDetail: 'TELEGRAM_BOT_TOKEN is not configured on the server.' };
  }
  if (!isValidTelegramToken(token)) {
    return { status: 'failed', errorDetail: 'Invalid TELEGRAM_BOT_TOKEN format on server.' };
  }
  if (!isValidTelegramChatId(chatId)) {
    return { status: 'failed', errorDetail: 'Invalid Telegram Chat ID saved for this contact.' };
  }

  const hasValidCoords =
    Boolean(coords?.available) &&
    coords?.latitude != null &&
    coords?.longitude != null &&
    Number.isFinite(coords.latitude) &&
    Number.isFinite(coords.longitude);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  // Send text message and native GPS pin in parallel so Telegram doesn't wait for two sequential round trips.
  // Disable link preview scraping when sending coordinates so Telegram delivers instantly alongside the native map pin.
  const messagePromise = (async () => {
    try {
      const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text,
          disable_web_page_preview: hasValidCoords,
        }),
        signal: controller.signal,
      });

      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string };
      if (!res.ok || !json.ok) {
        return {
          status: 'failed' as const,
          errorDetail: describeTelegramError(res.status, json.description),
        };
      }
      return { status: 'sent' as const, errorDetail: null };
    } catch {
      return {
        status: 'failed' as const,
        errorDetail: 'Telegram request timed out or could not be reached.',
      };
    } finally {
      clearTimeout(timeout);
    }
  })();

  const locationPromise = hasValidCoords
    ? postTelegramLocation(token, chatId, coords!.latitude!, coords!.longitude!, 5000)
    : Promise.resolve(false);

  const [msgOutcome, locDelivered] = await Promise.all([messagePromise, locationPromise]);

  if (msgOutcome.status === 'sent' || locDelivered) {
    return { status: 'sent', errorDetail: null };
  }
  return msgOutcome;
}

interface TelegramIncomingChat {
  id?: number;
  type?: string;
  first_name?: string;
  last_name?: string;
  title?: string;
  username?: string;
}

const processedTelegramUpdateIds = new Set<number>();
let lastTelegramPollAt = 0;
let lastTelegramPollError: string | null = null;
let telegramPollInFlight: Promise<void> | null = null;

function formatTelegramChatName(chat: TelegramIncomingChat, fallbackId: string): string {
  const parts = [chat.first_name, chat.last_name].filter((s): s is string => typeof s === 'string' && s.trim().length > 0);
  return (chat.title || parts.join(' ') || (chat.username ? `@${chat.username}` : '') || `Telegram User`).slice(0, 60) || fallbackId;
}

function expireStaleWaitingLink(contact: ContactRecord): boolean {
  if (
    contact.telegramStatus === 'waiting' &&
    contact.telegramLinkExpiresAt &&
    new Date(contact.telegramLinkExpiresAt).getTime() <= Date.now()
  ) {
    contact.telegramStatus = 'failed';
    contact.telegramLinkTokenHash = null;
    contact.telegramLinkExpiresAt = null;
    contact.telegramError = 'Connection link expired before Telegram confirmation. Click Reconnect Telegram to try again.';
    contact.updatedAt = new Date().toISOString();
    void persistContact(contact);
    return true;
  }
  return false;
}

/**
 * Shared validator for `/start <token>` updates received from either the
 * validated Telegram webhook or the preview polling fallback.
 * Enforces one-time use, expiration, and cross-contact duplicate protection.
 */
async function processTelegramStartCommand(
  rawText: unknown,
  chat: TelegramIncomingChat | undefined,
  replyEnabled = true
): Promise<{ matched: boolean; connected: boolean; reason?: string }> {
  if (typeof rawText !== 'string' || !chat || typeof chat.id !== 'number') {
    return { matched: false, connected: false };
  }
  const trimmed = rawText.trim();
  const chatId = String(chat.id);

  // Strict privacy-scoped bot commands: only ever return relationships tied to THIS exact chat_id.
  if (replyEnabled && isValidTelegramChatId(chatId)) {
    if (/^\/(?:status|connections)(?:@[A-Za-z0-9_]+)?$/i.test(trimmed)) {
      const linkedLines: string[] = [];
      for (const c of contactsById.values()) {
        if (c.telegramChatId === chatId && c.telegramStatus === 'connected') {
          const owner = usersById.get(c.userId);
          if (owner) {
            linkedLines.push(`• ${owner.name} (you are linked as ${c.relationship})`);
          }
        }
      }
      const replyText =
        linkedLines.length > 0
          ? `Your NariShield connections (private to this chat):\n${linkedLines.join('\n')}\n\nYou only receive alerts and live locations from people who explicitly added and linked your Telegram.`
          : 'No NariShield accounts are currently linked to this Telegram chat. Ask your contact to send you a fresh one-time Connect Telegram link.';
      await dispatchTelegramMessage(chatId, replyText);
      return { matched: false, connected: false };
    }
    if (/^\/privacy(?:@[A-Za-z0-9_]+)?$/i.test(trimmed)) {
      await dispatchTelegramMessage(
        chatId,
        'NariShield Privacy:\n• Live locations and SOS alerts are strictly private.\n• You can ONLY receive locations from accounts that explicitly added and linked your Telegram.\n• Other users can never see your connections or alerts.\n• Type /status anytime to see which accounts are linked to this chat.'
      );
      return { matched: false, connected: false };
    }
  }

  const match = trimmed.match(/^\/start(?:@[A-Za-z0-9_]+)?\s+([A-Za-z0-9_-]+)$/);
  if (!match) {
    if (/^\/start(?:@[A-Za-z0-9_]+)?$/i.test(trimmed) && replyEnabled) {
      if (isValidTelegramChatId(chatId)) {
        await dispatchTelegramMessage(
          chatId,
          'To link with NariShield, please open the one-time Connect Telegram link sent to you from the Trusted Contacts page so your secure linking code is included.\n\nType /status to view your linked accounts or /privacy to learn how your privacy is protected.'
        );
      }
    }
    return { matched: false, connected: false };
  }

  const rawToken = match[1];
  if (!isValidTelegramChatId(chatId)) {
    return { matched: true, connected: false, reason: 'invalid_chat_id' };
  }

  if (!TELEGRAM_LINK_TOKEN_RE.test(rawToken)) {
    if (replyEnabled) {
      await dispatchTelegramMessage(
        chatId,
        'This NariShield linking code looks invalid. Ask your contact to generate a fresh Connect Telegram link.'
      );
    }
    return { matched: true, connected: false, reason: 'invalid_token' };
  }

  const incomingHash = sha256Hex(rawToken);
  let target: ContactRecord | undefined;
  for (const c of contactsById.values()) {
    if (c.telegramLinkTokenHash && safeEqualString(c.telegramLinkTokenHash, incomingHash)) {
      target = c;
      break;
    }
  }

  if (!target) {
    if (replyEnabled) {
      await dispatchTelegramMessage(
        chatId,
        'This NariShield linking link is invalid, expired, or has already been used. Ask your contact to click Reconnect Telegram for a new link.'
      );
    }
    return { matched: true, connected: false, reason: 'token_not_found' };
  }

  // Enforce expiration (one-time clear on expiry)
  if (
    !target.telegramLinkExpiresAt ||
    new Date(target.telegramLinkExpiresAt).getTime() <= Date.now()
  ) {
    target.telegramStatus = 'failed';
    target.telegramLinkTokenHash = null;
    target.telegramLinkExpiresAt = null;
    target.telegramError = 'Connection link expired. Click Reconnect Telegram to generate a new link.';
    target.updatedAt = new Date().toISOString();
    await persistContact(target);
    if (replyEnabled) {
      await dispatchTelegramMessage(
        chatId,
        'This NariShield linking link has expired. Ask your contact to click Reconnect Telegram for a fresh link.'
      );
    }
    return { matched: true, connected: false, reason: 'token_expired' };
  }

  // Allow the same trusted Telegram account to be linked across DIFFERENT user accounts
  // (e.g., friend of one user, son of another, brother of another, husband of another),
  // while preventing duplicate links to two separate contacts inside the same user's account.
  let conflictingContact: ContactRecord | undefined;
  for (const other of contactsById.values()) {
    if (other.userId === target.userId && other.id !== target.id && other.telegramChatId === chatId) {
      conflictingContact = other;
      break;
    }
  }
  if (conflictingContact) {
    target.telegramStatus = 'failed';
    target.telegramLinkTokenHash = null;
    target.telegramLinkExpiresAt = null;
    target.telegramError = 'This Telegram account is already linked to another contact in your list.';
    target.updatedAt = new Date().toISOString();
    await persistContact(target);
    if (replyEnabled) {
      await dispatchTelegramMessage(
        chatId,
        'This Telegram account is already linked to another contact in this same NariShield account. Disconnect that entry first if you want to relink it here.'
      );
    }
    return { matched: true, connected: false, reason: 'duplicate_chat_id' };
  }

  const previousChatId = target.telegramChatId;
  const nowIso = new Date().toISOString();
  const displayName = formatTelegramChatName(chat, chatId);
  const username = typeof chat.username === 'string' && chat.username.trim() ? chat.username.trim().slice(0, 40) : null;

  target.telegramChatId = chatId;
  target.telegramStatus = 'connected';
  target.telegramDisplayName = displayName;
  target.telegramUsername = username;
  target.telegramConnectedAt = nowIso;
  // Consume one-time token immediately
  target.telegramLinkTokenHash = null;
  target.telegramLinkExpiresAt = null;
  target.telegramError = null;
  target.updatedAt = nowIso;
  await persistContact(target);

  const owner = usersById.get(target.userId);
  const ownerName = owner?.name ?? 'your contact';

  const linkedAccountIds = new Set<string>();
  for (const c of contactsById.values()) {
    if (c.telegramChatId === chatId && c.telegramStatus === 'connected') {
      linkedAccountIds.add(c.userId);
    }
  }
  const multiAccountNote =
    linkedAccountIds.size > 1
      ? `\nYou are now receiving alerts for ${linkedAccountIds.size} NariShield accounts.`
      : '';

  if (replyEnabled) {
    await dispatchTelegramMessage(
      chatId,
      `Connected! You are now linked as ${target.name} (${target.relationship}) to receive automatic SOS alerts from ${ownerName} via NariShield.${multiAccountNote}`
    );
    // If the contact switched Telegram accounts via Reconnect, notify the previous account cleanly
    if (previousChatId && previousChatId !== chatId) {
      await dispatchTelegramMessage(
        previousChatId,
        `Notice: NariShield SOS alerts for ${ownerName} (${target.name}) have been moved to a newly linked Telegram account.`
      );
    }
  }

  return { matched: true, connected: true };
}

/**
 * Fallback polling sync used when no public Telegram webhook is registered
 * (for example inside preview/dev environments behind auth proxies).
 * Uses `offset` so Telegram acknowledges processed updates and always returns
 * the newest `/start <token>` confirmation even after 30+ messages.
 */
async function syncTelegramLinksFromUpdates(force = false): Promise<void> {
  const token = cleanEnv('TELEGRAM_BOT_TOKEN');
  if (!token || !isValidTelegramToken(token)) return;
  const now = Date.now();
  if (!force && now - lastTelegramPollAt < 2500) return;
  if (telegramPollInFlight) return telegramPollInFlight;

  lastTelegramPollAt = now;
  telegramPollInFlight = (async () => {
    try {
      const allowedUpdates = encodeURIComponent(JSON.stringify(['message']));
      // Catch up across multiple batches if there is a backlog of old updates
      for (let batch = 0; batch < 5; batch++) {
        const offsetParam = lastTelegramUpdateId > 0 ? `&offset=${lastTelegramUpdateId + 1}` : '';
        const url = `https://api.telegram.org/bot${encodeURIComponent(token)}/getUpdates?limit=100&timeout=0&allowed_updates=${allowedUpdates}${offsetParam}`;
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 6000);
        let res: globalThis.Response;
        try {
          res = await fetch(url, { signal: controller.signal });
        } finally {
          clearTimeout(timeout);
        }

        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          description?: string;
          result?: Array<{
            update_id?: number;
            message?: { text?: string; date?: number; chat?: TelegramIncomingChat };
            edited_message?: { text?: string; date?: number; chat?: TelegramIncomingChat };
          }>;
        };

        if (res.status === 409) {
          lastTelegramPollError =
            'A Telegram webhook is active on this bot and blocking automatic polling. Click "Use Polling Mode" to clear it and connect immediately.';
          botInfoCache = null;
          return;
        }
        if (!res.ok || !json.ok || !Array.isArray(json.result)) {
          lastTelegramPollError = describeTelegramError(res.status, json.description);
          return;
        }

        lastTelegramPollError = null;
        if (json.result.length === 0) break;

        let advancedOffset = false;
        const nowUnixSec = Math.floor(Date.now() / 1000);
        for (const upd of json.result) {
          if (typeof upd.update_id === 'number') {
            if (upd.update_id > lastTelegramUpdateId) {
              lastTelegramUpdateId = upd.update_id;
              advancedOffset = true;
            }
            if (processedTelegramUpdateIds.has(upd.update_id)) continue;
            processedTelegramUpdateIds.add(upd.update_id);
            if (processedTelegramUpdateIds.size > 500) {
              const first = processedTelegramUpdateIds.values().next().value;
              if (typeof first === 'number') processedTelegramUpdateIds.delete(first);
            }
          }
          const msg = upd.message ?? upd.edited_message;
          if (msg?.text) {
            // Silently ignore stale updates older than 15 minutes so restarting never replays old invalid-link replies
            const isStale = typeof msg.date === 'number' && nowUnixSec - msg.date > 15 * 60;
            if (!isStale) {
              await processTelegramStartCommand(msg.text, msg.chat, true);
            }
          }
        }
        if (advancedOffset) await persistAppState();

        if (json.result.length < 100) break;
      }
    } catch {
      lastTelegramPollError = 'Could not reach Telegram right now. Please try checking again.';
    } finally {
      telegramPollInFlight = null;
    }
  })();

  return telegramPollInFlight;
}

function formatSmsBody(userName: string, note: string, triggerSource: TriggerSource, loc: SosEventRecord['location']): string {
  const triggerLabel =
    triggerSource === 'drop'
      ? ' (triggered by sudden drop detection)'
      : triggerSource === 'shake'
        ? ' (triggered by shake detection)'
        : '';
  const lines = [`SOS ALERT from ${userName}${triggerLabel}! I need immediate help.`];
  if (note.trim()) lines.push(`Note: ${note.trim()}`);
  if (loc.available && loc.latitude != null && loc.longitude != null) {
    const lat = loc.latitude.toFixed(6);
    const lng = loc.longitude.toFixed(6);
    lines.push(`Live location: https://www.google.com/maps?q=${lat},${lng}`);
    lines.push(`Coords: ${lat}, ${lng}`);
  } else {
    lines.push('Location unavailable — please call me immediately.');
  }
  lines.push('Sent automatically via NariShield.');
  return lines.join('\n');
}

function sanitizeTwilioMessage(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/\b(AC|SK|MG|PN|SM|MM)[a-fA-F0-9]{32}\b/gi, '[id]')
    .replace(/\+?[0-9][0-9\s()-]{6,18}[0-9]/g, '[number]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);
}

function describeTwilioError(status: number, code?: number, safeMessage?: string): string {
  if (status === 401 || code === 20003) {
    return 'Twilio auth failed (HTTP 401). Confirm TWILIO_ACCOUNT_SID starts with "AC" and TWILIO_AUTH_TOKEN is your current Auth Token (not an API Key, with no extra spaces or quotes).';
  }
  if (code === 21608) {
    return 'Twilio trial account: verify this recipient phone number in Twilio Console → Verified Caller IDs, or upgrade your account.';
  }
  if (code === 21408) {
    return 'Twilio SMS permission is disabled for this country (code 21408). Enable India (+91) or the recipient country in Twilio Console → Messaging → Settings → Geo Permissions.';
  }
  if (code === 21211 || code === 21614) {
    return 'Invalid recipient phone number. Save the contact with country code (for example +919876543210).';
  }
  if (code === 21606 || code === 21212 || code === 21659 || code === 21660) {
    return `TWILIO_FROM_NUMBER is not an SMS-enabled Twilio number owned by this account (code ${code}). Use the phone number assigned in Twilio Console → Phone Numbers (not a personal mobile number).`;
  }
  if (code === 21612) {
    return 'Twilio cannot send SMS between this From and To number (code 21612). Check your Twilio From number capabilities and destination country rules.';
  }
  if (code === 21610) {
    return 'This recipient previously unsubscribed from SMS alerts (code 21610).';
  }
  if (code) {
    return safeMessage
      ? `Twilio rejected delivery (HTTP ${status}, code ${code}): ${safeMessage}`
      : `Twilio rejected delivery (HTTP ${status}, code ${code}). Check your Twilio Console logs.`;
  }
  if (safeMessage) {
    return `Twilio rejected delivery (HTTP ${status}): ${safeMessage}`;
  }
  return `SMS gateway rejected delivery (HTTP ${status}).`;
}

async function dispatchSms(
  toPhone: string,
  body: string
): Promise<{ provider: 'twilio' | 'mock'; status: 'sent' | 'failed'; errorDetail: string | null }> {
  const sid = cleanEnv('TWILIO_ACCOUNT_SID');
  const authToken = cleanEnv('TWILIO_AUTH_TOKEN');
  const from = cleanFromNumber();

  if (!sid || !authToken || !from) {
    return {
      provider: 'mock',
      status: 'sent',
      errorDetail: null,
    };
  }

  if (!isValidTwilioSid(sid)) {
    let hint = `received ${sid.length} characters instead of a 34-character "AC..." Account SID.`;
    if (/^SK[a-fA-F0-9]{32}$/i.test(sid)) {
      hint = 'it looks like an API Key SID (starts with "SK"), not an Account SID.';
    } else if (/^MG[a-fA-F0-9]{32}$/i.test(sid)) {
      hint = 'it looks like a Messaging Service SID (starts with "MG"), not an Account SID.';
    } else if (/^[a-fA-F0-9]{32}$/.test(sid)) {
      hint = 'it looks like an Auth Token (32 hex chars) — check if TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN are swapped.';
    } else if (sid.includes('=')) {
      hint = 'paste only the "AC..." value without "TWILIO_ACCOUNT_SID=" or "=".';
    } else if (/\s/.test(sid)) {
      hint = 'it contains spaces or a line break inside the value — remove all spaces.';
    } else if (/^AC/i.test(sid) && sid.length !== 34) {
      hint = `it starts with "${sid.slice(0, 2)}" but has ${sid.length} characters instead of 34 (check if your updated Secret was saved in Settings → Secrets).`;
    } else if (/^ac/.test(sid)) {
      hint = 'it starts with lowercase "ac" — change the first two letters to uppercase "AC".';
    } else if (/^AC/.test(sid) && sid.length === 34) {
      hint = 'it has 34 characters starting with "AC", but contains a character outside 0–9 / a–f (check for a typo like letter "O" instead of zero "0").';
    }
    return {
      provider: 'twilio',
      status: 'failed',
      errorDetail: `Invalid TWILIO_ACCOUNT_SID: ${hint} Copy the Account SID from your Twilio Console home page under Account Info.`,
    };
  }

  if (!isValidFromNumber(from)) {
    return {
      provider: 'twilio',
      status: 'failed',
      errorDetail: 'Invalid TWILIO_FROM_NUMBER: include the leading "+" and country code using an SMS-enabled Twilio number (e.g., +15551234567).',
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const auth = Buffer.from(`${sid}:${authToken}`).toString('base64');
    const form = new URLSearchParams({ To: toPhone, From: from, Body: body });
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
      signal: controller.signal,
    });

    if (!res.ok) {
      let twilioCode: number | undefined;
      let safeMessage = '';
      try {
        const rawText = await res.text();
        const errJson = JSON.parse(rawText) as { code?: number | string; message?: string; error_code?: number | string; error_message?: string };
        const rawCode = errJson.code ?? errJson.error_code;
        const parsedCode = typeof rawCode === 'number' ? rawCode : typeof rawCode === 'string' ? Number(rawCode) : NaN;
        if (Number.isFinite(parsedCode) && parsedCode > 0) twilioCode = parsedCode;
        safeMessage = sanitizeTwilioMessage(errJson.message ?? errJson.error_message);
      } catch {
        twilioCode = undefined;
      }
      return {
        provider: 'twilio',
        status: 'failed',
        errorDetail: describeTwilioError(res.status, twilioCode, safeMessage),
      };
    }

    return {
      provider: 'twilio',
      status: 'sent',
      errorDetail: null,
    };
  } catch {
    return {
      provider: 'twilio',
      status: 'failed',
      errorDetail: 'SMS gateway request timed out or could not be reached.',
    };
  } finally {
    clearTimeout(timeout);
  }
}

function generateToken(user: UserRecord): string {
  return jwt.sign({ id: user.id, tv: user.tokenVersion ?? 0 }, JWT_SECRET);
}

function parseFiniteCoord(raw: unknown, maxAbs: number): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && Math.abs(raw) <= maxAbs ? raw : null;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) && Math.abs(n) <= maxAbs ? n : null;
  }
  return null;
}

function parseAccuracyMeters(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 0 && raw <= 100000 ? Math.round(raw) : null;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) && n >= 0 && n <= 100000 ? Math.round(n) : null;
  }
  return null;
}

function isString(val: unknown): val is string {
  return typeof val === 'string';
}

function cleanText(val: unknown, maxLen: number): string {
  if (!isString(val)) return '';
  return val.trim().slice(0, maxLen);
}

// ── Express app ──────────────────────────────────────────────────────────────
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use(express.json({ limit: '64kb' }));
app.use(express.urlencoded({ extended: false }));

// Same-origin / reflection CORS policy (no wildcard '*' on authenticated APIs)
app.use(
  cors({
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      try {
        const parsed = new URL(origin);
        if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname.endsWith('.run.app')) {
          return callback(null, true);
        }
      } catch {
        return callback(null, false);
      }
      return callback(null, false);
    },
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization'],
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  })
);

function readSessionCookie(req: Request): string | null {
  const raw = req.headers.cookie;
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    if (key === SESSION_COOKIE_NAME) {
      try {
        return decodeURIComponent(part.slice(eq + 1).trim());
      } catch {
        return part.slice(eq + 1).trim();
      }
    }
  }
  return null;
}

function isHttpsRequest(req: Request): boolean {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return req.secure || forwardedProto === 'https';
}

function setSessionCookie(req: Request, res: Response, token: string) {
  const secure = isHttpsRequest(req);
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    path: '/',
    maxAge: SESSION_MAX_AGE_MS,
    sameSite: secure ? 'none' : 'lax',
    secure,
  });
}

function clearSessionCookie(req: Request, res: Response) {
  const secure = isHttpsRequest(req);
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    path: '/',
    sameSite: secure ? 'none' : 'lax',
    secure,
  });
}

// ── Auth middleware ──────────────────────────────────────────────────────────
function protect(req: AuthRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  let token = '';
  let usedCookie = false;
  if (header && header.startsWith('Bearer ')) {
    token = header.slice(7).trim();
  } else {
    token = readSessionCookie(req) ?? '';
    usedCookie = Boolean(token);
  }

  if (!token) {
    return res.status(401).json({ success: false, message: 'Access denied. Please sign in.' });
  }

  // CSRF check when mutating endpoints rely solely on session cookies
  if (
    usedCookie &&
    req.method !== 'GET' &&
    req.method !== 'HEAD' &&
    req.method !== 'OPTIONS'
  ) {
    const originHeader = req.headers.origin;
    if (typeof originHeader === 'string' && originHeader) {
      try {
        const originHost = new URL(originHeader).host;
        const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
        if (expectedHost && originHost !== expectedHost) {
          return res.status(403).json({ success: false, message: 'Cross-origin mutation blocked.' });
        }
      } catch {
        return res.status(403).json({ success: false, message: 'Invalid request origin.' });
      }
    }
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET) as { id?: string; tv?: number };
    if (!decoded.id) {
      return res.status(401).json({ success: false, message: 'Invalid session token.' });
    }
    const user = usersById.get(decoded.id);
    if (!user) {
      return res.status(401).json({ success: false, message: 'Account no longer exists. Please sign in again.' });
    }
    if ((decoded.tv ?? 0) !== (user.tokenVersion ?? 0)) {
      return res.status(401).json({ success: false, message: 'Session was revoked after a security update. Please sign in again.' });
    }
    req.user = user;
    return next();
  } catch {
    return res.status(401).json({ success: false, message: 'Session expired. Please sign in again.' });
  }
}

// ── Core Health Route ────────────────────────────────────────────────────────
let lastManualMongoRetryAt = 0;
app.get('/api/health', async (req, res) => {
  if (req.query.reconnect === '1' && !mongoConnected && cleanEnv('MONGO_URI')) {
    const now = Date.now();
    if (now - lastManualMongoRetryAt > 5000) {
      lastManualMongoRetryAt = now;
      await initMongoStore();
    }
  }
  const fbCfg = resolveFirebaseClientConfig();
  res.json({
    success: true,
    service: 'NariShield API',
    status: 'healthy',
    storage: mongoConnected ? 'mongodb' : 'local-persistent',
    database: mongoDb ? mongoDb.databaseName : null,
    mongoConfigured: Boolean(cleanEnv('MONGO_URI')),
    mongoConnected,
    mongoError: mongoLastError,
    jwtSecretConfigured: ENV_JWT_CONFIGURED,
    googleAuthConfigured: Boolean(firebaseAdminAuth),
    fcmConfigured: Boolean(firebaseAdminMessaging),
    fcmVapidConfigured: Boolean(fbCfg.vapidKey),
    fcmPermissionIssue,
    firebaseProjectId: fbCfg.projectId || null,
    firebaseRequestedProjectId: fbCfg.requestedProjectId || null,
    firebasePendingWebConfig: fbCfg.pendingWebConfig,
    emailConfigured: isEmailConfigured(),
    smsConfigured: isTwilioConfigured(),
    smsSidValid: isValidTwilioSid(cleanEnv('TWILIO_ACCOUNT_SID')),
    smsFromValid: isValidFromNumber(cleanFromNumber()),
    telegramConfigured: isTelegramConfigured(),
    telegramTokenValid: isValidTelegramToken(cleanEnv('TELEGRAM_BOT_TOKEN')),
  });
});

app.get('/api/auth/firebase-config', (_req, res) => {
  const cfg = resolveFirebaseClientConfig();
  res.json({
    success: true,
    pendingWebConfig: cfg.pendingWebConfig,
    requestedProjectId: cfg.requestedProjectId,
    config: {
      projectId: cfg.projectId,
      apiKey: cfg.apiKey,
      authDomain: cfg.authDomain,
      appId: cfg.appId,
      storageBucket: cfg.storageBucket,
      messagingSenderId: cfg.messagingSenderId,
      vapidKey: cfg.vapidKey,
    },
  });
});

// ── Free Telegram Bot Routes ─────────────────────────────────────────────────
const lastTelegramTestByUser = new Map<string, number>();

app.get('/api/telegram/status', protect, async (_req: AuthRequest, res: Response) => {
  const info = await fetchTelegramBotInfo();
  return res.status(200).json({ success: true, ...info });
});

// Validated Telegram webhook endpoint (public — authenticated via X-Telegram-Bot-Api-Secret-Token)
app.post('/api/telegram/webhook', async (req: Request, res: Response) => {
  const configuredSecret = cleanEnv('TELEGRAM_WEBHOOK_SECRET');
  if (!configuredSecret || configuredSecret.length < 16) {
    return res.status(503).json({ success: false, message: 'Telegram webhook secret is not configured.' });
  }
  const providedSecret = req.headers['x-telegram-bot-api-secret-token'];
  if (typeof providedSecret !== 'string' || !safeEqualString(providedSecret, configuredSecret)) {
    return res.status(401).json({ success: false, message: 'Invalid webhook secret token.' });
  }

  const update = req.body as {
    update_id?: number;
    message?: { text?: string; chat?: TelegramIncomingChat };
  };
  if (typeof update?.update_id === 'number') {
    if (processedTelegramUpdateIds.has(update.update_id)) {
      return res.status(200).json({ ok: true, duplicate: true });
    }
    processedTelegramUpdateIds.add(update.update_id);
    if (processedTelegramUpdateIds.size > 500) {
      const first = processedTelegramUpdateIds.values().next().value;
      if (typeof first === 'number') processedTelegramUpdateIds.delete(first);
    }
  }

  try {
    if (update?.message?.text) {
      await processTelegramStartCommand(update.message.text, update.message.chat, true);
    }
  } catch {
    // Always acknowledge 200 to Telegram for handled malformed payloads to avoid retry storms
  }
  return res.status(200).json({ ok: true });
});

app.post('/api/telegram/webhook/register', protect, async (req: AuthRequest, res: Response) => {
  if (isRateLimited('tg_webhook_admin', req.user!.id, 6, 60 * 1000)) {
    return res.status(429).json({ success: false, message: 'Please wait before updating the Telegram webhook again.' });
  }
  const token = cleanEnv('TELEGRAM_BOT_TOKEN');
  const secret = cleanEnv('TELEGRAM_WEBHOOK_SECRET');
  if (!token || !isValidTelegramToken(token)) {
    return res.status(400).json({ success: false, message: 'Valid TELEGRAM_BOT_TOKEN is required first.' });
  }
  if (!secret || secret.length < 16) {
    return res.status(400).json({
      success: false,
      message: 'Set TELEGRAM_WEBHOOK_SECRET (at least 16 characters) in your server environment first.',
    });
  }

  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (
    !host ||
    /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host) ||
    /^ais-(dev|pre)-[^/]+\.run\.app\b/i.test(host)
  ) {
    return res.status(400).json({
      success: false,
      message: 'Preview URLs redirect Telegram webhooks (302 Found). Automatic polling mode handles linking here without a webhook.',
    });
  }
  const webhookUrl = `https://${host}/api/telegram/webhook`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const upstream = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/setWebhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: webhookUrl,
        secret_token: secret,
        allowed_updates: ['message'],
      }),
      signal: controller.signal,
    });
    const json = (await upstream.json().catch(() => ({}))) as { ok?: boolean; description?: string };
    if (!upstream.ok || !json.ok) {
      return res.status(502).json({
        success: false,
        message: describeTelegramError(upstream.status, json.description),
      });
    }
    botInfoCache = null;
    lastTelegramPollError = null;
    return res.status(200).json({
      success: true,
      webhookUrl,
      message: 'Telegram webhook registered successfully.',
    });
  } catch {
    return res.status(502).json({ success: false, message: 'Could not reach Telegram API to register webhook.' });
  } finally {
    clearTimeout(timeout);
  }
});

// Clear an unreachable or stale webhook (keeping pending updates!) so automatic polling works immediately
app.delete('/api/telegram/webhook', protect, async (req: AuthRequest, res: Response) => {
  if (isRateLimited('tg_webhook_admin', req.user!.id, 6, 60 * 1000)) {
    return res.status(429).json({ success: false, message: 'Please wait before updating the Telegram webhook again.' });
  }
  const token = cleanEnv('TELEGRAM_BOT_TOKEN');
  if (!token || !isValidTelegramToken(token)) {
    return res.status(400).json({ success: false, message: 'Valid TELEGRAM_BOT_TOKEN is required first.' });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const upstream = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/deleteWebhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ drop_pending_updates: false }),
      signal: controller.signal,
    });
    const json = (await upstream.json().catch(() => ({}))) as { ok?: boolean; description?: string };
    if (!upstream.ok || !json.ok) {
      return res.status(502).json({
        success: false,
        message: describeTelegramError(upstream.status, json.description),
      });
    }
    botInfoCache = null;
    lastTelegramPollError = null;
    await syncTelegramLinksFromUpdates(true);
    return res.status(200).json({
      success: true,
      message: 'Switched to automatic polling mode and checked for pending Telegram confirmations.',
    });
  } catch {
    return res.status(502).json({ success: false, message: 'Could not reach Telegram API to remove webhook.' });
  } finally {
    clearTimeout(timeout);
  }
});

app.post('/api/telegram/test', protect, async (req: AuthRequest, res: Response) => {
  const user = req.user!;
  const contactId = isString(req.body?.contactId) ? req.body.contactId.trim() : '';
  if (!contactId) {
    return res.status(400).json({ success: false, message: 'contactId is required.' });
  }
  const contact = contactsById.get(contactId);
  if (!contact || contact.userId !== user.id) {
    return res.status(404).json({ success: false, message: 'Contact not found.' });
  }
  if (!contact.telegramChatId || contact.telegramStatus !== 'connected') {
    return res.status(400).json({ success: false, message: 'This contact is not connected to Telegram yet.' });
  }
  if (!isTelegramConfigured()) {
    return res.status(400).json({ success: false, message: 'TELEGRAM_BOT_TOKEN is not configured on the server.' });
  }

  const now = Date.now();
  const prev = lastTelegramTestByUser.get(user.id) ?? 0;
  if (now - prev < 5000) {
    return res.status(429).json({ success: false, message: 'Please wait a few seconds before sending another test alert.' });
  }
  lastTelegramTestByUser.set(user.id, now);

  const testBody = [
    `[TEST] NariShield alert check from ${user.name}.`,
    `If you received this message, ${contact.name} is linked to receive automatic SOS alerts via Telegram.`,
    'No emergency action is needed.',
  ].join('\n');

  const outcome = await dispatchTelegramMessage(contact.telegramChatId, testBody);
  if (outcome.status === 'failed') {
    return res.status(200).json({
      success: false,
      delivered: false,
      message: outcome.errorDetail || 'Telegram test message failed.',
    });
  }
  return res.status(200).json({
    success: true,
    delivered: true,
    message: `Test alert delivered to ${contact.name} on Telegram.`,
  });
});

// Fast one-tap location share to all linked Telegram contacts (without creating an SOS event)
app.post('/api/telegram/location', protect, async (req: AuthRequest, res: Response) => {
  const user = req.user!;
  if (!isTelegramConfigured()) {
    return res.status(400).json({ success: false, message: 'TELEGRAM_BOT_TOKEN is not configured on the server.' });
  }

  const lat = parseFiniteCoord(req.body?.latitude, 90);
  const lng = parseFiniteCoord(req.body?.longitude, 180);
  if (lat === null || lng === null) {
    return res.status(400).json({ success: false, message: 'Valid latitude and longitude are required.' });
  }

  const now = Date.now();
  const prev = lastTelegramLocationByUser.get(user.id) ?? 0;
  if (now - prev < 3000) {
    return res.status(429).json({ success: false, message: 'Please wait a moment before sending location again.' });
  }
  lastTelegramLocationByUser.set(user.id, now);

  const linkedContacts = Array.from(contactsById.values()).filter(
    (c) => c.userId === user.id && Boolean(c.telegramChatId) && c.telegramStatus === 'connected'
  );
  if (linkedContacts.length === 0) {
    return res.status(400).json({
      success: false,
      message: 'No emergency contacts are linked to Telegram yet.',
    });
  }

  const accuracy = parseAccuracyMeters(req.body?.accuracy);
  const latFixed = lat.toFixed(6);
  const lngFixed = lng.toFixed(6);
  const accSuffix = accuracy != null ? ` (±${accuracy}m)` : '';
  const body = [
    `LIVE LOCATION from ${user.name} (NariShield):`,
    `Map: https://www.google.com/maps?q=${latFixed},${lngFixed}`,
    `Coords: ${latFixed}, ${lngFixed}${accSuffix}`,
  ].join('\n');

  const coordsPayload = { available: true, latitude: lat, longitude: lng };
  const outcomes = await Promise.all(
    linkedContacts.map((c) => dispatchTelegramMessage(c.telegramChatId!, body, coordsPayload))
  );
  const deliveredCount = outcomes.filter((o) => o.status === 'sent').length;

  if (deliveredCount === 0) {
    return res.status(502).json({
      success: false,
      deliveredCount: 0,
      message: outcomes[0]?.errorDetail || 'Failed to deliver location via Telegram.',
    });
  }

  return res.status(200).json({
    success: true,
    deliveredCount,
    totalLinked: linkedContacts.length,
    message: `Location sent to ${deliveredCount} Telegram contact${deliveredCount === 1 ? '' : 's'}.`,
  });
});

// Unified fast one-tap location share across ALL instant channels (In-App + Email + Telegram)
const lastUnifiedShareByUser = new Map<string, number>();
app.post('/api/location/share', protect, async (req: AuthRequest, res: Response) => {
  const user = req.user!;
  const lat = parseFiniteCoord(req.body?.latitude, 90);
  const lng = parseFiniteCoord(req.body?.longitude, 180);
  if (lat === null || lng === null) {
    return res.status(400).json({ success: false, message: 'Valid latitude and longitude are required.' });
  }

  const nowMs = Date.now();
  const prev = lastUnifiedShareByUser.get(user.id) ?? 0;
  if (nowMs - prev < 3000) {
    return res.status(429).json({ success: false, message: 'Please wait a moment before sharing location again.' });
  }
  lastUnifiedShareByUser.set(user.id, nowMs);

  const userContacts = Array.from(contactsById.values()).filter((c) => c.userId === user.id);
  if (userContacts.length === 0) {
    return res.status(400).json({ success: false, message: 'Add at least one trusted contact first.' });
  }

  const nowIso = new Date(nowMs).toISOString();
  const accuracy = parseAccuracyMeters(req.body?.accuracy);
  const locationPayload: SosEventRecord['location'] = {
    latitude: lat,
    longitude: lng,
    accuracy,
    available: true,
    updatedAt: nowIso,
  };
  const latFixed = lat.toFixed(6);
  const lngFixed = lng.toFixed(6);
  const accSuffix = accuracy != null ? ` (±${accuracy}m)` : '';
  const tgBody = [
    `LIVE LOCATION from ${user.name} (NariShield):`,
    `Map: https://www.google.com/maps?q=${latFixed},${lngFixed}`,
    `Coords: ${latFixed}, ${lngFixed}${accSuffix}`,
  ].join('\n');

  const emailReady = isEmailConfigured();
  const telegramReady = isTelegramConfigured();

  let inAppCount = 0;
  let fcmAcceptedCount = 0;
  let emailCount = 0;
  let telegramCount = 0;
  const tasks: Promise<void>[] = [];
  const shareBatchId = crypto.randomUUID();

  const createdAlerts: InAppAlertRecord[] = [];
  for (const c of userContacts) {
    const matchedUser = findMatchingUserForContact(c);
    if (matchedUser) {
      const alertRecord: InAppAlertRecord = {
        id: crypto.randomUUID(),
        recipientUserId: matchedUser.id,
        senderUserId: user.id,
        senderName: user.name,
        relationship: c.relationship,
        kind: 'location',
        sosEventId: null,
        status: 'active',
        triggerSource: 'manual',
        note: '',
        location: locationPayload,
        read: false,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      inAppAlertsById.set(alertRecord.id, alertRecord);
      createdAlerts.push(alertRecord);
      inAppCount += 1;

      tasks.push(
        dispatchEmergencyFcmToUser({
          recipientUser: matchedUser,
          contactName: c.name,
          contactPhone: c.phone,
          contactEmail: c.email ?? null,
          relationship: c.relationship,
          senderName: user.name,
          kind: 'location',
          alertId: alertRecord.id,
          location: locationPayload,
          dedupeScope: `loc:${shareBatchId}`,
        }).then((fcmAttempts) => {
          fcmAcceptedCount += fcmAttempts.filter((a) => a.status === 'accepted').length;
        })
      );
    }

    if (emailReady && c.email) {
      tasks.push(
        sendAlertEmail({
          toEmail: c.email,
          contactName: c.name,
          senderName: user.name,
          kind: 'location',
          location: locationPayload,
          dedupeKey: `loc:${shareBatchId}:${c.email.toLowerCase()}`,
        }).then((out) => {
          if (out.status === 'sent') emailCount += 1;
        })
      );
    }

    if (telegramReady && c.telegramChatId && c.telegramStatus === 'connected') {
      tasks.push(
        dispatchTelegramMessage(c.telegramChatId, tgBody, locationPayload).then((out) => {
          if (out.status === 'sent') telegramCount += 1;
        })
      );
    }
  }

  if (createdAlerts.length > 0) {
    await Promise.all(createdAlerts.map((a) => persistInAppAlert(a)));
  }
  await Promise.allSettled(tasks);

  const channels: string[] = [];
  if (inAppCount > 0) channels.push(`In-App (${inAppCount})`);
  if (fcmAcceptedCount > 0) channels.push(`Push (${fcmAcceptedCount})`);
  if (emailCount > 0) channels.push(`Email (${emailCount})`);
  if (telegramCount > 0) channels.push(`Telegram (${telegramCount})`);

  if (channels.length === 0) {
    return res.status(400).json({
      success: false,
      message: 'No contacts have a NariShield account, email, or linked Telegram yet. Add their details in Contacts or send via SMS/WhatsApp.',
    });
  }

  return res.status(200).json({
    success: true,
    inAppCount,
    fcmAcceptedCount,
    emailCount,
    telegramCount,
    message: `Live location sent via ${channels.join(' · ')}.`,
  });
});

// ── FCM Push Notification Registration, Testing & Delivery Lifecycle Routes ──
const FCM_TOKEN_RE = /^[A-Za-z0-9:_-]{32,512}$/;

app.get('/api/notifications/devices', protect, (req: AuthRequest, res: Response) => {
  const devices = getActiveFcmTokensForUser(req.user!.id).map((d) => ({
    id: d.id,
    platform: d.platform,
    deviceLabel: d.deviceLabel,
    tokenPreview: d.token ? `...${d.token.slice(-8)}` : undefined,
    active: d.active,
    lastSeenAt: d.lastSeenAt,
    createdAt: d.createdAt,
  }));
  const fbCfg = resolveFirebaseClientConfig();
  return res.status(200).json({
    success: true,
    fcmBackendReady: Boolean(firebaseAdminMessaging) && !fcmPermissionIssue,
    fcmVapidConfigured: Boolean(fbCfg.vapidKey),
    devices,
  });
});

app.post('/api/notifications/fcm-token', protect, async (req: AuthRequest, res: Response) => {
  const me = req.user!;
  const rawToken = isString(req.body?.token) ? req.body.token.trim() : '';
  if (!FCM_TOKEN_RE.test(rawToken)) {
    return res.status(400).json({ success: false, message: 'Valid push device token is required.' });
  }
  const platform: 'web' | 'android' = req.body?.platform === 'android' ? 'android' : 'web';
  const deviceLabel = cleanText(req.body?.deviceLabel, 80) || (platform === 'android' ? 'Android App' : 'Web Browser');
  const userAgent = cleanText(req.headers['user-agent'], 180);
  const now = new Date().toISOString();

  const existingId = fcmTokenIdByValue.get(rawToken);
  const existing = existingId ? fcmTokensById.get(existingId) : undefined;

  if (existing) {
    existing.userId = me.id;
    existing.platform = platform;
    existing.deviceLabel = deviceLabel;
    existing.userAgent = userAgent;
    existing.active = true;
    existing.lastSeenAt = now;
    existing.lastError = null;
    existing.updatedAt = now;
    await persistFcmToken(existing);
    return res.status(200).json({
      success: true,
      device: {
        id: existing.id,
        platform: existing.platform,
        deviceLabel: existing.deviceLabel,
        lastSeenAt: existing.lastSeenAt,
      },
    });
  }

  // Cap active devices per user to 12 (prune oldest beyond limit)
  const userDevices = getActiveFcmTokensForUser(me.id);
  if (userDevices.length >= 12) {
    const oldest = userDevices[userDevices.length - 1];
    if (oldest) {
      fcmTokensById.delete(oldest.id);
      fcmTokenIdByValue.delete(oldest.token);
      await deleteFcmTokenDoc(oldest.id);
    }
  }

  const record: FcmTokenRecord = {
    id: crypto.randomUUID(),
    userId: me.id,
    token: rawToken,
    platform,
    deviceLabel,
    userAgent,
    active: true,
    lastSeenAt: now,
    lastError: null,
    createdAt: now,
    updatedAt: now,
  };
  fcmTokensById.set(record.id, record);
  fcmTokenIdByValue.set(record.token, record.id);
  await persistFcmToken(record);

  return res.status(201).json({
    success: true,
    device: {
      id: record.id,
      platform: record.platform,
      deviceLabel: record.deviceLabel,
      lastSeenAt: record.lastSeenAt,
    },
  });
});

app.delete('/api/notifications/fcm-token', protect, async (req: AuthRequest, res: Response) => {
  const me = req.user!;
  const rawToken = isString(req.body?.token) ? req.body.token.trim() : '';
  const deviceId = isString(req.body?.deviceId) ? req.body.deviceId.trim() : '';

  let target: FcmTokenRecord | undefined;
  if (deviceId) {
    const candidate = fcmTokensById.get(deviceId);
    if (candidate && candidate.userId === me.id) target = candidate;
  } else if (rawToken) {
    const id = fcmTokenIdByValue.get(rawToken);
    const candidate = id ? fcmTokensById.get(id) : undefined;
    if (candidate && candidate.userId === me.id) target = candidate;
  }

  if (target) {
    fcmTokensById.delete(target.id);
    fcmTokenIdByValue.delete(target.token);
    await deleteFcmTokenDoc(target.id);
  }

  return res.status(200).json({ success: true });
});

app.post('/api/notifications/test', protect, async (req: AuthRequest, res: Response) => {
  const me = req.user!;
  if (isRateLimited('fcm_test', me.id, 6, 60 * 1000)) {
    return res.status(429).json({ success: false, message: 'Please wait a moment before sending another test notification.' });
  }

  const activeDevices = getActiveFcmTokensForUser(me.id);
  if (activeDevices.length === 0) {
    return res.status(200).json({
      success: true,
      mode: 'local_only',
      acceptedCount: 0,
      deviceCount: 0,
      message: 'No cloud push device token registered on this browser yet. Played local emergency notification preview.',
    });
  }

  const testAlertId = `test-${crypto.randomUUID()}`;
  const attempts = await dispatchEmergencyFcmToUser({
    recipientUser: me,
    contactName: me.name,
    contactPhone: me.phone,
    contactEmail: me.email,
    relationship: 'Self test',
    senderName: me.name,
    kind: 'test',
    alertId: testAlertId,
    dedupeScope: `test:${testAlertId}`,
    isTest: true,
  });

  const acceptedCount = attempts.filter((a) => a.status === 'accepted').length;
  const failedCount = attempts.filter((a) => a.status === 'failed').length;

  return res.status(200).json({
    success: true,
    mode: acceptedCount > 0 ? 'fcm' : 'local_fallback',
    acceptedCount,
    failedCount,
    deviceCount: activeDevices.length,
    attempts: attempts.map((a) => ({
      deviceLabel: a.deviceLabel,
      status: a.status,
      errorDetail: a.errorDetail,
    })),
    message:
      acceptedCount > 0
        ? `Emergency test push accepted for ${acceptedCount} registered device${acceptedCount === 1 ? '' : 's'}.`
        : attempts[0]?.errorDetail || 'Cloud push could not be sent right now; played local alert preview.',
  });
});

async function recordAlertLifecycleStage(params: {
  alertId: string;
  recipientUserId: string;
  stage: 'delivered' | 'opened';
}): Promise<InAppAlertRecord | null> {
  const alert = inAppAlertsById.get(params.alertId);
  if (!alert || alert.recipientUserId !== params.recipientUserId) return null;

  const recipientUser = usersById.get(params.recipientUserId);
  if (!recipientUser) return null;

  let stillTrusted = false;
  for (const c of contactsById.values()) {
    if (c.userId === alert.senderUserId && contactMatchesUser(c, recipientUser)) {
      stillTrusted = true;
      break;
    }
  }
  if (!stillTrusted) return null;

  const now = new Date().toISOString();
  if (!alert.deliveredAt) alert.deliveredAt = now;
  if (params.stage === 'opened' && !alert.openedAt) {
    alert.openedAt = now;
    alert.read = true;
  }
  await persistInAppAlert(alert);

  // Sync honest lifecycle status back to the sender's SosEvent notificationAttempts
  if (alert.sosEventId) {
    const sosEvent = sosEventsById.get(alert.sosEventId);
    if (sosEvent) {
      let changed = false;
      for (const att of sosEvent.notificationAttempts) {
        const matchesAlert =
          att.alertId === alert.id ||
          ((att.provider === 'fcm' || att.provider === 'inapp') &&
            (att.contactEmail?.toLowerCase() === recipientUser.email.toLowerCase() ||
              phonesMatch(att.contactPhone, recipientUser.phone)));
        if (!matchesAlert || att.status === 'failed') continue;

        if (params.stage === 'delivered' && (att.status === 'accepted' || att.status === 'sent')) {
          att.status = 'delivered';
          if (!att.deliveredAt) att.deliveredAt = now;
          changed = true;
        } else if (params.stage === 'opened' && att.status !== 'opened') {
          att.status = 'opened';
          if (!att.deliveredAt) att.deliveredAt = now;
          if (!att.openedAt) att.openedAt = now;
          changed = true;
        }
      }
      if (changed) {
        sosEvent.updatedAt = now;
        await persistSosEvent(sosEvent);
      }
    }
  }

  return alert;
}

// HMAC-authenticated acknowledgment route used by background Service Worker when the app UI is closed
app.post('/api/alerts/push-ack', async (req: Request, res: Response) => {
  const ackToken = isString(req.body?.ackToken) ? req.body.ackToken.trim() : '';
  const stage: 'delivered' | 'opened' = req.body?.stage === 'opened' ? 'opened' : 'delivered';
  const verified = verifyPushAckToken(ackToken);
  if (!verified) {
    return res.status(401).json({ success: false });
  }
  // Ignore test notification acks gracefully
  if (verified.alertId.startsWith('test-')) {
    return res.status(200).json({ success: true, test: true });
  }
  await recordAlertLifecycleStage({
    alertId: verified.alertId,
    recipientUserId: verified.recipientUserId,
    stage,
  });
  return res.status(200).json({ success: true });
});

app.post('/api/alerts/incoming/:id/delivered', protect, async (req: AuthRequest, res: Response) => {
  const updated = await recordAlertLifecycleStage({
    alertId: req.params.id,
    recipientUserId: req.user!.id,
    stage: 'delivered',
  });
  if (!updated) {
    return res.status(404).json({ success: false, message: 'Alert not found.' });
  }
  return res.status(200).json({ success: true, alert: sanitizeInAppAlert(updated) });
});

app.post('/api/alerts/incoming/:id/opened', protect, async (req: AuthRequest, res: Response) => {
  const updated = await recordAlertLifecycleStage({
    alertId: req.params.id,
    recipientUserId: req.user!.id,
    stage: 'opened',
  });
  if (!updated) {
    return res.status(404).json({ success: false, message: 'Alert not found.' });
  }
  return res.status(200).json({ success: true, alert: sanitizeInAppAlert(updated) });
});

// ── Direct In-App Alerts Routes (Strictly scoped to recipient's explicit trusted relationships) ──
app.get('/api/alerts/incoming', protect, (req: AuthRequest, res: Response) => {
  const me = req.user!;
  const alerts = Array.from(inAppAlertsById.values())
    .filter((a) => {
      if (a.recipientUserId !== me.id) return false;
      // Re-verify sender still explicitly has `me` as a trusted contact (instant privacy revoke on delete/edit)
      for (const c of contactsById.values()) {
        if (c.userId === a.senderUserId && contactMatchesUser(c, me)) {
          return true;
        }
      }
      return false;
    })
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 50)
    .map(sanitizeInAppAlert);

  const unreadCount = alerts.filter((a) => !a.read).length;
  const activeSosCount = alerts.filter((a) => a.kind === 'sos' && a.status === 'active').length;

  return res.status(200).json({
    success: true,
    count: alerts.length,
    unreadCount,
    activeSosCount,
    alerts,
  });
});

app.patch('/api/alerts/incoming/:id/read', protect, async (req: AuthRequest, res: Response) => {
  const me = req.user!;
  const alert = inAppAlertsById.get(req.params.id);
  if (!alert || alert.recipientUserId !== me.id) {
    return res.status(404).json({ success: false, message: 'Alert not found.' });
  }
  let stillTrusted = false;
  for (const c of contactsById.values()) {
    if (c.userId === alert.senderUserId && contactMatchesUser(c, me)) {
      stillTrusted = true;
      break;
    }
  }
  if (!stillTrusted) {
    return res.status(404).json({ success: false, message: 'Alert not found.' });
  }
  const updated = await recordAlertLifecycleStage({
    alertId: alert.id,
    recipientUserId: me.id,
    stage: 'opened',
  });
  return res.status(200).json({ success: true, alert: sanitizeInAppAlert(updated ?? alert) });
});

app.post('/api/alerts/incoming/read-all', protect, async (req: AuthRequest, res: Response) => {
  const me = req.user!;
  const trustedSenderIds = new Set<string>();
  for (const c of contactsById.values()) {
    if (contactMatchesUser(c, me)) trustedSenderIds.add(c.userId);
  }
  const changedIds: string[] = [];
  for (const alert of inAppAlertsById.values()) {
    if (alert.recipientUserId === me.id && trustedSenderIds.has(alert.senderUserId) && !alert.read) {
      changedIds.push(alert.id);
    }
  }
  if (changedIds.length > 0) {
    await Promise.all(
      changedIds.map((id) =>
        recordAlertLifecycleStage({ alertId: id, recipientUserId: me.id, stage: 'opened' })
      )
    );
  }
  return res.status(200).json({ success: true });
});

// ── Auth Routes ──────────────────────────────────────────────────────────────
app.post('/api/auth/register', async (req: Request, res: Response) => {
  try {
    if (isRateLimited('register', getClientIp(req), 15, 15 * 60 * 1000)) {
      return res.status(429).json({ success: false, message: 'Too many registration attempts. Please try again later.' });
    }
    const name = cleanText(req.body?.name, 50);
    const email = cleanText(req.body?.email, 120).toLowerCase();
    const phone = cleanText(req.body?.phone, 20).replace(/[\s-]/g, '');
    const password = isString(req.body?.password) ? req.body.password : '';

    if (name.length < 2) {
      return res.status(400).json({ success: false, message: 'Full name must be at least 2 characters.' });
    }
    if (!EMAIL_RE.test(email)) {
      return res.status(400).json({ success: false, message: 'Please provide a valid email address.' });
    }
    if (!PHONE_RE.test(phone)) {
      return res.status(400).json({ success: false, message: 'Please provide a valid phone number (7–15 digits).' });
    }
    if (password.length < 6 || password.length > 128) {
      return res.status(400).json({ success: false, message: 'Password must be between 6 and 128 characters.' });
    }

    if (usersByEmail.has(email)) {
      return res.status(409).json({ success: false, message: 'An account with this email already exists.' });
    }
    for (const existing of usersById.values()) {
      if (existing.phone && (existing.phone === phone || phonesMatch(existing.phone, phone))) {
        return res.status(409).json({ success: false, message: 'An account with this phone number already exists.' });
      }
    }

    const now = new Date().toISOString();
    const passwordHash = await bcrypt.hash(password, 10);
    const user: UserRecord = {
      id: crypto.randomUUID(),
      name,
      email,
      phone,
      passwordHash,
      authProvider: 'local',
      googleId: null,
      tokenVersion: 0,
      resetPasswordTokenHash: null,
      resetPasswordExpiresAt: null,
      role: 'user',
      isVerified: false,
      countdownSeconds: 5,
      soundAlert: true,
      shakeDetect: true,
      dropDetect: true,
      motionSensitivity: 'balanced',
      createdAt: now,
      updatedAt: now,
    };

    usersById.set(user.id, user);
    usersByEmail.set(user.email, user.id);
    await persistUser(user);

    const token = generateToken(user);
    setSessionCookie(req, res, token);
    return res.status(201).json({
      success: true,
      message: 'Account created successfully.',
      token,
      user: sanitizeUser(user),
    });
  } catch {
    return res.status(500).json({ success: false, message: 'Server error during registration.' });
  }
});

app.post('/api/auth/login', async (req: Request, res: Response) => {
  try {
    const email = cleanText(req.body?.email, 120).toLowerCase();
    const password = isString(req.body?.password) ? req.body.password : '';

    if (isRateLimited('login', `${getClientIp(req)}:${email}`, 12, 15 * 60 * 1000)) {
      return res.status(429).json({ success: false, message: 'Too many sign-in attempts. Please wait a few minutes.' });
    }

    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Please provide both email and password.' });
    }

    const userId = usersByEmail.get(email);
    const user = userId ? usersById.get(userId) : undefined;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Invalid email or password.' });
    }

    if (!user.passwordHash) {
      return res.status(401).json({
        success: false,
        message: 'This account uses Google Sign-In. Continue with Google, or use Forgot password to add a password.',
      });
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      return res.status(401).json({ success: false, message: 'Invalid email or password.' });
    }

    const token = generateToken(user);
    setSessionCookie(req, res, token);
    return res.status(200).json({
      success: true,
      message: 'Signed in successfully.',
      token,
      user: sanitizeUser(user),
    });
  } catch {
    return res.status(500).json({ success: false, message: 'Server error during sign in.' });
  }
});

app.post('/api/auth/google', async (req: Request, res: Response) => {
  try {
    if (isRateLimited('google', getClientIp(req), 20, 15 * 60 * 1000)) {
      return res.status(429).json({ success: false, message: 'Too many sign-in attempts. Please try again shortly.' });
    }
    if (!firebaseAdminAuth || !firebaseProjectId) {
      return res.status(503).json({
        success: false,
        message: 'Google Sign-In is not configured on the server yet.',
      });
    }

    const idToken = isString(req.body?.idToken) ? req.body.idToken.trim() : '';
    if (
      !idToken ||
      idToken.length > 8192 ||
      !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(idToken)
    ) {
      return res.status(400).json({ success: false, message: 'Valid Google sign-in token is required.' });
    }

    let decoded: VerifiedFirebaseIdentity;
    try {
      decoded = await firebaseAdminAuth.verifyIdToken(idToken);
    } catch (verifyErr) {
      const errCode =
        typeof verifyErr === 'object' && verifyErr !== null && 'code' in verifyErr
          ? String((verifyErr as { code: unknown }).code)
          : '';
      const errMsg = verifyErr instanceof Error ? verifyErr.message : String(verifyErr);

      // Fallback strictly verifies RS256 signature against Google's x509 certs (handles minor iat clock skew)
      try {
        decoded = await verifyFirebaseIdTokenWithCerts(idToken, firebaseProjectId);
      } catch (fallbackErr) {
        const fbMsg = fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr);

        if (errCode === 'auth/id-token-expired' || /expired/i.test(fbMsg)) {
          return res.status(401).json({
            success: false,
            message: 'Your Google sign-in session expired. Please click Continue with Google again.',
          });
        }
        if (/audience|issuer/i.test(errMsg) || /audience|issuer/i.test(fbMsg)) {
          return res.status(401).json({
            success: false,
            message: 'Google sign-in project mismatch detected. Please verify Firebase configuration.',
          });
        }
        if (/certificate|fetch|network|timeout/i.test(errMsg) || /certificate|fetch|abort/i.test(fbMsg)) {
          return res.status(503).json({
            success: false,
            message: 'Could not reach Google verification servers right now. Please try again.',
          });
        }
        return res.status(401).json({
          success: false,
          message: 'Google sign-in could not be verified. Please try again.',
        });
      }
    }

    const email = typeof decoded.email === 'string' ? decoded.email.trim().toLowerCase() : '';
    if (!email || !EMAIL_RE.test(email) || decoded.email_verified !== true) {
      return res.status(401).json({
        success: false,
        message: 'Your Google account must have a verified email address.',
      });
    }

    const googleUid = decoded.uid;
    let user: UserRecord | undefined;
    for (const candidate of usersById.values()) {
      if (candidate.googleId === googleUid) {
        user = candidate;
        break;
      }
    }
    if (!user) {
      const existingId = usersByEmail.get(email);
      if (existingId) {
        user = usersById.get(existingId);
      }
    }

    const now = new Date().toISOString();
    let isNewUser = false;

    if (user) {
      // Prevent pre-registration email squatting: when a verified Google identity claims
      // a previously unverified local account, clear any squatted password and revoke prior sessions.
      if (!user.isVerified && !user.googleId) {
        user.passwordHash = '';
        user.authProvider = 'google';
        user.resetPasswordTokenHash = null;
        user.resetPasswordExpiresAt = null;
        user.tokenVersion = (user.tokenVersion ?? 0) + 1;
      }
      user.googleId = googleUid;
      user.isVerified = true;
      user.updatedAt = now;
      await persistUser(user);
    } else {
      isNewUser = true;
      const rawName =
        typeof decoded.name === 'string' && decoded.name.trim().length >= 2
          ? decoded.name.trim()
          : email.split('@')[0].replace(/[._-]+/g, ' ');
      const safeName = rawName.slice(0, 50).padEnd(2, 'U');

      user = {
        id: crypto.randomUUID(),
        name: safeName,
        email,
        phone: '',
        passwordHash: '',
        authProvider: 'google',
        googleId: googleUid,
        tokenVersion: 0,
        resetPasswordTokenHash: null,
        resetPasswordExpiresAt: null,
        role: 'user',
        isVerified: true,
        countdownSeconds: 5,
        soundAlert: true,
        shakeDetect: true,
        dropDetect: true,
        motionSensitivity: 'balanced',
        createdAt: now,
        updatedAt: now,
      };
      usersById.set(user.id, user);
      usersByEmail.set(user.email, user.id);
      await persistUser(user);
    }

    const token = generateToken(user);
    setSessionCookie(req, res, token);
    return res.status(isNewUser ? 201 : 200).json({
      success: true,
      isNewUser,
      message: isNewUser ? 'Account created with Google.' : 'Signed in with Google.',
      token,
      user: sanitizeUser(user),
    });
  } catch {
    return res.status(500).json({ success: false, message: 'Server error during Google sign in.' });
  }
});

app.post('/api/auth/forgot-password', async (req: Request, res: Response) => {
  try {
    const email = cleanText(req.body?.email, 120).toLowerCase();
    if (isRateLimited('forgot', `${getClientIp(req)}:${email}`, 5, 15 * 60 * 1000)) {
      return res.status(429).json({
        success: false,
        message: 'Too many reset requests. Please wait 15 minutes before trying again.',
      });
    }
    if (!EMAIL_RE.test(email)) {
      return res.status(400).json({ success: false, message: 'Please provide a valid email address.' });
    }

    const emailConfigured = isEmailConfigured();
    const userId = usersByEmail.get(email);
    const user = userId ? usersById.get(userId) : undefined;

    if (!emailConfigured) {
      return res.status(200).json({
        success: true,
        emailConfigured: false,
        message:
          'Password reset emails are not active yet. Add RESEND_API_KEY and EMAIL_FROM in server environment settings to send reset links. You can also continue with Google to sign in without a password.',
      });
    }

    if (user) {
      const rawToken = crypto.randomBytes(32).toString('base64url');
      user.resetPasswordTokenHash = sha256Hex(rawToken);
      user.resetPasswordExpiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS).toISOString();
      user.updatedAt = new Date().toISOString();
      await persistUser(user);

      const resetUrl = `${resolveAppOrigin(req)}/?resetToken=${encodeURIComponent(rawToken)}`;
      await sendPasswordResetEmail(user.email, user.name, resetUrl);
    }

    return res.status(200).json({
      success: true,
      emailConfigured: true,
      message: 'If an account matches that email, a password reset link has been sent. Please check your inbox and spam folder.',
    });
  } catch {
    return res.status(500).json({ success: false, message: 'Could not process password reset request.' });
  }
});

app.get('/api/auth/reset-password/verify', (req: Request, res: Response) => {
  const token = isString(req.query?.token) ? req.query.token.trim() : '';
  if (!RESET_TOKEN_RE.test(token)) {
    return res.status(200).json({ success: false, valid: false, message: 'Invalid or expired reset link.' });
  }

  const incomingHash = sha256Hex(token);
  let matched: UserRecord | undefined;
  for (const candidate of usersById.values()) {
    if (candidate.resetPasswordTokenHash && safeEqualString(candidate.resetPasswordTokenHash, incomingHash)) {
      matched = candidate;
      break;
    }
  }

  if (
    !matched ||
    !matched.resetPasswordExpiresAt ||
    new Date(matched.resetPasswordExpiresAt).getTime() <= Date.now()
  ) {
    return res.status(200).json({
      success: false,
      valid: false,
      message: 'This reset link is invalid or has expired. Please request a new one.',
    });
  }

  return res.status(200).json({ success: true, valid: true });
});

app.post('/api/auth/reset-password', async (req: Request, res: Response) => {
  try {
    if (isRateLimited('reset', getClientIp(req), 10, 15 * 60 * 1000)) {
      return res.status(429).json({ success: false, message: 'Too many reset attempts. Please try again later.' });
    }

    const token = isString(req.body?.token) ? req.body.token.trim() : '';
    const newPassword = isString(req.body?.newPassword) ? req.body.newPassword : '';

    if (!RESET_TOKEN_RE.test(token)) {
      return res.status(400).json({ success: false, message: 'This reset link is invalid or has expired.' });
    }
    if (newPassword.length < 6 || newPassword.length > 128) {
      return res.status(400).json({ success: false, message: 'New password must be between 6 and 128 characters.' });
    }

    const incomingHash = sha256Hex(token);
    let user: UserRecord | undefined;
    for (const candidate of usersById.values()) {
      if (candidate.resetPasswordTokenHash && safeEqualString(candidate.resetPasswordTokenHash, incomingHash)) {
        user = candidate;
        break;
      }
    }

    if (!user || !user.resetPasswordExpiresAt || new Date(user.resetPasswordExpiresAt).getTime() <= Date.now()) {
      if (user) {
        user.resetPasswordTokenHash = null;
        user.resetPasswordExpiresAt = null;
        user.updatedAt = new Date().toISOString();
        await persistUser(user);
      }
      return res.status(400).json({
        success: false,
        message: 'This reset link is invalid or has expired. Please request a new one.',
      });
    }

    user.passwordHash = await bcrypt.hash(newPassword, 10);
    user.tokenVersion = (user.tokenVersion ?? 0) + 1;
    user.resetPasswordTokenHash = null;
    user.resetPasswordExpiresAt = null;
    user.updatedAt = new Date().toISOString();
    await persistUser(user);

    return res.status(200).json({
      success: true,
      message: 'Your password has been reset. You can now sign in with your new password.',
    });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to reset password.' });
  }
});

app.get('/api/auth/me', protect, (req: AuthRequest, res: Response) => {
  const token = generateToken(req.user!);
  setSessionCookie(req, res, token);
  return res.status(200).json({
    success: true,
    token,
    user: sanitizeUser(req.user!),
  });
});

app.put('/api/auth/profile', protect, async (req: AuthRequest, res: Response) => {
  const user = req.user!;
  const name = req.body?.name !== undefined ? cleanText(req.body.name, 50) : user.name;
  const phone =
    req.body?.phone !== undefined ? cleanText(req.body.phone, 20).replace(/[\s-]/g, '') : user.phone;
  const countdownRaw = req.body?.countdownSeconds;
  const soundAlert = req.body?.soundAlert;
  const shakeDetect = req.body?.shakeDetect;
  const dropDetect = req.body?.dropDetect;
  const motionSensitivity = req.body?.motionSensitivity;
  const pushAlertsEnabled = req.body?.pushAlertsEnabled;
  const pushTone = req.body?.pushTone;
  const pushVibrate = req.body?.pushVibrate;
  const pushLockScreenDetails = req.body?.pushLockScreenDetails;

  if (name.length < 2) {
    return res.status(400).json({ success: false, message: 'Full name must be at least 2 characters.' });
  }
  const allowEmptyPhone = !user.phone && phone === '';
  if (!allowEmptyPhone && !PHONE_RE.test(phone)) {
    return res.status(400).json({ success: false, message: 'Please provide a valid phone number (7–15 digits).' });
  }

  if (phone) {
    for (const existing of usersById.values()) {
      if (existing.id !== user.id && existing.phone && (existing.phone === phone || phonesMatch(existing.phone, phone))) {
        return res.status(409).json({ success: false, message: 'This phone number is already used by another account.' });
      }
    }
  }

  user.name = name;
  user.phone = phone;
  if (countdownRaw === 3 || countdownRaw === 5 || countdownRaw === 10) {
    user.countdownSeconds = countdownRaw;
  }
  if (typeof soundAlert === 'boolean') {
    user.soundAlert = soundAlert;
  }
  if (typeof shakeDetect === 'boolean') {
    user.shakeDetect = shakeDetect;
  }
  if (typeof dropDetect === 'boolean') {
    user.dropDetect = dropDetect;
  }
  if (motionSensitivity === 'low' || motionSensitivity === 'balanced' || motionSensitivity === 'high') {
    user.motionSensitivity = motionSensitivity;
  }
  if (typeof pushAlertsEnabled === 'boolean') {
    user.pushAlertsEnabled = pushAlertsEnabled;
  }
  if (pushTone === 'siren' || pushTone === 'urgent_chime' || pushTone === 'gentle') {
    user.pushTone = pushTone;
  }
  if (typeof pushVibrate === 'boolean') {
    user.pushVibrate = pushVibrate;
  }
  if (typeof pushLockScreenDetails === 'boolean') {
    user.pushLockScreenDetails = pushLockScreenDetails;
  }
  user.updatedAt = new Date().toISOString();
  await persistUser(user);

  return res.status(200).json({
    success: true,
    message: 'Profile updated.',
    user: sanitizeUser(user),
  });
});

app.put('/api/auth/password', protect, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.user!;
    const currentPassword = isString(req.body?.currentPassword) ? req.body.currentPassword : '';
    const newPassword = isString(req.body?.newPassword) ? req.body.newPassword : '';

    if (!newPassword || newPassword.length < 6 || newPassword.length > 128) {
      return res.status(400).json({ success: false, message: 'New password must be between 6 and 128 characters.' });
    }

    if (user.passwordHash) {
      if (!currentPassword) {
        return res.status(400).json({ success: false, message: 'Current and new passwords are required.' });
      }
      const isMatch = await bcrypt.compare(currentPassword, user.passwordHash);
      if (!isMatch) {
        return res.status(401).json({ success: false, message: 'Current password is incorrect.' });
      }
    }

    user.passwordHash = await bcrypt.hash(newPassword, 10);
    user.tokenVersion = (user.tokenVersion ?? 0) + 1;
    user.resetPasswordTokenHash = null;
    user.resetPasswordExpiresAt = null;
    user.updatedAt = new Date().toISOString();
    await persistUser(user);
    const nextToken = generateToken(user);
    setSessionCookie(req, res, nextToken);
    return res.status(200).json({
      success: true,
      message: 'Password updated successfully.',
      token: nextToken,
      user: sanitizeUser(user),
    });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to update password.' });
  }
});

app.post('/api/auth/logout', (req: Request, res: Response) => {
  clearSessionCookie(req, res);
  return res.status(200).json({ success: true, message: 'Signed out.' });
});

// ── Contacts Routes ──────────────────────────────────────────────────────────
app.get('/api/contacts', protect, (req: AuthRequest, res: Response) => {
  const userId = req.user!.id;
  const rawContacts = Array.from(contactsById.values())
    .filter((c) => c.userId === userId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  for (const c of rawContacts) {
    expireStaleWaitingLink(c);
  }
  const contacts = rawContacts.map(sanitizeContact);
  return res.status(200).json({ success: true, count: contacts.length, contacts });
});

app.post('/api/contacts', protect, async (req: AuthRequest, res: Response) => {
  const name = cleanText(req.body?.name, 50);
  const phone = cleanText(req.body?.phone, 20).replace(/[\s-]/g, '');
  const rawEmail = req.body?.email !== undefined ? cleanText(req.body.email, 120).toLowerCase() : '';
  const relationship = cleanText(req.body?.relationship, 30);

  if (name.length < 2) {
    return res.status(400).json({ success: false, message: 'Contact name must be at least 2 characters.' });
  }
  if (!PHONE_RE.test(phone)) {
    return res.status(400).json({ success: false, message: 'Enter a valid phone number (7–15 digits).' });
  }
  if (rawEmail && !EMAIL_RE.test(rawEmail)) {
    return res.status(400).json({ success: false, message: 'Enter a valid email address or leave it blank.' });
  }
  if (!relationship) {
    return res.status(400).json({ success: false, message: 'Please select or enter a relationship.' });
  }

  const existingContacts = Array.from(contactsById.values()).filter((c) => c.userId === req.user!.id);
  if (existingContacts.length >= 25) {
    return res.status(400).json({ success: false, message: 'You can save up to 25 trusted contacts per account.' });
  }
  if (existingContacts.some((c) => phonesMatch(c.phone, phone))) {
    return res.status(409).json({ success: false, message: 'A contact with this phone number is already in your list.' });
  }

  const now = new Date().toISOString();
  const contact: ContactRecord = {
    id: crypto.randomUUID(),
    userId: req.user!.id,
    name,
    phone,
    email: rawEmail || null,
    relationship,
    telegramStatus: 'not_connected',
    createdAt: now,
    updatedAt: now,
  };
  contactsById.set(contact.id, contact);
  await persistContact(contact);

  return res.status(201).json({ success: true, message: 'Contact added.', contact: sanitizeContact(contact) });
});

app.put('/api/contacts/:id', protect, async (req: AuthRequest, res: Response) => {
  const id = req.params.id;
  const contact = contactsById.get(id);
  if (!contact || contact.userId !== req.user!.id) {
    return res.status(404).json({ success: false, message: 'Contact not found.' });
  }

  const name = req.body?.name !== undefined ? cleanText(req.body.name, 50) : contact.name;
  const phone =
    req.body?.phone !== undefined ? cleanText(req.body.phone, 20).replace(/[\s-]/g, '') : contact.phone;
  const rawEmail =
    req.body?.email !== undefined ? cleanText(req.body.email, 120).toLowerCase() : (contact.email ?? '');
  const relationship =
    req.body?.relationship !== undefined ? cleanText(req.body.relationship, 30) : contact.relationship;

  if (name.length < 2) {
    return res.status(400).json({ success: false, message: 'Contact name must be at least 2 characters.' });
  }
  if (!PHONE_RE.test(phone)) {
    return res.status(400).json({ success: false, message: 'Enter a valid phone number (7–15 digits).' });
  }
  if (rawEmail && !EMAIL_RE.test(rawEmail)) {
    return res.status(400).json({ success: false, message: 'Enter a valid email address or leave it blank.' });
  }
  if (!relationship) {
    return res.status(400).json({ success: false, message: 'Relationship is required.' });
  }

  const phoneChangedToDifferentPerson = !phonesMatch(contact.phone, phone);
  if (phoneChangedToDifferentPerson) {
    for (const other of contactsById.values()) {
      if (other.userId === req.user!.id && other.id !== contact.id && phonesMatch(other.phone, phone)) {
        return res.status(409).json({ success: false, message: 'Another contact already uses this phone number.' });
      }
    }
  }

  contact.name = name;
  contact.phone = phone;
  contact.email = rawEmail || null;
  contact.relationship = relationship;
  // If the phone number was replaced with a different person's number, unlink Telegram
  // so SOS alerts are never accidentally routed to the previous person.
  if (phoneChangedToDifferentPerson && (contact.telegramChatId || contact.telegramStatus === 'waiting')) {
    delete contact.telegramChatId;
    contact.telegramStatus = 'not_connected';
    contact.telegramDisplayName = null;
    contact.telegramUsername = null;
    contact.telegramConnectedAt = null;
    contact.telegramLinkTokenHash = null;
    contact.telegramLinkExpiresAt = null;
    contact.telegramError = 'Phone number changed — reconnect Telegram for the new number.';
  }
  contact.updatedAt = new Date().toISOString();
  await persistContact(contact);

  return res.status(200).json({ success: true, message: 'Contact updated.', contact: sanitizeContact(contact) });
});

// Generate a unique, expiring, one-time Telegram deep-link token for a contact
app.post('/api/contacts/:id/telegram/link', protect, async (req: AuthRequest, res: Response) => {
  const contact = contactsById.get(req.params.id);
  if (!contact || contact.userId !== req.user!.id) {
    return res.status(404).json({ success: false, message: 'Contact not found.' });
  }

  const botInfo = await fetchTelegramBotInfo(true);
  if (!botInfo.configured || !botInfo.tokenValid || !botInfo.botUsername) {
    return res.status(400).json({
      success: false,
      message: botInfo.error || 'Telegram bot is not configured on the server yet.',
    });
  }

  const rawToken = crypto.randomBytes(18).toString('base64url');
  const expiresAt = new Date(Date.now() + TELEGRAM_LINK_TTL_MS).toISOString();

  // Overwrite any prior pending token so older deep links are immediately invalidated.
  contact.telegramLinkTokenHash = sha256Hex(rawToken);
  contact.telegramLinkExpiresAt = expiresAt;
  contact.telegramStatus = 'waiting';
  contact.telegramError = null;
  contact.updatedAt = new Date().toISOString();
  await persistContact(contact);

  const deepLink = `https://t.me/${encodeURIComponent(botInfo.botUsername)}?start=${encodeURIComponent(rawToken)}`;

  return res.status(200).json({
    success: true,
    contact: sanitizeContact(contact),
    deepLink,
    botUsername: botInfo.botUsername,
    expiresAt,
    mode: botInfo.webhookActive ? 'webhook' : 'polling',
  });
});

// Poll connection state for a contact (checks expiry and runs fallback getUpdates sync when webhook isn't active)
app.get('/api/contacts/:id/telegram/status', protect, async (req: AuthRequest, res: Response) => {
  const contact = contactsById.get(req.params.id);
  if (!contact || contact.userId !== req.user!.id) {
    return res.status(404).json({ success: false, message: 'Contact not found.' });
  }

  const force = req.query.force === '1' || req.query.force === 'true';
  expireStaleWaitingLink(contact);

  let webhookActive = false;
  let webhookUrl: string | null = null;
  let webhookLastError: string | null = null;
  if (contact.telegramStatus === 'waiting') {
    const botInfo = await fetchTelegramBotInfo(force);
    webhookActive = botInfo.webhookActive;
    webhookUrl = botInfo.webhookUrl;
    webhookLastError = botInfo.webhookLastError;
    if (botInfo.configured && botInfo.tokenValid && !botInfo.webhookActive) {
      await syncTelegramLinksFromUpdates(force);
    }
    expireStaleWaitingLink(contact);
  }

  return res.status(200).json({
    success: true,
    contact: sanitizeContact(contact),
    webhookActive,
    webhookUrl,
    webhookLastError,
    pollError: lastTelegramPollError,
  });
});

// Disconnect Telegram from a contact (keeps phone/SMS/WhatsApp untouched)
app.delete('/api/contacts/:id/telegram', protect, async (req: AuthRequest, res: Response) => {
  const contact = contactsById.get(req.params.id);
  if (!contact || contact.userId !== req.user!.id) {
    return res.status(404).json({ success: false, message: 'Contact not found.' });
  }

  delete contact.telegramChatId;
  contact.telegramStatus = 'not_connected';
  contact.telegramDisplayName = null;
  contact.telegramUsername = null;
  contact.telegramConnectedAt = null;
  contact.telegramLinkTokenHash = null;
  contact.telegramLinkExpiresAt = null;
  contact.telegramError = null;
  contact.updatedAt = new Date().toISOString();
  await persistContact(contact);

  return res.status(200).json({
    success: true,
    message: 'Telegram disconnected.',
    contact: sanitizeContact(contact),
  });
});

app.delete('/api/contacts/:id', protect, async (req: AuthRequest, res: Response) => {
  const id = req.params.id;
  const contact = contactsById.get(id);
  if (!contact || contact.userId !== req.user!.id) {
    return res.status(404).json({ success: false, message: 'Contact not found.' });
  }

  contactsById.delete(id);
  await deleteContactDoc(id);
  return res.status(200).json({ success: true, message: 'Contact deleted.' });
});

// ── SOS Routes ───────────────────────────────────────────────────────────────
app.post('/api/sos', protect, async (req: AuthRequest, res: Response) => {
  const userId = req.user!.id;
  const nowMs = Date.now();

  // Cooldown guard with exact remaining seconds message
  for (const existing of sosEventsById.values()) {
    if (existing.userId === userId && existing.status === 'active') {
      const elapsed = nowMs - new Date(existing.createdAt).getTime();
      if (elapsed < SOS_COOLDOWN_MS) {
        const remainingSec = Math.max(1, Math.ceil((SOS_COOLDOWN_MS - elapsed) / 1000));
        return res.status(429).json({
          success: false,
          message: `An active SOS is already open. Please wait ${remainingSec}s before triggering another, or resolve the active alert first.`,
          existingEventId: existing.id,
          retryAfterSeconds: remainingSec,
        });
      }
    }
  }

  // Burst protection even if active events are resolved/deleted rapidly
  if (isRateLimited('sos', userId, 10, 10 * 60 * 1000)) {
    return res.status(429).json({
      success: false,
      message: 'Too many SOS alerts sent recently. Please wait a few minutes before sending another.',
    });
  }

  const latParsed = parseFiniteCoord(req.body?.latitude, 90);
  const lngParsed = parseFiniteCoord(req.body?.longitude, 180);
  const hasCoords = latParsed !== null && lngParsed !== null;
  const validAccuracy = hasCoords ? parseAccuracyMeters(req.body?.accuracy) : null;

  const triggerRaw = req.body?.triggerSource;
  const triggerSource: TriggerSource =
    triggerRaw === 'shake' || triggerRaw === 'drop' ? triggerRaw : 'manual';

  const note = cleanText(req.body?.note, 240);
  const now = new Date(nowMs).toISOString();

  const location: SosEventRecord['location'] = {
    latitude: hasCoords ? latParsed : null,
    longitude: hasCoords ? lngParsed : null,
    accuracy: hasCoords ? validAccuracy : null,
    available: hasCoords,
    updatedAt: hasCoords ? now : undefined,
  };

  // Automatic delivery in parallel across:
  // 1) Direct In-App Alert (instant for any contact matching a NariShield user by email or phone)
  // 2) Background FCM Push Notification (to all active registered devices of matched trusted contact)
  // 3) Email Alert via Resend (with retries & deduplication; never blocks SOS)
  // 4) Free Telegram Bot API (for contacts with telegramChatId linked)
  // 5) Optional Twilio SMS (when configured)
  const eventId = crypto.randomUUID();
  const userContacts = Array.from(contactsById.values()).filter((c) => c.userId === userId);
  const smsBody = formatSmsBody(req.user!.name, note, triggerSource, location);
  const emailReady = isEmailConfigured();
  const telegramReady = isTelegramConfigured();
  const twilioReady = isTwilioConfigured();

  const createdSosAlerts: InAppAlertRecord[] = [];
  const perContactResults = await Promise.all(
    userContacts.map(async (c): Promise<NotificationAttempt[]> => {
      const attempts: NotificationAttempt[] = [];
      const matchedUser = findMatchingUserForContact(c);
      const channelBatchPromises: Promise<NotificationAttempt[]>[] = [];

      if (matchedUser) {
        const alertId = crypto.randomUUID();
        const alertRecord: InAppAlertRecord = {
          id: alertId,
          recipientUserId: matchedUser.id,
          senderUserId: userId,
          senderName: req.user!.name,
          relationship: c.relationship,
          kind: 'sos',
          sosEventId: eventId,
          status: 'active',
          triggerSource,
          note,
          location,
          read: false,
          deliveredAt: null,
          openedAt: null,
          createdAt: now,
          updatedAt: now,
        };
        inAppAlertsById.set(alertRecord.id, alertRecord);
        createdSosAlerts.push(alertRecord);
        attempts.push({
          contactName: c.name,
          contactPhone: c.phone,
          contactEmail: c.email ?? null,
          relationship: c.relationship,
          provider: 'inapp',
          status: 'sent',
          errorDetail: null,
          alertId,
          attemptedAt: new Date().toISOString(),
        });

        channelBatchPromises.push(
          dispatchEmergencyFcmToUser({
            recipientUser: matchedUser,
            contactName: c.name,
            contactPhone: c.phone,
            contactEmail: c.email ?? null,
            relationship: c.relationship,
            senderName: req.user!.name,
            kind: 'sos',
            alertId,
            triggerSource,
            note,
            location,
            dedupeScope: `sos:${eventId}`,
          })
        );
      }

      if (emailReady && c.email) {
        channelBatchPromises.push(
          sendAlertEmail({
            toEmail: c.email,
            contactName: c.name,
            senderName: req.user!.name,
            kind: 'sos',
            triggerSource,
            note,
            location,
            dedupeKey: `sos:${eventId}:${c.email.toLowerCase()}`,
          }).then((emailOutcome) => [
            {
              contactName: c.name,
              contactPhone: c.phone,
              contactEmail: c.email ?? null,
              relationship: c.relationship,
              provider: 'email' as const,
              status: emailOutcome.status,
              errorDetail: emailOutcome.errorDetail,
              attemptedAt: new Date().toISOString(),
            },
          ])
        );
      }

      if (telegramReady && c.telegramChatId && c.telegramStatus === 'connected') {
        channelBatchPromises.push(
          dispatchTelegramMessage(c.telegramChatId, smsBody, location).then((tgOutcome) => [
            {
              contactName: c.name,
              contactPhone: c.phone,
              contactEmail: c.email ?? null,
              relationship: c.relationship,
              provider: 'telegram' as const,
              status: tgOutcome.status,
              errorDetail: tgOutcome.errorDetail,
              attemptedAt: new Date().toISOString(),
            },
          ])
        );
      }

      if (twilioReady) {
        channelBatchPromises.push(
          dispatchSms(c.phone, smsBody).then((twOutcome) => [
            {
              contactName: c.name,
              contactPhone: c.phone,
              contactEmail: c.email ?? null,
              relationship: c.relationship,
              provider: twOutcome.provider,
              status: twOutcome.status,
              errorDetail: twOutcome.errorDetail,
              attemptedAt: new Date().toISOString(),
            },
          ])
        );
      }

      const settled = await Promise.allSettled(channelBatchPromises);
      for (const r of settled) {
        if (r.status === 'fulfilled') {
          attempts.push(...r.value);
        }
      }

      if (attempts.length === 0) {
        attempts.push({
          contactName: c.name,
          contactPhone: c.phone,
          contactEmail: c.email ?? null,
          relationship: c.relationship,
          provider: 'mock',
          status: 'sent',
          errorDetail: 'Manual notification ready — send via WhatsApp or SMS below.',
          attemptedAt: new Date().toISOString(),
        });
      }

      return attempts;
    })
  );

  const deliveryResults: NotificationAttempt[] = perContactResults.flat();

  const event: SosEventRecord = {
    id: eventId,
    userId,
    status: 'active',
    triggerSource,
    location,
    note,
    notificationAttempts: deliveryResults,
    resolvedAt: null,
    createdAt: now,
    updatedAt: now,
  };

  sosEventsById.set(event.id, event);
  await Promise.all([
    persistSosEvent(event),
    ...createdSosAlerts.map((a) => persistInAppAlert(a)),
  ]);

  return res.status(201).json({
    success: true,
    message: 'SOS event recorded.',
    emailConfigured: emailReady,
    smsConfigured: twilioReady,
    telegramConfigured: telegramReady,
    fcmConfigured: Boolean(firebaseAdminMessaging),
    event,
  });
});

app.patch('/api/sos/:id/location', protect, async (req: AuthRequest, res: Response) => {
  const id = req.params.id;
  const event = sosEventsById.get(id);
  if (!event || event.userId !== req.user!.id) {
    return res.status(404).json({ success: false, message: 'SOS event not found.' });
  }
  if (event.status !== 'active') {
    return res.status(409).json({ success: false, message: 'Only active SOS events receive live location updates.' });
  }

  const lat = parseFiniteCoord(req.body?.latitude, 90);
  const lng = parseFiniteCoord(req.body?.longitude, 180);
  if (lat === null || lng === null) {
    return res.status(400).json({ success: false, message: 'Valid latitude and longitude are required.' });
  }

  const prevLoc = event.location;
  const wasUnavailable = !prevLoc.available;
  const nextAccuracy = parseAccuracyMeters(req.body?.accuracy);
  const movedMeters =
    prevLoc.available && prevLoc.latitude != null && prevLoc.longitude != null
      ? haversineMeters(prevLoc.latitude, prevLoc.longitude, lat, lng)
      : 0;
  const accuracyImproved =
    prevLoc.accuracy != null &&
    nextAccuracy != null &&
    prevLoc.accuracy - nextAccuracy >= 50 &&
    nextAccuracy < prevLoc.accuracy * 0.6;

  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();
  event.location = {
    latitude: lat,
    longitude: lng,
    accuracy: nextAccuracy,
    available: true,
    updatedAt: now,
  };
  event.updatedAt = now;

  // Update any direct In-App SOS alerts live in real time
  const updatedAlerts: InAppAlertRecord[] = [];
  for (const a of inAppAlertsById.values()) {
    if (a.sosEventId === event.id && a.senderUserId === req.user!.id) {
      a.location = event.location;
      a.updatedAt = now;
      updatedAlerts.push(a);
    }
  }
  await Promise.all([
    persistSosEvent(event),
    ...updatedAlerts.map((a) => persistInAppAlert(a)),
  ]);

  // If initial SOS fired without GPS, also send a one-time follow-up email with coordinates
  if (wasUnavailable && isEmailConfigured()) {
    const emailContacts = Array.from(contactsById.values()).filter(
      (c) => c.userId === req.user!.id && Boolean(c.email)
    );
    if (emailContacts.length > 0) {
      void Promise.allSettled(
        emailContacts.map((c) =>
          sendAlertEmail({
            toEmail: c.email!,
            contactName: c.name,
            senderName: req.user!.name,
            kind: 'location_update',
            location: event.location,
            dedupeKey: `sos-loc:${event.id}:${c.email!.toLowerCase()}`,
          })
        )
      );
    }
  }

  // Dispatch Telegram updates asynchronously so the client GPS stream stays instant.
  // - If initial SOS fired without GPS: send full message + map pin immediately.
  // - Otherwise, if GPS accuracy significantly sharpened or the user moved >= 50m
  //   (throttled to every 15s, or immediately on dramatic accuracy jump), push a fast sendLocation pin.
  if (isTelegramConfigured()) {
    const linkedContacts = Array.from(contactsById.values()).filter(
      (c) => c.userId === req.user!.id && Boolean(c.telegramChatId) && c.telegramStatus === 'connected'
    );
    if (linkedContacts.length > 0) {
      if (wasUnavailable) {
        lastLivePinPushByEvent.set(event.id, nowMs);
        const latFixed = lat.toFixed(6);
        const lngFixed = lng.toFixed(6);
        const accSuffix = event.location.accuracy != null ? ` (±${event.location.accuracy}m)` : '';
        const followUp = [
          `LOCATION UPDATE for active SOS from ${req.user!.name}:`,
          `Live location: https://www.google.com/maps?q=${latFixed},${lngFixed}`,
          `Coords: ${latFixed}, ${lngFixed}${accSuffix}`,
          'Sent automatically via NariShield.',
        ].join('\n');

        void Promise.allSettled(
          linkedContacts.map((c) => dispatchTelegramMessage(c.telegramChatId!, followUp, event.location))
        );
      } else if (accuracyImproved || movedMeters >= 50) {
        const lastPush = lastLivePinPushByEvent.get(event.id) ?? 0;
        const dramaticAccuracyJump =
          prevLoc.accuracy != null &&
          nextAccuracy != null &&
          prevLoc.accuracy >= 1000 &&
          nextAccuracy < 500;
        if (dramaticAccuracyJump || nowMs - lastPush >= 15000) {
          lastLivePinPushByEvent.set(event.id, nowMs);
          void Promise.allSettled(
            linkedContacts.map((c) => dispatchTelegramLocationOnly(c.telegramChatId!, { latitude: lat, longitude: lng }))
          );
        }
      }
    }
  }

  return res.status(200).json({ success: true, event });
});

app.get('/api/sos/history', protect, (req: AuthRequest, res: Response) => {
  const userId = req.user!.id;
  const events = Array.from(sosEventsById.values())
    .filter((e) => e.userId === userId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 50);

  return res.status(200).json({ success: true, count: events.length, events });
});

app.delete('/api/sos/history', protect, async (req: AuthRequest, res: Response) => {
  const userId = req.user!.id;
  const deletedIds = new Set<string>();

  for (const [id, event] of sosEventsById.entries()) {
    if (event.userId === userId) {
      sosEventsById.delete(id);
      lastLivePinPushByEvent.delete(id);
      deletedIds.add(id);
    }
  }

  let removedAlerts = 0;
  if (deletedIds.size > 0) {
    for (const [alertId, alert] of inAppAlertsById.entries()) {
      if (alert.senderUserId === userId && alert.sosEventId && deletedIds.has(alert.sosEventId)) {
        inAppAlertsById.delete(alertId);
        removedAlerts += 1;
      }
    }
    await Promise.all([
      deleteSosEventsByUser(userId),
      deleteInAppAlertsBySosIds(userId, Array.from(deletedIds)),
    ]);
  }

  return res.status(200).json({
    success: true,
    deletedCount: deletedIds.size,
    removedAlerts,
    message:
      deletedIds.size === 0
        ? 'SOS history is already empty.'
        : `Cleared ${deletedIds.size} SOS event${deletedIds.size === 1 ? '' : 's'}.`,
  });
});

app.delete('/api/sos/:id', protect, async (req: AuthRequest, res: Response) => {
  const userId = req.user!.id;
  const id = req.params.id;
  const event = sosEventsById.get(id);
  if (!event || event.userId !== userId) {
    return res.status(404).json({ success: false, message: 'SOS event not found.' });
  }

  sosEventsById.delete(id);
  lastLivePinPushByEvent.delete(id);

  for (const [alertId, alert] of inAppAlertsById.entries()) {
    if (alert.senderUserId === userId && alert.sosEventId === id) {
      inAppAlertsById.delete(alertId);
    }
  }
  await Promise.all([
    deleteSosEventDoc(id),
    deleteInAppAlertsBySosIds(userId, [id]),
  ]);

  return res.status(200).json({
    success: true,
    message: 'SOS event deleted.',
  });
});

app.patch('/api/sos/:id/resolve', protect, async (req: AuthRequest, res: Response) => {
  const id = req.params.id;
  const event = sosEventsById.get(id);
  if (!event || event.userId !== req.user!.id) {
    return res.status(404).json({ success: false, message: 'SOS event not found.' });
  }

  const nextStatus = req.body?.status;
  if (nextStatus !== 'resolved' && nextStatus !== 'false_alarm' && nextStatus !== 'cancelled') {
    return res.status(400).json({
      success: false,
      message: 'Status must be resolved, false_alarm, or cancelled.',
    });
  }

  const now = new Date().toISOString();
  event.status = nextStatus;
  event.resolvedAt = now;
  event.updatedAt = now;

  // Keep recipient's direct In-App SOS alert status synced in real time
  const updatedAlerts: InAppAlertRecord[] = [];
  for (const a of inAppAlertsById.values()) {
    if (a.sosEventId === event.id && a.senderUserId === req.user!.id) {
      a.status = 'resolved';
      a.updatedAt = now;
      updatedAlerts.push(a);
    }
  }
  await Promise.all([
    persistSosEvent(event),
    ...updatedAlerts.map((a) => persistInAppAlert(a)),
  ]);

  return res.status(200).json({
    success: true,
    message: 'Event status updated.',
    event,
  });
});

// ── Nearby Police Proxy Route ────────────────────────────────────────────────
// Always returns HTTP 200 with configured: false when API key is missing,
// fixing the original bug where HTTP 503 caused the frontend to skip its fallback screen.
app.get('/api/police/nearby', protect, async (req: Request, res: Response) => {
  const lat = parseFiniteCoord(req.query.lat, 90);
  const lng = parseFiniteCoord(req.query.lng, 180);
  const radiusRaw = Number(req.query.radius ?? 5000);

  if (lat === null || lng === null) {
    return res.status(400).json({
      success: false,
      message: 'Valid lat and lng query parameters are required.',
    });
  }

  const radius = Number.isFinite(radiusRaw) ? Math.min(Math.max(Math.round(radiusRaw), 500), 15000) : 5000;
  const apiKey = process.env.GOOGLE_MAPS_API_KEY;

  if (!apiKey || apiKey === 'YOUR_GOOGLE_MAPS_API_KEY') {
    return res.status(200).json({
      success: true,
      configured: false,
      stations: [],
      message: 'Set GOOGLE_MAPS_API_KEY on the server to enable automatic nearby station lookup.',
    });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);

  try {
    const url =
      `https://maps.googleapis.com/maps/api/place/nearbysearch/json` +
      `?location=${encodeURIComponent(`${lat},${lng}`)}` +
      `&radius=${encodeURIComponent(String(radius))}` +
      `&type=police` +
      `&key=${encodeURIComponent(apiKey)}`;

    const upstream = await fetch(url, { signal: controller.signal });
    const parsed = (await upstream.json()) as {
      status?: string;
      results?: Array<{
        place_id: string;
        name: string;
        vicinity?: string;
        geometry?: { location?: { lat?: number; lng?: number } };
        opening_hours?: { open_now?: boolean };
        rating?: number;
      }>;
    };

    if (parsed.status === 'REQUEST_DENIED') {
      return res.status(200).json({
        success: true,
        configured: false,
        stations: [],
        message: 'Google Maps API key is invalid or missing Places API access.',
      });
    }

    const stations = (parsed.results ?? []).map((place) => ({
      id: place.place_id,
      name: place.name,
      address: place.vicinity ?? '',
      lat: place.geometry?.location?.lat ?? 0,
      lng: place.geometry?.location?.lng ?? 0,
      open: place.opening_hours?.open_now ?? null,
      rating: place.rating ?? null,
    }));

    return res.status(200).json({
      success: true,
      configured: true,
      count: stations.length,
      stations,
    });
  } catch {
    return res.status(502).json({
      success: false,
      message: 'Could not reach the Google Places service. Use the direct map link below.',
    });
  } finally {
    clearTimeout(timeout);
  }
});

// Unknown API route handler
app.use('/api/*', (req: Request, res: Response) => {
  res.status(404).json({
    success: false,
    message: `API route ${req.originalUrl} not found.`,
  });
});

// Global JSON error handler
app.use((err: Error & { status?: number; type?: string }, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof SyntaxError && (err.status === 400 || err.type === 'entity.parse.failed')) {
    return res.status(400).json({ success: false, message: 'Invalid JSON request body.' });
  }
  console.error('Unhandled server error:', err.message);
  return res.status(500).json({ success: false, message: 'Internal server error.' });
});

// ── Vite dev middleware or production static assets ──────────────────────────
async function start() {
  await initMongoStore();

  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(__dirname, 'dist');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  let mongoRetryTimer: ReturnType<typeof setInterval> | null = null;
  if (!mongoConnected && cleanEnv('MONGO_URI')) {
    mongoRetryTimer = setInterval(() => {
      if (!mongoConnected) {
        void initMongoStore();
      } else if (mongoRetryTimer) {
        clearInterval(mongoRetryTimer);
        mongoRetryTimer = null;
      }
    }, 30000);
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`NariShield running on http://0.0.0.0:${PORT}`);
    if (isTelegramConfigured()) {
      void fetchTelegramBotInfo(true);
    }
  });

  const shutdown = () => {
    if (mongoRetryTimer) clearInterval(mongoRetryTimer);
    server.close(() => {
      if (mongoClient) {
        void mongoClient.close().finally(() => process.exit(0));
      } else {
        process.exit(0);
      }
    });
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
