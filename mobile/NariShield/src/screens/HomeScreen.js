import React from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  StatusBar,
  Alert,
} from 'react-native';
import { useAuth } from '../context/AuthContext';

const FeatureCard = ({ icon, title, subtitle, onPress, disabled }) => (
  <TouchableOpacity
    style={[styles.card, disabled && styles.cardDisabled]}
    onPress={onPress}
    disabled={disabled}
  >
    <Text style={styles.cardIcon}>{icon}</Text>
    <View style={styles.cardText}>
      <Text style={styles.cardTitle}>{title}</Text>
      <Text style={styles.cardSubtitle}>{subtitle}</Text>
    </View>
    <Text style={styles.cardArrow}>›</Text>
  </TouchableOpacity>
);

export default function HomeScreen() {
  const { user, logout } = useAuth();

  const handleLogout = () => {
    Alert.alert('Logout', 'Are you sure you want to logout?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Logout', style: 'destructive', onPress: logout },
    ]);
  };

  const handleSOSPress = () => {
    Alert.alert(
      '🚨 SOS',
      'SOS module coming in Day 4. This will trigger an emergency alert to your trusted contacts.',
      [{ text: 'OK' }]
    );
  };

  const handleComingSoon = (feature) => {
    Alert.alert('Coming Soon', `${feature} will be available in a future update.`);
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#8B1A4A" />

      {/* Top Bar */}
      <View style={styles.topBar}>
        <View>
          <Text style={styles.appName}>🛡️ NARI-SHIELD</Text>
          <Text style={styles.welcome}>Welcome, {user?.name?.split(' ')[0] || 'User'}</Text>
        </View>
        <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout}>
          <Text style={styles.logoutText}>Logout</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>

        {/* SOS Button */}
        <TouchableOpacity style={styles.sosButton} onPress={handleSOSPress} activeOpacity={0.8}>
          <Text style={styles.sosIcon}>🚨</Text>
          <Text style={styles.sosText}>SOS</Text>
          <Text style={styles.sosSubtext}>Tap for Emergency Alert</Text>
        </TouchableOpacity>

        <Text style={styles.sectionTitle}>Safety Features</Text>

        {/* Feature Cards */}
        <FeatureCard
          icon="👥"
          title="Trusted Contacts"
          subtitle="Manage your emergency contacts"
          onPress={() => handleComingSoon('Trusted Contacts')}
        />
        <FeatureCard
          icon="📍"
          title="Live Location"
          subtitle="Share your real-time location"
          onPress={() => handleComingSoon('Live Location')}
        />
        <FeatureCard
          icon="🚔"
          title="Police Assistance"
          subtitle="Find nearest police station"
          onPress={() => handleComingSoon('Police Assistance')}
        />
        <FeatureCard
          icon="📋"
          title="Emergency History"
          subtitle="View past emergency incidents"
          onPress={() => handleComingSoon('Emergency History')}
        />
        <FeatureCard
          icon="👤"
          title="My Profile"
          subtitle={user?.email || ''}
          onPress={() => handleComingSoon('Profile')}
        />

      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFF0F5',
  },
  topBar: {
    backgroundColor: '#8B1A4A',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 50,
    paddingBottom: 16,
    paddingHorizontal: 20,
  },
  appName: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#FFFFFF',
    letterSpacing: 1,
  },
  welcome: {
    fontSize: 13,
    color: '#F8BBD9',
    marginTop: 2,
  },
  logoutBtn: {
    backgroundColor: 'rgba(255,255,255,0.2)',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 20,
  },
  logoutText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
  scrollContent: {
    padding: 20,
    paddingBottom: 40,
  },
  sosButton: {
    backgroundColor: '#C0392B',
    borderRadius: 16,
    padding: 28,
    alignItems: 'center',
    marginBottom: 28,
    elevation: 6,
    shadowColor: '#C0392B',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4,
    shadowRadius: 8,
  },
  sosIcon: {
    fontSize: 48,
    marginBottom: 6,
  },
  sosText: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#FFFFFF',
    letterSpacing: 4,
  },
  sosSubtext: {
    fontSize: 13,
    color: 'rgba(255,255,255,0.85)',
    marginTop: 4,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#8B1A4A',
    marginBottom: 12,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
  },
  cardDisabled: {
    opacity: 0.5,
  },
  cardIcon: {
    fontSize: 28,
    marginRight: 14,
  },
  cardText: {
    flex: 1,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: '#222',
  },
  cardSubtitle: {
    fontSize: 12,
    color: '#888',
    marginTop: 2,
  },
  cardArrow: {
    fontSize: 22,
    color: '#CCC',
    fontWeight: 'bold',
  },
});
