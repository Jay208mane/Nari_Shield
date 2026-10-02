import React, { createContext, useContext, useState, useEffect } from 'react';
import { storage } from '../utils/storage';
import api from '../config/api';

const AuthContext = createContext();
const TOKEN_KEY = 'nari_shield_token';

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [loading, setLoading] = useState(true);

  // ── Restore session on app start ──────────────────────────────────────────
  useEffect(() => {
    const restoreSession = async () => {
      try {
        const savedToken = await storage.getItem(TOKEN_KEY);
        if (savedToken) {
          api.defaults.headers.common['Authorization'] = `Bearer ${savedToken}`;
          const response = await api.get('/api/auth/me');
          if (response.data.success) {
            setToken(savedToken);
            setUser(response.data.user);
          }
        }
      } catch (error) {
        // Token expired or backend unreachable — clear and show login
        try { await storage.deleteItem(TOKEN_KEY); } catch (_) {}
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
      name, email, phone, password,
    });
    const { token: newToken, user: newUser } = response.data;

    // Set state FIRST so navigation triggers immediately
    api.defaults.headers.common['Authorization'] = `Bearer ${newToken}`;
    setToken(newToken);
    setUser(newUser); // ← this triggers RootNavigator to show HomeScreen

    // Save token in background — don't block navigation on this
    storage.setItem(TOKEN_KEY, newToken).catch((e) =>
      console.warn('Token storage failed:', e)
    );

    return response.data;
  };

  // ── Login ─────────────────────────────────────────────────────────────────
  const login = async (email, password) => {
    const response = await api.post('/api/auth/login', { email, password });
    const { token: newToken, user: newUser } = response.data;

    // Set state FIRST so navigation triggers immediately
    api.defaults.headers.common['Authorization'] = `Bearer ${newToken}`;
    setToken(newToken);
    setUser(newUser); // ← this triggers RootNavigator to show HomeScreen

    // Save token in background
    storage.setItem(TOKEN_KEY, newToken).catch((e) =>
      console.warn('Token storage failed:', e)
    );

    return response.data;
  };

  // ── Logout ────────────────────────────────────────────────────────────────
  const logout = async () => {
    setUser(null);
    setToken(null);
    delete api.defaults.headers.common['Authorization'];
    try { await storage.deleteItem(TOKEN_KEY); } catch (_) {}
  };

  return (
    <AuthContext.Provider value={{ user, token, loading, register, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
};
