import React, { useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Switch,
  Alert,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";

export default function SettingsScreen({ navigation }) {
  const [notifications, setNotifications] = useState(true);
  const [location, setLocation] = useState(true);
  const [emergencyAlerts, setEmergencyAlerts] = useState(true);
  const [darkMode, setDarkMode] = useState(false);

  const clearData = () => {
    Alert.alert(
      "Clear App Data",
      "Are you sure you want to clear your local app data?",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Clear",
          style: "destructive",
          onPress: () => {
            // Clear AsyncStorage/backend data here
            Alert.alert("Done", "Local app data cleared.");
          },
        },
      ]
    );
  };

  return (
    <ScrollView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={25} color="#111827" />
        </TouchableOpacity>

        <Text style={styles.title}>Settings</Text>

        <View style={{ width: 25 }} />
      </View>

      {/* Safety */}
      <Text style={styles.sectionTitle}>Safety & Emergency</Text>

      <SettingSwitch
        icon="notifications-outline"
        title="Notifications"
        subtitle="Receive safety notifications"
        value={notifications}
        onValueChange={setNotifications}
      />

      <SettingSwitch
        icon="location-outline"
        title="Location Access"
        subtitle="Allow location for emergency assistance"
        value={location}
        onValueChange={setLocation}
      />

      <SettingSwitch
        icon="warning-outline"
        title="Emergency Alerts"
        subtitle="Enable emergency contact alerts"
        value={emergencyAlerts}
        onValueChange={setEmergencyAlerts}
      />

      {/* App */}
      <Text style={styles.sectionTitle}>App Settings</Text>

      <SettingSwitch
        icon="moon-outline"
        title="Dark Mode"
        subtitle="Use dark appearance"
        value={darkMode}
        onValueChange={setDarkMode}
      />

      <SettingOption
        icon="language-outline"
        title="Language"
        value="English"
        onPress={() => Alert.alert("Language", "English is currently selected.")}
      />

      {/* Privacy */}
      <Text style={styles.sectionTitle}>Privacy & Security</Text>

      <SettingOption
        icon="shield-outline"
        title="Privacy Policy"
        onPress={() => navigation.navigate("PrivacyPolicy")}
      />

      <SettingOption
        icon="document-text-outline"
        title="Terms & Conditions"
        onPress={() => navigation.navigate("Terms")}
      />

      {/* Data */}
      <Text style={styles.sectionTitle}>Data</Text>

      <SettingOption
        icon="trash-outline"
        title="Clear App Data"
        danger
        onPress={clearData}
      />

      <View style={styles.versionContainer}>
        <Text style={styles.version}>Nari Shield</Text>
        <Text style={styles.versionNumber}>Version 1.0.0</Text>
      </View>
    </ScrollView>
  );
}

function SettingSwitch({
  icon,
  title,
  subtitle,
  value,
  onValueChange,
}) {
  return (
    <View style={styles.setting}>
      <View style={styles.iconBox}>
        <Ionicons name={icon} size={21} color="#2563EB" />
      </View>

      <View style={styles.content}>
        <Text style={styles.settingTitle}>{title}</Text>
        <Text style={styles.subtitle}>{subtitle}</Text>
      </View>

      <Switch
        value={value}
        onValueChange={onValueChange}
        trackColor={{
          false: "#CBD5E1",
          true: "#93C5FD",
        }}
        thumbColor={value ? "#2563EB" : "#F8FAFC"}
      />
    </View>
  );
}

function SettingOption({
  icon,
  title,
  subtitle,
  value,
  danger,
  onPress,
}) {
  return (
    <TouchableOpacity style={styles.setting} onPress={onPress}>
      <View style={styles.iconBox}>
        <Ionicons
          name={icon}
          size={21}
          color={danger ? "#DC2626" : "#2563EB"}
        />
      </View>

      <View style={styles.content}>
        <Text
          style={[
            styles.settingTitle,
            danger && { color: "#DC2626" },
          ]}
        >
          {title}
        </Text>

        {subtitle && (
          <Text style={styles.subtitle}>{subtitle}</Text>
        )}
      </View>

      {value ? (
        <Text style={styles.value}>{value}</Text>
      ) : (
        <Ionicons
          name="chevron-forward"
          size={20}
          color="#9CA3AF"
        />
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#F8FAFC",
    paddingHorizontal: 20,
  },

  header: {
    paddingTop: 55,
    paddingBottom: 25,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },

  title: {
    fontSize: 23,
    fontWeight: "700",
    color: "#111827",
  },

  sectionTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: "#475569",
    marginTop: 20,
    marginBottom: 10,
  },

  setting: {
    backgroundColor: "#FFFFFF",
    borderRadius: 15,
    padding: 15,
    marginBottom: 10,
    flexDirection: "row",
    alignItems: "center",
  },

  iconBox: {
    width: 43,
    height: 43,
    borderRadius: 12,
    backgroundColor: "#EFF6FF",
    justifyContent: "center",
    alignItems: "center",
  },

  content: {
    flex: 1,
    marginLeft: 13,
  },

  settingTitle: {
    fontSize: 15,
    fontWeight: "600",
    color: "#111827",
  },

  subtitle: {
    fontSize: 12,
    color: "#64748B",
    marginTop: 3,
  },

  value: {
    fontSize: 13,
    color: "#64748B",
  },

  versionContainer: {
    alignItems: "center",
    marginTop: 30,
    marginBottom: 50,
  },

  version: {
    fontSize: 14,
    fontWeight: "600",
    color: "#64748B",
  },

  versionNumber: {
    fontSize: 12,
    color: "#94A3B8",
    marginTop: 4,
  },
});