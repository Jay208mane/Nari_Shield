/**
 * EmergencyHelpScreen.js
 *
 * Unified Emergency Help hub for NARI-SHIELD.
 *
 * This screen is a navigation hub and information directory.
 * It does NOT claim to dispatch any emergency service.
 * Every call action opens the device dialer — the user decides whether to call.
 * Every map action opens an external app — location is requested only when the user opts in.
 *
 * Emergency numbers are sourced from official Indian government publications:
 *   - 112: Ministry of Home Affairs / 112.gov.in (ERSS)
 *   - 100: National Police (integrated into 112 in most states)
 *   - 102 / 108: National Ambulance numbers per NHM / MoHFW
 *   - 101: National Fire Service (MHA)
 *   - 1033: NHAI Road Helpline (National Highways Authority of India — National Highways)
 *   - 1091 / 181 / 7827170170: Women's safety — NCRB, MWCD, NCW
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  StatusBar,
  ScrollView,
  Linking,
  Alert,
  ActivityIndicator,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import api from '../config/api';
import { useAuth } from '../context/AuthContext';

const C = {
  bg: '#0A0F2C',
  card: '#111633',
  border: '#1E2456',
  accent: '#00D4FF',
  text: '#FFFFFF',
  muted: '#8890C0',
  sos: '#E53935',
  police: '#1565C0',
  ambulance: '#B71C1C',
  fire: '#E65100',
  road: '#1B5E20',
  women: '#880E4F',
  contacts: '#4A148C',
  success: '#00C853',
  warning: '#FFB300',
  error: '#EF5350',
};

// ─── Verified Emergency Numbers (India) ──────────────────────────────────────
const EMERGENCY_NUMBERS = {
  national: {
    number: '112',
    label: 'National Emergency (ERSS)',
    note: 'Police, Fire & Ambulance. 24x7 all-India. Source: MHA / 112.gov.in',
  },
  police: {
    number: '100',
    label: 'Police Control Room',
    note: 'Direct police control room (integrated with 112 in most states). Source: MHA / State Police',
  },
  ambulance1: {
    number: '102',
    label: 'Ambulance (Maternal & Child / NHM)',
    note: 'Toll-free ambulance for pregnant women & infants; availability varies by state. Source: NHM / MoHFW',
  },
  ambulance2: {
    number: '108',
    label: 'Ambulance (Emergency Response)',
    note: '24x7 emergency medical ambulance in participating states/UTs. Source: NHM / MoHFW',
  },
  fire: {
    number: '101',
    label: 'Fire & Rescue',
    note: 'National Fire Emergency helpline. Source: National Fire Service / MHA',
  },
  road: {
    number: '1033',
    label: 'Highway Accident & Roadside Help',
    note: 'NHAI 24x7 helpline for emergencies on National Highways only. Source: nhai.gov.in',
  },
  women1: {
    number: '1091',
    label: "Women's Helpline (Emergency)",
    note: 'Police-linked emergency support for women. Source: NCRB & State Police',
  },
  women2: {
    number: '181',
    label: "Women's Helpline (Domestic / MWCD)",
    note: 'Toll-free 24x7 helpline linked to One-Stop Centres. Source: Ministry of Women & Child Development',
  },
  ncw: {
    number: '7827170170',
    label: 'National Commission for Women (NCW)',
    note: '24x7 helpline for violence & harassment complaints. Source: ncw.nic.in',
  },
};

// ─── Reusable: Confirm call dialog ───────────────────────────────────────────
function confirmCall(number, label) {
  Alert.alert(
    `Call ${label}?`,
    `This will open your phone dialer to call ${number}.\n\nOpening your dialer does not mean a call was answered or help was dispatched — you must speak with the operator.\n\nUse only in a real emergency.`,
    [
      { text: 'Cancel', style: 'cancel' },
      {
        text: `Call ${number}`,
        onPress: () =>
          Linking.openURL(`tel:${number}`).catch(() =>
            Alert.alert('Cannot place call', `Please dial ${number} manually on your phone.`)
          ),
      },
    ]
  );
}

// ─── Reusable: Open maps search ───────────────────────────────────────────────
function buildMapsUrl(baseQuery, coords, manualLocation) {
  if (coords && typeof coords.latitude === 'number' && typeof coords.longitude === 'number') {
    const query = `${baseQuery} near ${coords.latitude.toFixed(5)},${coords.longitude.toFixed(5)}`;
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
  }
  const trimmed = (manualLocation || '').trim();
  if (trimmed.length > 0) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${baseQuery} in ${trimmed}`)}`;
  }
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${baseQuery} near me`)}`;
}

function openMapsSearch(baseQuery, coords, manualLocation) {
  const url = buildMapsUrl(baseQuery, coords, manualLocation);
  Linking.openURL(url).catch(() =>
    Alert.alert('Cannot open maps', `Please open Google Maps manually and search for "${baseQuery}".`)
  );
}

// ─── Sub-components ──────────────────────────────────────────────────────────

function SectionHeader({ title }) {
  return <Text style={styles.sectionHeader}>{title}</Text>;
}

function HubCard({ emoji, title, subtitle, color, onPress }) {
  return (
    <TouchableOpacity
      style={[styles.hubCard, { borderLeftColor: color, borderLeftWidth: 4 }]}
      onPress={onPress}
      activeOpacity={0.78}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={subtitle}
    >
      <Text style={styles.hubEmoji}>{emoji}</Text>
      <View style={styles.hubCardBody}>
        <Text style={styles.hubTitle}>{title}</Text>
        <Text style={styles.hubSubtitle}>{subtitle}</Text>
      </View>
      <Text style={styles.hubArrow}>›</Text>
    </TouchableOpacity>
  );
}

function CallRow({ entry, color }) {
  return (
    <TouchableOpacity
      style={[styles.callRow, { borderColor: color + '55' }]}
      onPress={() => confirmCall(entry.number, entry.label)}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={`Call ${entry.label} at ${entry.number}`}
    >
      <View style={styles.callRowInfo}>
        <Text style={styles.callRowLabel}>{entry.label}</Text>
        <Text style={styles.callRowNote}>{entry.note}</Text>
      </View>
      <View style={[styles.callRowBadge, { backgroundColor: color + '22', borderColor: color }]}>
        <Text style={[styles.callRowNumber, { color }]}>{entry.number}</Text>
        <Text style={styles.callRowTap}>Call</Text>
      </View>
    </TouchableOpacity>
  );
}

function SectionPanel({ title, color, children, initiallyOpen = false }) {
  const [open, setOpen] = useState(initiallyOpen);
  return (
    <View style={[styles.panel, { borderColor: color + '55' }]}>
      <TouchableOpacity
        style={styles.panelHeader}
        onPress={() => setOpen((v) => !v)}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={`${open ? 'Collapse' : 'Expand'} ${title}`}
      >
        <Text style={[styles.panelTitle, { color }]}>{title}</Text>
        <Text style={[styles.panelChevron, { color: C.muted }]}>{open ? '▲' : '▼'}</Text>
      </TouchableOpacity>
      {open && <View style={styles.panelBody}>{children}</View>}
    </View>
  );
}

// ─── Main Screen ─────────────────────────────────────────────────────────────

export default function EmergencyHelpScreen({ navigation }) {
  const { user } = useAuth();

  // Optional on-demand location for external map searches
  const [locStatus, setLocStatus] = useState('idle'); // idle | loading | granted | denied | error
  const [coords, setCoords] = useState(null);
  const [locMessage, setLocMessage] = useState('');
  const [manualLocation, setManualLocation] = useState('');

  // Saved / cached trusted contacts for quick offline-resilient access
  const [contacts, setContacts] = useState([]);
  const [contactsState, setContactsState] = useState('loading'); // loading | online | cached | empty | error
  const [contactsNotice, setContactsNotice] = useState('');
  const [cachedAt, setCachedAt] = useState('');

  const cacheKey = `nari_shield_contacts_cache_${user?._id || user?.id || 'default'}`;

  const loadTrustedContacts = useCallback(async () => {
    setContactsState('loading');
    setContactsNotice('');

    let cachedList = [];
    let cachedTimestamp = '';
    try {
      const raw = await AsyncStorage.getItem(cacheKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed?.contacts)) {
          cachedList = parsed.contacts;
          cachedTimestamp = parsed.savedAt || '';
        }
      }
    } catch (_) {}

    try {
      const res = await api.get('/api/contacts');
      const fetched = Array.isArray(res.data?.contacts) ? res.data.contacts : [];
      setContacts(fetched);

      const nowIso = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
      setCachedAt(nowIso);
      AsyncStorage.setItem(
        cacheKey,
        JSON.stringify({ contacts: fetched, savedAt: nowIso })
      ).catch(() => {});

      setContactsState(fetched.length === 0 ? 'empty' : 'online');
    } catch (err) {
      if (cachedList.length > 0) {
        setContacts(cachedList);
        setCachedAt(cachedTimestamp);
        setContactsState('cached');
        setContactsNotice(
          err.userMessage || 'Offline or server unavailable — showing locally saved contacts.'
        );
      } else {
        setContacts([]);
        setContactsState('error');
        setContactsNotice(
          err.userMessage || 'Unable to load saved contacts while offline. Verified national helplines remain available.'
        );
      }
    }
  }, [cacheKey]);

  useEffect(() => {
    loadTrustedContacts();
    const unsubscribe = navigation?.addListener?.('focus', () => {
      loadTrustedContacts();
    });
    return unsubscribe;
  }, [navigation, loadTrustedContacts]);

  const requestLocationForMaps = async () => {
    setLocStatus('loading');
    setLocMessage('');
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setLocStatus('denied');
        setLocMessage(
          'Location permission denied. You can still enter a city/area below or use general map searches.'
        );
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setCoords(pos.coords);
      setLocStatus('granted');
      setLocMessage(
        `GPS ready (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}). Map buttons will search near you.`
      );
    } catch (err) {
      setLocStatus('error');
      setLocMessage('Could not get GPS fix. Enter a city/area below or use general map search.');
    }
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={C.bg} />

      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.backBtn}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Text style={styles.backText}>← Back</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Emergency Help</Text>
        <View style={{ width: 52 }} />
      </View>

      {/* Always-visible national emergency strip */}
      <TouchableOpacity
        style={styles.sosStrip}
        onPress={() => confirmCall('112', 'National Emergency (ERSS)')}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel="Call 112 National Emergency"
      >
        <Text style={styles.sosStripText}>📞  CALL 112 — National Emergency (ERSS)</Text>
        <Text style={styles.sosStripSub}>Police · Ambulance · Fire  |  24x7 · All India</Text>
      </TouchableOpacity>

      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
      >

        {/* ── 1. SOS Emergency ── */}
        <SectionHeader title="1. SOS Emergency" />

        <HubCard
          emoji="🚨"
          title="SOS Emergency Alert"
          subtitle="5-second countdown before notifying trusted contacts (requires internet)"
          color={C.sos}
          onPress={() => navigation.navigate('SOS')}
        />

        <HubCard
          emoji="📋"
          title="Emergency History"
          subtitle="View past SOS incidents and mark as resolved or false alarm"
          color={C.muted}
          onPress={() => navigation.navigate('SOSHistory')}
        />

        <View style={styles.infoBox}>
          <Text style={styles.infoText}>
            ℹ️  <Text style={{ fontWeight: '600', color: C.text }}>SOS Delivery Honesty</Text>{'\n'}
            Sending an SOS transmits an alert request to the backend when online and shows delivery status per contact (sent, failed, or unconfigured). Offline local SOS queuing is planned for the next phase — if you have no internet, call 112 directly.
          </Text>
        </View>

        {/* ── Location for Nearby Map Searches (Optional) ── */}
        <SectionHeader title="Map Search Location (Optional)" />
        <View style={styles.locCard}>
          <Text style={styles.locExplainer}>
            Location is only requested when you tap below so Google Maps searches (hospitals, fire stations, towing) can focus near you. Map searches require internet.
          </Text>

          <TouchableOpacity
            style={styles.locBtn}
            onPress={requestLocationForMaps}
            disabled={locStatus === 'loading'}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Use current GPS for map searches"
          >
            {locStatus === 'loading' ? (
              <ActivityIndicator size="small" color={C.accent} />
            ) : (
              <Text style={styles.locBtnText}>
                {locStatus === 'granted' ? '📍 Refresh GPS Location' : '📍 Use Current GPS for Map Searches'}
              </Text>
            )}
          </TouchableOpacity>

          {locMessage ? (
            <Text
              style={[
                styles.locStatusText,
                locStatus === 'granted'
                  ? { color: C.success }
                  : locStatus === 'denied' || locStatus === 'error'
                  ? { color: C.warning }
                  : { color: C.muted },
              ]}
            >
              {locMessage}
            </Text>
          ) : null}

          <Text style={styles.manualLabel}>Or enter city / area manually (used if GPS is off):</Text>
          <TextInput
            style={styles.manualInput}
            placeholder="e.g. Indiranagar, Bengaluru"
            placeholderTextColor="#4A5080"
            value={manualLocation}
            onChangeText={setManualLocation}
            accessibilityLabel="Manual city or area for map search"
          />
        </View>

        {/* ── 2. Police Assistance ── */}
        <SectionHeader title="2. Police Assistance" />

        <HubCard
          emoji="🚔"
          title="Find Nearby Police Stations"
          subtitle="Search via GPS with verified police helplines and Google Maps fallback"
          color={C.police}
          onPress={() => navigation.navigate('Police')}
        />

        <SectionPanel title="Verified Police Helplines (India)" color={C.police}>
          <CallRow entry={EMERGENCY_NUMBERS.national} color={C.sos} />
          <CallRow entry={EMERGENCY_NUMBERS.police} color={C.police} />
        </SectionPanel>

        {/* ── 3. Ambulance & Medical ── */}
        <SectionHeader title="3. Ambulance & Medical Help" />

        <SectionPanel title="Verified Ambulance Helplines (India)" color={C.ambulance} initiallyOpen>
          <CallRow entry={EMERGENCY_NUMBERS.ambulance2} color={C.ambulance} />
          <CallRow entry={EMERGENCY_NUMBERS.ambulance1} color={C.ambulance} />
          <CallRow entry={EMERGENCY_NUMBERS.national} color={C.sos} />
        </SectionPanel>

        <TouchableOpacity
          style={styles.mapBtn}
          onPress={() => openMapsSearch('hospital emergency', coords, manualLocation)}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Find nearby hospitals on Google Maps"
        >
          <Text style={styles.mapBtnText}>🗺️  Find Nearby Hospitals on Google Maps (Internet)</Text>
        </TouchableOpacity>

        <View style={styles.infoBox}>
          <Text style={styles.infoText}>
            🩹  <Text style={{ fontWeight: '600', color: C.text }}>Basic First Aid Reminders (Offline)</Text>{'\n'}
            • Keep the person calm and still.{'\n'}
            • Do not move someone with a possible neck or spine injury.{'\n'}
            • If unconscious and not breathing, begin CPR only if trained.{'\n'}
            • Control bleeding with steady pressure using a clean cloth.{'\n'}
            • Call 108 or 112 for life-threatening emergencies.
          </Text>
        </View>

        {/* ── 4. Fire & Rescue ── */}
        <SectionHeader title="4. Fire & Rescue" />

        <SectionPanel title="Verified Fire Helplines (India)" color={C.fire}>
          <CallRow entry={EMERGENCY_NUMBERS.fire} color={C.fire} />
          <CallRow entry={EMERGENCY_NUMBERS.national} color={C.sos} />
        </SectionPanel>

        <TouchableOpacity
          style={styles.mapBtn}
          onPress={() => openMapsSearch('fire station', coords, manualLocation)}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Find nearby fire stations on Google Maps"
        >
          <Text style={styles.mapBtnText}>🗺️  Find Nearby Fire Stations on Google Maps (Internet)</Text>
        </TouchableOpacity>

        <View style={styles.infoBox}>
          <Text style={styles.infoText}>
            🔥  <Text style={{ fontWeight: '600', color: C.text }}>Fire Safety Reminders (Offline)</Text>{'\n'}
            • Alert everyone and evacuate immediately.{'\n'}
            • Do not use lifts — use stairs.{'\n'}
            • Crawl low under smoke to find an exit.{'\n'}
            • Close doors as you leave to slow fire spread.{'\n'}
            • Do not return for belongings. Call 101 or 112.
          </Text>
        </View>

        {/* ── 5. Roadside Assistance ── */}
        <SectionHeader title="5. Roadside Assistance" />

        <SectionPanel title="Verified Road & Accident Helplines (India)" color={C.road}>
          <CallRow entry={EMERGENCY_NUMBERS.road} color={C.road} />
          <CallRow entry={EMERGENCY_NUMBERS.national} color={C.sos} />
          <CallRow entry={EMERGENCY_NUMBERS.ambulance2} color={C.ambulance} />
        </SectionPanel>

        <TouchableOpacity
          style={styles.mapBtn}
          onPress={() => openMapsSearch('towing and vehicle breakdown service', coords, manualLocation)}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Find nearby towing or repair services on Google Maps"
        >
          <Text style={styles.mapBtnText}>🗺️  Find Nearby Towing / Repair on Google Maps (Internet)</Text>
        </TouchableOpacity>

        <View style={styles.infoBox}>
          <Text style={styles.infoText}>
            🚗  <Text style={{ fontWeight: '600', color: C.text }}>Road Incident Guidance (Offline)</Text>{'\n'}
            • Move the vehicle to the roadside if safe to do so.{'\n'}
            • Turn on hazard lights and place warning triangles.{'\n'}
            • Call 1033 on National Highways (NHAI).{'\n'}
            • If anyone is injured, call 108 or 112 for an ambulance.{'\n'}
            • Note the vehicle number and stay in a safe, well-lit spot if stranded.
          </Text>
        </View>

        {/* ── 6. Trusted Contacts ── */}
        <SectionHeader title="6. Trusted Contacts" />

        <HubCard
          emoji="👥"
          title="Manage Emergency Contacts"
          subtitle="Add, edit, or remove the people you trust in a crisis"
          color={C.contacts}
          onPress={() => navigation.navigate('Contacts')}
        />

        <View style={styles.contactsBox}>
          <View style={styles.contactsHeaderRow}>
            <Text style={styles.contactsBoxTitle}>Quick-Call Trusted Contacts</Text>
            <TouchableOpacity onPress={loadTrustedContacts} accessibilityLabel="Refresh trusted contacts">
              <Text style={styles.refreshLink}>Refresh</Text>
            </TouchableOpacity>
          </View>

          {contactsState === 'loading' && (
            <View style={styles.stateRow}>
              <ActivityIndicator size="small" color={C.accent} />
              <Text style={styles.stateText}>Loading saved contacts…</Text>
            </View>
          )}

          {contactsState === 'cached' && (
            <Text style={styles.offlineBanner}>
              ⚠️ {contactsNotice}{cachedAt ? ` (Saved ${cachedAt})` : ''}
            </Text>
          )}

          {contactsState === 'empty' && (
            <Text style={styles.stateText}>
              No trusted contacts saved yet. Tap "Manage Emergency Contacts" above to add someone.
            </Text>
          )}

          {contactsState === 'error' && (
            <Text style={[styles.stateText, { color: C.warning }]}>{contactsNotice}</Text>
          )}

          {(contactsState === 'online' || contactsState === 'cached') &&
            contacts.map((c) => (
              <TouchableOpacity
                key={c._id || `${c.name}-${c.phone}`}
                style={styles.trustedContactRow}
                onPress={() => confirmCall(c.phone, c.name)}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={`Call ${c.name}, ${c.relationship}`}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.trustedName}>{c.name}</Text>
                  <Text style={styles.trustedMeta}>
                    {c.relationship} · {c.phone}
                  </Text>
                </View>
                <Text style={styles.trustedCallBtn}>Call</Text>
              </TouchableOpacity>
            ))}

          <Text style={styles.trustedFootNote}>
            Adding contacts saves them to your profile. Tapping Call opens your dialer and does not confirm a call was answered.
          </Text>
        </View>

        {/* ── 7. Women's Safety ── */}
        <SectionHeader title="7. Women's Safety" />

        <SectionPanel title="Verified Women's Safety Helplines (India)" color={C.women} initiallyOpen>
          <CallRow entry={EMERGENCY_NUMBERS.women1} color={C.women} />
          <CallRow entry={EMERGENCY_NUMBERS.women2} color={C.women} />
          <CallRow entry={EMERGENCY_NUMBERS.ncw} color={C.women} />
          <CallRow entry={EMERGENCY_NUMBERS.national} color={C.sos} />
        </SectionPanel>

        <View style={styles.infoBox}>
          <Text style={styles.infoText}>
            🛡️  <Text style={{ fontWeight: '600', color: C.text }}>If You Feel Unsafe or Harassed (Offline)</Text>{'\n'}
            • Trust your instincts. Move toward crowded, well-lit public places (shops, hospitals, metro stations, police posts).{'\n'}
            • Share your live location with a trusted contact via Share My Location or call them directly.{'\n'}
            • Call 112 or 1091 in immediate danger (harassment, stalking, unsafe transit).{'\n'}
            • For unsafe cab/auto rides, note the vehicle registration number and send it to a trusted contact before boarding or immediately if uncomfortable.{'\n'}
            • Memorize at least one trusted phone number in case your phone battery dies.
          </Text>
        </View>

        {/* ── Disclaimer ── */}
        <View style={styles.disclaimerBox}>
          <Text style={styles.disclaimerText}>
            ℹ️ This screen provides verified Indian emergency helpline numbers, offline safety guidance, and external map/dialer actions.{'\n\n'}
            Opening a dialer does not mean a call was answered. Opening Google Maps does not mean emergency services were contacted. Sending an SOS notifies trusted contacts via the backend when online — it does not dispatch police, ambulance, or fire services directly.{'\n\n'}
            In any life-threatening emergency, call 112 immediately.
          </Text>
        </View>

      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  header: {
    backgroundColor: C.card,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 50,
    paddingBottom: 14,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  backBtn: { padding: 4, minWidth: 52 },
  backText: { color: C.accent, fontSize: 14 },
  headerTitle: { fontSize: 17, fontWeight: 'bold', color: C.text },
  sosStrip: {
    backgroundColor: '#3D0000',
    borderBottomWidth: 2,
    borderBottomColor: C.sos,
    paddingVertical: 12,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  sosStripText: { color: '#FF5252', fontWeight: 'bold', fontSize: 15 },
  sosStripSub: { color: '#EF9A9A', fontSize: 11, marginTop: 2 },
  scroll: { padding: 16, paddingBottom: 48 },
  sectionHeader: {
    color: C.muted,
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 1.5,
    marginTop: 20,
    marginBottom: 10,
  },
  hubCard: {
    backgroundColor: C.card,
    borderRadius: 12,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
    borderWidth: 1,
    borderColor: C.border,
    minHeight: 64,
  },
  hubEmoji: { fontSize: 28, marginRight: 14 },
  hubCardBody: { flex: 1 },
  hubTitle: { color: C.text, fontSize: 15, fontWeight: '700' },
  hubSubtitle: { color: C.muted, fontSize: 12, marginTop: 3, lineHeight: 16 },
  hubArrow: { fontSize: 24, color: C.border, marginLeft: 8 },
  locCard: {
    backgroundColor: C.card,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: C.border,
  },
  locExplainer: { color: C.muted, fontSize: 12, lineHeight: 17, marginBottom: 10 },
  locBtn: {
    backgroundColor: '#0A1428',
    borderWidth: 1,
    borderColor: C.accent,
    borderRadius: 10,
    paddingVertical: 11,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  locBtnText: { color: C.accent, fontSize: 13, fontWeight: '600' },
  locStatusText: { fontSize: 12, marginTop: 8, lineHeight: 17 },
  manualLabel: { color: C.muted, fontSize: 11, marginTop: 12, marginBottom: 6 },
  manualInput: {
    backgroundColor: '#0A0F1E',
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: C.text,
    fontSize: 13,
  },
  panel: {
    backgroundColor: C.card,
    borderRadius: 12,
    marginBottom: 10,
    borderWidth: 1,
    overflow: 'hidden',
  },
  panelHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 14,
  },
  panelTitle: { fontSize: 14, fontWeight: '700' },
  panelChevron: { fontSize: 12 },
  panelBody: { paddingHorizontal: 12, paddingBottom: 12 },
  callRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0A0F1E',
    borderRadius: 8,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1,
  },
  callRowInfo: { flex: 1, paddingRight: 12 },
  callRowLabel: { color: C.text, fontSize: 14, fontWeight: '600' },
  callRowNote: { color: C.muted, fontSize: 11, marginTop: 2, lineHeight: 15 },
  callRowBadge: {
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    minWidth: 60,
  },
  callRowNumber: { fontWeight: 'bold', fontSize: 16 },
  callRowTap: { color: C.muted, fontSize: 9, marginTop: 2, textTransform: 'uppercase' },
  mapBtn: {
    backgroundColor: '#0A1428',
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 16,
    alignItems: 'center',
    marginBottom: 10,
  },
  mapBtnText: { color: C.accent, fontSize: 13, fontWeight: '600' },
  infoBox: {
    backgroundColor: '#0A0F1E',
    borderRadius: 10,
    padding: 14,
    marginBottom: 6,
    borderWidth: 1,
    borderColor: C.border,
  },
  infoText: { color: C.muted, fontSize: 12, lineHeight: 20 },
  contactsBox: {
    backgroundColor: C.card,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: C.border,
  },
  contactsHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  contactsBoxTitle: { color: C.text, fontSize: 13, fontWeight: '700' },
  refreshLink: { color: C.accent, fontSize: 12, fontWeight: '600' },
  stateRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
  stateText: { color: C.muted, fontSize: 12, lineHeight: 17 },
  offlineBanner: {
    color: C.warning,
    fontSize: 11,
    backgroundColor: '#241B00',
    borderRadius: 6,
    padding: 8,
    marginBottom: 8,
  },
  trustedContactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0A0F1E',
    borderRadius: 8,
    padding: 11,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: C.border,
  },
  trustedName: { color: C.text, fontSize: 14, fontWeight: '600' },
  trustedMeta: { color: C.muted, fontSize: 12, marginTop: 2 },
  trustedCallBtn: {
    color: C.accent,
    fontWeight: '700',
    fontSize: 12,
    borderWidth: 1,
    borderColor: C.accent,
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  trustedFootNote: { color: '#6E76A8', fontSize: 11, marginTop: 4, lineHeight: 15 },
  disclaimerBox: {
    backgroundColor: '#06090F',
    borderRadius: 10,
    padding: 14,
    marginTop: 16,
    borderWidth: 1,
    borderColor: '#1E2456',
  },
  disclaimerText: { color: '#505880', fontSize: 11, lineHeight: 17, textAlign: 'center' },
});
