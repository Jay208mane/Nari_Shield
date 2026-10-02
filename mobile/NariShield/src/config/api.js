import { Platform } from 'react-native';
import axios from 'axios';

/**
 * Base URL selection by runtime:
 *  - Web browser (expo start --web): backend is on the same machine → localhost
 *  - Android emulator:               host machine is reachable at 10.0.2.2
 *  - Physical phone (Expo Go):       use your PC's LAN IP (found via `ipconfig`)
 *
 * Change PHYSICAL_DEVICE_IP to your PC's IPv4 address when testing on a phone.
 */
const PHYSICAL_DEVICE_IP = '10.13.70.46'; // ← your PC's LAN IP

const getBaseURL = () => {
  if (Platform.OS === 'web') {
    return 'http://localhost:5000';
  }
  // For emulator use: return 'http://10.0.2.2:5000';
  return `http://${PHYSICAL_DEVICE_IP}:5000`;
};

const api = axios.create({
  baseURL: getBaseURL(),
  timeout: 10000,
  headers: {
    'Content-Type': 'application/json',
  },
});

export default api;
