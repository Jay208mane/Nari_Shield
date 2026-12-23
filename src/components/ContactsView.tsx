import { useState, useMemo, useEffect, useCallback, type FormEvent } from 'react';
import {
  Plus,
  Search,
  PhoneCall,
  MessageSquare,
  Pencil,
  Trash2,
  Users,
  Send,
  RefreshCw,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  Clock,
  Copy,
  Check,
  Unlink,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { getInitials } from '../lib/geo';
import { buildSmsHref, buildSosMessage, buildWhatsAppHref } from '../lib/sms';
import { Modal, ConfirmDialog } from './ui/Modal';
import type {
  EmergencyContact,
  GeoCoords,
  TelegramConnectionStatus,
  TelegramLinkResponse,
  TelegramStatusInfo,
} from '../types';

interface ContactsViewProps {
  userName: string;
  coords: GeoCoords | null;
  contacts: EmergencyContact[];
  loading: boolean;
  error: string;
  telegramConfigured: boolean;
  onRefresh: () => void;
  onNotify: (tone: 'success' | 'error' | 'info', text: string) => void;
}

const RELATIONSHIPS = ['Mother', 'Father', 'Sister', 'Brother', 'Partner', 'Friend', 'Other'];

const TG_STATUS_META: Record<
  TelegramConnectionStatus,
  { label: string; textClass: string; bgClass: string }
> = {
  not_connected: {
    label: 'Not Connected',
    textClass: 'text-muted',
    bgClass: 'bg-subtle',
  },
  waiting: {
    label: 'Waiting for Telegram Confirmation',
    textClass: 'text-caution',
    bgClass: 'bg-caution-soft',
  },
  connected: {
    label: 'Connected',
    textClass: 'text-safe',
    bgClass: 'bg-safe-soft',
  },
  failed: {
    label: 'Connection Failed',
    textClass: 'text-signal',
    bgClass: 'bg-signal-soft',
  },
};

function formatRemaining(expiresAt: string | null | undefined, nowMs: number): string {
  if (!expiresAt) return '';
  const diffSec = Math.max(0, Math.floor((new Date(expiresAt).getTime() - nowMs) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function ContactsView({
  userName,
  coords,
  contacts,
  loading,
  error,
  telegramConfigured,
  onRefresh,
  onNotify,
}: ContactsViewProps) {
  const [query, setQuery] = useState('');
  const [relFilter, setRelFilter] = useState('All');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<EmergencyContact | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<EmergencyContact | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  // Bot status & webhook readiness
  const [tgStatus, setTgStatus] = useState<TelegramStatusInfo | null>(null);
  const [webhookBusy, setWebhookBusy] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);

  // Connect Telegram modal state
  const [linkContact, setLinkContact] = useState<EmergencyContact | null>(null);
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkError, setLinkError] = useState('');
  const [deepLink, setDeepLink] = useState<string | null>(null);
  const [linkExpiresAt, setLinkExpiresAt] = useState<string | null>(null);
  const [linkMode, setLinkMode] = useState<'webhook' | 'polling'>('polling');
  const [copiedLink, setCopiedLink] = useState(false);
  const [unlinkBusy, setUnlinkBusy] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Form state (no manual Chat ID field — Telegram is optional via Connect Telegram)
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [relationship, setRelationship] = useState('Mother');
  const [formError, setFormError] = useState('');
  const [saveBusy, setSaveBusy] = useState(false);

  const botReady = Boolean(tgStatus?.configured && tgStatus.tokenValid && !tgStatus.error);

  const loadTgStatus = useCallback(async () => {
    try {
      const res = await apiRequest<{ success: boolean } & TelegramStatusInfo>('/api/telegram/status');
      setTgStatus({
        configured: Boolean(res.configured),
        tokenValid: Boolean(res.tokenValid),
        botUsername: res.botUsername ?? null,
        botName: res.botName ?? null,
        webhookConfigured: Boolean(res.webhookConfigured),
        webhookActive: Boolean(res.webhookActive),
        error: res.error ?? null,
      });
    } catch {
      // Non-blocking status check
    }
  }, []);

  useEffect(() => {
    void loadTgStatus();
  }, [loadTgStatus, telegramConfigured]);

  const startTelegramLink = useCallback(
    async (contact: EmergencyContact) => {
      setLinkContact(contact);
      setLinkBusy(true);
      setLinkError('');
      setDeepLink(null);
      setLinkExpiresAt(null);
      setCopiedLink(false);
      try {
        const res = await apiRequest<TelegramLinkResponse>(`/api/contacts/${contact.id}/telegram/link`, {
          method: 'POST',
        });
        setLinkContact(res.contact);
        setDeepLink(res.deepLink);
        setLinkExpiresAt(res.expiresAt);
        setLinkMode(res.mode);
        onRefresh();
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not create Telegram connection link.';
        setLinkError(msg);
      } finally {
        setLinkBusy(false);
      }
    },
    [onRefresh]
  );

  // Poll contact connection status while Waiting for Telegram Confirmation
  useEffect(() => {
    const waitingContacts = contacts.filter((c) => c.telegramStatus === 'waiting');
    const activeWaitingId = linkContact?.telegramStatus === 'waiting' ? linkContact.id : waitingContacts[0]?.id;
    if (!activeWaitingId) return;

    const tickTimer = window.setInterval(() => setNowMs(Date.now()), 1000);
    const pollTimer = window.setInterval(() => {
      const idsToPoll = Array.from(
        new Set([
          ...waitingContacts.map((c) => c.id),
          ...(linkContact?.telegramStatus === 'waiting' ? [linkContact.id] : []),
        ])
      );
      for (const id of idsToPoll) {
        void apiRequest<{ success: boolean; contact: EmergencyContact }>(`/api/contacts/${id}/telegram/status`)
          .then((res) => {
            const next = res.contact;
            if (linkContact && next.id === linkContact.id) {
              setLinkContact(next);
            }
            if (next.telegramStatus === 'connected') {
              onNotify('success', `${next.name} is now connected on Telegram.`);
              onRefresh();
            } else if (next.telegramStatus === 'failed') {
              onNotify('error', next.telegramError || `Telegram connection failed for ${next.name}.`);
              onRefresh();
            }
          })
          .catch(() => {
            // Transient poll error; next tick will retry
          });
      }
    }, 3000);

    return () => {
      window.clearInterval(tickTimer);
      window.clearInterval(pollTimer);
    };
  }, [contacts, linkContact, onNotify, onRefresh]);

  const disconnectTelegram = async (contact: EmergencyContact) => {
    setUnlinkBusy(true);
    try {
      const res = await apiRequest<{ success: boolean; contact: EmergencyContact }>(
        `/api/contacts/${contact.id}/telegram`,
        { method: 'DELETE' }
      );
      if (linkContact?.id === contact.id) {
        setLinkContact(res.contact);
        setDeepLink(null);
        setLinkExpiresAt(null);
      }
      if (editing?.id === contact.id) {
        setEditing(res.contact);
      }
      onNotify('info', `Disconnected Telegram for ${contact.name}. SMS and WhatsApp still work.`);
      onRefresh();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to disconnect Telegram.');
    } finally {
      setUnlinkBusy(false);
    }
  };

  const registerWebhook = async () => {
    setWebhookBusy(true);
    try {
      const res = await apiRequest<{ success: boolean; message?: string }>('/api/telegram/webhook/register', {
        method: 'POST',
      });
      onNotify('success', res.message || 'Telegram webhook registered.');
      await loadTgStatus();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to register webhook.');
    } finally {
      setWebhookBusy(false);
    }
  };

  const sendTestTelegram = async (contact: EmergencyContact) => {
    setTestingId(contact.id);
    try {
      const res = await apiRequest<{ success: boolean; delivered?: boolean; message?: string }>('/api/telegram/test', {
        method: 'POST',
        body: JSON.stringify({ contactId: contact.id }),
      });
      if (res.delivered) {
        onNotify('success', res.message || `Test alert sent to ${contact.name} on Telegram.`);
      } else {
        onNotify('error', res.message || 'Telegram test alert failed.');
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to send Telegram test alert.');
    } finally {
      setTestingId(null);
    }
  };

  const copyDeepLink = async () => {
    if (!deepLink) return;
    try {
      await navigator.clipboard.writeText(deepLink);
      setCopiedLink(true);
      onNotify('success', 'One-time Telegram link copied.');
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      onNotify('error', 'Clipboard access was blocked by the browser.');
    }
  };

  const openAdd = () => {
    setEditing(null);
    setName('');
    setPhone('');
    setRelationship('Mother');
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (contact: EmergencyContact) => {
    setEditing(contact);
    setName(contact.name);
    setPhone(contact.phone);
    setRelationship(contact.relationship);
    setFormError('');
    setModalOpen(true);
  };

  const saveContact = async (connectAfter: boolean) => {
    const trimmedName = name.trim();
    const cleanPhone = phone.trim().replace(/[\s-]/g, '');
    if (trimmedName.length < 2) {
      setFormError('Contact name must be at least 2 characters.');
      return;
    }
    if (!/^\+?[0-9]{7,15}$/.test(cleanPhone)) {
      setFormError('Enter a valid phone number (7–15 digits).');
      return;
    }
    if (!relationship.trim()) {
      setFormError('Select a relationship.');
      return;
    }

    setSaveBusy(true);
    setFormError('');
    try {
      const payload = {
        name: trimmedName,
        phone: cleanPhone,
        relationship: relationship.trim(),
      };
      let savedContact: EmergencyContact;
      if (editing) {
        const res = await apiRequest<{ success: boolean; contact: EmergencyContact }>(`/api/contacts/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        savedContact = res.contact;
        onNotify('success', `Updated ${trimmedName}.`);
      } else {
        const res = await apiRequest<{ success: boolean; contact: EmergencyContact }>('/api/contacts', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        savedContact = res.contact;
        onNotify('success', `Added ${trimmedName} to trusted contacts.`);
      }
      setModalOpen(false);
      onRefresh();
      if (connectAfter) {
        await startTelegramLink(savedContact);
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save contact.');
    } finally {
      setSaveBusy(false);
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    await saveContact(false);
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    try {
      await apiRequest(`/api/contacts/${deleteTarget.id}`, { method: 'DELETE' });
      onNotify('info', `Removed ${deleteTarget.name}.`);
      setDeleteTarget(null);
      onRefresh();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to remove contact.');
    } finally {
      setDeleteBusy(false);
    }
  };

  const filterTabs = useMemo(() => {
    const used = Array.from(new Set(contacts.map((c) => c.relationship)));
    return ['All', ...used];
  }, [contacts]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return contacts.filter((c) => {
      if (relFilter !== 'All' && c.relationship !== relFilter) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.relationship.toLowerCase().includes(q)
      );
    });
  }, [contacts, query, relFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-medium text-muted">Emergency Circle</p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-ink">
            Trusted Contacts
          </h1>
        </div>
        <button
          type="button"
          onClick={openAdd}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-plum px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-plum-hover whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          Add Contact
        </button>
      </div>

      {/* Free Telegram Bot Readiness Banner */}
      <div className="rounded-2xl border border-line bg-surface p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                botReady ? 'bg-safe-soft text-safe' : 'bg-plum-soft text-plum'
              }`}
            >
              <Send className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-ink">
                {botReady
                  ? `Automatic Telegram alerts ready${tgStatus?.botUsername ? ` (@${tgStatus.botUsername})` : ''}`
                  : 'Connect contacts via Telegram (optional & free)'}
              </p>
              <p className="mt-0.5 text-xs leading-relaxed text-muted">
                {botReady
                  ? 'No Chat IDs needed — click Connect Telegram on any contact to generate a secure one-time link. SMS and WhatsApp stay available without Telegram.'
                  : tgStatus?.error
                    ? tgStatus.error
                    : 'Set TELEGRAM_BOT_TOKEN on the server to enable one-tap Telegram linking. Phone calls, SMS, and WhatsApp always work without Telegram.'}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {botReady && tgStatus?.webhookConfigured && !tgStatus.webhookActive && (
              <button
                type="button"
                onClick={() => void registerWebhook()}
                disabled={webhookBusy}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-plum px-3.5 text-xs font-semibold text-white transition-colors hover:bg-plum-hover disabled:opacity-60 whitespace-nowrap"
              >
                {webhookBusy ? 'Enabling...' : 'Enable Webhook'}
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadTgStatus()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-line bg-canvas px-3 text-xs font-semibold text-ink transition-colors hover:bg-subtle whitespace-nowrap"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Check
            </button>
          </div>
        </div>
      </div>

      {contacts.length > 0 && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search contacts..."
              aria-label="Search emergency contacts"
              className="min-h-[42px] w-full rounded-xl border border-line bg-surface pl-10 pr-4 text-sm text-ink placeholder:text-muted/60 focus:border-plum"
            />
          </div>

          {filterTabs.length > 2 && (
            <div className="flex max-w-full items-center gap-1 overflow-x-auto scrollbar-none rounded-xl bg-subtle p-1">
              {filterTabs.map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setRelFilter(tab)}
                  className={`min-h-[34px] shrink-0 rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                    relFilter === tab ? 'bg-surface text-ink shadow-xs' : 'text-muted hover:text-ink'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {loading ? (
        <div className="flex min-h-[240px] items-center justify-center rounded-2xl border border-line bg-surface">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-line border-t-plum" />
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-signal/30 bg-signal-soft p-6 text-center">
          <p className="text-sm font-medium text-signal">{error}</p>
          <button
            type="button"
            onClick={onRefresh}
            className="mt-4 min-h-[40px] rounded-xl bg-surface px-4 py-2 text-xs font-semibold text-ink border border-line"
          >
            Retry
          </button>
        </div>
      ) : contacts.length === 0 ? (
        <div className="rounded-2xl border border-line bg-surface p-10 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-plum-soft text-plum">
            <Users className="h-7 w-7" />
          </div>
          <h2 className="font-display text-lg font-bold text-ink">No trusted contacts yet</h2>
          <p className="mx-auto mt-1.5 max-w-sm text-sm text-muted">
            Add family members or close friends who should be alerted immediately whenever you trigger an SOS.
          </p>
          <button
            type="button"
            onClick={openAdd}
            className="mt-6 inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-plum px-6 py-2.5 text-sm font-semibold text-white hover:bg-plum-hover"
          >
            <Plus className="h-4 w-4" />
            Add First Contact
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-line bg-surface p-8 text-center">
          <p className="text-sm font-medium text-ink">No contacts match your search.</p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setRelFilter('All');
            }}
            className="mt-3 text-xs font-semibold text-plum hover:underline"
          >
            Clear filters
          </button>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {filtered.map((contact) => {
            const smsHref = buildSmsHref(
              contact.phone,
              buildSosMessage({
                userName,
                location: coords
                  ? { available: true, latitude: coords.latitude, longitude: coords.longitude, accuracy: coords.accuracy }
                  : { available: false, latitude: null, longitude: null },
              })
            );
            const stMeta = TG_STATUS_META[contact.telegramStatus ?? 'not_connected'];
            const isConnected = contact.telegramStatus === 'connected';
            const isWaiting = contact.telegramStatus === 'waiting';
            const isFailed = contact.telegramStatus === 'failed';

            return (
              <div
                key={contact.id}
                className="flex flex-col justify-between gap-4 rounded-2xl border border-line bg-surface p-4 sm:p-5"
              >
                <div className="flex min-w-0 items-start gap-3.5">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-plum-soft font-display text-sm font-bold text-plum sm:h-12 sm:w-12">
                    {getInitials(contact.name)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate font-display text-base font-semibold text-ink">
                      {contact.name}
                    </h3>
                    <p className="mt-0.5 truncate text-xs text-muted">
                      {contact.relationship} · <span className="font-mono tabular-nums">{contact.phone}</span>
                    </p>

                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-semibold ${stMeta.bgClass} ${stMeta.textClass}`}
                      >
                        {isConnected && <CheckCircle2 className="h-3 w-3 shrink-0" />}
                        {isWaiting && <Clock className="h-3 w-3 shrink-0 animate-pulse" />}
                        {isFailed && <AlertCircle className="h-3 w-3 shrink-0" />}
                        {stMeta.label}
                      </span>
                      {isConnected && (contact.telegramDisplayName || contact.telegramUsername) && (
                        <span className="truncate text-[11px] text-muted">
                          {contact.telegramDisplayName}
                          {contact.telegramUsername ? ` (@${contact.telegramUsername})` : ''}
                        </span>
                      )}
                      {isWaiting && contact.telegramLinkExpiresAt && (
                        <span className="font-mono text-[11px] tabular-nums text-caution">
                          {formatRemaining(contact.telegramLinkExpiresAt, nowMs)}
                        </span>
                      )}
                    </div>

                    {isFailed && contact.telegramError && (
                      <p className="mt-1.5 text-[11px] leading-snug text-signal">{contact.telegramError}</p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void startTelegramLink(contact)}
                      disabled={!botReady}
                      title={!botReady ? 'Set TELEGRAM_BOT_TOKEN on server first' : undefined}
                      className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition-colors whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50 ${
                        isConnected || isFailed
                          ? 'border border-line bg-canvas text-ink hover:bg-subtle'
                          : 'bg-plum text-white hover:bg-plum-hover'
                      }`}
                    >
                      <Send className="h-3.5 w-3.5" />
                      {isConnected || isFailed
                        ? 'Reconnect Telegram'
                        : isWaiting
                          ? 'View Link'
                          : 'Connect Telegram'}
                    </button>
                    {isConnected && botReady && (
                      <button
                        type="button"
                        onClick={() => void sendTestTelegram(contact)}
                        disabled={testingId === contact.id}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-safe/30 bg-safe-soft px-3 text-xs font-semibold text-safe transition-colors hover:bg-safe hover:text-white disabled:opacity-50 whitespace-nowrap"
                      >
                        {testingId === contact.id ? (
                          <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          'Test'
                        )}
                      </button>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <a
                      href={smsHref}
                      aria-label={`Send SMS to ${contact.name}`}
                      title="Open SMS in Messages app"
                      className="flex h-9 w-9 items-center justify-center rounded-xl border border-line text-plum transition-colors hover:bg-plum-soft"
                    >
                      <MessageSquare className="h-4 w-4" />
                    </a>
                    <a
                      href={`tel:${contact.phone}`}
                      aria-label={`Call ${contact.name}`}
                      className="flex h-9 w-9 items-center justify-center rounded-xl border border-line text-safe transition-colors hover:bg-safe-soft"
                    >
                      <PhoneCall className="h-4 w-4" />
                    </a>
                    <button
                      type="button"
                      onClick={() => openEdit(contact)}
                      aria-label={`Edit ${contact.name}`}
                      className="flex h-9 w-9 items-center justify-center rounded-xl border border-line text-muted transition-colors hover:bg-subtle hover:text-ink"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(contact)}
                      aria-label={`Delete ${contact.name}`}
                      className="flex h-9 w-9 items-center justify-center rounded-xl border border-line text-signal transition-colors hover:bg-signal-soft"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Contact Modal (zero technical Chat ID entry required) */}
      <Modal
        open={modalOpen}
        title={editing ? 'Edit contact' : 'Add trusted contact'}
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSave} noValidate className="space-y-4">
          <div>
            <label htmlFor="contact-name" className="mb-1.5 block text-xs font-semibold text-ink">
              Full name
            </label>
            <input
              id="contact-name"
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setFormError('');
              }}
              placeholder="e.g. Meera Patel"
              className="min-h-[44px] w-full rounded-xl border border-line bg-canvas px-4 text-sm text-ink placeholder:text-muted/60 focus:border-plum focus:bg-surface"
            />
          </div>

          <div>
            <label htmlFor="contact-phone" className="mb-1.5 block text-xs font-semibold text-ink">
              Phone number
            </label>
            <input
              id="contact-phone"
              type="tel"
              value={phone}
              onChange={(e) => {
                setPhone(e.target.value);
                setFormError('');
              }}
              placeholder="e.g. +919876543210"
              className="min-h-[44px] w-full rounded-xl border border-line bg-canvas px-4 font-mono text-sm tabular-nums text-ink placeholder:font-sans placeholder:text-muted/60 focus:border-plum focus:bg-surface"
            />
          </div>

          <div>
            <span className="mb-2 block text-xs font-semibold text-ink">Relationship</span>
            <div className="flex flex-wrap gap-2">
              {RELATIONSHIPS.map((rel) => (
                <button
                  key={rel}
                  type="button"
                  onClick={() => {
                    setRelationship(rel);
                    setFormError('');
                  }}
                  className={`min-h-[38px] rounded-lg border px-3.5 text-xs font-semibold transition-colors ${
                    relationship === rel
                      ? 'border-plum bg-plum text-white'
                      : 'border-line bg-canvas text-muted hover:text-ink'
                  }`}
                >
                  {rel}
                </button>
              ))}
            </div>
          </div>

          {/* Optional Telegram Connection Summary inside Edit modal */}
          <div className="rounded-xl border border-line bg-canvas p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-ink">
                  Telegram auto-alerts <span className="font-normal text-muted">(optional)</span>
                </p>
                <p className={`mt-0.5 text-[11px] font-medium ${TG_STATUS_META[editing?.telegramStatus ?? 'not_connected'].textClass}`}>
                  {editing ? TG_STATUS_META[editing.telegramStatus].label : 'Not Connected — phone SMS & WhatsApp work right away'}
                </p>
              </div>
              {editing && (
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!botReady}
                    onClick={() => {
                      setModalOpen(false);
                      void startTelegramLink(editing);
                    }}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-plum px-3 text-[11px] font-semibold text-white hover:bg-plum-hover disabled:opacity-50 whitespace-nowrap"
                  >
                    <Send className="h-3 w-3" />
                    {editing.telegramStatus === 'connected' || editing.telegramStatus === 'failed'
                      ? 'Reconnect'
                      : 'Connect'}
                  </button>
                  {editing.telegramStatus === 'connected' && (
                    <button
                      type="button"
                      disabled={unlinkBusy}
                      onClick={() => void disconnectTelegram(editing)}
                      aria-label="Disconnect Telegram"
                      title="Disconnect Telegram"
                      className="flex h-[34px] w-[34px] items-center justify-center rounded-lg border border-line text-muted hover:bg-signal-soft hover:text-signal"
                    >
                      <Unlink className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              )}
            </div>
            {!editing && botReady && (
              <p className="mt-1.5 text-[11px] text-muted">
                Use <strong>Save &amp; Connect Telegram</strong> below to generate a secure one-time link for this contact.
              </p>
            )}
          </div>

          {formError && (
            <p role="alert" className="text-xs font-medium text-signal">
              {formError}
            </p>
          )}

          <div className="flex flex-col-reverse gap-2.5 pt-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              disabled={saveBusy}
              className="min-h-[44px] rounded-xl border border-line px-4 py-2.5 text-sm font-semibold text-ink hover:bg-subtle"
            >
              Cancel
            </button>
            {!editing && botReady && (
              <button
                type="button"
                disabled={saveBusy}
                onClick={() => void saveContact(true)}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-plum/35 bg-plum-soft px-4 py-2.5 text-sm font-semibold text-plum hover:bg-plum hover:text-white disabled:opacity-60 whitespace-nowrap"
              >
                <Send className="h-4 w-4" />
                Save &amp; Connect Telegram
              </button>
            )}
            <button
              type="submit"
              disabled={saveBusy}
              className="min-h-[44px] rounded-xl bg-plum px-5 py-2.5 text-sm font-semibold text-white hover:bg-plum-hover disabled:opacity-60"
            >
              {saveBusy ? 'Saving...' : editing ? 'Save Changes' : 'Add Contact'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Connect / Reconnect Telegram One-Time Link Modal */}
      <Modal
        open={Boolean(linkContact)}
        title={
          linkContact?.telegramStatus === 'connected'
            ? 'Telegram connected'
            : `Connect ${linkContact?.name ?? 'contact'} on Telegram`
        }
        onClose={() => setLinkContact(null)}
      >
        {linkContact && (
          <div className="space-y-4">
            <div
              className={`flex items-start gap-3 rounded-xl p-3.5 ${
                TG_STATUS_META[linkContact.telegramStatus].bgClass
              }`}
            >
              {linkContact.telegramStatus === 'connected' ? (
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-safe" />
              ) : linkContact.telegramStatus === 'failed' || linkError ? (
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-signal" />
              ) : linkBusy || linkContact.telegramStatus === 'waiting' ? (
                <RefreshCw className="mt-0.5 h-5 w-5 shrink-0 animate-spin text-caution" />
              ) : (
                <Send className="mt-0.5 h-5 w-5 shrink-0 text-plum" />
              )}
              <div className="min-w-0">
                <p
                  className={`text-sm font-semibold ${
                    linkError ? 'text-signal' : TG_STATUS_META[linkContact.telegramStatus].textClass
                  }`}
                >
                  {linkError ? 'Connection Failed' : TG_STATUS_META[linkContact.telegramStatus].label}
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-ink/80">
                  {linkError
                    ? linkError
                    : linkContact.telegramStatus === 'connected'
                      ? `${linkContact.name} is linked${linkContact.telegramDisplayName ? ` as ${linkContact.telegramDisplayName}` : ''}${linkContact.telegramUsername ? ` (@${linkContact.telegramUsername})` : ''} and will receive automatic SOS alerts with a live GPS pin.`
                      : linkContact.telegramStatus === 'failed'
                        ? linkContact.telegramError || 'The Telegram link could not be confirmed. Click Reconnect Telegram to try again.'
                        : `Open the bot link below and tap Start in Telegram. This one-time link expires in ${formatRemaining(linkExpiresAt ?? linkContact.telegramLinkExpiresAt, nowMs) || '10:00'}.`}
                </p>
              </div>
            </div>

            {deepLink && linkContact.telegramStatus === 'waiting' && (
              <div className="space-y-3">
                <a
                  href={deepLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-plum px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-plum-hover"
                >
                  <ExternalLink className="h-4 w-4" />
                  Open Telegram Bot &amp; Tap Start
                </a>

                <div className="grid gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => void copyDeepLink()}
                    className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-line bg-canvas px-4 text-xs font-semibold text-ink hover:bg-subtle"
                  >
                    {copiedLink ? <Check className="h-3.5 w-3.5 text-safe" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedLink ? 'Copied Link' : 'Copy One-Time Link'}
                  </button>
                  <a
                    href={buildWhatsAppHref(
                      linkContact.phone,
                      `Hi ${linkContact.name}, please tap this one-time link and press Start in Telegram so NariShield can send you emergency SOS alerts from ${userName}:\n${deepLink}`
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-safe/30 bg-safe-soft px-4 text-xs font-semibold text-safe hover:bg-safe hover:text-white"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Send Link on WhatsApp
                  </a>
                </div>

                <p className="text-[11px] leading-snug text-muted">
                  Send this link to {linkContact.name} if you are connecting their phone. Each link works once and is checked automatically via{' '}
                  {linkMode === 'webhook' ? 'webhook' : 'secure bot sync'}.
                </p>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
              {linkContact.telegramStatus === 'connected' ? (
                <button
                  type="button"
                  disabled={unlinkBusy}
                  onClick={() => void disconnectTelegram(linkContact)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-line px-3.5 text-xs font-semibold text-signal hover:bg-signal-soft disabled:opacity-50"
                >
                  <Unlink className="h-3.5 w-3.5" />
                  Disconnect
                </button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2">
                {(linkContact.telegramStatus === 'failed' ||
                  linkContact.telegramStatus === 'connected' ||
                  Boolean(linkError)) && (
                  <button
                    type="button"
                    disabled={linkBusy}
                    onClick={() => void startTelegramLink(linkContact)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-line bg-canvas px-4 text-xs font-semibold text-ink hover:bg-subtle disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${linkBusy ? 'animate-spin' : ''}`} />
                    Reconnect Telegram
                  </button>
                )}
                {linkContact.telegramStatus === 'connected' && (
                  <button
                    type="button"
                    disabled={testingId === linkContact.id}
                    onClick={() => void sendTestTelegram(linkContact)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-safe px-4 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Send Test Alert
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setLinkContact(null)}
                  className="min-h-[40px] rounded-xl bg-plum px-4 text-xs font-semibold text-white hover:bg-plum-hover"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Remove contact?"
        description={`Remove ${deleteTarget?.name ?? ''} from your trusted emergency contacts? They will no longer be notified during future SOS alerts.`}
        confirmLabel="Remove"
        tone="danger"
        busy={deleteBusy}
        onConfirm={confirmDelete}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  );
}
