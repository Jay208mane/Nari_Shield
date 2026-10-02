import React, { createContext, useContext, useState, useEffect } from 'react';
import * as SecureStore from 'expo-secure-store';
import api from '../config/api';

const AuthContext = createContext();

const TOKEN_KEY = 'nari_shield_token';

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [loading, setLoading] = useState(true); // true while restoring session

  // ── Restore session on app start ──────────────────────────────────────────
  useEffect(() => {
    const restoreSession = async () => {
      try {
        const savedToken = await SecureStore.getItemAsync(TOKEN_KEY);
        if (savedToken) {
          // Attach token to all future requests
          api.defaults.headers.common['Authorization'] = `Bearer ${savedToken}`;
          const response = await api.get('/api/auth/me');
          if (response.data.success) {
            setToken(savedToken);
            setUser(response.data.user);
          }
        }
      } catch (error) {
        // Token invalid or expired — clear it
        await SecureStore.deleteItemAsync(TOKEN_KEY);
        delete api.defaults.headers.common['Authorization'];
      } finally {
        setLoading(false);
      }
    };
    restoreSession();
  }, []);

  // ── Register ──────────────────────────────────────────────────────────────
  const register = async (name, email, phone, password) => {
    const response = await api.post('/api/auth/register', {
      name,
      email,
      phone,
      password,
    });
    const { token: newToken, user: newUser } = response.data;
    await SecureStore.setItemAsync(TOKEN_KEY, newToken);
    api.defaults.headers.common['Authorization'] = `Bearer ${newToken}`;
    setToken(newToken);
    setUser(newUser);
    return response.data;
  };

  // ── Login ─────────────────────────────────────────────────────────────────
  const login = async (email, password) => {
    const response = await api.post('/api/auth/login', { email, password });
    const { token: newToken, user: newUser } = response.data;
    await SecureStore.setItemAsync(TOKEN_KEY, newToken);
    api.defaults.headers.common['Authorization'] = `Bearer ${newToken}`;
    setToken(newToken);
    setUser(newUser);
    return response.data;
  };

  // ── Logout ────────────────────────────────────────────────────────────────
  const logout = async () => {
    await SecureStore.deleteItemAsync(TOKEN_KEY);
    delete api.defaults.headers.common['Authorization'];
    setToken(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, token, loading, register, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

// Custom hook for easy access
export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
};
