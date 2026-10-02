import React from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  StatusBar,
  Dimensions,
} from 'react-native';

const { width } = Dimensions.get('window');

export default function WelcomeScreen({ navigation }) {
  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#0A0F2C" />

      {/* Logo area */}
      <View style={styles.logoArea}>
        <View style={styles.shieldCircle}>
          <Text style={styles.shieldIcon}>🛡️</Text>
        </View>
        <Text style={styles.appName}>NARI-SHIELD</Text>
        <Text style={styles.tagline}>Your Safety. Our Priority.</Text>
      </View>

      {/* Feature highlights */}
      <View style={styles.features}>
        {[
          { icon: '🚨', text: 'One-tap SOS Emergency Alert' },
          { icon: '📍', text: 'Real-time Location Sharing' },
          { icon: '🚔', text: 'Nearest Police Assistance' },
          { icon: '👥', text: 'Trusted Emergency Contacts' },
        ].map((f) => (
          <View key={f.text} style={styles.featureRow}>
            <Text style={styles.featureIcon}>{f.icon}</Text>
            <Text style={styles.featureText}>{f.text}</Text>
          </View>
        ))}
      </View>

      {/* CTA buttons */}
      <View style={styles.buttons}>
        <TouchableOpacity
          style={styles.primaryBtn}
          onPress={() => navigation.navigate('Register')}
        >
          <Text style={styles.primaryBtnText}>Create Account</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.secondaryBtn}
          onPress={() => navigation.navigate('Login')}
        >
          <Text style={styles.secondaryBtnText}>Sign In</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0A0F2C',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 60,
    paddingHorizontal: 28,
  },
  logoArea: {
    alignItems: 'center',
    marginTop: 20,
  },
  shieldCircle: {
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: '#1A1F4E',
    borderWidth: 2,
    borderColor: '#E91E8C',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  shieldIcon: {
    fontSize: 48,
  },
  appName: {
    fontSize: 30,
    fontWeight: 'bold',
    color: '#FFFFFF',
    letterSpacing: 4,
    marginBottom: 8,
  },
  tagline: {
    fontSize: 14,
    color: '#E91E8C',
    letterSpacing: 1,
  },
  features: {
    width: '100%',
    backgroundColor: '#111633',
    borderRadius: 16,
    padding: 20,
    gap: 14,
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  featureIcon: {
    fontSize: 22,
    width: 32,
    textAlign: 'center',
  },
  featureText: {
    fontSize: 14,
    color: '#C0C8E8',
  },
  buttons: {
    width: '100%',
    gap: 12,
  },
  primaryBtn: {
    backgroundColor: '#E91E8C',
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: 'center',
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: 'bold',
    letterSpacing: 0.5,
  },
  secondaryBtn: {
    backgroundColor: 'transparent',
    borderRadius: 12,
    paddingVertical: 15,
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: '#E91E8C',
  },
  secondaryBtnText: {
    color: '#E91E8C',
    fontSize: 16,
    fontWeight: '600',
  },
});
