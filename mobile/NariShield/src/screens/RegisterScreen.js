import React, { useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet,
  ActivityIndicator, Alert, KeyboardAvoidingView, Platform,
  ScrollView, StatusBar,
} from 'react-native';
import { useAuth } from '../context/AuthContext';

export default function RegisterScreen({ navigation }) {
  const { register } = useAuth();
  const [form, setForm] = useState({ name: '', email: '', phone: '', password: '', confirm: '' });
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);

  const set = (field) => (value) => {
    setForm((f) => ({ ...f, [field]: value }));
    setErrors((e) => ({ ...e, [field]: null }));
  };

  const validate = () => {
    const e = {};
    if (!form.name.trim()) e.name = 'Full name is required';
    if (!form.email.trim()) e.email = 'Email is required';
    else if (!/^\S+@\S+\.\S+$/.test(form.email)) e.email = 'Enter a valid email';
    if (!form.phone.trim()) e.phone = 'Phone number is required';
    else if (!/^\+?[0-9]{10,15}$/.test(form.phone)) e.phone = 'Enter a valid phone number';
    if (!form.password) e.password = 'Password is required';
    else if (form.password.length < 6) e.password = 'Minimum 6 characters';
    if (!form.confirm) e.confirm = 'Please confirm your password';
    else if (form.confirm !== form.password) e.confirm = 'Passwords do not match';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const handleRegister = async () => {
    if (!validate()) return;
    setLoading(true);
    try {
      await register(form.name.trim(), form.email.trim().toLowerCase(), form.phone.trim(), form.password);
    } catch (error) {
      const message = error.response?.data?.message || 'Registration failed. Please try again.';
      Alert.alert('Registration Failed', message);
    } finally {
      setLoading(false);
    }
  };

  const Field = ({ label, field, placeholder, keyboard, secure, capitalize }) => (
    <>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        style={[styles.input, errors[field] && styles.inputError]}
        placeholder={placeholder}
        placeholderTextColor="#4A5080"
        value={form[field]}
        onChangeText={set(field)}
        keyboardType={keyboard || 'default'}
        secureTextEntry={!!secure}
        autoCapitalize={capitalize || 'none'}
        autoCorrect={false}
      />
      {errors[field] ? <Text style={styles.errorText}>{errors[field]}</Text> : null}
    </>
  );

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: '#0A0F2C' }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <StatusBar barStyle="light-content" backgroundColor="#0A0F2C" />

        <View style={styles.header}>
          <Text style={styles.shield}>🛡️</Text>
          <Text style={styles.appName}>NARI-SHIELD</Text>
          <Text style={styles.subtitle}>Create your safety account</Text>
        </View>

        <View style={styles.form}>
          <Field label="Full Name" field="name" placeholder="Enter your full name" capitalize="words" />
          <Field label="Email Address" field="email" placeholder="Enter your email" keyboard="email-address" />
          <Field label="Phone Number" field="phone" placeholder="e.g. 9876543210" keyboard="phone-pad" />
          <Field label="Password" field="password" placeholder="Minimum 6 characters" secure />
          <Field label="Confirm Password" field="confirm" placeholder="Re-enter your password" secure />

          <TouchableOpacity style={[styles.button, loading && styles.buttonDisabled]} onPress={handleRegister} disabled={loading}>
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
  input: { backgroundColor: '#111633', borderWidth: 1.5, borderColor: '#1E2456', borderRadius: 10, paddingHorizontal: 16, paddingVertical: 12, fontSize: 15, color: '#FFFFFF', marginBottom: 4 },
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
});
