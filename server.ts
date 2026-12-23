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

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
const SOS_COOLDOWN_MS = 2 * 60 * 1000;

type UserRole = 'user' | 'admin';
type SosStatus = 'active' | 'resolved' | 'cancelled' | 'false_alarm';

type MotionSensitivity = 'low' | 'balanced' | 'high';
type TriggerSource = 'manual' | 'shake' | 'drop';

interface UserRecord {
  id: string;
  name: string;
  email: string;
  phone: string;
  passwordHash: string;
  role: UserRole;
  isVerified: boolean;
  countdownSeconds: 3 | 5 | 10;
  soundAlert: boolean;
  shakeDetect: boolean;
  dropDetect: boolean;
  motionSensitivity: MotionSensitivity;
  createdAt: string;
  updatedAt: string;
}

interface ContactRecord {
  id: string;
  userId: string;
  name: string;
  phone: string;
  relationship: string;
  createdAt: string;
  updatedAt: string;
}

interface NotificationAttempt {
  contactName: string;
  contactPhone: string;
  relationship: string;
  provider: 'twilio' | 'mock';
  status: 'sent' | 'failed';
  errorDetail?: string | null;
  attemptedAt: string;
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

// ── Persistent local store (survives server restarts; bcrypt hashes only) ────
const DATA_FILE = path.resolve(__dirname, '.narishield-data.json');
const usersById = new Map<string, UserRecord>();
const usersByEmail = new Map<string, string>();
const contactsById = new Map<string, ContactRecord>();
const sosEventsById = new Map<string, SosEventRecord>();

interface PersistedSnapshot {
  users: UserRecord[];
  contacts: ContactRecord[];
  sosEvents: SosEventRecord[];
}

function loadStore() {
  try {
    if (!fs.existsSync(DATA_FILE)) return;
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedSnapshot>;
    for (const u of parsed.users ?? []) {
      if (u && typeof u.id === 'string' && typeof u.email === 'string' && typeof u.passwordHash === 'string') {
        usersById.set(u.id, u);
        usersByEmail.set(u.email.toLowerCase(), u.id);
      }
    }
    for (const c of parsed.contacts ?? []) {
      if (c && typeof c.id === 'string' && typeof c.userId === 'string') {
        contactsById.set(c.id, c);
      }
    }
    for (const e of parsed.sosEvents ?? []) {
      if (e && typeof e.id === 'string' && typeof e.userId === 'string') {
        sosEventsById.set(e.id, e);
      }
    }
  } catch {
    console.warn('Could not load local store — starting with empty state.');
  }
}

function saveStore() {
  try {
    const payload: PersistedSnapshot = {
      users: Array.from(usersById.values()),
      contacts: Array.from(contactsById.values()),
      sosEvents: Array.from(sosEventsById.values()),
    };
    const tmpFile = `${DATA_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(payload), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpFile, DATA_FILE);
  } catch {
    console.warn('Could not persist local store.');
  }
}

loadStore();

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
    countdownSeconds: u.countdownSeconds,
    soundAlert: u.soundAlert,
    shakeDetect: u.shakeDetect,
    dropDetect: u.dropDetect,
    motionSensitivity: u.motionSensitivity,
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
  };
}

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

function generateToken(userId: string): string {
  return jwt.sign({ id: userId }, JWT_SECRET, { expiresIn: '7d' });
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
app.set('trust proxy', 1);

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

// ── Auth middleware ──────────────────────────────────────────────────────────
function protect(req: AuthRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ success: false, message: 'Access denied. Please sign in.' });
  }
  const token = header.slice(7).trim();
  if (!token) {
    return res.status(401).json({ success: false, message: 'Access denied. Missing session token.' });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET) as { id?: string };
    if (!decoded.id) {
      return res.status(401).json({ success: false, message: 'Invalid session token.' });
    }
    const user = usersById.get(decoded.id);
    if (!user) {
      return res.status(401).json({ success: false, message: 'Account no longer exists. Please sign in again.' });
    }
    req.user = user;
    return next();
  } catch {
    return res.status(401).json({ success: false, message: 'Session expired. Please sign in again.' });
  }
}

// ── Core Health Route ────────────────────────────────────────────────────────
app.get('/api/health', (_req, res) => {
  res.json({
    success: true,
    service: 'NariShield API',
    status: 'healthy',
    storage: 'local-persistent',
    smsConfigured: isTwilioConfigured(),
    smsSidValid: isValidTwilioSid(cleanEnv('TWILIO_ACCOUNT_SID')),
    smsFromValid: isValidFromNumber(cleanFromNumber()),
  });
});

// ── Auth Routes ──────────────────────────────────────────────────────────────
app.post('/api/auth/register', async (req: Request, res: Response) => {
  try {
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
      if (existing.phone === phone) {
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
    saveStore();

    const token = generateToken(user.id);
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

    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Please provide both email and password.' });
    }

    const userId = usersByEmail.get(email);
    const user = userId ? usersById.get(userId) : undefined;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Invalid email or password.' });
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      return res.status(401).json({ success: false, message: 'Invalid email or password.' });
    }

    const token = generateToken(user.id);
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

app.get('/api/auth/me', protect, (req: AuthRequest, res: Response) => {
  return res.status(200).json({
    success: true,
    user: sanitizeUser(req.user!),
  });
});

app.put('/api/auth/profile', protect, (req: AuthRequest, res: Response) => {
  const user = req.user!;
  const name = req.body?.name !== undefined ? cleanText(req.body.name, 50) : user.name;
  const phone =
    req.body?.phone !== undefined ? cleanText(req.body.phone, 20).replace(/[\s-]/g, '') : user.phone;
  const countdownRaw = req.body?.countdownSeconds;
  const soundAlert = req.body?.soundAlert;
  const shakeDetect = req.body?.shakeDetect;
  const dropDetect = req.body?.dropDetect;
  const motionSensitivity = req.body?.motionSensitivity;

  if (name.length < 2) {
    return res.status(400).json({ success: false, message: 'Full name must be at least 2 characters.' });
  }
  if (!PHONE_RE.test(phone)) {
    return res.status(400).json({ success: false, message: 'Please provide a valid phone number (7–15 digits).' });
  }

  for (const existing of usersById.values()) {
    if (existing.id !== user.id && existing.phone === phone) {
      return res.status(409).json({ success: false, message: 'This phone number is already used by another account.' });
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
  user.updatedAt = new Date().toISOString();
  saveStore();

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

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ success: false, message: 'Current and new passwords are required.' });
    }
    if (newPassword.length < 6 || newPassword.length > 128) {
      return res.status(400).json({ success: false, message: 'New password must be between 6 and 128 characters.' });
    }

    const isMatch = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!isMatch) {
      return res.status(401).json({ success: false, message: 'Current password is incorrect.' });
    }

    user.passwordHash = await bcrypt.hash(newPassword, 10);
    user.updatedAt = new Date().toISOString();
    saveStore();
    return res.status(200).json({ success: true, message: 'Password updated successfully.' });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to update password.' });
  }
});

// ── Contacts Routes ──────────────────────────────────────────────────────────
app.get('/api/contacts', protect, (req: AuthRequest, res: Response) => {
  const userId = req.user!.id;
  const contacts = Array.from(contactsById.values())
    .filter((c) => c.userId === userId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return res.status(200).json({ success: true, count: contacts.length, contacts });
});

app.post('/api/contacts', protect, (req: AuthRequest, res: Response) => {
  const name = cleanText(req.body?.name, 50);
  const phone = cleanText(req.body?.phone, 20).replace(/[\s-]/g, '');
  const relationship = cleanText(req.body?.relationship, 30);

  if (name.length < 2) {
    return res.status(400).json({ success: false, message: 'Contact name must be at least 2 characters.' });
  }
  if (!PHONE_RE.test(phone)) {
    return res.status(400).json({ success: false, message: 'Enter a valid phone number (7–15 digits).' });
  }
  if (!relationship) {
    return res.status(400).json({ success: false, message: 'Please select or enter a relationship.' });
  }

  const now = new Date().toISOString();
  const contact: ContactRecord = {
    id: crypto.randomUUID(),
    userId: req.user!.id,
    name,
    phone,
    relationship,
    createdAt: now,
    updatedAt: now,
  };
  contactsById.set(contact.id, contact);
  saveStore();

  return res.status(201).json({ success: true, message: 'Contact added.', contact });
});

app.put('/api/contacts/:id', protect, (req: AuthRequest, res: Response) => {
  const id = req.params.id;
  const contact = contactsById.get(id);
  if (!contact || contact.userId !== req.user!.id) {
    return res.status(404).json({ success: false, message: 'Contact not found.' });
  }

  const name = req.body?.name !== undefined ? cleanText(req.body.name, 50) : contact.name;
  const phone =
    req.body?.phone !== undefined ? cleanText(req.body.phone, 20).replace(/[\s-]/g, '') : contact.phone;
  const relationship =
    req.body?.relationship !== undefined ? cleanText(req.body.relationship, 30) : contact.relationship;

  if (name.length < 2) {
    return res.status(400).json({ success: false, message: 'Contact name must be at least 2 characters.' });
  }
  if (!PHONE_RE.test(phone)) {
    return res.status(400).json({ success: false, message: 'Enter a valid phone number (7–15 digits).' });
  }
  if (!relationship) {
    return res.status(400).json({ success: false, message: 'Relationship is required.' });
  }

  contact.name = name;
  contact.phone = phone;
  contact.relationship = relationship;
  contact.updatedAt = new Date().toISOString();
  saveStore();

  return res.status(200).json({ success: true, message: 'Contact updated.', contact });
});

app.delete('/api/contacts/:id', protect, (req: AuthRequest, res: Response) => {
  const id = req.params.id;
  const contact = contactsById.get(id);
  if (!contact || contact.userId !== req.user!.id) {
    return res.status(404).json({ success: false, message: 'Contact not found.' });
  }

  contactsById.delete(id);
  saveStore();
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

  const latRaw = Number(req.body?.latitude);
  const lngRaw = Number(req.body?.longitude);
  const accRaw = Number(req.body?.accuracy);
  const hasCoords =
    req.body?.latitude != null &&
    req.body?.longitude != null &&
    Number.isFinite(latRaw) &&
    Number.isFinite(lngRaw) &&
    Math.abs(latRaw) <= 90 &&
    Math.abs(lngRaw) <= 180;

  const validAccuracy =
    req.body?.accuracy != null && Number.isFinite(accRaw) && accRaw >= 0 ? Math.round(accRaw) : null;

  const triggerRaw = req.body?.triggerSource;
  const triggerSource: TriggerSource =
    triggerRaw === 'shake' || triggerRaw === 'drop' ? triggerRaw : 'manual';

  const note = cleanText(req.body?.note, 240);
  const now = new Date(nowMs).toISOString();

  const location: SosEventRecord['location'] = {
    latitude: hasCoords ? latRaw : null,
    longitude: hasCoords ? lngRaw : null,
    accuracy: hasCoords ? validAccuracy : null,
    available: hasCoords,
    updatedAt: hasCoords ? now : undefined,
  };

  // Automatic direct SMS dispatch via Twilio when configured (no user tap required).
  // Falls back safely to 'mock' preview mode if Twilio secrets are not set.
  const userContacts = Array.from(contactsById.values()).filter((c) => c.userId === userId);
  const smsBody = formatSmsBody(req.user!.name, note, triggerSource, location);

  const deliveryResults = await Promise.all(
    userContacts.map(async (c): Promise<NotificationAttempt> => {
      const outcome = await dispatchSms(c.phone, smsBody);
      return {
        contactName: c.name,
        contactPhone: c.phone,
        relationship: c.relationship,
        provider: outcome.provider,
        status: outcome.status,
        errorDetail: outcome.errorDetail,
        attemptedAt: new Date().toISOString(),
      };
    })
  );

  const event: SosEventRecord = {
    id: crypto.randomUUID(),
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
  saveStore();

  return res.status(201).json({
    success: true,
    message: 'SOS event recorded.',
    smsConfigured: isTwilioConfigured(),
    event,
  });
});

app.patch('/api/sos/:id/location', protect, (req: AuthRequest, res: Response) => {
  const id = req.params.id;
  const event = sosEventsById.get(id);
  if (!event || event.userId !== req.user!.id) {
    return res.status(404).json({ success: false, message: 'SOS event not found.' });
  }
  if (event.status !== 'active') {
    return res.status(409).json({ success: false, message: 'Only active SOS events receive live location updates.' });
  }

  const lat = Number(req.body?.latitude);
  const lng = Number(req.body?.longitude);
  const accRaw = Number(req.body?.accuracy);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return res.status(400).json({ success: false, message: 'Valid latitude and longitude are required.' });
  }

  const now = new Date().toISOString();
  event.location = {
    latitude: lat,
    longitude: lng,
    accuracy: Number.isFinite(accRaw) && accRaw >= 0 ? Math.round(accRaw) : null,
    available: true,
    updatedAt: now,
  };
  event.updatedAt = now;
  saveStore();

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

app.patch('/api/sos/:id/resolve', protect, (req: AuthRequest, res: Response) => {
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
  saveStore();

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
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  const radiusRaw = Number(req.query.radius ?? 5000);

  if (
    req.query.lat === undefined ||
    req.query.lng === undefined ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    Math.abs(lat) > 90 ||
    Math.abs(lng) > 180
  ) {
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
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error('Unhandled server error:', err.message);
  res.status(500).json({ success: false, message: 'Internal server error.' });
});

// ── Vite dev middleware or production static assets ──────────────────────────
async function start() {
  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(__dirname, 'dist');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`NariShield running on http://0.0.0.0:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
