import React, { useState, useEffect } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, StatusBar,
  FlatList, ActivityIndicator, Linking, Alert, ScrollView,
} from 'react-native';
import * as Location from 'expo-location';
import api from '../config/api';

const COLORS = {
  bg: '#0A0F2C',
  card: '#111633',
  cardAlt: '#0E1438',
  border: '#1E2456',
  accent: '#00D4FF',
  text: '#FFFFFF',
  muted: '#8890C0',
  error: '#EF5350',
  warning: '#FFB300',
  success: '#00C853',
  police: '#1976D2',
  sos: '#E53935',
};

// Official verified Indian emergency helplines as local constant for zero-network resilience
const DEFAULT_VERIFIED_HELPLINES = [
  {
    id: 'erss-112',
    name: 'National Emergency (ERSS)',
    number: '112',
    category: 'All Emergencies',
    description: 'Unified 24x7 emergency service across India for Police, Fire, and Ambulance.',
    source: 'Ministry of Home Affairs (MHA), Government of India (112.gov.in)',
  },
  {
    id: 'police-100',
    name: 'Police Control Room',
    number: '100',
    category: 'Police',
    description: 'Direct police hotline (integrated with 112 ERSS across most states).',
    source: 'State Police Departments & MHA',
  },
  {
    id: 'women-1091',
    name: 'Women Helpline (Emergency)',
    number: '1091',
    category: 'Women Safety',
    description: '24x7 dedicated emergency assistance for women in distress.',
    source: 'NCRB & State Police Forces',
  },
  {
    id: 'women-181',
    name: 'Women Helpline (Domestic / MWCD)',
    number: '181',
    category: 'Women Safety',
    description: 'Toll-free 24x7 support and referral to One-Stop Crisis Centres.',
    source: 'Ministry of Women and Child Development (MWCD)',
  },
  {
    id: 'ncw-7827170170',
    name: 'National Commission for Women (NCW)',
    number: '7827170170',
    category: 'Women Safety',
    description: '24x7 national helpline for complaints of violence and harassment.',
    source: 'National Commission for Women (ncw.nic.in)',
  },
];

// Straight-line distance in km using haversine formula
const calculateDistanceKm = (lat1, lon1, lat2, lon2) => {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return (R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))).toFixed(1);
};

