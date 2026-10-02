import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, StatusBar, Alert } from 'react-native';
import { useAuth } from '../context/AuthContext';

const FeatureCard = ({ icon, title, subtitle, onPress }) => (
  <TouchableOpacity style={styles.card} onPress={onPress} activeOpacity={0.7}>
    <View style={styles.cardIcon}><Text style={styles.cardIconText}>{icon}</Text></View>
    <View style={styles.cardBody}>
      <Text style={styles.cardTitle}>{title}</Text>
      <Text style={styles.cardSubtitle}>{subtitle}</Text>
    </View>
    <Text style={styles.cardArrow}>›</Text>
  </TouchableOpacity>
);

export default function HomeScreen() {
  const { user, logout } = useAuth();

  const soon = (name) => Alert.alert('Coming Soon', `${name} will be available in a future update.`);

  const handleLogout = () =>
    Alert.alert('Logout', 'Are you sure?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Logout', style: 'destructive', onPress: logout },
    ]);

  const handleSOS = () =>
    Alert.alert('🚨 SOS', 'SOS module coming in Day 4. This will send an emergency alert to your trusted contacts and share your live location.');

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#0A0F2C" />

      {/* Header */}
      <View style={styles.header}>
        <View>
          <Text style={styles.appName}>🛡️ NARI-SHIELD</Text>
          <Text style={styles.welcome}>Welcome, {user?.name?.split(' ')[0] || 'User'}</Text>
        </View>
        <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout}>
          <Text style={styles.logoutText}>Logout</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>

        {/* SOS */}
        <TouchableOpacity style={styles.sosBtn} onPress={handleSOS} activeOpacity={0.85}>
          <Text style={styles.sosIcon}>🚨</Text>
          <Text style={styles.sosLabel}>SOS</Text>
          <Text style={styles.sosSub}>Tap to Send Emergency Alert</Text>
        </TouchableOpacity>

        <Text style={styles.sectionTitle}>Safety Features</Text>

        <FeatureCard icon="👥" title="Trusted Contacts" subtitle="Manage your emergency contacts" onPress={() => soon('Trusted Contacts')} />
        <FeatureCard icon="📍" title="Live Location" subtitle="Share your real-time location" onPress={() => soon('Live Location')} />
        <FeatureCard icon="🚔" title="Police Assistance" subtitle="Find nearest police station" onPress={() => soon('Police Assistance')} />
        <FeatureCard icon="📋" title="Emergency History" subtitle="View past SOS incidents" onPress={() => soon('Emergency History')} />
        <FeatureCard icon="👤" title="My Profile" subtitle={user?.email || ''} onPress={() => soon('Profile')} />

      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0A0F2C' },
  header: { backgroundColor: '#111633', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 50, paddingBottom: 16, paddingHorizontal: 20 },
  appName: { fontSize: 17, fontWeight: 'bold', color: '#FFFFFF', letterSpacing: 1 },
  welcome: { fontSize: 12, color: '#8890C0', marginTop: 2 },
  logoutBtn: { backgroundColor: 'rgba(233,30,140,0.15)', borderWidth: 1, borderColor: '#E91E8C', paddingHorizontal: 14, paddingVertical: 6, borderRadius: 20 },
  logoutText: { color: '#E91E8C', fontSize: 13, fontWeight: '600' },
  scroll: { padding: 20, paddingBottom: 40 },
  sosBtn: { backgroundColor: '#C0392B', borderRadius: 16, padding: 28, alignItems: 'center', marginBottom: 28, elevation: 8, shadowColor: '#E91E8C', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.5, shadowRadius: 10 },
  sosIcon: { fontSize: 50, marginBottom: 6 },
  sosLabel: { fontSize: 30, fontWeight: 'bold', color: '#FFFFFF', letterSpacing: 5 },
  sosSub: { fontSize: 12, color: 'rgba(255,255,255,0.8)', marginTop: 4 },
  sectionTitle: { fontSize: 13, fontWeight: 'bold', color: '#8890C0', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 12 },
  card: { backgroundColor: '#111633', borderRadius: 12, padding: 16, flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  cardIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#1A1F4E', alignItems: 'center', justifyContent: 'center', marginRight: 14 },
  cardIconText: { fontSize: 22 },
  cardBody: { flex: 1 },
  cardTitle: { fontSize: 15, fontWeight: '600', color: '#FFFFFF' },
  cardSubtitle: { fontSize: 12, color: '#8890C0', marginTop: 2 },
  cardArrow: { fontSize: 22, color: '#4A5080' },
});
