import axios from 'axios';

// When testing on a physical phone via Expo Go, use your computer's local network IP
// (not localhost — your phone can't reach your PC's localhost).
// Example: http://192.168.1.5:5000
// When using an Android emulator, use: http://10.0.2.2:5000
//
// Replace the IP below with YOUR computer's local network IP.
// To find it on Windows: run `ipconfig` in terminal → look for IPv4 Address

const BASE_URL = 'http://192.168.1.100:5000'; // ← Replace with your PC's IP

const api = axios.create({
  baseURL: BASE_URL,
  timeout: 10000,
  headers: {
    'Content-Type': 'application/json',
  },
});

export default api;