export default function PoliceScreen({ navigation }) {
  const [phase, setPhase] = useState('locating'); // locating | loading | results | fallback | error
  const [coords, setCoords] = useState(null);
  const [stations, setStations] = useState([]);
  const [helplines, setHelplines] = useState(DEFAULT_VERIFIED_HELPLINES);
  const [backendNotice, setBackendNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    init();
  }, []);

  const init = async () => {
    setPhase('locating');
    setErrorMsg('');
    setBackendNotice('');

    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setPhase('error');
        setErrorMsg('Location permission was denied. Nearby station search requires GPS coordinates.');
        return;
      }

      const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setCoords(loc.coords);
      fetchNearbyPolice(loc.coords);
    } catch (err) {
      setPhase('error');
      setErrorMsg('Could not determine your GPS location: ' + err.message);
    }
  };

  const fetchNearbyPolice = async (c) => {
    setPhase('loading');
    setErrorMsg('');

    try {
      const res = await api.get(
        `/api/police/nearby?lat=${c.latitude}&lng=${c.longitude}&radius=5000`
      );

      if (res.data?.emergencyHelplines?.length) {
        setHelplines(res.data.emergencyHelplines);
      }

      if (res.data?.configured === false || res.data?.source === 'unavailable') {
        setBackendNotice(res.data?.message || 'Automatic in-app search is unavailable.');
        setStations([]);
        setPhase('fallback');
        return;
      }

      const foundStations = Array.isArray(res.data?.stations) ? res.data.stations : [];
      setStations(foundStations);

      if (foundStations.length === 0) {
        setBackendNotice('No police stations found within 5 km of your location.');
        setPhase('fallback');
      } else {
        setPhase('results');
      }
    } catch (err) {
      const userFriendlyMsg =
        err.userMessage ||
        err.response?.data?.message ||
        'Unable to complete nearby station search. Verified emergency numbers and external maps are available.';
      setBackendNotice(userFriendlyMsg);
      setPhase('fallback');
    }
  };

  const confirmCall = (number, title) => {
    Alert.alert(
      `Call ${title}?`,
      `This will open your phone dialer to call ${number}.\n\nEnsure you are in a safe place to speak.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: `Call ${number}`,
          onPress: () => {
            Linking.openURL(`tel:${number}`).catch(() => {
              Alert.alert('Unable to Place Call', `Please dial ${number} manually on your phone.`);
            });
          },
        },
      ]
    );
  };

  const openMapsWithQuery = async (queryParam) => {
    const url = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(queryParam)}`;
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert('Unable to open Maps', 'Please open Google Maps manually.');
    }
  };

  const openStationDirections = (station) => {
    if (!station.lat || !station.lng) {
      openMapsWithQuery(station.name + ' ' + (station.address || ''));
      return;
    }
    const url = `https://www.google.com/maps/dir/?api=1&destination=${station.lat},${station.lng}&travelmode=driving`;
    Linking.openURL(url).catch(() => {
      openMapsWithQuery(`${station.lat},${station.lng}`);
    });
  };

  const renderStationCard = ({ item }) => {
    const dist = coords && item.lat && item.lng
      ? calculateDistanceKm(coords.latitude, coords.longitude, item.lat, item.lng)
      : null;

    return (
      <View style={styles.stationCard}>
        <View style={styles.stationHeader}>
          <Text style={styles.stationIcon}>🚔</Text>
          <View style={styles.stationInfo}>
            <Text style={styles.stationName}>{item.name}</Text>
            {item.address ? <Text style={styles.stationAddr}>{item.address}</Text> : null}
            {dist ? <Text style={styles.stationDist}>~{dist} km away (straight line)</Text> : null}
          </View>
        </View>

        <View style={styles.stationActions}>
          <TouchableOpacity
            style={styles.directionsBtn}
            onPress={() => openStationDirections(item)}
            activeOpacity={0.8}
          >
            <Text style={styles.directionsBtnText}>🗺️  Get Directions</Text>
          </TouchableOpacity>

          {item.phone && (
            <TouchableOpacity
              style={styles.callStationBtn}
              onPress={() => confirmCall(item.phone, item.name)}
              activeOpacity={0.8}
            >
              <Text style={styles.callStationBtnText}>📞  Call Station</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.bg} />

      {/* Top Navigation Bar */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Text style={styles.backText}>← Back</Text>
        </TouchableOpacity>
        <Text style={styles.title}>Police Assistance</Text>
        <TouchableOpacity onPress={init} style={styles.refreshBtn}>
          <Text style={styles.refreshText}>Refresh</Text>
        </TouchableOpacity>
      </View>

      {/* Primary Emergency Bar — Always visible */}
      <View style={styles.emergencyBar}>
        <TouchableOpacity
          style={styles.emergencyBtn}
          onPress={() => confirmCall('112', 'National Emergency (ERSS)')}
          activeOpacity={0.8}
        >
          <Text style={styles.emergencyBtnText}>📞 Call 112</Text>
          <Text style={styles.emergencyBtnSub}>National Emergency</Text>
        </TouchableOpacity>
        <View style={styles.emergencyDivider} />
        <TouchableOpacity
          style={styles.emergencyBtn}
          onPress={() => confirmCall('1091', 'Women Helpline')}
          activeOpacity={0.8}
        >
          <Text style={styles.emergencyBtnText}>📞 Call 1091</Text>
          <Text style={styles.emergencyBtnSub}>Women Helpline</Text>
        </TouchableOpacity>
      </View>

      {/* Main Content Area */}
      {phase === 'locating' && (
        <View style={styles.center}>
          <ActivityIndicator color={COLORS.accent} size="large" />
          <Text style={styles.statusText}>Obtaining GPS coordinates…</Text>
        </View>
      )}

      {phase === 'loading' && (
        <View style={styles.center}>
          <ActivityIndicator color={COLORS.police} size="large" />
          <Text style={styles.statusText}>Searching for verified nearby police stations…</Text>
        </View>
      )}

      {/* Location Permission / GPS Error State */}
      {phase === 'error' && (
        <ScrollView contentContainerStyle={styles.scroll}>
          <View style={styles.errorBox}>
            <Text style={styles.errorIcon}>⚠️</Text>
            <Text style={styles.errorTitle}>Location Unavailable</Text>
            <Text style={styles.errorText}>{errorMsg}</Text>

            <TouchableOpacity style={styles.retryBtn} onPress={init}>
              <Text style={styles.retryBtnText}>Retry Location Permission</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.mapsFallbackBtn}
              onPress={() => openMapsWithQuery('police stations near me')}
            >
              <Text style={styles.mapsFallbackText}>🗺️ Search Nearby Police Stations in Google Maps</Text>
            </TouchableOpacity>
          </View>

          {/* Emergency Helplines Directory */}
          <Text style={styles.sectionHeader}>Verified Emergency Helplines</Text>
          {helplines.map((h) => (
            <TouchableOpacity
              key={h.id}
              style={styles.helplineCard}
              onPress={() => confirmCall(h.number, h.name)}
              activeOpacity={0.75}
            >
              <View style={styles.helplineInfo}>
                <Text style={styles.helplineName}>{h.name}</Text>
                <Text style={styles.helplineDesc}>{h.description}</Text>
                <Text style={styles.helplineSource}>Source: {h.source}</Text>
              </View>
              <View style={styles.helplineCallBox}>
                <Text style={styles.helplineNumber}>{h.number}</Text>
                <Text style={styles.helplineCallLabel}>Tap to call</Text>
              </View>
            </TouchableOpacity>
          ))}

          {/* Legal Emergency Disclaimer */}
          <View style={styles.disclaimerBox}>
            <Text style={styles.disclaimerText}>
              ℹ️ Calling an emergency helpline or searching Google Maps does not automatically dispatch police. In an immediate life-threatening emergency, call 112 directly.
            </Text>
          </View>
        </ScrollView>
      )}

      {/* Fallback View (API unconfigured, disabled, quota exceeded, or zero results) */}
      {phase === 'fallback' && (
        <ScrollView contentContainerStyle={styles.scroll}>
          <View style={styles.noticeBox}>
            <Text style={styles.noticeIcon}>🚔</Text>
            <Text style={styles.noticeTitle}>Police Stations Nearby</Text>
            <Text style={styles.noticeDesc}>
              {backendNotice || 'Automatic in-app search is currently unavailable.'}
            </Text>

            {coords && (
              <Text style={styles.coordsText}>
                📍 Your Location: {coords.latitude.toFixed(5)}, {coords.longitude.toFixed(5)}
              </Text>
            )}

            <TouchableOpacity
              style={styles.mapsLaunchBtn}
              onPress={() => {
                const query = coords
                  ? `police stations near ${coords.latitude},${coords.longitude}`
                  : 'police stations near me';
                openMapsWithQuery(query);
              }}
              activeOpacity={0.8}
            >
              <Text style={styles.mapsLaunchText}>🗺️  Search on Google Maps</Text>
            </TouchableOpacity>
          </View>

          {/* Verified Official Helplines */}
          <Text style={styles.sectionHeader}>Verified Emergency Helplines (India)</Text>
          {helplines.map((h) => (
            <TouchableOpacity
              key={h.id}
              style={styles.helplineCard}
              onPress={() => confirmCall(h.number, h.name)}
              activeOpacity={0.75}
            >
              <View style={styles.helplineInfo}>
                <Text style={styles.helplineName}>{h.name}</Text>
                <Text style={styles.helplineDesc}>{h.description}</Text>
                <Text style={styles.helplineSource}>Source: {h.source}</Text>
              </View>
              <View style={styles.helplineCallBox}>
                <Text style={styles.helplineNumber}>{h.number}</Text>
                <Text style={styles.helplineCallLabel}>Tap to call</Text>
              </View>
            </TouchableOpacity>
          ))}

          {/* Emergency Disclaimer */}
          <View style={styles.disclaimerBox}>
            <Text style={styles.disclaimerText}>
              ℹ️ Calling an emergency helpline or searching Google Maps does not automatically dispatch police. In an immediate life-threatening emergency, call 112 directly.
            </Text>
          </View>
        </ScrollView>
      )}

      {/* Live Results View (Google Places API New returned valid stations) */}
      {phase === 'results' && (
        <FlatList
          data={stations}
          keyExtractor={(item) => item.id}
          renderItem={renderStationCard}
          contentContainerStyle={styles.list}
          ListHeaderComponent={
            <View>
              <Text style={styles.listHeader}>
                {stations.length} VERIFIED STATION{stations.length !== 1 ? 'S' : ''} WITHIN 5 KM
              </Text>
              <Text style={styles.listSubheader}>Live data from Google Places (New)</Text>
            </View>
          }
          ListFooterComponent={
            <View style={{ marginTop: 16 }}>
              <TouchableOpacity
                style={styles.mapsFallbackBtn}
                onPress={() => {
                  const query = coords
                    ? `police stations near ${coords.latitude},${coords.longitude}`
                    : 'police stations near me';
                  openMapsWithQuery(query);
                }}
              >
                <Text style={styles.mapsFallbackText}>🗺️ View More Stations on Google Maps</Text>
              </TouchableOpacity>
              <View style={styles.disclaimerBox}>
                <Text style={styles.disclaimerText}>
                  ℹ️ Viewing nearby police stations or initiating a call does not automatically dispatch police. In an immediate life-threatening emergency, call 112 directly.
                </Text>
              </View>
            </View>
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  header: {
    backgroundColor: COLORS.card,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 50,
    paddingBottom: 14,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  backBtn: { padding: 4 },
  backText: { color: COLORS.accent, fontSize: 14 },
  title: { fontSize: 16, fontWeight: 'bold', color: COLORS.text },
  refreshBtn: { padding: 4 },
  refreshText: { color: COLORS.accent, fontSize: 14 },
  emergencyBar: {
    backgroundColor: '#0D1830',
    flexDirection: 'row',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  emergencyBtn: { flex: 1, alignItems: 'center' },
  emergencyBtnText: { color: '#FF5252', fontWeight: 'bold', fontSize: 16 },
  emergencyBtnSub: { color: COLORS.muted, fontSize: 11, marginTop: 2 },
  emergencyDivider: { width: 1, backgroundColor: COLORS.border, marginHorizontal: 10 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  statusText: { color: COLORS.muted, fontSize: 14, marginTop: 16, textAlign: 'center' },
  scroll: { padding: 16, paddingBottom: 40 },
  list: { padding: 16, paddingBottom: 40 },
  listHeader: { color: COLORS.accent, fontSize: 12, fontWeight: '700', letterSpacing: 1 },
  listSubheader: { color: COLORS.muted, fontSize: 11, marginBottom: 14, marginTop: 2 },
  stationCard: {
    backgroundColor: COLORS.card,
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  stationHeader: { flexDirection: 'row', marginBottom: 12 },
  stationIcon: { fontSize: 28, marginRight: 12, marginTop: 2 },
  stationInfo: { flex: 1 },
  stationName: { color: COLORS.text, fontWeight: '700', fontSize: 15 },
  stationAddr: { color: COLORS.muted, fontSize: 12, marginTop: 4, lineHeight: 16 },
  stationDist: { color: COLORS.accent, fontSize: 11, marginTop: 4, fontWeight: '600' },
  stationActions: { flexDirection: 'row', gap: 10, marginTop: 6 },
  directionsBtn: {
    flex: 1,
    backgroundColor: COLORS.police,
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: 'center',
  },
  directionsBtnText: { color: '#FFF', fontWeight: '600', fontSize: 13 },
  callStationBtn: {
    flex: 1,
    backgroundColor: '#1E2456',
    borderWidth: 1,
    borderColor: COLORS.accent,
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: 'center',
  },
  callStationBtnText: { color: COLORS.accent, fontWeight: '600', fontSize: 13 },
  errorBox: {
    backgroundColor: COLORS.card,
    borderRadius: 12,
    padding: 20,
    alignItems: 'center',
    marginBottom: 16,
    borderWidth: 1,
    borderColor: COLORS.error + '44',
  },
  errorIcon: { fontSize: 44, marginBottom: 10 },
  errorTitle: { color: COLORS.error, fontSize: 18, fontWeight: 'bold', marginBottom: 8 },
  errorText: { color: COLORS.muted, fontSize: 13, textAlign: 'center', lineHeight: 20, marginBottom: 16 },
  retryBtn: {
    backgroundColor: COLORS.accent,
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 24,
    marginBottom: 10,
    width: '100%',
    alignItems: 'center',
  },
  retryBtnText: { color: '#000', fontWeight: 'bold', fontSize: 14 },
  mapsFallbackBtn: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingVertical: 11,
    paddingHorizontal: 16,
    width: '100%',
    alignItems: 'center',
    backgroundColor: COLORS.cardAlt,
  },
  mapsFallbackText: { color: COLORS.accent, fontSize: 13, fontWeight: '600' },
  noticeBox: {
    backgroundColor: COLORS.card,
    borderRadius: 12,
    padding: 20,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  noticeIcon: { fontSize: 36, marginBottom: 8 },
  noticeTitle: { color: COLORS.text, fontSize: 17, fontWeight: 'bold', marginBottom: 6 },
  noticeDesc: { color: COLORS.muted, fontSize: 13, lineHeight: 20, marginBottom: 10 },
  coordsText: { color: COLORS.accent, fontSize: 12, marginBottom: 14, fontFamily: 'monospace' },
  mapsLaunchBtn: {
    backgroundColor: COLORS.police,
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
  },
  mapsLaunchText: { color: '#FFF', fontWeight: 'bold', fontSize: 14 },
  sectionHeader: {
    color: COLORS.muted,
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginTop: 8,
    marginBottom: 12,
  },
  helplineCard: {
    backgroundColor: COLORS.card,
    borderRadius: 12,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  helplineInfo: { flex: 1, paddingRight: 12 },
  helplineName: { color: COLORS.text, fontSize: 14, fontWeight: 'bold' },
  helplineDesc: { color: COLORS.muted, fontSize: 12, marginTop: 2, lineHeight: 16 },
  helplineSource: { color: '#556090', fontSize: 10, marginTop: 4 },
  helplineCallBox: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#0D1F38',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.police,
  },
  helplineNumber: { color: COLORS.accent, fontWeight: 'bold', fontSize: 15 },
  helplineCallLabel: { color: COLORS.muted, fontSize: 9, marginTop: 2, textTransform: 'uppercase' },
  disclaimerBox: {
    backgroundColor: '#0E1428',
    borderRadius: 8,
    padding: 12,
    marginTop: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  disclaimerText: { color: '#6875A0', fontSize: 11, lineHeight: 16, textAlign: 'center' },
});
