import React, { useState, useEffect } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, StatusBar,
  FlatList, ActivityIndicator, Linking, Alert, ScrollView,
} from 'react-native';
import * as Location from 'expo-location';
import api from '../config/api';

const C = {
  bg: '#0A0F2C', card: '#111633', border: '#1E2456',
  accent: '#00D4FF', text: '#FFFFFF', muted: '#8890C0',
  error: '#EF5350', warning: '#FFB300', success: '#00C853',
  police: '#1565C0',
};

// Calculate straight-line distance in km between two coords
const distanceKm = (lat1, lon1, lat2, lon2) => {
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
  const [phase, setPhase] = useState('locating'); // locating | loading | results | no_key | error
  const [coords, setCoords] = useState(null);
  const [stations, setStations] = useState([]);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => { init(); }, []);

  const init = async () => {
    setPhase('locating');
    setErrorMsg('');
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setPhase('error');
        setErrorMsg('Location permission denied. Police station search requires your GPS location.');
        return;
      }
      const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setCoords(loc.coords);
      fetchStations(loc.coords);
    } catch (err) {
      setPhase('error');
      setErrorMsg('Could not get your location: ' + err.message);
    }
  };

  const fetchStations = async (c) => {
    setPhase('loading');
    try {
      const res = await api.get(`/api/police/nearby?lat=${c.latitude}&lng=${c.longitude}&radius=5000`);

      if (!res.data.configured) {
        setPhase('no_key');
        return;
      }

      setStations(res.data.stations || []);
      setPhase('results');
    } catch (err) {
      setPhase('error');
      setErrorMsg(err.response?.data?.message || 'Failed to fetch nearby police stations.');
    }
  };

  const callEmergency = () => {
    Alert.alert(
      'Call Emergency',
      'Call the national emergency number 112?',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Call 112', onPress: () => Linking.openURL('tel:112') },
      ]
    );
  };

  const callWomenHelpline = () => {
    Alert.alert(
      'Women Helpline',
      'Call the Women Helpline 1091?',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Call 1091', onPress: () => Linking.openURL('tel:1091') },
      ]
    );
  };

  const openDirections = (station) => {
    const url = `https://www.google.com/maps/dir/?api=1&destination=${station.lat},${station.lng}&travelmode=driving`;
    Linking.openURL(url).catch(() =>
      Alert.alert('Error', 'Could not open Google Maps.')
    );
  };

  const renderStation = ({ item }) => {
    const dist = coords ? distanceKm(coords.latitude, coords.longitude, item.lat, item.lng) : null;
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
        <TouchableOpacity style={styles.directionsBtn} onPress={() => openDirections(item)}>
          <Text style={styles.directionsBtnText}>🗺️  Get Directions</Text>
        </TouchableOpacity>
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={C.bg} />

      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Text style={styles.backText}>← Back</Text>
        </TouchableOpacity>
        <Text style={styles.title}>Police Assistance</Text>
        <TouchableOpacity onPress={init}>
          <Text style={styles.refreshText}>Refresh</Text>
        </TouchableOpacity>
      </View>

      {/* Emergency numbers — always visible */}
      <View style={styles.emergencyBar}>
        <TouchableOpacity style={styles.emergencyBtn} onPress={callEmergency}>
          <Text style={styles.emergencyBtnText}>📞 Call 112</Text>
          <Text style={styles.emergencyBtnSub}>Emergency</Text>
        </TouchableOpacity>
        <View style={styles.emergencyDivider} />
        <TouchableOpacity style={styles.emergencyBtn} onPress={callWomenHelpline}>
          <Text style={styles.emergencyBtnText}>📞 Call 1091</Text>
          <Text style={styles.emergencyBtnSub}>Women Helpline</Text>
        </TouchableOpacity>
      </View>

      {/* Content area */}
      {phase === 'locating' && (
        <View style={styles.center}>
          <ActivityIndicator color={C.accent} size="large" />
          <Text style={styles.statusText}>Getting your location…</Text>
        </View>
      )}

      {phase === 'loading' && (
        <View style={styles.center}>
          <ActivityIndicator color={C.police} size="large" />
          <Text style={styles.statusText}>Searching for nearby police stations…</Text>
        </View>
      )}

      {phase === 'no_key' && (
        <ScrollView contentContainerStyle={styles.scroll}>
          <View style={styles.noKeyBox}>
            <Text style={styles.noKeyIcon}>🔑</Text>
            <Text style={styles.noKeyTitle}>Maps API Not Configured</Text>
            <Text style={styles.noKeyText}>
              Automatic police station search requires a Google Maps API key.{'\n\n'}
              To enable it:{'\n'}
              1. Go to [console.cloud.google.com](https://console.cloud.google.com){'\n'}
              2. Enable "Places API"{'\n'}
              3. Create an API key{'\n'}
              4. Add to backend/.env:{'\n'}
              {'   '}GOOGLE_MAPS_API_KEY=your_key_here{'\n'}
              5. Restart backend
            </Text>
          </View>

          <View style={styles.manualBox}>
            <Text style={styles.manualTitle}>Find Manually</Text>
            <TouchableOpacity
              style={styles.manualBtn}
              onPress={() => coords && Linking.openURL(
                `https://www.google.com/maps/search/police+station/@${coords.latitude},${coords.longitude},15z`
              )}
            >
              <Text style={styles.manualBtnText}>🗺️  Search on Google Maps</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      )}

      {phase === 'error' && (
        <View style={styles.center}>
          <Text style={styles.errorIcon}>⚠️</Text>
          <Text style={styles.errorText}>{errorMsg}</Text>
          <TouchableOpacity style={styles.retryBtn} onPress={init}>
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
          {coords && (
            <TouchableOpacity
              style={styles.mapsBtn}
              onPress={() => Linking.openURL(
                `https://www.google.com/maps/search/police+station/@${coords.latitude},${coords.longitude},15z`
              )}
            >
              <Text style={styles.mapsBtnText}>Search on Google Maps instead</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {phase === 'results' && (
        <>
          {stations.length === 0 ? (
            <View style={styles.center}>
              <Text style={styles.errorIcon}>🚔</Text>
              <Text style={styles.statusText}>No police stations found within 5 km.</Text>
              {coords && (
                <TouchableOpacity
                  style={styles.mapsBtn}
                  onPress={() => Linking.openURL(
                    `https://www.google.com/maps/search/police+station/@${coords.latitude},${coords.longitude},15z`
                  )}
                >
                  <Text style={styles.mapsBtnText}>Search on Google Maps</Text>
                </TouchableOpacity>
              )}
            </View>
          ) : (
            <FlatList
              data={stations}
              keyExtractor={(item) => item.id}
              renderItem={renderStation}
              contentContainerStyle={styles.list}
              ListHeaderComponent={
                <Text style={styles.listHeader}>
                  {stations.length} station{stations.length !== 1 ? 's' : ''} found within 5 km
                </Text>
              }
            />
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  header: { backgroundColor: C.card, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 50, paddingBottom: 14, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: C.border },
  backText: { color: C.accent, fontSize: 14 },
  title: { fontSize: 16, fontWeight: 'bold', color: C.text },
  refreshText: { color: C.accent, fontSize: 14 },
  emergencyBar: { backgroundColor: '#0D1830', flexDirection: 'row', padding: 14, borderBottomWidth: 1, borderBottomColor: C.border },
  emergencyBtn: { flex: 1, alignItems: 'center' },
  emergencyBtnText: { color: '#FF5252', fontWeight: 'bold', fontSize: 16 },
  emergencyBtnSub: { color: C.muted, fontSize: 11, marginTop: 2 },
  emergencyDivider: { width: 1, backgroundColor: C.border, marginHorizontal: 10 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  statusText: { color: C.muted, fontSize: 14, marginTop: 16, textAlign: 'center' },
  errorIcon: { fontSize: 40, marginBottom: 12 },
  errorText: { color: C.error, textAlign: 'center', fontSize: 14, lineHeight: 20, marginBottom: 20 },
  retryBtn: { backgroundColor: C.accent, borderRadius: 10, paddingVertical: 11, paddingHorizontal: 28, marginBottom: 12 },
  retryText: { color: '#000', fontWeight: 'bold' },
  mapsBtn: { borderWidth: 1, borderColor: C.border, borderRadius: 10, paddingVertical: 10, paddingHorizontal: 20 },
  mapsBtnText: { color: C.accent, fontSize: 13 },
  list: { padding: 16, paddingBottom: 40 },
  listHeader: { color: C.muted, fontSize: 12, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 12 },
  stationCard: { backgroundColor: C.card, borderRadius: 12, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: C.border },
  stationHeader: { flexDirection: 'row', marginBottom: 10 },
  stationIcon: { fontSize: 28, marginRight: 12, marginTop: 2 },
  stationInfo: { flex: 1 },
  stationName: { color: C.text, fontWeight: '600', fontSize: 15 },
  stationAddr: { color: C.muted, fontSize: 12, marginTop: 2 },
  stationDist: { color: C.accent, fontSize: 11, marginTop: 3 },
  directionsBtn: { backgroundColor: C.police, borderRadius: 8, paddingVertical: 9, alignItems: 'center' },
  directionsBtnText: { color: C.text, fontWeight: '600', fontSize: 13 },
  scroll: { padding: 20, paddingBottom: 40 },
  noKeyBox: { backgroundColor: C.card, borderRadius: 12, padding: 20, marginBottom: 16, borderWidth: 1, borderColor: C.border },
  noKeyIcon: { fontSize: 36, marginBottom: 10, textAlign: 'center' },
  noKeyTitle: { color: C.warning, fontWeight: 'bold', fontSize: 16, marginBottom: 10 },
  noKeyText: { color: C.muted, fontSize: 13, lineHeight: 22 },
  manualBox: { backgroundColor: C.card, borderRadius: 12, padding: 16, borderWidth: 1, borderColor: C.border },
  manualTitle: { color: C.text, fontWeight: '600', marginBottom: 10 },
  manualBtn: { backgroundColor: C.police, borderRadius: 8, paddingVertical: 12, alignItems: 'center' },
  manualBtnText: { color: C.text, fontWeight: '600' },
});
