import React, { useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet,
  ActivityIndicator, Alert, KeyboardAvoidingView, Platform,
  ScrollView, StatusBar,
} from 'react-native';
import { useAuth } from '../context/AuthContext';

export default function RegisterScreen({ navigation }) {
  const { register } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const [apiError, setApiError] = useState('');

  const clearError = (field) => setErrors((e) => ({ ...e, [field]: null }));

  const validate = () => {
    const e = {};
    if (!name.trim()) e.name = 'Full name is required';
    if (!email.trim()) e.email = 'Email is required';
    else if (!/^\S+@\S+\.\S+$/.test(email)) e.email = 'Enter a valid email';
    if (!phone.trim()) e.phone = 'Phone number is required';
    else if (!/^\+?[0-9]{10,15}$/.test(phone.trim())) e.phone = 'Enter a valid phone number';
    if (!password) e.password = 'Password is required';
    else if (password.length < 6) e.password = 'Minimum 6 characters';
    if (!confirm) e.confirm = 'Please confirm your password';
    else if (confirm !== password) e.confirm = 'Passwords do not match';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const handleRegister = async () => {
    if (!validate()) return;
    setApiError('');
    setLoading(true);
    try {
      await register(name.trim(), email.trim().toLowerCase(), phone.trim(), password);
      // If register() resolves without throwing, AuthContext sets user → RootNavigator shows HomeScreen
    } catch (error) {
      console.log('Register error:', JSON.stringify(error?.response?.data || error?.message));
      const message = error.response?.data?.message
        || error.message
        || 'Registration failed. Make sure the backend is running.';
      setApiError(message);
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
          <Text style={styles.subtitle}>Create your safety account</Text>
        </View>

        <View style={styles.form}>

          <Text style={styles.label}>Full Name</Text>
          <TextInput
            style={[styles.input, errors.name && styles.inputError]}
            placeholder="Enter your full name"
            placeholderTextColor="#4A5080"
            value={name}
            onChangeText={(v) => { setName(v); clearError('name'); }}
            autoCapitalize="words"
            autoCorrect={false}
          />
          {errors.name ? <Text style={styles.errorText}>{errors.name}</Text> : null}

          <Text style={styles.label}>Email Address</Text>
          <TextInput
            style={[styles.input, errors.email && styles.inputError]}
            placeholder="Enter your email"
            placeholderTextColor="#4A5080"
            value={email}
            onChangeText={(v) => { setEmail(v); clearError('email'); }}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
          />
          {errors.email ? <Text style={styles.errorText}>{errors.email}</Text> : null}

          <Text style={styles.label}>Phone Number</Text>
          <TextInput
            style={[styles.input, errors.phone && styles.inputError]}
            placeholder="e.g. 9876543210"
            placeholderTextColor="#4A5080"
            value={phone}
            onChangeText={(v) => { setPhone(v); clearError('phone'); }}
            keyboardType="phone-pad"
          />
          {errors.phone ? <Text style={styles.errorText}>{errors.phone}</Text> : null}

          <Text style={styles.label}>Password</Text>
          <TextInput
            style={[styles.input, errors.password && styles.inputError]}
            placeholder="Minimum 6 characters"
            placeholderTextColor="#4A5080"
            value={password}
            onChangeText={(v) => { setPassword(v); clearError('password'); }}
            secureTextEntry
            autoCapitalize="none"
          />
          {errors.password ? <Text style={styles.errorText}>{errors.password}</Text> : null}

          <Text style={styles.label}>Confirm Password</Text>
          <TextInput
            style={[styles.input, errors.confirm && styles.inputError]}
            placeholder="Re-enter your password"
            placeholderTextColor="#4A5080"
            value={confirm}
            onChangeText={(v) => { setConfirm(v); clearError('confirm'); }}
            secureTextEntry
            autoCapitalize="none"
          />
          {errors.confirm ? <Text style={styles.errorText}>{errors.confirm}</Text> : null}

          {/* API / network error banner */}
          {apiError ? (
            <View style={styles.apiBanner}>
              <Text style={styles.apiBannerText}>⚠️ {apiError}</Text>
            </View>
          ) : null}

          <TouchableOpacity
            style={[styles.button, loading && styles.buttonDisabled]}
            onPress={handleRegister}
            disabled={loading}
          >
            {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Create Account</Text>}
          </TouchableOpacity>

          <View style={styles.linksRow}>
            <Text style={styles.linkMuted}>Already have an account? </Text>
            <TouchableOpacity onPress={() => navigation.navigate('Login')}>
              <Text style={styles.linkAccent}>Sign In</Text>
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
  header: { alignItems: 'center', paddingTop: 50, paddingBottom: 24, backgroundColor: '#111633' },
  shield: { fontSize: 40, marginBottom: 8 },
  appName: { fontSize: 20, fontWeight: 'bold', color: '#FFFFFF', letterSpacing: 3, marginBottom: 4 },
  subtitle: { fontSize: 13, color: '#8890C0' },
  form: { flex: 1, padding: 24, paddingTop: 24 },
  label: { fontSize: 12, fontWeight: '600', color: '#8890C0', marginBottom: 5, textTransform: 'uppercase', letterSpacing: 0.5 },
  input: { backgroundColor: '#111633', borderWidth: 1.5, borderColor: '#1E2456', borderRadius: 10, paddingHorizontal: 16, paddingVertical: 13, fontSize: 15, color: '#FFFFFF', marginBottom: 4 },
  inputError: { borderColor: '#E91E8C' },
  errorText: { fontSize: 12, color: '#E91E8C', marginBottom: 8 },
  button: { backgroundColor: '#E91E8C', borderRadius: 10, paddingVertical: 15, alignItems: 'center', marginTop: 12 },
  buttonDisabled: { opacity: 0.6 },
  buttonText: { color: '#FFFFFF', fontSize: 16, fontWeight: 'bold' },
  linksRow: { flexDirection: 'row', justifyContent: 'center', marginTop: 20 },
  linkMuted: { color: '#8890C0', fontSize: 14 },
  linkAccent: { color: '#E91E8C', fontSize: 14, fontWeight: 'bold' },
  backBtn: { alignItems: 'center', marginTop: 12 },
  backText: { color: '#4A5080', fontSize: 13 },
  apiBanner: { backgroundColor: '#2A0A1A', borderWidth: 1, borderColor: '#E91E8C', borderRadius: 8, padding: 12, marginBottom: 8 },
  apiBannerText: { color: '#E91E8C', fontSize: 13, textAlign: 'center' },
});
