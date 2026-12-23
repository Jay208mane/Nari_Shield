# NARI-SHIELD — Project Audit & Architecture Report

Date: 2026-10-02  
Audited By: Senior Full-Stack Engineer / Security Reviewer  
Repository Root: `C:\Users\ASUS\Desktop\NARI-SHIELD`

---

## 1. Executive Summary

NARI-SHIELD is a women's safety platform consisting of an **Expo / React Native mobile application** and an **Express / Node.js backend** backed by **MongoDB Atlas**. Development was initiated in Kiro and transitioned to Google Antigravity.

An inspection of the codebase, network layers, backend services, and external APIs was conducted. The core database and authentication logic are functional, but two primary defects were identified:
1. **Mobile Network Error in Expo Go**: Caused by hardcoded static IP configuration in `mobile/src/config/api.js`, lack of dynamic Metro packager host detection (`hostUri`), Android emulator loopback omissions, and Windows Firewall filtering on "Public" Wi-Fi network profiles.
2. **Police Assistance Failure**: Caused by the backend controller invoking the deprecated Google Places Legacy Nearby Search API which returns `REQUEST_DENIED` on modern Google Cloud projects, combined with the Places API (New) not being enabled on the associated Google Cloud project (`555078948045`). Furthermore, the app lacked an offline emergency directory fallback.

---

## 2. Confirmed Project Structure & Technology Stack

### 2.1 Workspace Structure
```
NARI-SHIELD/
├── README.md                          # High-level roadmap and stack overview
├── admin/                             # Empty stub (reserved for React.js admin dashboard)
├── ai-service/                        # Empty stub (reserved for FastAPI classification service)
├── backend/                           # Node.js + Express REST API
│   ├── .env                           # Environment configuration
│   ├── .env.example
│   ├── package.json
│   ├── server.js                      # Express entry point (port 5000)
│   ├── config/db.js                   # Mongoose connection to MongoDB Atlas
│   ├── controllers/
│   │   ├── authController.js          # Registration, login, session rehydration
│   │   ├── contactController.js       # User-scoped emergency contacts CRUD
│   │   ├── policeController.js        # Google Places proxy for police stations
│   │   └── sosController.js           # Emergency events, history, status updates
│   ├── middleware/
│   │   ├── authMiddleware.js          # JWT Bearer validation
│   │   └── adminMiddleware.js         # Admin role validation
│   ├── models/
│   │   ├── User.js                    # User credentials, bcrypt pre-save hook
│   │   ├── EmergencyContact.js        # Emergency contact documents
│   │   └── EmergencyEvent.js          # SOS incidents with GPS coordinates & notification logs
│   ├── routes/                        # Express routers (auth, contacts, police, sos)
│   ├── services/
│   │   └── notificationService.js     # Mock notification adapter
│   └── utils/generateToken.js         # JWT signing utility (7-day validity)
└── mobile/NariShield/                 # React Native / Expo application
    ├── app.json                       # Expo configuration (SDK 57)
    ├── package.json                   # Dependencies
    ├── App.js                         # Root navigation (AuthStack & AppStack)
    └── src/
        ├── config/api.js              # Axios instance & baseURL logic
        ├── context/AuthContext.js     # Global auth state & secure token storage
        ├── screens/
        │   ├── SplashScreen.js        # Initial loading screen
        │   ├── WelcomeScreen.js       # Onboarding screen
        │   ├── LoginScreen.js         # Authentication screen
        │   ├── RegisterScreen.js      # User registration screen
        │   ├── HomeScreen.js          # Safety dashboard & quick SOS trigger
        │   ├── SOSScreen.js           # 5-second countdown, GPS capture, alert trigger
        │   ├── SOSHistoryScreen.js    # Log of past incidents & resolution actions
        │   ├── LocationScreen.js      # Coordinates display & location sharing
        │   ├── ContactsScreen.js      # Emergency contacts management
        │   └── PoliceScreen.js        # Police search & emergency call buttons
        └── utils/storage.js           # expo-secure-store / localStorage wrapper
```

### 2.2 Technology Versions
- **Mobile Client**:
  - React Native `0.86.3`
  - React `19.2.3`
  - Expo SDK `~57.0.26`
  - React Navigation (Stack) `^7.5.0`
  - Axios `^1.20.0`
  - Expo SecureStore `^57.0.4`
  - Expo Location `~57.0.20`
- **Backend**:
  - Node.js runtime (v20+)
  - Express `^5.2.1`
  - Mongoose `^9.10.3` (MongoDB Atlas)
  - JWT `jsonwebtoken ^9.0.3`
  - Password hashing `bcryptjs ^3.0.3`

---

## 3. Current Request Flows

### 3.1 Authentication Flow (Login & Register)
1. User enters credentials in `LoginScreen` or `RegisterScreen`.
2. Form submits to `AuthContext.js` (`login` or `register`).
3. Axios dispatches `POST /api/auth/register` or `POST /api/auth/login` to `baseURL`.
4. Backend controller validates inputs, queries MongoDB, verifies/hashes passwords with bcrypt, and issues a signed JWT.
5. `AuthContext` writes `Authorization: Bearer <token>` to Axios common headers, persists the token in `expo-secure-store`, and updates state (`user`, `token`), causing `App.js` to mount `AppStack`.
6. On subsequent launches, `AuthContext` reads the stored token and calls `GET /api/auth/me` to restore the active session.

### 3.2 Police Assistance Flow
1. User opens `PoliceScreen`.
2. Screen requests location permission and fetches balanced GPS coordinates.
3. Axios dispatches `GET /api/police/nearby?lat=LAT&lng=LNG&radius=5000` with the JWT Bearer token.
4. Backend `policeController.js` constructs a URL to the legacy Google Places Nearby Search API:
   `https://maps.googleapis.com/maps/api/place/nearbysearch/json?...`
