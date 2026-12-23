import React, { createContext, useContext, useState, useEffect } from 'react';
import { storage } from '../utils/storage';
import api from '../config/api';

const AuthContext = createContext();
const TOKEN_KEY = 'nari_shield_token';
const USER_KEY = 'nari_shield_user';

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [loading, setLoading] = useState(true);

  // ── Restore session on app start ──────────────────────────────────────────
  useEffect(() => {
    const restoreSession = async () => {
      try {
        const savedToken = await storage.getItem(TOKEN_KEY);
        const savedUserStr = await storage.getItem(USER_KEY);
        let cachedUser = null;
        if (savedUserStr) {
          try {
            cachedUser = JSON.parse(savedUserStr);
          } catch (_) {}
        }

        if (savedToken) {
          api.defaults.headers.common['Authorization'] = `Bearer ${savedToken}`;
          setToken(savedToken);

          // Restore cached user immediately for seamless offline/fast boot
          if (cachedUser) {
            setUser(cachedUser);
          }

          // Validate or refresh session against backend when reachable
          try {
            const response = await api.get('/api/auth/me');
            if (response.data.success && response.data.user) {
              setUser(response.data.user);
              storage.setItem(USER_KEY, JSON.stringify(response.data.user)).catch(() => {});
            }
          } catch (netErr) {
            // Only clear the session if the backend explicitly rejected the token (401)
            if (netErr.response?.status === 401) {
              setToken(null);
              setUser(null);
              delete api.defaults.headers.common['Authorization'];
              try { await storage.deleteItem(TOKEN_KEY); } catch (_) {}
              try { await storage.deleteItem(USER_KEY); } catch (_) {}
            } else {
              // Network error or timeout: keep cached session alive for offline capability
              if (__DEV__) {
                console.log('[AuthContext] Preserving cached session (offline/unreachable backend)');
              }
            }
          }
        }
      } catch (error) {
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

    // Set state immediately so UI navigates to AppStack
    api.defaults.headers.common['Authorization'] = `Bearer ${newToken}`;
    setToken(newToken);
    setUser(newUser);

    // Save token and user in storage for persistent / offline session restoration
    storage.setItem(TOKEN_KEY, newToken).catch((e) =>
      console.warn('Token storage failed:', e)
    );
    storage.setItem(USER_KEY, JSON.stringify(newUser)).catch(() => {});

    return response.data;
  };

  // ── Login ─────────────────────────────────────────────────────────────────
  const login = async (email, password) => {
    const response = await api.post('/api/auth/login', { email, password });
    const { token: newToken, user: newUser } = response.data;

    // Set state immediately
    api.defaults.headers.common['Authorization'] = `Bearer ${newToken}`;
    setToken(newToken);
    setUser(newUser);

    // Persist session
    storage.setItem(TOKEN_KEY, newToken).catch((e) =>
      console.warn('Token storage failed:', e)
    );
    storage.setItem(USER_KEY, JSON.stringify(newUser)).catch(() => {});

    return response.data;
  };

  // ── Logout ────────────────────────────────────────────────────────────────
  const logout = async () => {
    setUser(null);
    setToken(null);
    delete api.defaults.headers.common['Authorization'];
    try { await storage.deleteItem(TOKEN_KEY); } catch (_) {}
    try { await storage.deleteItem(USER_KEY); } catch (_) {}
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
