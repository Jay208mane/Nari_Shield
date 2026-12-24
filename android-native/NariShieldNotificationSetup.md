# NariShield Native Android & OEM Background Delivery Guide

## 1. Capacitor Packaging Evaluation
- `/mobile/NariShield` in this repository is a legacy standalone Expo prototype not wired to the active Express + MongoDB + Firebase backend.
- The production app is the Vite + React PWA (`src/`), which is configured via `capacitor.config.ts` (`webDir: "dist"`) so you can package it cleanly with Capacitor Android while sharing 100% of your auth, MongoDB SOS records, trusted contacts, and FCM endpoints.

### Build Steps (on a local workstation with Android Studio SDK)
```bash
npm run build
npm install @capacitor/core @capacitor/cli @capacitor/android @capacitor/push-notifications
npx cap add android
# Copy google-services.json (from Firebase Console -> narishield-2e17c -> Android app com.narishield.app)
# into android/app/google-services.json
# Place custom alert audio at android/app/src/main/res/raw/narishield_sos.wav (or .mp3)
# Merge permissions from android-native/AndroidManifest.permissions.xml into android/app/src/main/AndroidManifest.xml
npx cap sync android
npx cap open android
```

## 2. High-Priority Channels, Full-Screen Intent & DND Compliance
- `src/lib/nativePush.ts` creates two channels on Android O+ (API 26+):
  - `narishield_sos_urgent`: `importance: 5` (IMPORTANCE_HIGH), heads-up banner, custom `narishield_sos` sound, lock-screen `visibility: 1` (respects receiver's lock-screen privacy toggle), strong vibration.
  - `narishield_updates`: `importance: 3` (IMPORTANCE_DEFAULT) for non-urgent live location updates.
- **Full-Screen Intent (`USE_FULL_SCREEN_INTENT`)**:
  - Since Android 14 (API 34), Google Play restricts `USE_FULL_SCREEN_INTENT` auto-grant to calling and alarm apps. Any non-exempt app must request Play Console declaration approval, or prompt the user to enable *"Allow full-screen notifications"* in Android Settings. High-importance heads-up notifications + lock-screen display remain available without restricted approval.
- **Silent Mode & Do Not Disturb (DND)**:
  - NariShield **never** bypasses OS Silent Mode or DND without user authorization (`ACCESS_NOTIFICATION_POLICY` is not forced). Receivers can manually whitelist NariShield in Android Settings -> Notifications -> DND Exceptions if they want alerts to ring through DND.

## 3. Android Manufacturer (OEM) Doze & Background Restrictions
High-priority FCM messages (`android.priority = "high"`) wake standard Android Doze mode for delivery, but several OEM skins apply aggressive proprietary task killers:
- **Xiaomi / MIUI / HyperOS**: Enable *Autostart* for NariShield and set Battery Saver to *No restrictions*.
- **Samsung OneUI**: Remove NariShield from *Sleeping apps* / *Deep sleeping apps* under Device Care -> Battery.
- **Oppo / ColorOS / Realme**: Enable *Allow background activity* and *Auto-launch* in App Management.
- **Vivo / FuntouchOS**: Enable *High background power consumption* in Battery settings.
- **OnePlus / OxygenOS**: Disable *Optimize battery use* for NariShield.
- **Force-Stopped App State**: On all Android versions, if the user explicitly *Force Stops* an app in System Settings, Android blocks broadcast receivers and background wake until the user opens the app again.