5. Google returns an error (`REQUEST_DENIED`), backend translates it into HTTP 503, and the mobile screen falls back to the manual Google Maps query state.

---

## 4. Root Cause Analysis of Known Issues

### Issue 1: Expo Go Displays Network Error on Login/Registration
- **Direct Cause**: `mobile/NariShield/src/config/api.js` hardcodes a static LAN IP (`10.13.70.46`). Whenever the developer's workstation IP changes, the mobile device cannot connect and times out after 10 seconds.
- **Firewall Filtering**: The active network connection profile on the host is categorized as `Public` (`NetworkCategory: Public`). Under Windows Firewall defaults for Public networks, unsolicited incoming TCP connections on port 5000 from mobile devices are blocked.
- **Emulator Incompatibility**: Android emulators route to host localhost via `10.0.2.2`, not the host's Wi-Fi LAN IP.
- **Missing Dynamic Host Resolution**: The app does not leverage `Constants.expoConfig?.hostUri` or `process.env.EXPO_PUBLIC_API_URL` to dynamically resolve the Metro packager host.

### Issue 2: Police Assistance Fails with Key / Generic Error
- **Direct Cause**: Google Cloud deprecated legacy Places API endpoints for newer projects. Calling `maps.googleapis.com/maps/api/place/nearbysearch/json` returns:
  `"status": "REQUEST_DENIED", "error_message": "You're calling a legacy API, which is not enabled for your project. To get newer features and more functionality, switch to the Places API (New)..."`
- **Cloud Project Configuration**: When tested with the Places API (New) endpoint (`places.googleapis.com/v1/places:searchNearby`), Google Cloud returned HTTP 403:
  `"Places API (New) has not been used in project 555078948045 before or it is disabled."`
- **Architectural Single Point of Failure**: The application lacked verified offline Indian emergency numbers, local emergency directories, or fallback service discovery, leaving users stranded when the external cloud API is unreachable.

---

## 5. Feature Status Matrix

| Feature Area | Current Status | Notes |
|---|---|---|
| MongoDB Connectivity | ✅ Functional | Atlas cluster connection verified |
| User Registration (Backend) | ✅ Functional | Verified with test payload |
| User Login (Backend) | ✅ Functional | JWT issuance and bcrypt verified |
| Emergency Contacts API | ✅ Functional | Scoped CRUD verified |
| SOS Event Dispatch (Backend) | ✅ Functional | Rate limiting (2 min cooldown) verified |
| SOS History API | ✅ Functional | User history & resolution verified |
| Mobile Auth Screens | ⚠️ Fragile | UI complete, blocked by mobile network routing |
| Mobile SOS Screen | ✅ Functional (Online) | 5s countdown, cancel, GPS capture verified |
| Mobile Location Sharing | ✅ Functional | Native share sheet & GPS coordinates verified |
| Police Assistance | ❌ Broken | Google API disabled / deprecated |
| Emergency Help Module | ❌ Missing | Needs unification of Police, Ambulance, Fire, Road, Contacts, Women's Safety |
| Offline Storage & Sync | ❌ Missing | No local queue or offline caching for SOS/Contacts |
| Admin Dashboard / AI Service | ⏳ Not Started | Reserved for later development phases |

---

## 6. Security & Privacy Review

- **Strengths**:
  - Passwords are encrypted with `bcrypt` (12 rounds) via Mongoose pre-save hook.
  - User ID is derived exclusively from verified JWTs (`req.user._id`), preventing IDOR vulnerabilities in Contacts and SOS endpoints.
  - Token storage on native platforms uses `expo-secure-store` (device keychain).
  - API keys are kept on the backend rather than bundled in the mobile binary.
- **Vulnerabilities & Areas for Hardening**:
  - Missing rate limiting on `/api/auth/login` and `/api/auth/register` (vulnerable to brute-force).
  - CORS currently allows all origins (`cors()`).
  - Mobile app lacks certificate pinning or HTTPS enforcement for production.
  - Offline incident records must be protected from tampering when offline queuing is added.

---

## 7. Recommended Implementation Plan

1. **Phase 3 (Foundation Fixes)**:
   - Modernize `mobile/src/config/api.js` with dynamic Metro host detection (`Constants.expoConfig?.hostUri`), Android emulator fallback (`10.0.2.2`), and environment variable support (`EXPO_PUBLIC_API_URL`).
   - Add structured Axios error interceptors with actionable network diagnostics.
   - Configure local firewall guidelines for port 5000.
2. **Phase 4 (Emergency Help Module)**:
   - Build a unified `EmergencyHelpScreen` replacing the standalone `PoliceScreen`.
   - Implement official Indian emergency services: National (112), Women Helpline (1091), Police (100/112), Ambulance (102/108), Fire (101), National Highway / Roadside (1033).
   - Integrate verified nearby service navigation and direct tap-to-call actions.
   - Update backend `policeController.js` to gracefully support Places API (New) with fallback.
3. **Phase 5 (Offline-First Architecture)**:
   - Implement persistent local incident storage (`AsyncStorage`) for offline SOS triggers.
   - Implement an offline queue manager that syncs incidents upon reconnection without duplicates.
   - Cache trusted contacts and emergency service directory for zero-connectivity access.
   - Clearly display sync state: `saved_locally`, `queued`, `sent`, `acknowledged`.
4. **Phase 6 & 7 (Testing, Security & Documentation)**:
   - Test offline/online transitions.
   - Create `SETUP.md` with complete environment setup guidelines.
