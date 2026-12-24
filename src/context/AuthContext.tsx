import { createContext, useContext, useState, useCallback, useEffect, type ReactNode } from 'react';
import { ApiError, apiRequest, getAuthToken, getCachedUser, setAuthToken, setCachedUser } from '../lib/api';
import {
  signInWithGoogleForIdToken,
  getActiveFirebaseGoogleIdToken,
  signOutFromFirebase,
  getGoogleAuthErrorMessage,
} from '../lib/firebase';
import { unregisterCurrentDevicePushToken } from '../lib/fcm';
import type { MotionSensitivity, PushTone, User } from '../types';

interface ProfileUpdatePayload {
  name?: string;
  phone?: string;
  countdownSeconds?: 3 | 5 | 10;
  soundAlert?: boolean;
  shakeDetect?: boolean;
  dropDetect?: boolean;
  motionSensitivity?: MotionSensitivity;
  pushAlertsEnabled?: boolean;
  pushTone?: PushTone;
  pushVibrate?: boolean;
  pushLockScreenDetails?: boolean;
}

interface ForgotPasswordResult {
  emailConfigured: boolean;
  message: string;
}

interface AuthContextValue {
  user: User | null;
  restoring: boolean;
  login: (email: string, password: string) => Promise<void>;
  loginWithGoogle: () => Promise<{ isNewUser: boolean }>;
  register: (name: string, email: string, phone: string, password: string) => Promise<void>;
  requestPasswordReset: (email: string) => Promise<ForgotPasswordResult>;
  verifyResetToken: (token: string) => Promise<{ valid: boolean; message?: string }>;
  resetPassword: (token: string, newPassword: string) => Promise<string>;
  logout: () => void;
  updateProfile: (payload: ProfileUpdatePayload) => Promise<User>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(() => {
    const token = getAuthToken();
    const cached = getCachedUser<User>();
    return token && cached ? cached : null;
  });
  const [restoring, setRestoring] = useState<boolean>(() => {
    const token = getAuthToken();
    const cached = getCachedUser<User>();
    return !(token && cached);
  });

  useEffect(() => {
    let cancelled = false;

    async function restoreSession() {
      try {
        // Verify/refresh session via persisted token and/or persistent HttpOnly cookie
        const res = await apiRequest<{ success: boolean; token?: string; user: User }>('/api/auth/me');
        if (!cancelled && res.user) {
          if (res.token) setAuthToken(res.token);
          setCachedUser(res.user);
          setUser(res.user);
          return;
        }
      } catch (err) {
        // Only clear session if the server explicitly rejects credentials with 401;
        // offline/5xx network hiccups never sign the user out.
        if (!(err instanceof ApiError && err.status === 401)) {
          return;
        }
      }

      // If user signed in with Google previously, silently refresh backend session via Firebase
      try {
        const idToken = await getActiveFirebaseGoogleIdToken();
        if (idToken && !cancelled) {
          const res = await apiRequest<{ success: boolean; token: string; user: User }>(
            '/api/auth/google',
            {
              method: 'POST',
              body: JSON.stringify({ idToken }),
            }
          );
          if (!cancelled && res.user) {
            setAuthToken(res.token);
            setCachedUser(res.user);
            setUser(res.user);
            return;
          }
        }
      } catch {
        // Fall through to clear invalid 401 session below
      }

      if (!cancelled) {
        setAuthToken(null);
        setCachedUser(null);
        setUser(null);
      }
    }

    void restoreSession().finally(() => {
      if (!cancelled) {
        setRestoring(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const res = await apiRequest<{ success: boolean; token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setAuthToken(res.token);
    setCachedUser(res.user);
    setUser(res.user);
  }, []);

  const loginWithGoogle = useCallback(async () => {
    let idToken: string;
    try {
      idToken = await signInWithGoogleForIdToken();
    } catch (err) {
      throw new Error(getGoogleAuthErrorMessage(err));
    }

    const res = await apiRequest<{
      success: boolean;
      isNewUser?: boolean;
      token: string;
      user: User;
    }>('/api/auth/google', {
      method: 'POST',
      body: JSON.stringify({ idToken }),
    });
    setAuthToken(res.token);
    setCachedUser(res.user);
    setUser(res.user);
    return { isNewUser: Boolean(res.isNewUser) };
  }, []);

  const register = useCallback(
    async (name: string, email: string, phone: string, password: string) => {
      const res = await apiRequest<{ success: boolean; token: string; user: User }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ name, email, phone, password }),
      });
      setAuthToken(res.token);
      setCachedUser(res.user);
      setUser(res.user);
    },
    []
  );

  const requestPasswordReset = useCallback(async (email: string): Promise<ForgotPasswordResult> => {
    const res = await apiRequest<{ success: boolean; emailConfigured?: boolean; message: string }>(
      '/api/auth/forgot-password',
      {
        method: 'POST',
        body: JSON.stringify({ email }),
      }
    );
    return {
      emailConfigured: Boolean(res.emailConfigured),
      message: res.message,
    };
  }, []);

  const verifyResetToken = useCallback(async (token: string) => {
    const res = await apiRequest<{ success: boolean; valid?: boolean; message?: string }>(
      `/api/auth/reset-password/verify?token=${encodeURIComponent(token)}`
    );
    return {
      valid: Boolean(res.valid),
      message: res.message,
    };
  }, []);

  const resetPassword = useCallback(async (token: string, newPassword: string) => {
    const res = await apiRequest<{ success: boolean; message: string }>('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ token, newPassword }),
    });
    return res.message;
  }, []);

  const logout = useCallback(() => {
    void unregisterCurrentDevicePushToken().finally(() => {
      setAuthToken(null);
      setCachedUser(null);
      setUser(null);
      void apiRequest('/api/auth/logout', { method: 'POST' }).catch(() => {});
      void signOutFromFirebase();
    });
  }, []);

  const updateProfile = useCallback(async (payload: ProfileUpdatePayload) => {
    const res = await apiRequest<{ success: boolean; user: User }>('/api/auth/profile', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    setCachedUser(res.user);
    setUser(res.user);
    return res.user;
  }, []);

  const changePassword = useCallback(async (currentPassword: string, newPassword: string) => {
    const res = await apiRequest<{ success: boolean; message: string; token?: string; user?: User }>(
      '/api/auth/password',
      {
        method: 'PUT',
        body: JSON.stringify({ currentPassword, newPassword }),
      }
    );
    if (res.token) {
      setAuthToken(res.token);
    }
    if (res.user) {
      setCachedUser(res.user);
      setUser(res.user);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        restoring,
        login,
        loginWithGoogle,
        register,
        requestPasswordReset,
        verifyResetToken,
        resetPassword,
        logout,
        updateProfile,
        changePassword,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
