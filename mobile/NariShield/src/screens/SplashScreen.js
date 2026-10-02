import React, { useEffect } from 'react';
import { View, Text, StyleSheet, StatusBar } from 'react-native';

export default function SplashScreen() {
  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#8B1A4A" />
      <Text style={styles.shield}>🛡️</Text>
      <Text style={styles.title}>NARI-SHIELD</Text>
      <Text style={styles.subtitle}>Your Safety, Our Priority</Text>
      <Text style={styles.loading}>Loading...</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#8B1A4A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shield: {
    fontSize: 72,
    marginBottom: 16,
  },
  title: {
    fontSize: 32,
    fontWeight: 'bold',
    color: '#FFFFFF',
    letterSpacing: 3,
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 16,
    color: '#F8BBD9',
    marginBottom: 40,
  },
  loading: {
    fontSize: 14,
    color: '#F8BBD9',
    opacity: 0.7,
  },
});
