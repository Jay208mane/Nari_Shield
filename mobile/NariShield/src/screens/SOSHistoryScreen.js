import React, { useState, useEffect, useCallback } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, StatusBar,
  FlatList, ActivityIndicator, Alert,
} from 'react-native';
import api from '../config/api';

const C = {
  bg: '#0A0F2C', card: '#111633', border: '#1E2456',
  accent: '#00D4FF', text: '#FFFFFF', muted: '#8890C0',
  error: '#EF5350', sos: '#E53935', success: '#00C853',
};

const STATUS_COLORS = {
  active: '#E53935',
  resolved: '#00C853',
  false_alarm: '#FFB300',
  cancelled: '#8890C0',
};

const STATUS_LABELS = {
  active: '🔴 Active',
  resolved: '✅ Resolved',
  false_alarm: '⚠️ False Alarm',
  cancelled: '⊘ Cancelled',
};

export default function SOSHistoryScreen({ navigation }) {
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/api/sos/history');
      setEvents(res.data.events);
    } catch (e) {
      setError(e.response?.data?.message || 'Failed to load history.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, []);

  const handleResolve = (event) => {
    Alert.alert(
      'Update Status',
      'Mark this SOS event as:',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Resolved',
          onPress: async () => {
            try {
              await api.patch(`/api/sos/${event._id}/resolve`, { status: 'resolved' });
              load();
            } catch (e) {
              Alert.alert('Error', e.response?.data?.message || 'Failed to update.');
            }
          },
        },
        {
          text: 'False Alarm',
          onPress: async () => {
            try {
              await api.patch(`/api/sos/${event._id}/resolve`, { status: 'false_alarm' });
              load();
            } catch (e) {
              Alert.alert('Error', e.response?.data?.message || 'Failed to update.');
            }
          },
        },
      ]
    );
  };

  const renderEvent = ({ item }) => {
    const date = new Date(item.createdAt);
    const dateStr = date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    const timeStr = date.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });

    return (
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={[styles.statusBadge, { color: STATUS_COLORS[item.status] || C.muted }]}>
            {STATUS_LABELS[item.status] || item.status}
          </Text>
          <Text style={styles.dateText}>{dateStr} {timeStr}</Text>
        </View>

        <View style={styles.cardBody}>
          {item.location?.available ? (
            <Text style={styles.locText}>
              📍 {item.location.latitude?.toFixed(5)}, {item.location.longitude?.toFixed(5)}
              {item.location.accuracy ? ` (±${Math.round(item.location.accuracy)}m)` : ''}
            </Text>
          ) : (
            <Text style={styles.locText}>📵 Location not available</Text>
          )}

          {item.notificationAttempts?.length > 0 && (
            <Text style={styles.notifText}>
              🔔 {item.notificationAttempts.length} contact(s) notified
            </Text>
          )}
        </View>

        {item.status === 'active' && (
          <TouchableOpacity style={styles.resolveBtn} onPress={() => handleResolve(item)}>
            <Text style={styles.resolveBtnText}>Update Status</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={C.bg} />

      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Text style={styles.backText}>← Back</Text>
        </TouchableOpacity>
        <Text style={styles.title}>SOS History</Text>
        <TouchableOpacity onPress={load}>
          <Text style={styles.refreshText}>Refresh</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={C.sos} size="large" />
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity style={styles.retryBtn} onPress={load}>
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : events.length === 0 ? (
        <View style={styles.center}>
          <Text style={styles.emptyIcon}>📋</Text>
          <Text style={styles.emptyTitle}>No SOS Events</Text>
          <Text style={styles.emptyText}>Your emergency history will appear here.</Text>
        </View>
      ) : (
        <FlatList
          data={events}
          keyExtractor={(item) => item._id}
          renderItem={renderEvent}
          contentContainerStyle={styles.list}
          onRefresh={load}
          refreshing={loading}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  header: { backgroundColor: C.card, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 50, paddingBottom: 14, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: C.border },
  backText: { color: C.accent, fontSize: 14 },
  title: { fontSize: 16, fontWeight: 'bold', color: C.text },
  refreshText: { color: C.accent, fontSize: 14 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  errorText: { color: C.error, textAlign: 'center', marginBottom: 16 },
  retryBtn: { backgroundColor: C.border, borderRadius: 8, paddingVertical: 10, paddingHorizontal: 24 },
  retryText: { color: C.accent, fontWeight: '600' },
  emptyIcon: { fontSize: 48, marginBottom: 12 },
  emptyTitle: { fontSize: 18, fontWeight: 'bold', color: C.text, marginBottom: 8 },
  emptyText: { color: C.muted, textAlign: 'center' },
  list: { padding: 16 },
  card: { backgroundColor: C.card, borderRadius: 12, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: C.border },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  statusBadge: { fontSize: 13, fontWeight: '700' },
  dateText: { fontSize: 11, color: C.muted },
  cardBody: { gap: 4 },
  locText: { fontSize: 13, color: C.muted },
  notifText: { fontSize: 13, color: C.accent },
  resolveBtn: { marginTop: 12, borderWidth: 1, borderColor: C.border, borderRadius: 8, paddingVertical: 8, alignItems: 'center' },
  resolveBtnText: { color: C.accent, fontSize: 13, fontWeight: '600' },
});
