import React, { useState, useEffect } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, StatusBar,
  ActivityIndicator, Linking, ScrollView, Alert,
} from 'react-native';
import * as Location from 'expo-location';

const C = {
  bg: '#0A0F2C', card: '#111633', border: '#1E2456',
  accent: '#00D4FF', text: '#FFFFFF', muted: '#8890C0',
  success: '#00C853', error: '#EF5350', warning: '#FFB300',
};

export default function LocationScreen({ navigation }) {
  const [status, setStatus] = useState('idle'); // idle | loading | granted | denied | error
  const [coords, setCoords] = useState(null);
  const [address, setAddress] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => { fetchLocation(); }, []);

  const fetchLocation = async () => {
    setStatus('loading');
    setErrorMsg('');
    setAddress(null);

    try {
      const { status: perm } = await Location.requestForegroundPermissionsAsync();
      if (perm !== 'granted') {
        setStatus('denied');
        setErrorMsg('Location permission was denied. Please enable it in your phone settings.');
        return;
      }

      const loc = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      });
      setCoords(loc.coords);
      setStatus('granted');

      // Reverse geocode for a human-readable address
      try {
        const [place] = await Location.reverseGeocodeAsync({
          latitude: loc.coords.latitude,
          longitude: loc.coords.longitude,
        });
        if (place) {
          setAddress(
            [place.street, place.district, place.city, place.region, place.country]
              .filter(Boolean)
              .join(', ')
          );
        }
      } catch {
        // Address lookup failed — coords still available
      }
    } catch (err) {
      setStatus('error');
      setErrorMsg(err.message || 'Could not retrieve location. Make sure GPS is enabled.');
    }
  };

  const openInMaps = () => {
    if (!coords) return;
    const url = `https://www.google.com/maps?q=${coords.latitude},${coords.longitude}`;
    Linking.openURL(url).catch(() =>
      Alert.alert('Error', 'Could not open maps app.')
    );
  };

  const shareCoords = () => {
    if (!coords) return;
    Alert.alert(
      'Share Location',
      `Your current coordinates:\n\nLat: ${coords.latitude.toFixed(6)}\nLon: ${coords.longitude.toFixed(6)}\n\nFull location sharing coming in Day 8 (Socket.IO live tracking).`
    );
  };

  const renderContent = () => {
    if (status === 'loading') {
      return (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={C.accent} />
          <Text style={styles.loadingText}>Getting your location…</Text>
        </View>
      );
    }

    if (status === 'denied' || status === 'error') {
      return (
        <View style={styles.errorBox}>
          <Text style={styles.errorIcon}>📵</Text>
          <Text style={styles.errorTitle}>Location Unavailable</Text>
          <Text style={styles.errorMsg}>{errorMsg}</Text>
          <TouchableOpacity style={styles.retryBtn} onPress={fetchLocation}>
            <Text style={styles.retryText}>Try Again</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.settingsBtn}
            onPress={() => Linking.openSettings()}
          >
            <Text style={styles.settingsText}>Open Phone Settings</Text>
          </TouchableOpacity>
        </View>
      );
    }

    if (status === 'granted' && coords) {
      return (
        <>
          <View style={styles.coordCard}>
            <Text style={styles.coordLabel}>📍 Current Location</Text>
            {address ? <Text style={styles.address}>{address}</Text> : null}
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
              <Text style={styles.accuracy}>Accuracy: ±{Math.round(coords.accuracy)}m</Text>
            )}
          </View>

          <TouchableOpacity style={styles.mapsBtn} onPress={openInMaps}>
            <Text style={styles.mapsBtnText}>🗺️  Open in Google Maps</Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.shareBtn} onPress={shareCoords}>
            <Text style={styles.shareBtnText}>📡  Share My Location</Text>
          </TouchableOpacity>

          <View style={styles.noteBox}>
            <Text style={styles.noteText}>
              ℹ️  Live location sharing with emergency contacts will be available in Day 8 (Socket.IO real-time tracking).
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

      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Text style={styles.backText}>← Back</Text>
        </TouchableOpacity>
        <Text style={styles.title}>My Location</Text>
        <TouchableOpacity onPress={fetchLocation} style={styles.refreshBtn}>
          <Text style={styles.refreshText}>Refresh</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        {renderContent()}
      </ScrollView>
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
  errorBox: { alignItems: 'center', paddingTop: 40 },
  errorIcon: { fontSize: 52, marginBottom: 12 },
  errorTitle: { fontSize: 18, fontWeight: 'bold', color: C.error, marginBottom: 10 },
  errorMsg: { fontSize: 13, color: C.muted, textAlign: 'center', lineHeight: 20, marginBottom: 24 },
  retryBtn: { backgroundColor: C.accent, borderRadius: 10, paddingVertical: 12, paddingHorizontal: 32, marginBottom: 12 },
  retryText: { color: '#000', fontWeight: 'bold', fontSize: 14 },
  settingsBtn: { borderWidth: 1, borderColor: C.border, borderRadius: 10, paddingVertical: 10, paddingHorizontal: 24 },
  settingsText: { color: C.muted, fontSize: 13 },
  coordCard: { backgroundColor: C.card, borderRadius: 14, padding: 20, marginBottom: 14, borderWidth: 1, borderColor: C.border },
  coordLabel: { fontSize: 13, color: C.accent, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 6 },
  address: { fontSize: 14, color: C.text, marginBottom: 14, lineHeight: 20 },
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
