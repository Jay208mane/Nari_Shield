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

type TelegramConnectionStatus = 'not_connected' | 'waiting' | 'connected' | 'failed';

interface ContactRecord {
  id: string;
  userId: string;
  name: string;
  phone: string;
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
  relationship: string;
  provider: 'telegram' | 'twilio' | 'mock';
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
  data: { botUsername: string | null; botName: string | null; webhookActive: boolean; error: string | null };
} | null = null;

async function fetchTelegramBotInfo(forceRefresh = false): Promise<{
  configured: boolean;
  tokenValid: boolean;
  botUsername: string | null;
  botName: string | null;
  webhookConfigured: boolean;
  webhookActive: boolean;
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
        error: describeTelegramError(meRes.status, meJson.description),
      };
    }
    let webhookActive = false;
    if (whRes && whRes.ok) {
      const whJson = (await whRes.json().catch(() => ({}))) as { ok?: boolean; result?: { url?: string } };
      webhookActive = Boolean(whJson.ok && whJson.result?.url);
    }
    const data = {
      botUsername: typeof meJson.result.username === 'string' ? meJson.result.username : null,
      botName: typeof meJson.result.first_name === 'string' ? meJson.result.first_name : null,
      webhookActive,
      error: null,
    };
    botInfoCache = { tokenFingerprint: fingerprint, expiresAt: Date.now() + 2 * 60 * 1000, data };
    return { configured: true, tokenValid: true, webhookConfigured, ...data };
  } catch {
    return {
      configured: true,
      tokenValid: true,
      botUsername: null,
      botName: null,
      webhookConfigured,
      webhookActive: false,
      error: 'Could not reach api.telegram.org. Check network access and try again.',
    };
  } finally {
    clearTimeout(timeout);
  }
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

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        disable_web_page_preview: false,
      }),
      signal: controller.signal,
    });

    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string };
    if (!res.ok || !json.ok) {
      return {
        status: 'failed',
        errorDetail: describeTelegramError(res.status, json.description),
      };
    }

    // Best-effort native GPS pin attachment when coordinates are available
    if (
      coords?.available &&
      coords.latitude != null &&
      coords.longitude != null &&
      Number.isFinite(coords.latitude) &&
      Number.isFinite(coords.longitude)
    ) {
      try {
        const locController = new AbortController();
        const locTimeout = setTimeout(() => locController.abort(), 5000);
        try {
          await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/sendLocation`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: chatId,
              latitude: coords.latitude,
              longitude: coords.longitude,
            }),
            signal: locController.signal,
          });
        } finally {
          clearTimeout(locTimeout);
        }
      } catch {
        // Text message with Maps link already delivered successfully
      }
    }

    return { status: 'sent', errorDetail: null };
  } catch {
    return {
      status: 'failed',
      errorDetail: 'Telegram request timed out or could not be reached.',
    };
  } finally {
    clearTimeout(timeout);
  }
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
    saveStore();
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
  const match = rawText.trim().match(/^\/start(?:@[A-Za-z0-9_]+)?\s+([A-Za-z0-9_-]+)$/);
  if (!match) {
    return { matched: false, connected: false };
  }

  const rawToken = match[1];
  const chatId = String(chat.id);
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
    saveStore();
    if (replyEnabled) {
      await dispatchTelegramMessage(
        chatId,
        'This NariShield linking link has expired. Ask your contact to click Reconnect Telegram for a fresh link.'
      );
    }
    return { matched: true, connected: false, reason: 'token_expired' };
  }

  // Prevent linking the same Telegram account to multiple contacts accidentally
  let conflictingContact: ContactRecord | undefined;
  for (const other of contactsById.values()) {
    if (other.id !== target.id && other.telegramChatId === chatId) {
      conflictingContact = other;
      break;
    }
  }
  if (conflictingContact) {
    target.telegramStatus = 'failed';
    target.telegramLinkTokenHash = null;
    target.telegramLinkExpiresAt = null;
    target.telegramError = 'This Telegram account is already linked to another emergency contact.';
    target.updatedAt = new Date().toISOString();
    saveStore();
    if (replyEnabled) {
      await dispatchTelegramMessage(
        chatId,
        'This Telegram account is already linked to another emergency contact in NariShield. Disconnect that contact first if you want to relink it here.'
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
  saveStore();

  const owner = usersById.get(target.userId);
  const ownerName = owner?.name ?? 'your contact';

  if (replyEnabled) {
    await dispatchTelegramMessage(
      chatId,
      `Connected! You are now linked as ${target.name} (${target.relationship}) to receive automatic SOS alerts from ${ownerName} via NariShield.`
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
 */
async function syncTelegramLinksFromUpdates(): Promise<void> {
  const token = cleanEnv('TELEGRAM_BOT_TOKEN');
  if (!token || !isValidTelegramToken(token)) return;
  const now = Date.now();
  if (now - lastTelegramPollAt < 2500) return;
  if (telegramPollInFlight) return telegramPollInFlight;

  lastTelegramPollAt = now;
  telegramPollInFlight = (async () => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    try {
      const url = `https://api.telegram.org/bot${encodeURIComponent(token)}/getUpdates?limit=30&allowed_updates=${encodeURIComponent(JSON.stringify(['message']))}`;
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) return;
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        result?: Array<{
          update_id?: number;
          message?: { text?: string; chat?: TelegramIncomingChat };
        }>;
      };
      if (!json.ok || !Array.isArray(json.result)) return;

      for (const upd of json.result) {
        if (typeof upd.update_id === 'number') {
          if (processedTelegramUpdateIds.has(upd.update_id)) continue;
          processedTelegramUpdateIds.add(upd.update_id);
          if (processedTelegramUpdateIds.size > 500) {
            const first = processedTelegramUpdateIds.values().next().value;
            if (typeof first === 'number') processedTelegramUpdateIds.delete(first);
          }
        }
        if (upd.message?.text) {
          await processTelegramStartCommand(upd.message.text, upd.message.chat, true);
        }
      }
    } catch {
      // Non-fatal fallback polling error
    } finally {
      clearTimeout(timeout);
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
    telegramConfigured: isTelegramConfigured(),
    telegramTokenValid: isValidTelegramToken(cleanEnv('TELEGRAM_BOT_TOKEN')),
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
  if (!host || /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host)) {
    return res.status(400).json({
      success: false,
      message: 'Telegram webhooks require a public HTTPS URL. In local preview, automatic polling fallback handles linking.',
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
  const rawContacts = Array.from(contactsById.values())
    .filter((c) => c.userId === userId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  for (const c of rawContacts) {
    expireStaleWaitingLink(c);
  }
  const contacts = rawContacts.map(sanitizeContact);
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
    telegramStatus: 'not_connected',
    createdAt: now,
    updatedAt: now,
  };
  contactsById.set(contact.id, contact);
  saveStore();

  return res.status(201).json({ success: true, message: 'Contact added.', contact: sanitizeContact(contact) });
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

  return res.status(200).json({ success: true, message: 'Contact updated.', contact: sanitizeContact(contact) });
});

// Generate a unique, expiring, one-time Telegram deep-link token for a contact
app.post('/api/contacts/:id/telegram/link', protect, async (req: AuthRequest, res: Response) => {
  const contact = contactsById.get(req.params.id);
  if (!contact || contact.userId !== req.user!.id) {
    return res.status(404).json({ success: false, message: 'Contact not found.' });
  }

  const botInfo = await fetchTelegramBotInfo();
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
  saveStore();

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

  expireStaleWaitingLink(contact);

  if (contact.telegramStatus === 'waiting') {
    const botInfo = await fetchTelegramBotInfo();
    if (botInfo.configured && botInfo.tokenValid && !botInfo.webhookActive) {
      await syncTelegramLinksFromUpdates();
    }
    expireStaleWaitingLink(contact);
  }

  return res.status(200).json({
    success: true,
    contact: sanitizeContact(contact),
  });
});

// Disconnect Telegram from a contact (keeps phone/SMS/WhatsApp untouched)
app.delete('/api/contacts/:id/telegram', protect, (req: AuthRequest, res: Response) => {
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
  saveStore();

  return res.status(200).json({
    success: true,
    message: 'Telegram disconnected.',
    contact: sanitizeContact(contact),
  });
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

  // Automatic delivery: free Telegram Bot API (for contacts with telegramChatId)
  // plus optional Twilio SMS when Twilio credentials are configured.
  // Records honest per-contact status; falls back to 'mock' (manual SMS/WhatsApp) otherwise.
  const userContacts = Array.from(contactsById.values()).filter((c) => c.userId === userId);
  const smsBody = formatSmsBody(req.user!.name, note, triggerSource, location);
  const telegramReady = isTelegramConfigured();
  const twilioReady = isTwilioConfigured();

  const perContactResults = await Promise.all(
    userContacts.map(async (c): Promise<NotificationAttempt[]> => {
      const attempts: NotificationAttempt[] = [];

      if (telegramReady && c.telegramChatId && c.telegramStatus === 'connected') {
        const tgOutcome = await dispatchTelegramMessage(c.telegramChatId, smsBody, location);
        attempts.push({
          contactName: c.name,
          contactPhone: c.phone,
          relationship: c.relationship,
          provider: 'telegram',
          status: tgOutcome.status,
          errorDetail: tgOutcome.errorDetail,
          attemptedAt: new Date().toISOString(),
        });
      }

      if (twilioReady) {
        const twOutcome = await dispatchSms(c.phone, smsBody);
        attempts.push({
          contactName: c.name,
          contactPhone: c.phone,
          relationship: c.relationship,
          provider: twOutcome.provider,
          status: twOutcome.status,
          errorDetail: twOutcome.errorDetail,
          attemptedAt: new Date().toISOString(),
        });
      }

      if (attempts.length === 0) {
        attempts.push({
          contactName: c.name,
          contactPhone: c.phone,
          relationship: c.relationship,
          provider: 'mock',
          status: 'sent',
          errorDetail: telegramReady
            ? 'No Telegram Chat ID linked — send via SMS or WhatsApp below.'
            : 'No automatic alert channel configured — send via SMS or WhatsApp below.',
          attemptedAt: new Date().toISOString(),
        });
      }

      return attempts;
    })
  );

  const deliveryResults: NotificationAttempt[] = perContactResults.flat();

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
    smsConfigured: twilioReady,
    telegramConfigured: telegramReady,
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

  const lat = Number(req.body?.latitude);
  const lng = Number(req.body?.longitude);
  const accRaw = Number(req.body?.accuracy);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return res.status(400).json({ success: false, message: 'Valid latitude and longitude are required.' });
  }

  const wasUnavailable = !event.location.available;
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

  // If the initial SOS fired before GPS locked, send a one-time follow-up
  // location update + map pin via Telegram as soon as coordinates arrive.
  if (wasUnavailable && isTelegramConfigured()) {
    const linkedContacts = Array.from(contactsById.values()).filter(
      (c) => c.userId === req.user!.id && Boolean(c.telegramChatId) && c.telegramStatus === 'connected'
    );
    if (linkedContacts.length > 0) {
      const latFixed = lat.toFixed(6);
      const lngFixed = lng.toFixed(6);
      const accSuffix = event.location.accuracy != null ? ` (±${event.location.accuracy}m)` : '';
      const followUp = [
        `LOCATION UPDATE for active SOS from ${req.user!.name}:`,
        `Live location: https://www.google.com/maps?q=${latFixed},${lngFixed}`,
        `Coords: ${latFixed}, ${lngFixed}${accSuffix}`,
        'Sent automatically via NariShield.',
      ].join('\n');

      await Promise.all(
        linkedContacts.map((c) => dispatchTelegramMessage(c.telegramChatId!, followUp, event.location))
      );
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
