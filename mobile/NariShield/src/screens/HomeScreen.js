import React, { useState, useEffect } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, ScrollView,
  StatusBar, Alert, ActivityIndicator,
} from 'react-native';
import * as Location from 'expo-location';
import { useAuth } from '../context/AuthContext';

const COLORS = {
  bg: '#0A0F2C',
  card: '#111633',
  border: '#1E2456',
  accent: '#00D4FF',
  sos: '#E53935',
  sosDark: '#B71C1C',
  text: '#FFFFFF',
  muted: '#8890C0',
  success: '#00C853',
  warning: '#FFB300',
};

const DashCard = ({ icon, title, subtitle, onPress, accent }) => (
  <TouchableOpacity style={[styles.card, accent && { borderColor: accent, borderWidth: 1 }]} onPress={onPress} activeOpacity={0.75}>
    <View style={[styles.cardIconBox, accent && { backgroundColor: accent + '22' }]}>
      <Text style={styles.cardIcon}>{icon}</Text>
    </View>
    <View style={styles.cardBody}>
      <Text style={styles.cardTitle}>{title}</Text>
      {subtitle ? <Text style={styles.cardSub}>{subtitle}</Text> : null}
    </View>
    <Text style={styles.cardArrow}>›</Text>
  </TouchableOpacity>
);

