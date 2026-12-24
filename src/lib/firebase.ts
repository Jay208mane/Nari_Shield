import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, type Auth } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const defaultApp = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const firebaseAuth = getAuth(defaultApp);

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

interface FirebaseWebConfigResponse {
  pendingWebConfig?: boolean;
  requestedProjectId?: string;
  config?: {
    projectId?: string;
    apiKey?: string;
    authDomain?: string;
    appId?: string;
    storageBucket?: string;
    messagingSenderId?: string;
    vapidKey?: string;
  };
}

export interface ResolvedFirebaseClientApp {
  app: FirebaseApp;
  auth: Auth;
  vapidKey: string;
  messagingSenderId: string;
  pendingWebConfig: boolean;
  requestedProjectId: string;
}

let resolvedAppPromise: Promise<ResolvedFirebaseClientApp> | null = null;

export async function resolveRuntimeFirebaseApp(): Promise<ResolvedFirebaseClientApp> {
  if (!resolvedAppPromise) {
    resolvedAppPromise = (async () => {
      try {
        const res = await fetch('/api/auth/firebase-config', { credentials: 'include' });
        if (!res.ok) {
          return {
            app: defaultApp,
            auth: firebaseAuth,
            vapidKey: '',
            messagingSenderId: firebaseConfig.messagingSenderId || '',
            pendingWebConfig: false,
            requestedProjectId: firebaseConfig.projectId,
          };
        }
        const data = (await res.json()) as FirebaseWebConfigResponse;
        const cfg = data.config;
        if (data.pendingWebConfig && data.requestedProjectId) {
          return {
            app: defaultApp,
            auth: firebaseAuth,
            vapidKey: cfg?.vapidKey || '',
            messagingSenderId: cfg?.messagingSenderId || firebaseConfig.messagingSenderId || '',
            pendingWebConfig: true,
            requestedProjectId: data.requestedProjectId,
          };
        }
        if (
          cfg?.projectId &&
          cfg.apiKey &&
          cfg.authDomain &&
          cfg.appId &&
          cfg.projectId !== firebaseConfig.projectId
        ) {
          const appName = `narishield-${cfg.projectId}`;
          const targetApp =
            getApps().find((a) => a.name === appName) ??
            initializeApp(
              {
                projectId: cfg.projectId,
                apiKey: cfg.apiKey,
                authDomain: cfg.authDomain,
                appId: cfg.appId,
                storageBucket: cfg.storageBucket || undefined,
                messagingSenderId: cfg.messagingSenderId || undefined,
              },
              appName
            );
          return {
            app: targetApp,
            auth: getAuth(targetApp),
            vapidKey: cfg.vapidKey || '',
            messagingSenderId: cfg.messagingSenderId || '',
            pendingWebConfig: false,
            requestedProjectId: cfg.projectId,
          };
        }
        return {
          app: defaultApp,
          auth: firebaseAuth,
          vapidKey: cfg?.vapidKey || '',
          messagingSenderId: cfg?.messagingSenderId || firebaseConfig.messagingSenderId || '',
          pendingWebConfig: false,
          requestedProjectId: cfg?.projectId || firebaseConfig.projectId,
        };
      } catch {
        return {
          app: defaultApp,
          auth: firebaseAuth,
          vapidKey: '',
          messagingSenderId: firebaseConfig.messagingSenderId || '',
          pendingWebConfig: false,
          requestedProjectId: firebaseConfig.projectId,
        };
      }
    })();
  }
  return resolvedAppPromise;
}

async function resolveRuntimeFirebaseAuth() {
  return resolveRuntimeFirebaseApp();
}

export function getGoogleAuthErrorMessage(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code: unknown }).code)
      : '';

  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Google sign-in was cancelled.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Your browser blocked the Google sign-in popup. Allow popups for this site and try again.';
  }
  if (code === 'auth/unauthorized-domain') {
    const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
    return `Domain "${host}" is not authorized for Google sign-in yet. Add it in Firebase Console → Authentication → Settings → Authorized domains.`;
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error while contacting Google. Please check your connection and try again.';
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return 'Could not sign in with Google. Please try again.';
}

export async function signInWithGoogleForIdToken(): Promise<string> {
  const { auth, pendingWebConfig, requestedProjectId } = await resolveRuntimeFirebaseAuth();
  if (pendingWebConfig) {
    throw new Error(
      `Firebase project "${requestedProjectId}" needs FIREBASE_API_KEY and FIREBASE_APP_ID in Secrets (from Firebase Console → Project Settings → Your apps → Web app) so the browser signs into "${requestedProjectId}" instead of "${firebaseConfig.projectId}".`
    );
  }
  const credential = await signInWithPopup(auth, googleProvider);
  return credential.user.getIdToken(true);
}

export async function getActiveFirebaseGoogleIdToken(): Promise<string | null> {
  try {
    const { auth, pendingWebConfig } = await resolveRuntimeFirebaseAuth();
    if (pendingWebConfig) return null;
    await auth.authStateReady();
    const current = auth.currentUser;
    if (!current) return null;
    return await current.getIdToken();
  } catch {
    return null;
  }
}

export async function signOutFromFirebase(): Promise<void> {
  try {
    const { auth } = await resolveRuntimeFirebaseAuth();
    await signOut(auth);
  } catch {
    // Non-fatal: local session token is still cleared
  }
}
