// Capacitor configuration for packaging the NariShield React/Vite PWA as a native Android APK.
// Shares the same backend APIs, Firebase auth (narishield-2e17c), and MongoDB persistence.
const config = {
  appId: 'com.narishield.app',
  appName: 'NariShield',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  plugins: {
    PushNotifications: {
      presentationOptions: ['badge', 'sound', 'alert'],
    },
  },
};

export default config;
