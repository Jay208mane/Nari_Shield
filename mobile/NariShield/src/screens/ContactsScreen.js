import React, { useState, useEffect, useCallback } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, StatusBar,
  FlatList, ActivityIndicator, Alert, Modal, KeyboardAvoidingView,
  Platform, ScrollView,
} from 'react-native';
import api from '../config/api';

const C = {
  bg: '#0A0F2C', card: '#111633', border: '#1E2456',
  accent: '#00D4FF', text: '#FFFFFF', muted: '#8890C0',
  success: '#00C853', error: '#EF5350', sos: '#E53935',
};

const RELATIONSHIPS = ['Mother', 'Father', 'Sister', 'Brother', 'Friend', 'Husband', 'Partner', 'Other'];

// ── Contact Form Modal ────────────────────────────────────────────────────────
function ContactModal({ visible, contact, onClose, onSaved }) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [relationship, setRelationship] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (contact) {
      setName(contact.name);
      setPhone(contact.phone);
      setRelationship(contact.relationship);
    } else {
      setName(''); setPhone(''); setRelationship('');
    }
    setError('');
  }, [contact, visible]);

  const validate = () => {
    if (!name.trim()) { setError('Name is required.'); return false; }
    if (!phone.trim()) { setError('Phone number is required.'); return false; }
    if (!/^\+?[0-9]{7,15}$/.test(phone.trim())) { setError('Enter a valid phone number (7–15 digits).'); return false; }
    if (!relationship.trim()) { setError('Relationship is required.'); return false; }
    return true;
  };

  const handleSave = async () => {
    if (!validate()) return;
    setLoading(true);
    setError('');
    try {
      if (contact) {
        await api.put(`/api/contacts/${contact._id}`, { name: name.trim(), phone: phone.trim(), relationship: relationship.trim() });
      } else {
        await api.post('/api/contacts', { name: name.trim(), phone: phone.trim(), relationship: relationship.trim() });
      }
      onSaved();
    } catch (e) {
      setError(e.response?.data?.message || 'Failed to save contact.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <KeyboardAvoidingView style={styles.modalOverlay} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={styles.modalBox}>
          <Text style={styles.modalTitle}>{contact ? 'Edit Contact' : 'Add Emergency Contact'}</Text>

          <Text style={styles.label}>Full Name</Text>
          <TextInput
            style={styles.input}
            placeholder="e.g. Priya Sharma"
            placeholderTextColor="#4A5080"
            value={name}
            onChangeText={(v) => { setName(v); setError(''); }}
            autoCapitalize="words"
          />

          <Text style={styles.label}>Phone Number</Text>
          <TextInput
            style={styles.input}
            placeholder="e.g. 9876543210"
            placeholderTextColor="#4A5080"
            value={phone}
            onChangeText={(v) => { setPhone(v); setError(''); }}
            keyboardType="phone-pad"
          />

          <Text style={styles.label}>Relationship</Text>
          <View style={styles.chipRow}>
            {RELATIONSHIPS.map((r) => (
              <TouchableOpacity
                key={r}
                style={[styles.chip, relationship === r && styles.chipSelected]}
                onPress={() => { setRelationship(r); setError(''); }}
              >
                <Text style={[styles.chipText, relationship === r && styles.chipTextSelected]}>{r}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {error ? <Text style={styles.errorText}>{error}</Text> : null}

          <View style={styles.modalBtns}>
            <TouchableOpacity style={styles.cancelModalBtn} onPress={onClose} disabled={loading}>
              <Text style={styles.cancelModalText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.saveBtn, loading && { opacity: 0.6 }]} onPress={handleSave} disabled={loading}>
              {loading ? <ActivityIndicator color="#000" size="small" /> : <Text style={styles.saveBtnText}>Save</Text>}
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// ── Main ContactsScreen ───────────────────────────────────────────────────────
export default function ContactsScreen({ navigation }) {
  const [contacts, setContacts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [modalVisible, setModalVisible] = useState(false);
  const [editContact, setEditContact] = useState(null);
  const [fetchError, setFetchError] = useState('');

  const loadContacts = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true); else setLoading(true);
    setFetchError('');
    try {
      const res = await api.get('/api/contacts');
      setContacts(res.data.contacts);
    } catch (e) {
      setFetchError(e.response?.data?.message || 'Failed to load contacts.');
    } finally {
      setLoading(false); setRefreshing(false);
    }
  }, []);

  useEffect(() => { loadContacts(); }, []);

  const handleDelete = (contact) => {
    Alert.alert(
      'Delete Contact',
      `Remove ${contact.name} from your emergency contacts?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete', style: 'destructive',
          onPress: async () => {
            try {
              await api.delete(`/api/contacts/${contact._id}`);
              setContacts((prev) => prev.filter((c) => c._id !== contact._id));
            } catch (e) {
              Alert.alert('Error', e.response?.data?.message || 'Failed to delete contact.');
            }
          },
        },
      ]
    );
  };

  const handleEdit = (contact) => { setEditContact(contact); setModalVisible(true); };
  const handleAdd = () => { setEditContact(null); setModalVisible(true); };
  const handleModalClose = () => { setModalVisible(false); setEditContact(null); };
  const handleSaved = () => { setModalVisible(false); setEditContact(null); loadContacts(); };

  const renderContact = ({ item }) => (
    <View style={styles.contactCard}>
      <View style={styles.avatarBox}>
        <Text style={styles.avatarText}>{item.name[0].toUpperCase()}</Text>
      </View>
      <View style={styles.contactInfo}>
        <Text style={styles.contactName}>{item.name}</Text>
        <Text style={styles.contactPhone}>{item.phone}</Text>
        <Text style={styles.contactRel}>{item.relationship}</Text>
      </View>
      <View style={styles.contactActions}>
        <TouchableOpacity style={styles.editBtn} onPress={() => handleEdit(item)}>
          <Text style={styles.editBtnText}>Edit</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.deleteBtn} onPress={() => handleDelete(item)}>
          <Text style={styles.deleteBtnText}>✕</Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={C.bg} />

      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Text style={styles.backText}>← Back</Text>
        </TouchableOpacity>
        <Text style={styles.title}>Emergency Contacts</Text>
        <TouchableOpacity style={styles.addBtn} onPress={handleAdd}>
          <Text style={styles.addBtnText}>+ Add</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator color={C.accent} size="large" />
        </View>
      ) : fetchError ? (
        <View style={styles.centerBox}>
          <Text style={styles.errorIcon}>⚠️</Text>
          <Text style={styles.fetchError}>{fetchError}</Text>
          <TouchableOpacity style={styles.retryBtn} onPress={() => loadContacts()}>
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : contacts.length === 0 ? (
        <View style={styles.centerBox}>
          <Text style={styles.emptyIcon}>👥</Text>
          <Text style={styles.emptyTitle}>No Contacts Yet</Text>
          <Text style={styles.emptyText}>Add trusted people who will be notified during an SOS.</Text>
          <TouchableOpacity style={styles.addFirstBtn} onPress={handleAdd}>
            <Text style={styles.addFirstText}>+ Add First Contact</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={contacts}
          keyExtractor={(item) => item._id}
          renderItem={renderContact}
          contentContainerStyle={styles.list}
          onRefresh={() => loadContacts(true)}
          refreshing={refreshing}
        />
      )}

      <ContactModal
        visible={modalVisible}
        contact={editContact}
        onClose={handleModalClose}
        onSaved={handleSaved}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  header: { backgroundColor: C.card, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 50, paddingBottom: 14, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: C.border },
  backBtn: { padding: 4 },
  backText: { color: C.accent, fontSize: 14 },
  title: { fontSize: 16, fontWeight: 'bold', color: C.text },
  addBtn: { backgroundColor: C.accent, paddingHorizontal: 12, paddingVertical: 5, borderRadius: 16 },
  addBtnText: { color: '#000', fontWeight: 'bold', fontSize: 13 },
  centerBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  errorIcon: { fontSize: 36, marginBottom: 8 },
  fetchError: { color: C.error, textAlign: 'center', marginBottom: 16 },
  retryBtn: { backgroundColor: C.border, borderRadius: 8, paddingVertical: 10, paddingHorizontal: 24 },
  retryText: { color: C.accent, fontWeight: '600' },
  emptyIcon: { fontSize: 52, marginBottom: 12 },
  emptyTitle: { fontSize: 18, fontWeight: 'bold', color: C.text, marginBottom: 8 },
  emptyText: { color: C.muted, textAlign: 'center', lineHeight: 20, marginBottom: 24 },
  addFirstBtn: { backgroundColor: C.accent, borderRadius: 10, paddingVertical: 12, paddingHorizontal: 28 },
  addFirstText: { color: '#000', fontWeight: 'bold' },
  list: { padding: 16 },
  contactCard: { backgroundColor: C.card, borderRadius: 12, padding: 14, flexDirection: 'row', alignItems: 'center', marginBottom: 10, borderWidth: 1, borderColor: C.border },
  avatarBox: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#1A237E', alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  avatarText: { color: C.accent, fontSize: 18, fontWeight: 'bold' },
  contactInfo: { flex: 1 },
  contactName: { color: C.text, fontWeight: '600', fontSize: 15 },
  contactPhone: { color: C.muted, fontSize: 13, marginTop: 2 },
  contactRel: { color: C.accent, fontSize: 11, marginTop: 2, textTransform: 'uppercase', letterSpacing: 0.5 },
  contactActions: { flexDirection: 'row', gap: 8 },
  editBtn: { backgroundColor: C.border, borderRadius: 6, paddingHorizontal: 10, paddingVertical: 5 },
  editBtnText: { color: C.accent, fontSize: 12 },
  deleteBtn: { backgroundColor: '#2D0A0A', borderRadius: 6, paddingHorizontal: 10, paddingVertical: 5 },
  deleteBtnText: { color: C.error, fontSize: 13, fontWeight: 'bold' },
  // Modal
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'flex-end' },
  modalBox: { backgroundColor: '#111633', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 24, paddingBottom: 36 },
  modalTitle: { fontSize: 18, fontWeight: 'bold', color: C.text, marginBottom: 20, textAlign: 'center' },
  label: { fontSize: 11, fontWeight: '600', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 5 },
  input: { backgroundColor: '#0A0F2C', borderWidth: 1.5, borderColor: C.border, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, color: C.text, marginBottom: 14 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
  chip: { borderWidth: 1, borderColor: C.border, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 6 },
  chipSelected: { backgroundColor: C.accent, borderColor: C.accent },
  chipText: { color: C.muted, fontSize: 13 },
  chipTextSelected: { color: '#000', fontWeight: '600' },
  errorText: { color: C.error, fontSize: 12, marginBottom: 10, textAlign: 'center' },
  modalBtns: { flexDirection: 'row', gap: 12, marginTop: 4 },
  cancelModalBtn: { flex: 1, borderWidth: 1, borderColor: C.border, borderRadius: 10, paddingVertical: 13, alignItems: 'center' },
  cancelModalText: { color: C.muted, fontSize: 15 },
  saveBtn: { flex: 1, backgroundColor: C.accent, borderRadius: 10, paddingVertical: 13, alignItems: 'center' },
  saveBtnText: { color: '#000', fontWeight: 'bold', fontSize: 15 },
});
