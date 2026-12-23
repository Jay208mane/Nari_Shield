import React, { useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet,
  ActivityIndicator, Alert, KeyboardAvoidingView, Platform,
  ScrollView, StatusBar,
} from 'react-native';
import { useAuth } from '../context/AuthContext';

export default function LoginScreen({ navigation }) {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [loading, setLoading] = useState(false);

  const validate = () => {
    let valid = true;
    if (!email.trim()) { setEmailError('Email is required'); valid = false; }
    else if (!/^\S+@\S+\.\S+$/.test(email)) { setEmailError('Enter a valid email'); valid = false; }
    else setEmailError('');
    if (!password) { setPasswordError('Password is required'); valid = false; }
    else setPasswordError('');
    return valid;
  };

  const handleLogin = async () => {
    if (!validate()) return;
    setLoading(true);
    try {
      await login(email.trim().toLowerCase(), password);
    } catch (error) {
      const message = error.userMessage || error.response?.data?.message || 'Login failed. Check your connection and try again.';
      Alert.alert('Login Failed', message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: '#0A0F2C' }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <StatusBar barStyle="light-content" backgroundColor="#0A0F2C" />

        <View style={styles.header}>
          <Text style={styles.shield}>🛡️</Text>
          <Text style={styles.appName}>NARI-SHIELD</Text>
          <Text style={styles.subtitle}>Sign in to your account</Text>
        </View>

        <View style={styles.form}>

          <Text style={styles.label}>Email Address</Text>
          <TextInput
            style={[styles.input, emailError ? styles.inputError : null]}
            placeholder="Enter your email"
            placeholderTextColor="#4A5080"
            value={email}
            onChangeText={(v) => { setEmail(v); setEmailError(''); }}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
          />
          {emailError ? <Text style={styles.errorText}>{emailError}</Text> : null}

          <Text style={styles.label}>Password</Text>
          <TextInput
            style={[styles.input, passwordError ? styles.inputError : null]}
            placeholder="Enter your password"
            placeholderTextColor="#4A5080"
            value={password}
            onChangeText={(v) => { setPassword(v); setPasswordError(''); }}
            secureTextEntry
            autoCapitalize="none"
          />
          {passwordError ? <Text style={styles.errorText}>{passwordError}</Text> : null}

          <TouchableOpacity
            style={[styles.button, loading && styles.buttonDisabled]}
            onPress={handleLogin}
            disabled={loading}
          >
            {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Sign In</Text>}
          </TouchableOpacity>

          <View style={styles.linksRow}>
            <Text style={styles.linkMuted}>Don't have an account? </Text>
            <TouchableOpacity onPress={() => navigation.navigate('Register')}>
              <Text style={styles.linkAccent}>Register</Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity style={styles.backBtn} onPress={() => navigation.navigate('Welcome')}>
            <Text style={styles.backText}>← Back to Welcome</Text>
          </TouchableOpacity>

        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, backgroundColor: '#0A0F2C' },
  header: { alignItems: 'center', paddingTop: 60, paddingBottom: 32, backgroundColor: '#111633' },
  shield: { fontSize: 44, marginBottom: 10 },
  appName: { fontSize: 22, fontWeight: 'bold', color: '#FFFFFF', letterSpacing: 3, marginBottom: 6 },
  subtitle: { fontSize: 14, color: '#8890C0' },
  form: { flex: 1, padding: 24, paddingTop: 32 },
  label: { fontSize: 13, fontWeight: '600', color: '#8890C0', marginBottom: 6, textTransform: 'uppercase', letterSpacing: 0.5 },
  input: { backgroundColor: '#111633', borderWidth: 1.5, borderColor: '#1E2456', borderRadius: 10, paddingHorizontal: 16, paddingVertical: 13, fontSize: 15, color: '#FFFFFF', marginBottom: 4 },
  inputError: { borderColor: '#E91E8C' },
  errorText: { fontSize: 12, color: '#E91E8C', marginBottom: 10 },
  button: { backgroundColor: '#E91E8C', borderRadius: 10, paddingVertical: 15, alignItems: 'center', marginTop: 16 },
  buttonDisabled: { opacity: 0.6 },
  buttonText: { color: '#FFFFFF', fontSize: 16, fontWeight: 'bold' },
  linksRow: { flexDirection: 'row', justifyContent: 'center', marginTop: 24 },
  linkMuted: { color: '#8890C0', fontSize: 14 },
  linkAccent: { color: '#E91E8C', fontSize: 14, fontWeight: 'bold' },
  backBtn: { alignItems: 'center', marginTop: 16 },
  backText: { color: '#4A5080', fontSize: 13 },
});
