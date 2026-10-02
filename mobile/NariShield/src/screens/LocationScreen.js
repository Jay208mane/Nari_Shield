import React, { useState, useEffect } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, StatusBar,
  ActivityIndicator, Linking, ScrollView, Share, Platform,
} from 'react-native';
import * as Location from 'expo-location';

const C = {
  bg: '#0A0F2C', card: '#111633', border: '#1E2456',
  accent: '#00D4FF', text: '#FFFFFF', muted: '#8890C0',
  success: '#00C853', error: '#EF5350', warning: '#FFB300',
};

export default function LocationScreen({ navigation }) {
  const [status, setStatus] = useState('idle');
  const [coords, setCoords] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => { fetchLocation(); }, []);

  const fetchLocation = async () => {
    setStatus('loading');
    setErrorMsg('');
    setCoords(null);

    try {
      const { status: perm } = await Location.requestForegroundPermissionsAsync();
      if (perm !== 'granted') {
        setStatus('denied');
        setErrorMsg('Location permission denied. Enable it in your phone Settings → Apps → Expo Go → Permissions → Location.');
        return;
      }

      // Use Balanced accuracy first for speed; user can refresh for High accuracy
      const loc = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });

      console.log('[LocationScreen] Got coords:', loc.coords.latitude, loc.coords.longitude);
      setCoords(loc.coords);
      setStatus('granted');
    } catch (err) {
      console.log('[LocationScreen] Error:', err.message);
      setStatus('error');
      setErrorMsg(
        err.message?.includes('Location provider is unavailable')
          ? 'GPS is disabled on your phone. Enable Location Services in Settings.'
          : err.message || 'Could not retrieve location. Make sure GPS is enabled.'
      );
    }
  };

  const openInMaps = () => {
    if (!coords) return;
    const url = Platform.OS === 'ios'
      ? `maps://?q=My+Location&ll=${coords.latitude},${coords.longitude}`
      : `https://www.google.com/maps?q=${coords.latitude},${coords.longitude}`;
    Linking.openURL(url).catch(() =>
      Linking.openURL(`https://www.google.com/maps?q=${coords.latitude},${coords.longitude}`)
    );
  };

  const shareLocation = async () => {
    if (!coords) return;
    const mapsUrl = `https://www.google.com/maps?q=${coords.latitude},${coords.longitude}`;
    const message = `📍 My current location:\nLat: ${coords.latitude.toFixed(6)}, Lon: ${coords.longitude.toFixed(6)}\n\nView on map: ${mapsUrl}`;

    try {
      const result = await Share.share({
        message,
        title: 'My Location — NARI-SHIELD',
      });
      if (result.action === Share.dismissedAction) {
        console.log('[LocationScreen] Share dismissed');
      }
    } catch (err) {
      console.log('[LocationScreen] Share failed:', err.message);
    }
  };

  const renderContent = () => {
    if (status === 'loading' || status === 'idle') {
      return (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={C.accent} />
          <Text style={styles.loadingText}>Getting your location…</Text>
          <Text style={styles.loadingHint}>Make sure location is enabled on your phone</Text>
        </View>
      );
    }

    if (status === 'denied' || status === 'error') {
      return (
        <View style={styles.errorBox}>
          <Text style={styles.errorIcon}>{status === 'denied' ? '🔒' : '📵'}</Text>
          <Text style={styles.errorTitle}>
            {status === 'denied' ? 'Permission Denied' : 'Location Unavailable'}
          </Text>
          <Text style={styles.errorMsg}>{errorMsg}</Text>

          <Text style={styles.helpTitle}>How to fix on Android:</Text>
          <Text style={styles.helpStep}>1. Go to phone Settings</Text>
          <Text style={styles.helpStep}>2. Apps → Expo Go → Permissions</Text>
          <Text style={styles.helpStep}>3. Location → Allow only while using the app</Text>
          <Text style={styles.helpStep}>4. Come back and tap Retry</Text>

          <TouchableOpacity style={styles.retryBtn} onPress={fetchLocation}>
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.settingsBtn} onPress={() => Linking.openSettings()}>
            <Text style={styles.settingsText}>Open Phone Settings</Text>
          </TouchableOpacity>
        </View>
      );
    }

    if (status === 'granted' && coords) {
      return (
        <>
          {/* Coordinates card */}
          <View style={styles.coordCard}>
            <Text style={styles.coordLabel}>📍 Current Location</Text>
            <View style={styles.coordRow}>
              <View style={styles.coordItem}>
                <Text style={styles.coordKey}>Latitude</Text>
                <Text style={styles.coordVal}>{coords.latitude.toFixed(6)}</Text>
              </View>
              <View style={styles.coordDivider} />
              <View style={styles.coordItem}>
                <Text style={styles.coordKey}>Longitude</Text>
                <Text style={styles.coordVal}>{coords.longitude.toFixed(6)}</Text>
              </View>
            </View>
            {coords.accuracy != null && (
              <Text style={styles.accuracy}>
                Accuracy: ±{Math.round(coords.accuracy)}m
                {coords.accuracy > 100 ? ' (low — try outdoors)' : ''}
              </Text>
            )}
          </View>

          {/* Actions */}
          <TouchableOpacity style={styles.mapsBtn} onPress={openInMaps}>
            <Text style={styles.mapsBtnText}>🗺️  Open in Google Maps</Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.shareBtn} onPress={shareLocation}>
            <Text style={styles.shareBtnText}>📤  Share My Location</Text>
          </TouchableOpacity>

          <View style={styles.noteBox}>
            <Text style={styles.noteText}>
              ℹ️  This shares your one-time current location.{'\n'}
              Live real-time location tracking will be added in Day 8 (Socket.IO).
            </Text>
          </View>
        </>
      );
    }

    return null;
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={C.bg} />
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Text style={styles.backText}>← Back</Text>
        </TouchableOpacity>
        <Text style={styles.title}>My Location</Text>
        <TouchableOpacity onPress={fetchLocation} style={styles.refreshBtn}>
          <Text style={styles.refreshText}>Refresh</Text>
        </TouchableOpacity>
      </View>
      <ScrollView contentContainerStyle={styles.scroll}>{renderContent()}</ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  header: { backgroundColor: '#111633', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 50, paddingBottom: 14, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: C.border },
  backBtn: { padding: 4 },
  backText: { color: C.accent, fontSize: 14 },
  title: { fontSize: 17, fontWeight: 'bold', color: C.text },
  refreshBtn: { padding: 4 },
  refreshText: { color: C.accent, fontSize: 14 },
  scroll: { padding: 20, paddingBottom: 40 },
  centerBox: { alignItems: 'center', paddingTop: 60 },
  loadingText: { color: C.muted, marginTop: 16, fontSize: 14 },
  loadingHint: { color: C.border, marginTop: 8, fontSize: 12, textAlign: 'center' },
  errorBox: { alignItems: 'center', paddingTop: 40 },
  errorIcon: { fontSize: 52, marginBottom: 12 },
  errorTitle: { fontSize: 18, fontWeight: 'bold', color: C.error, marginBottom: 10 },
  errorMsg: { fontSize: 13, color: C.muted, textAlign: 'center', lineHeight: 20, marginBottom: 20 },
  helpTitle: { color: C.warning, fontWeight: '600', fontSize: 13, marginBottom: 6, alignSelf: 'flex-start' },
  helpStep: { color: C.muted, fontSize: 13, marginBottom: 3, alignSelf: 'flex-start' },
  retryBtn: { backgroundColor: C.accent, borderRadius: 10, paddingVertical: 12, paddingHorizontal: 32, marginTop: 20, marginBottom: 12 },
  retryText: { color: '#000', fontWeight: 'bold', fontSize: 14 },
  settingsBtn: { borderWidth: 1, borderColor: C.border, borderRadius: 10, paddingVertical: 10, paddingHorizontal: 24 },
  settingsText: { color: C.muted, fontSize: 13 },
  coordCard: { backgroundColor: C.card, borderRadius: 14, padding: 20, marginBottom: 14, borderWidth: 1, borderColor: C.border },
  coordLabel: { fontSize: 13, color: C.accent, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 14 },
  coordRow: { flexDirection: 'row', alignItems: 'center' },
  coordItem: { flex: 1, alignItems: 'center' },
  coordKey: { fontSize: 11, color: C.muted, textTransform: 'uppercase', marginBottom: 4 },
  coordVal: { fontSize: 16, color: C.text, fontWeight: '600' },
  coordDivider: { width: 1, height: 36, backgroundColor: C.border },
  accuracy: { fontSize: 11, color: C.muted, textAlign: 'center', marginTop: 12 },
  mapsBtn: { backgroundColor: '#1565C0', borderRadius: 12, paddingVertical: 14, alignItems: 'center', marginBottom: 10 },
  mapsBtnText: { color: C.text, fontWeight: '600', fontSize: 15 },
  shareBtn: { backgroundColor: '#1B5E20', borderRadius: 12, paddingVertical: 14, alignItems: 'center', marginBottom: 20 },
  shareBtnText: { color: C.text, fontWeight: '600', fontSize: 15 },
  noteBox: { backgroundColor: '#111633', borderRadius: 10, padding: 14, borderWidth: 1, borderColor: C.border },
  noteText: { color: C.muted, fontSize: 12, lineHeight: 18 },
});
