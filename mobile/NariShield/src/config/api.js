import { Platform } from 'react-native';
import axios from 'axios';
import Constants from 'expo-constants';

const DEFAULT_DEV_PORT = '5000';
const DEFAULT_FALLBACK_IP = '10.13.70.46';

/**
 * Determine the base URL for API requests across environments:
 * 1. EXPO_PUBLIC_API_URL (explicit environment override - takes precedence)
 * 2. Web browser: 'http://localhost:5000' (or window.location.hostname for remote web preview)
 * 3. Android Emulator: 'http://10.0.2.2:5000' (when running on an emulator)
 * 4. Development bundle host from Metro (Constants.expoConfig?.hostUri)
 * 5. Fallback LAN IP
 */
export const getBaseURL = () => {
  // 1. Explicit env variable (highest priority)
  if (process.env.EXPO_PUBLIC_API_URL) {
    const envUrl = process.env.EXPO_PUBLIC_API_URL.trim();
    if (envUrl) {
      return envUrl.replace(/\/+$/, ''); // trim trailing slash
    }
  }

  // 2. Web platform
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.location?.hostname && window.location.hostname !== 'localhost') {
      return `http://${window.location.hostname}:${DEFAULT_DEV_PORT}`;
    }
    return `http://localhost:${DEFAULT_DEV_PORT}`;
  }

  // 3. Android emulator detection
  // On an Android emulator, 10.0.2.2 maps directly to the host machine's loopback
  const isDevice = Constants.isDevice ?? true;
  if (Platform.OS === 'android' && !isDevice) {
    return `http://10.0.2.2:${DEFAULT_DEV_PORT}`;
  }

  // 4. Metro host extraction (development fallback)
  // When running via Expo Go / dev client, hostUri is formatted like: "10.13.70.46:8081"
  const hostUri = Constants.expoConfig?.hostUri || Constants.manifest2?.extra?.expoGo?.debuggerHost || '';
  if (hostUri) {
    const host = hostUri.split(':')[0];
    if (host && host !== 'localhost' && host !== '127.0.0.1') {
      return `http://${host}:${DEFAULT_DEV_PORT}`;
    }
  }

  // 5. Fallback LAN IP
  return `http://${DEFAULT_FALLBACK_IP}:${DEFAULT_DEV_PORT}`;
};

const api = axios.create({
  baseURL: getBaseURL(),
  timeout: 10000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Ensure base URL reflects any runtime or env changes
api.interceptors.request.use(
  (config) => {
    if (!config.baseURL) {
      config.baseURL = getBaseURL();
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor for sanitized diagnostics
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const config = error.config || {};
    const method = (config.method || 'GET').toUpperCase();
    const url = config.url || '';
    const currentBase = config.baseURL || getBaseURL();

    if (!error.response) {
      const isTimeout = error.code === 'ECONNABORTED' || error.message?.includes('timeout');
      const diagnosticMsg = isTimeout
        ? `Connection timed out reaching ${currentBase}. Please ensure your phone and PC are on the same network.`
        : `Unable to connect to server at ${currentBase}. Please verify that the backend is running.`;

      if (__DEV__) {
        console.warn(`[API Network Error] ${method} ${url} -> ${error.message} (Target: ${currentBase})`);
      }

      error.userMessage = diagnosticMsg;
      error.isNetworkError = true;
      error.targetUrl = currentBase;
    } else {
      if (__DEV__) {
        console.log(`[API Response] ${method} ${url} -> ${error.response.status}`);
      }
      error.userMessage = error.response.data?.message || `Request failed with status ${error.response.status}`;
    }

    return Promise.reject(error);
  }
);

export default api;
