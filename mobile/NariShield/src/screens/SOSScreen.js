import React, { useState, useEffect, useRef } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, StatusBar,
  Animated, ActivityIndicator,
} from 'react-native';
import * as Location from 'expo-location';
import { useAuth } from '../context/AuthContext';
import api from '../config/api';

const COUNTDOWN = 5;

export default function SOSScreen({ navigation }) {
  const { user } = useAuth();
  const [phase, setPhase] = useState('confirm');
  const [seconds, setSeconds] = useState(COUNTDOWN);
  const [locationDisplay, setLocationDisplay] = useState(null); // for UI only
  const [result, setResult] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const timerRef = useRef(null);

  // Use a ref to hold location coords — this is always current inside async callbacks
  // (React state updates are batched and may not be available inside timer closures)
  const locationRef = useRef(null);

  // Pulse animation during countdown
  useEffect(() => {
    if (phase === 'countdown') {
      Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, { toValue: 1.14, duration: 500, useNativeDriver: true }),
          Animated.timing(pulseAnim, { toValue: 1, duration: 500, useNativeDriver: true }),
        ])
      ).start();
    } else {
      pulseAnim.stopAnimation();
      pulseAnim.setValue(1);
    }
  }, [phase]);

  // Fetch location when countdown starts — store in both ref and state
  useEffect(() => {
    if (phase === 'countdown') {
      locationRef.current = null; // reset
      Location.getForegroundPermissionsAsync().then(({ status }) => {
        if (status === 'granted') {
          Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High })
            .then((loc) => {
              locationRef.current = loc.coords;     // ref update — always current
              setLocationDisplay(loc.coords);        // state update — for UI
            })
            .catch((err) => {
              console.log('[SOS] Location fetch failed:', err.message);
            });
        } else {
          console.log('[SOS] Location permission not granted');
        }
      });
    }
  }, [phase]);

  // Countdown timer — reads from ref, not state
  useEffect(() => {
    if (phase === 'countdown') {
      timerRef.current = setInterval(() => {
        setSeconds((s) => {
          if (s <= 1) {
            clearInterval(timerRef.current);
            // Read from ref here — guaranteed to have latest coords
            submitSOS(locationRef.current);
            return 0;
          }
          return s - 1;
        });
      }, 1000);
    }
    return () => clearInterval(timerRef.current);
  }, [phase]);

  const submitSOS = async (coords) => {
    setPhase('submitting');
    try {
      const body = {};
      if (coords) {
        body.latitude = coords.latitude;
        body.longitude = coords.longitude;
        if (coords.accuracy != null) body.accuracy = coords.accuracy;
      }
      console.log('[SOS] Submitting with coords:', coords ? `${coords.latitude}, ${coords.longitude}` : 'none');
      const res = await api.post('/api/sos', body);
      setResult(res.data);
      setPhase('success');
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to submit SOS. Check your connection.';
      setErrorMsg(msg);
      setPhase('error');
    }
  };

  const handleCancel = () => {
    clearInterval(timerRef.current);
    navigation.goBack();
  };

  const handleConfirm = () => {
    setSeconds(COUNTDOWN);
    locationRef.current = null;
    setLocationDisplay(null);
    setPhase('countdown');
  };

  // ── CONFIRM ───────────────────────────────────────────────────────────────
  if (phase === 'confirm') {
    return (
      <View style={s.container}>
        <StatusBar barStyle="light-content" backgroundColor="#0D0000" />
        <View style={s.center}>
          <Text style={s.warningIcon}>⚠️</Text>
          <Text style={s.title}>Send SOS Alert?</Text>
          <Text style={s.desc}>
            This will record an emergency event and notify your trusted contacts.{'\n\n'}
            Use only in a real emergency.
          </Text>
          <Text style={s.userInfo}>👤 {user?.name || 'User'}</Text>
          <TouchableOpacity style={s.confirmBtn} onPress={handleConfirm}>
            <Text style={s.confirmBtnText}>🚨  Yes, Send SOS</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.cancelBtn} onPress={handleCancel}>
            <Text style={s.cancelBtnText}>✕  Cancel — I'm Safe</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  // ── COUNTDOWN ─────────────────────────────────────────────────────────────
  if (phase === 'countdown') {
    return (
      <View style={s.container}>
        <StatusBar barStyle="light-content" backgroundColor="#0D0000" />
        <View style={s.center}>
          <Text style={s.countLabel}>Sending SOS in</Text>
          <Animated.View style={[s.countCircle, { transform: [{ scale: pulseAnim }] }]}>
            <Text style={s.countNum}>{seconds}</Text>
          </Animated.View>
          <Text style={s.countSub}>
            {locationDisplay
              ? `📍 ${locationDisplay.latitude.toFixed(5)}, ${locationDisplay.longitude.toFixed(5)}`
              : '📍 Acquiring GPS location…'}
          </Text>
          <TouchableOpacity style={s.cancelBtn} onPress={handleCancel}>
            <Text style={s.cancelBtnText}>✕  Cancel — I'm Safe</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  // ── SUBMITTING ────────────────────────────────────────────────────────────
  if (phase === 'submitting') {
    return (
      <View style={s.container}>
        <StatusBar barStyle="light-content" backgroundColor="#0D0000" />
        <View style={s.center}>
          <ActivityIndicator size="large" color="#E53935" />
          <Text style={s.submittingText}>Sending SOS…</Text>
        </View>
      </View>
    );
  }

  // ── SUCCESS ───────────────────────────────────────────────────────────────
  if (phase === 'success') {
    const notified = result?.event?.notificationStatus || [];
    const locAvail = result?.event?.locationAvailable;
    return (
      <View style={s.container}>
        <StatusBar barStyle="light-content" backgroundColor="#0D0000" />
        <View style={s.center}>
          <Text style={s.successIcon}>✅</Text>
          <Text style={s.successTitle}>SOS Sent</Text>
          <Text style={s.successSub}>
            Emergency event recorded.{'\n'}
            {locAvail ? '📍 Your GPS location was attached.' : '📵 Location was not available at time of SOS.'}
          </Text>

          {notified.length > 0 ? (
            <View style={s.notifBox}>
              <Text style={s.notifTitle}>Contacts notified ({notified.length})</Text>
              {notified.map((n, i) => (
                <Text key={i} style={s.notifRow}>
                  {n.status === 'sent' ? '✓' : '✗'}  {n.name} — {n.status}
                  {n.provider === 'mock' ? ' (dev mock)' : ''}
                </Text>
              ))}
            </View>
          ) : (
            <View style={s.notifBox}>
              <Text style={s.notifTitle}>No emergency contacts added yet</Text>
              <Text style={s.notifRow}>Add trusted contacts from the dashboard.</Text>
            </View>
          )}

          <View style={s.helpBox}>
            <Text style={s.helpText}>
              If in immediate danger, also call:{'\n'}
              <Text style={s.helpEmergency}>Emergency: 112  |  Women Helpline: 1091</Text>
            </Text>
          </View>

          <TouchableOpacity style={s.historyBtn} onPress={() => navigation.navigate('SOSHistory')}>
            <Text style={s.historyBtnText}>View SOS History</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.doneBtn} onPress={() => navigation.navigate('Home')}>
            <Text style={s.doneBtnText}>← Back to Dashboard</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  // ── ERROR ─────────────────────────────────────────────────────────────────
  return (
    <View style={s.container}>
      <StatusBar barStyle="light-content" backgroundColor="#0D0000" />
      <View style={s.center}>
        <Text style={s.errorIcon}>⚠️</Text>
        <Text style={s.errorTitle}>SOS Failed</Text>
        <Text style={s.errorMsg}>{errorMsg}</Text>
        <View style={s.helpBox}>
          <Text style={s.helpText}>
            Call emergency services directly:{'\n'}
            <Text style={s.helpEmergency}>Emergency: 112  |  Women Helpline: 1091</Text>
          </Text>
        </View>
        <TouchableOpacity style={s.confirmBtn} onPress={() => { setPhase('confirm'); setSeconds(COUNTDOWN); }}>
          <Text style={s.confirmBtnText}>Try Again</Text>
        </TouchableOpacity>
        <TouchableOpacity style={s.doneBtn} onPress={() => navigation.navigate('Home')}>
          <Text style={s.doneBtnText}>← Back to Dashboard</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0D0000' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28 },
  warningIcon: { fontSize: 56, marginBottom: 14 },
  title: { fontSize: 24, fontWeight: 'bold', color: '#FFF', textAlign: 'center', marginBottom: 12 },
  desc: { fontSize: 14, color: '#FFCDD2', textAlign: 'center', lineHeight: 22, marginBottom: 18 },
  userInfo: { fontSize: 13, color: '#EF9A9A', marginBottom: 28 },
  confirmBtn: { backgroundColor: '#E53935', borderRadius: 14, paddingVertical: 15, paddingHorizontal: 36, marginBottom: 12, width: '100%', alignItems: 'center' },
  confirmBtnText: { color: '#FFF', fontSize: 17, fontWeight: 'bold' },
  cancelBtn: { borderWidth: 1.5, borderColor: '#555', borderRadius: 14, paddingVertical: 13, paddingHorizontal: 36, width: '100%', alignItems: 'center' },
  cancelBtnText: { color: '#AAA', fontSize: 15, fontWeight: '600' },
  countLabel: { fontSize: 18, color: '#FFCDD2', marginBottom: 20 },
  countCircle: { width: 130, height: 130, borderRadius: 65, backgroundColor: '#E53935', alignItems: 'center', justifyContent: 'center', marginBottom: 20, elevation: 12, shadowColor: '#E53935', shadowOpacity: 0.7, shadowRadius: 20 },
  countNum: { fontSize: 60, fontWeight: 'bold', color: '#FFF' },
  countSub: { fontSize: 12, color: '#A5D6A7', marginBottom: 28 },
  submittingText: { color: '#FFCDD2', fontSize: 16, marginTop: 20 },
  successIcon: { fontSize: 56, marginBottom: 12 },
  successTitle: { fontSize: 24, fontWeight: 'bold', color: '#FFF', marginBottom: 8 },
  successSub: { fontSize: 14, color: '#FFCDD2', textAlign: 'center', lineHeight: 22, marginBottom: 16 },
  notifBox: { backgroundColor: '#1A0A0A', borderRadius: 10, padding: 14, width: '100%', marginBottom: 14, borderWidth: 1, borderColor: '#333' },
  notifTitle: { color: '#EF9A9A', fontWeight: '600', marginBottom: 6, fontSize: 13 },
  notifRow: { color: '#FFCDD2', fontSize: 13, marginBottom: 3 },
  helpBox: { backgroundColor: '#0A1A0A', borderRadius: 10, padding: 14, width: '100%', marginBottom: 16, borderWidth: 1, borderColor: '#2E7D32' },
  helpText: { color: '#A5D6A7', fontSize: 13, textAlign: 'center', lineHeight: 20 },
  helpEmergency: { color: '#FF5252', fontWeight: 'bold' },
  historyBtn: { backgroundColor: '#1E2456', borderRadius: 10, paddingVertical: 12, width: '100%', alignItems: 'center', marginBottom: 10 },
  historyBtnText: { color: '#00D4FF', fontWeight: '600' },
  doneBtn: { borderWidth: 1, borderColor: '#333', borderRadius: 10, paddingVertical: 12, width: '100%', alignItems: 'center' },
  doneBtnText: { color: '#888', fontSize: 14 },
  errorIcon: { fontSize: 52, marginBottom: 12 },
  errorTitle: { fontSize: 22, fontWeight: 'bold', color: '#EF5350', marginBottom: 10 },
  errorMsg: { color: '#FFCDD2', fontSize: 14, textAlign: 'center', lineHeight: 20, marginBottom: 20 },
});
