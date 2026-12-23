import { useState, useMemo, type FormEvent } from 'react';
import { Plus, Search, PhoneCall, MessageSquare, Pencil, Trash2, Users } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { getInitials } from '../lib/geo';
import { buildSmsHref, buildSosMessage } from '../lib/sms';
import { Modal, ConfirmDialog } from './ui/Modal';
import type { EmergencyContact, GeoCoords } from '../types';

interface ContactsViewProps {
  userName: string;
  coords: GeoCoords | null;
  contacts: EmergencyContact[];
  loading: boolean;
  error: string;
  onRefresh: () => void;
  onNotify: (tone: 'success' | 'error' | 'info', text: string) => void;
}

const RELATIONSHIPS = ['Mother', 'Father', 'Sister', 'Brother', 'Partner', 'Friend', 'Other'];

export function ContactsView({ userName, coords, contacts, loading, error, onRefresh, onNotify }: ContactsViewProps) {
  const [query, setQuery] = useState('');
  const [relFilter, setRelFilter] = useState('All');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<EmergencyContact | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<EmergencyContact | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  // Form state
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [relationship, setRelationship] = useState('Mother');
  const [formError, setFormError] = useState('');
  const [saveBusy, setSaveBusy] = useState(false);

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

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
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
      if (editing) {
        await apiRequest(`/api/contacts/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify({ name: trimmedName, phone: cleanPhone, relationship: relationship.trim() }),
        });
        onNotify('success', `Updated ${trimmedName}.`);
      } else {
        await apiRequest('/api/contacts', {
          method: 'POST',
          body: JSON.stringify({ name: trimmedName, phone: cleanPhone, relationship: relationship.trim() }),
        });
        onNotify('success', `Added ${trimmedName} to trusted contacts.`);
      }
      setModalOpen(false);
      onRefresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save contact.');
    } finally {
      setSaveBusy(false);
    }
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
            return (
              <div
                key={contact.id}
                className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
              >
                <div className="flex min-w-0 items-center gap-3.5">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-plum-soft font-display text-sm font-bold text-plum sm:h-12 sm:w-12">
                    {getInitials(contact.name)}
                  </div>
                  <div className="min-w-0">
                    <h3 className="truncate font-display text-base font-semibold text-ink">
                      {contact.name}
                    </h3>
                    <p className="mt-0.5 truncate text-xs text-muted">
                      {contact.relationship} · <span className="font-mono tabular-nums">{contact.phone}</span>
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center justify-end gap-1.5 border-t border-line pt-3 sm:border-t-0 sm:pt-0">
                  <a
                    href={smsHref}
                    aria-label={`Send SMS to ${contact.name}`}
                    title="Open SMS in Messages app"
                    className="flex h-10 w-10 items-center justify-center rounded-xl border border-line text-plum transition-colors hover:bg-plum-soft"
                  >
                    <MessageSquare className="h-4 w-4" />
                  </a>
                  <a
                    href={`tel:${contact.phone}`}
                    aria-label={`Call ${contact.name}`}
                    className="flex h-10 w-10 items-center justify-center rounded-xl border border-line text-safe transition-colors hover:bg-safe-soft"
                  >
                    <PhoneCall className="h-4 w-4" />
                  </a>
                  <button
                    type="button"
                    onClick={() => openEdit(contact)}
                    aria-label={`Edit ${contact.name}`}
                    className="flex h-10 w-10 items-center justify-center rounded-xl border border-line text-muted transition-colors hover:bg-subtle hover:text-ink"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(contact)}
                    aria-label={`Delete ${contact.name}`}
                    className="flex h-10 w-10 items-center justify-center rounded-xl border border-line text-signal transition-colors hover:bg-signal-soft"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Modal */}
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
              placeholder="e.g. 9876543210"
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

          {formError && (
            <p role="alert" className="text-xs font-medium text-signal">
              {formError}
            </p>
          )}

          <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              disabled={saveBusy}
              className="min-h-[44px] rounded-xl border border-line px-5 py-2.5 text-sm font-semibold text-ink hover:bg-subtle"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saveBusy}
              className="min-h-[44px] rounded-xl bg-plum px-6 py-2.5 text-sm font-semibold text-white hover:bg-plum-hover disabled:opacity-60"
            >
              {saveBusy ? 'Saving...' : editing ? 'Save Changes' : 'Add Contact'}
            </button>
          </div>
        </form>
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
