import React, { useState, useEffect, useRef } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, StatusBar,
  Animated, Alert,
} from 'react-native';
import * as Location from 'expo-location';
import { useAuth } from '../context/AuthContext';

const COUNTDOWN = 5; // seconds before "sending"

export default function SOSScreen({ navigation }) {
  const { user } = useAuth();
  const [phase, setPhase] = useState('confirm'); // confirm | countdown | sent
  const [seconds, setSeconds] = useState(COUNTDOWN);
  const [location, setLocation] = useState(null);
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const timerRef = useRef(null);

  // Pulse animation
  useEffect(() => {
    if (phase === 'countdown') {
      Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, { toValue: 1.12, duration: 500, useNativeDriver: true }),
          Animated.timing(pulseAnim, { toValue: 1, duration: 500, useNativeDriver: true }),
        ])
      ).start();
    } else {
      pulseAnim.setValue(1);
    }
  }, [phase]);

  // Fetch location when countdown starts
  useEffect(() => {
    if (phase === 'countdown') {
      Location.getForegroundPermissionsAsync().then(({ status }) => {
        if (status === 'granted') {
          Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High })
            .then((loc) => setLocation(loc.coords))
            .catch(() => {});
        }
      });
    }
  }, [phase]);

  // Countdown timer
  useEffect(() => {
    if (phase === 'countdown') {
      timerRef.current = setInterval(() => {
        setSeconds((s) => {
          if (s <= 1) {
            clearInterval(timerRef.current);
            setPhase('sent');
            return 0;
          }
          return s - 1;
        });
      }, 1000);
    }
    return () => clearInterval(timerRef.current);
  }, [phase]);

  const handleCancel = () => {
    clearInterval(timerRef.current);
    navigation.goBack();
  };

  const handleConfirm = () => {
    setSeconds(COUNTDOWN);
    setPhase('countdown');
  };

  const handleDone = () => navigation.goBack();

  // ── CONFIRM PHASE ─────────────────────────────────────────────────────────
  if (phase === 'confirm') {
    return (
      <View style={styles.container}>
        <StatusBar barStyle="light-content" backgroundColor="#1A0000" />
        <View style={styles.center}>
          <Text style={styles.warningIcon}>⚠️</Text>
          <Text style={styles.title}>Send SOS Alert?</Text>
          <Text style={styles.desc}>
            This will notify your trusted emergency contacts with your name and location.
            {'\n\n'}
            Use only in a real emergency.
          </Text>
          <Text style={styles.userInfo}>👤 {user?.name || 'User'}</Text>

          <TouchableOpacity style={styles.confirmBtn} onPress={handleConfirm}>
            <Text style={styles.confirmBtnText}>🚨 Yes, Send SOS</Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.cancelBtn} onPress={handleCancel}>
            <Text style={styles.cancelBtnText}>✕ Cancel — I'm Safe</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  // ── COUNTDOWN PHASE ───────────────────────────────────────────────────────
  if (phase === 'countdown') {
    return (
      <View style={styles.container}>
        <StatusBar barStyle="light-content" backgroundColor="#1A0000" />
        <View style={styles.center}>
          <Text style={styles.countdownLabel}>Sending SOS in</Text>
          <Animated.View style={[styles.countdownCircle, { transform: [{ scale: pulseAnim }] }]}>
            <Text style={styles.countdownNum}>{seconds}</Text>
          </Animated.View>
          <Text style={styles.countdownSub}>Gathering your location…</Text>
          {location && (
            <Text style={styles.locText}>
              📍 {location.latitude.toFixed(5)}, {location.longitude.toFixed(5)}
            </Text>
          )}

          <TouchableOpacity style={styles.cancelBtn} onPress={handleCancel}>
            <Text style={styles.cancelBtnText}>✕ Cancel — I'm Safe</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  // ── SENT PHASE ────────────────────────────────────────────────────────────
  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#1A0000" />
      <View style={styles.center}>
        <Text style={styles.sentIcon}>✅</Text>
        <Text style={styles.sentTitle}>SOS Alert Prepared</Text>
        <Text style={styles.sentDesc}>
          In the full app, your emergency contacts would be notified now with your location.
          {'\n\n'}
          Emergency notifications module is coming in Day 7.
          {'\n\n'}
          Stay safe. If you are in immediate danger, call{'\n'}
          <Text style={styles.emergency}>Police: 100  |  Women Helpline: 1091</Text>
        </Text>

        <TouchableOpacity style={styles.doneBtn} onPress={handleDone}>
          <Text style={styles.doneBtnText}>← Back to Dashboard</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0D0000' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28 },
  warningIcon: { fontSize: 56, marginBottom: 16 },
  title: { fontSize: 24, fontWeight: 'bold', color: '#FFFFFF', textAlign: 'center', marginBottom: 14 },
  desc: { fontSize: 14, color: '#FFCDD2', textAlign: 'center', lineHeight: 22, marginBottom: 20 },
  userInfo: { fontSize: 14, color: '#EF9A9A', marginBottom: 28 },
  confirmBtn: { backgroundColor: '#E53935', borderRadius: 14, paddingVertical: 16, paddingHorizontal: 40, marginBottom: 14, width: '100%', alignItems: 'center' },
  confirmBtnText: { color: '#FFFFFF', fontSize: 18, fontWeight: 'bold' },
  cancelBtn: { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: '#888', borderRadius: 14, paddingVertical: 14, paddingHorizontal: 40, width: '100%', alignItems: 'center' },
  cancelBtnText: { color: '#AAAAAA', fontSize: 15, fontWeight: '600' },
  countdownLabel: { fontSize: 18, color: '#FFCDD2', marginBottom: 20 },
  countdownCircle: { width: 130, height: 130, borderRadius: 65, backgroundColor: '#E53935', alignItems: 'center', justifyContent: 'center', marginBottom: 20, elevation: 12, shadowColor: '#E53935', shadowOpacity: 0.7, shadowRadius: 20 },
  countdownNum: { fontSize: 60, fontWeight: 'bold', color: '#FFFFFF' },
  countdownSub: { fontSize: 14, color: '#EF9A9A', marginBottom: 8 },
  locText: { fontSize: 12, color: '#A5D6A7', marginBottom: 28 },
  sentIcon: { fontSize: 56, marginBottom: 16 },
  sentTitle: { fontSize: 22, fontWeight: 'bold', color: '#FFFFFF', marginBottom: 16 },
  sentDesc: { fontSize: 14, color: '#FFCDD2', textAlign: 'center', lineHeight: 22, marginBottom: 28 },
  emergency: { color: '#FF5252', fontWeight: 'bold' },
  doneBtn: { backgroundColor: '#1E2456', borderRadius: 12, paddingVertical: 14, paddingHorizontal: 32, width: '100%', alignItems: 'center' },
  doneBtnText: { color: '#00D4FF', fontSize: 15, fontWeight: '600' },
});
