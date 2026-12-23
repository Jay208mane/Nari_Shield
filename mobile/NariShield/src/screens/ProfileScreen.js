import React from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Alert,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";

export default function ProfileScreen({ navigation }) {
  const user = {
    name: "Jay Mane",
    email: "jay@example.com",
    phone: "+91 9876543210",
  };

  const handleLogout = () => {
    Alert.alert(
      "Logout",
      "Are you sure you want to logout?",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Logout",
          style: "destructive",
          onPress: () => {
            // Clear authentication/token here
            navigation.replace("Login");
          },
        },
      ]
    );
  };

  return (
    <ScrollView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.headerTitle}>My Profile</Text>

        <TouchableOpacity
          onPress={() => navigation.navigate("Settings")}
        >
          <Ionicons name="settings-outline" size={26} color="#111827" />
        </TouchableOpacity>
      </View>

      {/* Profile Card */}
      <View style={styles.profileCard}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>
            {user.name.charAt(0).toUpperCase()}
          </Text>
        </View>

        <Text style={styles.name}>{user.name}</Text>
        <Text style={styles.email}>{user.email}</Text>
        <Text style={styles.phone}>{user.phone}</Text>

        <TouchableOpacity
          style={styles.editButton}
          onPress={() => navigation.navigate("EditProfile")}
        >
          <Ionicons name="create-outline" size={18} color="#fff" />
          <Text style={styles.editText}>Edit Profile</Text>
        </TouchableOpacity>
      </View>

      {/* Account */}
      <Text style={styles.sectionTitle}>Account</Text>

      <ProfileOption
        icon="person-outline"
        title="Personal Information"
        subtitle="Update your name, phone and email"
        onPress={() => navigation.navigate("EditProfile")}
      />

      <ProfileOption
        icon="lock-closed-outline"
        title="Change Password"
        subtitle="Update your account password"
        onPress={() => navigation.navigate("ChangePassword")}
      />

      <ProfileOption
        icon="people-outline"
        title="Emergency Contacts"
        subtitle="Manage people to contact during emergencies"
        onPress={() => navigation.navigate("EmergencyContacts")}
      />

      {/* Safety */}
      <Text style={styles.sectionTitle}>Safety</Text>

      <ProfileOption
        icon="shield-checkmark-outline"
        title="Safety Settings"
        subtitle="Manage your emergency preferences"
        onPress={() => navigation.navigate("Settings")}
      />

      <ProfileOption
        icon="location-outline"
        title="Location Settings"
        subtitle="Manage location access"
        onPress={() => navigation.navigate("Settings")}
      />

      {/* Logout */}
      <TouchableOpacity style={styles.logoutButton} onPress={handleLogout}>
        <Ionicons name="log-out-outline" size={21} color="#DC2626" />
        <Text style={styles.logoutText}>Logout</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

function ProfileOption({ icon, title, subtitle, onPress }) {
  return (
    <TouchableOpacity style={styles.option} onPress={onPress}>
      <View style={styles.iconBox}>
        <Ionicons name={icon} size={22} color="#2563EB" />
      </View>

      <View style={styles.optionContent}>
        <Text style={styles.optionTitle}>{title}</Text>
        <Text style={styles.optionSubtitle}>{subtitle}</Text>
      </View>

      <Ionicons
        name="chevron-forward"
        size={20}
        color="#9CA3AF"
      />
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
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingTop: 55,
    paddingBottom: 25,
  },

  headerTitle: {
    fontSize: 28,
    fontWeight: "700",
    color: "#111827",
  },

  profileCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    padding: 25,
    alignItems: "center",
    elevation: 3,
    shadowColor: "#000",
    shadowOpacity: 0.08,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },

  avatar: {
    width: 90,
    height: 90,
    borderRadius: 45,
    backgroundColor: "#2563EB",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 14,
  },

  avatarText: {
    fontSize: 38,
    fontWeight: "700",
    color: "#FFFFFF",
  },

  name: {
    fontSize: 23,
    fontWeight: "700",
    color: "#111827",
  },

  email: {
    fontSize: 14,
    color: "#64748B",
    marginTop: 5,
  },

  phone: {
    fontSize: 14,
    color: "#64748B",
    marginTop: 4,
  },

  editButton: {
    marginTop: 18,
    backgroundColor: "#2563EB",
    paddingHorizontal: 22,
    paddingVertical: 11,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },

  editText: {
    color: "#FFFFFF",
    fontWeight: "600",
  },

  sectionTitle: {
    fontSize: 17,
    fontWeight: "700",
    color: "#111827",
    marginTop: 28,
    marginBottom: 12,
  },

  option: {
    backgroundColor: "#FFFFFF",
    borderRadius: 15,
    padding: 15,
    marginBottom: 10,
    flexDirection: "row",
    alignItems: "center",
  },

  iconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: "#EFF6FF",
    justifyContent: "center",
    alignItems: "center",
  },

  optionContent: {
    flex: 1,
    marginLeft: 13,
  },

  optionTitle: {
    fontSize: 16,
    fontWeight: "600",
    color: "#111827",
  },

  optionSubtitle: {
    fontSize: 12,
    color: "#64748B",
    marginTop: 3,
  },

  logoutButton: {
    marginTop: 25,
    marginBottom: 40,
    backgroundColor: "#FEF2F2",
    padding: 16,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },

  logoutText: {
    color: "#DC2626",
    fontSize: 16,
    fontWeight: "700",
  },
});