export default function HomeScreen({ navigation }) {
  const { user, logout } = useAuth();
  const [location, setLocation] = useState(null);
  const [locationStatus, setLocationStatus] = useState('checking'); // checking | granted | denied

  useEffect(() => {
    checkLocation();
  }, []);

  const checkLocation = async () => {
    setLocationStatus('checking');
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setLocationStatus('denied');
        return;
      }
      const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setLocation(loc.coords);
      setLocationStatus('granted');
    } catch {
      setLocationStatus('denied');
    }
  };

  const handleLogout = () =>
    Alert.alert('Logout', 'Are you sure you want to logout?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Logout', style: 'destructive', onPress: logout },
    ]);

  const handleSOS = () => navigation.navigate('SOS');

 

  const locationBadge = () => {
    if (locationStatus === 'checking') return { label: 'Checking…', color: COLORS.warning };
    if (locationStatus === 'denied') return { label: 'Permission Denied', color: '#EF5350' };
    return { label: `${location?.latitude?.toFixed(4)}, ${location?.longitude?.toFixed(4)}`, color: COLORS.success };
  };

  const badge = locationBadge();

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.bg} />

      {/* Top bar */}
      <View style={styles.topBar}>
        <View>
          <Text style={styles.appName}>🛡️ NARI-SHIELD</Text>
          <Text style={styles.welcome}>
            Welcome back, <Text style={styles.userName}>{user?.name?.split(' ')[0] || 'User'}</Text>
          </Text>
        </View>
        <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout}>
          <Text style={styles.logoutText}>Logout</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>

        {/* Location status bar */}
        <View style={styles.locBar}>
          <Text style={styles.locIcon}>📍</Text>
          <Text style={styles.locLabel}>GPS: </Text>
          {locationStatus === 'checking'
            ? <ActivityIndicator size="small" color={COLORS.warning} style={{ marginLeft: 4 }} />
            : <Text style={[styles.locValue, { color: badge.color }]}>{badge.label}</Text>
          }
          {locationStatus === 'denied' && (
            <TouchableOpacity onPress={checkLocation} style={styles.retryBtn}>
              <Text style={styles.retryText}>Retry</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* SOS Button */}
        <TouchableOpacity style={styles.sosBtn} onPress={handleSOS} activeOpacity={0.85}>
          <Text style={styles.sosIcon}>🚨</Text>
          <Text style={styles.sosLabel}>SOS</Text>
          <Text style={styles.sosSub}>Press in an Emergency</Text>
        </TouchableOpacity>

        {/* Safety section */}
        <Text style={styles.sectionTitle}>Safety Tools</Text>

        <DashCard
          icon="🆘"
          title="Emergency Help"
          subtitle="Police, ambulance, fire, women's safety & more"
          accent="#FF3D00"
          onPress={() => navigation.navigate('EmergencyHelp')}
        />
        <DashCard
          icon="👥"
          title="Emergency Contacts"
          subtitle="Add and manage trusted contacts"
          accent={COLORS.accent}
          onPress={() => navigation.navigate('Contacts')}
        />
        <DashCard
          icon="📡"
          title="Share My Location"
          subtitle={location ? 'Location available — tap to view' : 'Tap to enable GPS'}
          accent="#7C4DFF"
          onPress={() => navigation.navigate('Location')}
        />
        <DashCard
          icon="🚔"
          title="Police Assistance"
          subtitle="Find nearest police station"
          accent="#FF6D00"
          onPress={() => navigation.navigate('Police')}
        />
        <DashCard
          icon="📋"
          title="Emergency History"
          subtitle="View past SOS incidents"
          onPress={() => navigation.navigate('SOSHistory')}
        />

        {/* Profile section */}
        <Text style={styles.sectionTitle}>Account</Text>

        <DashCard
          icon="👤"
          title="My Profile"
          subtitle={user?.email || ''}
          onPress={() => navigation.navigate('Profile')}
        />
        <DashCard
          icon="⚙️"
          title="Settings"
          subtitle="Notifications, privacy, and more"
          onPress={() => navigation.navigate('Settings')}
        />

        {/* Safety tip */}
        <View style={styles.tipBox}>
          <Text style={styles.tipTitle}>💡 Safety Tip</Text>
          <Text style={styles.tipText}>
            Keep your emergency contacts updated and make sure they know your routine.
            Share your live location with a trusted contact when traveling alone.
          </Text>
        </View>

      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  topBar: {
    backgroundColor: '#111633',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 50,
    paddingBottom: 16,
    paddingHorizontal: 20,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  appName: { fontSize: 16, fontWeight: 'bold', color: COLORS.text, letterSpacing: 1 },
  welcome: { fontSize: 12, color: COLORS.muted, marginTop: 2 },
  userName: { color: COLORS.accent, fontWeight: '600' },
  logoutBtn: { borderWidth: 1, borderColor: '#E53935', paddingHorizontal: 12, paddingVertical: 5, borderRadius: 20 },
  logoutText: { color: '#E53935', fontSize: 12, fontWeight: '600' },
  scroll: { padding: 16, paddingBottom: 40 },
  locBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: 10,
    padding: 10,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  locIcon: { fontSize: 16, marginRight: 4 },
  locLabel: { fontSize: 13, color: COLORS.muted },
  locValue: { fontSize: 13, fontWeight: '600', flex: 1 },
  retryBtn: { marginLeft: 8, backgroundColor: COLORS.border, paddingHorizontal: 10, paddingVertical: 3, borderRadius: 12 },
  retryText: { color: COLORS.accent, fontSize: 11 },
  sosBtn: {
    backgroundColor: COLORS.sos,
    borderRadius: 20,
    padding: 32,
    alignItems: 'center',
    marginBottom: 24,
    elevation: 10,
    shadowColor: '#E53935',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.6,
    shadowRadius: 12,
  },
  sosIcon: { fontSize: 52, marginBottom: 6 },
  sosLabel: { fontSize: 32, fontWeight: 'bold', color: '#FFFFFF', letterSpacing: 5 },
  sosSub: { fontSize: 12, color: 'rgba(255,255,255,0.8)', marginTop: 4 },
  sectionTitle: { fontSize: 11, fontWeight: '700', color: COLORS.muted, textTransform: 'uppercase', letterSpacing: 1.5, marginBottom: 10, marginTop: 8 },
  card: { backgroundColor: COLORS.card, borderRadius: 12, padding: 14, flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  cardIconBox: { width: 44, height: 44, borderRadius: 12, backgroundColor: '#1E2456', alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  cardIcon: { fontSize: 22 },
  cardBody: { flex: 1 },
  cardTitle: { fontSize: 15, fontWeight: '600', color: COLORS.text },
  cardSub: { fontSize: 12, color: COLORS.muted, marginTop: 2 },
  cardArrow: { fontSize: 22, color: COLORS.border },
  tipBox: { backgroundColor: '#0D1F1A', borderWidth: 1, borderColor: '#00C853', borderRadius: 12, padding: 16, marginTop: 8 },
  tipTitle: { fontSize: 13, fontWeight: 'bold', color: '#00C853', marginBottom: 6 },
  tipText: { fontSize: 13, color: '#A5D6A7', lineHeight: 20 },
});
