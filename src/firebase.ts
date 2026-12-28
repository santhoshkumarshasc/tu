import { initializeApp } from 'firebase/app';
import { getAnalytics, isSupported as isAnalyticsSupported, type Analytics } from 'firebase/analytics';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  getAuth,
  GoogleAuthProvider,
  initializeAuth,
  inMemoryPersistence,
  setPersistence,
  signOut,
  type Auth,
} from 'firebase/auth';
import {
  doc,
  enableNetwork,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
  type FirestoreSettings,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

function initResilientFirestore(): Firestore {
  const databaseId = firebaseConfig.firestoreDatabaseId || undefined;
  const transportSettings: Partial<FirestoreSettings> =
    typeof window !== 'undefined'
      ? {
          experimentalForceLongPolling: true,
          experimentalLongPollingOptions: { timeoutSeconds: 15 },
        }
      : {};

  let instance: Firestore;
  try {
    instance = initializeFirestore(
      app,
      {
        ...transportSettings,
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      databaseId
    );
  } catch {
    try {
      instance = initializeFirestore(
        app,
        {
          ...transportSettings,
          localCache: memoryLocalCache(),
        },
        databaseId
      );
    } catch {
      instance = databaseId ? getFirestore(app, databaseId) : getFirestore(app);
    }
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('online', () => {
      void enableNetwork(instance).catch(() => {
        // Ignore transient reconnect errors; Firestore will retry automatically
      });
    });
  }

  return instance;
}

export const db = initResilientFirestore();

function initResilientAuth(): Auth {
  try {
    return initializeAuth(app, {
      persistence: [
        browserLocalPersistence,
        browserSessionPersistence,
        inMemoryPersistence,
      ],
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    // Fallback if Auth was already initialized (e.g. module reload)
    return getAuth(app);
  }
}

export const auth = initResilientAuth();
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export async function safeSignOut(): Promise<void> {
  try {
    await signOut(auth);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err || '');
    const isDbTimeout =
      msg.includes('DB_TIMEOUT') || msg.includes('auth/internal-error') || msg.includes('indexeddb');
    if (isDbTimeout) {
      try {
        await setPersistence(auth, inMemoryPersistence);
        await signOut(auth);
      } catch {
        // Best-effort clear of cached Firebase Auth web storage entries
      }
      if (typeof window !== 'undefined') {
        try {
          for (const store of [window.localStorage, window.sessionStorage]) {
            const keysToRemove: string[] = [];
            for (let i = 0; i < store.length; i++) {
              const key = store.key(i);
              if (key && key.startsWith('firebase:authUser:')) {
                keysToRemove.push(key);
              }
            }
            keysToRemove.forEach((key) => store.removeItem(key));
          }
        } catch {
          // Ignore storage access restrictions
        }
      }
      return;
    }
    throw err;
  }
}

export function formatFirebaseAuthError(error: unknown): string | null {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  const msg = error instanceof Error ? error.message : String(error || '');
  const combined = `${code} ${msg}`.toLowerCase();

  if (
    combined.includes('popup-closed-by-user') ||
    combined.includes('cancelled-popup-request')
  ) {
    return null;
  }
  if (combined.includes('unauthorized-domain')) {
    const host =
      typeof window !== 'undefined' && window.location?.hostname
        ? window.location.hostname
        : 'this domain';
    const projectId = firebaseConfig.projectId || 'your Firebase project';
    return `Sign-in is blocked because "${host}" is not authorized in Firebase Authentication. Add "${host}" under Firebase Console (${projectId}) → Authentication → Settings → Authorized domains.`;
  }
  if (combined.includes('popup-blocked')) {
    return 'Your browser blocked the Google sign-in popup. Please allow popups for this site and try again.';
  }
  if (combined.includes('network-request-failed')) {
    return 'Network error during sign-in. Check your internet connection and try again.';
  }
  return msg || 'Google sign-in failed. Please try again.';
}

export let analytics: Analytics | null = null;
if (typeof window !== 'undefined' && firebaseConfig.measurementId) {
  void isAnalyticsSupported()
    .then((supported) => {
      if (supported) {
        analytics = getAnalytics(app);
      }
    })
    .catch(() => {
      // Ignore analytics init errors in restricted/offline browsers
    });
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function isFirestorePermissionDenied(error: unknown): boolean {
  if (!error) return false;
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  const msg = error instanceof Error ? error.message : String(error);
  const combined = `${code} ${msg}`.toLowerCase();
  return (
    combined.includes('permission-denied') ||
    combined.includes('permission_denied') ||
    combined.includes('missing or insufficient permissions')
  );
}

export function formatFirestoreErrorMessage(
  error: unknown,
  fallback = 'Something went wrong while contacting the portal database.'
): string {
  const raw = error instanceof Error ? error.message : String(error || '');
  if (!raw) return fallback;

  let underlying = raw;
  let pathHint = '';
  try {
    const parsed = JSON.parse(raw) as Partial<FirestoreErrorInfo>;
    if (parsed && typeof parsed === 'object' && typeof parsed.error === 'string') {
      underlying = parsed.error;
      pathHint = parsed.path ? ` (${parsed.path})` : '';
    }
  } catch {
    // not JSON-wrapped
  }

  const lower = underlying.toLowerCase();
  if (
    lower.includes('missing or insufficient permissions') ||
    lower.includes('permission-denied') ||
    lower.includes('permission_denied')
  ) {
    return `Action blocked by database security rules${pathHint}. Please make sure you are signed in with the right verified Google account and try again.`;
  }
  if (lower.includes('unavailable') || lower.includes('offline') || lower.includes('network')) {
    return 'Unable to reach the database right now. Check your internet connection and try again.';
  }
  if (lower.includes('deadline-exceeded') || lower.includes('timed out')) {
    return 'The request took too long to complete. Please try again in a moment.';
  }
  return underlying;
}

export async function testConnection(): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  try {
    await getDocFromServer(doc(db, 'recruitment_config', 'global'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
