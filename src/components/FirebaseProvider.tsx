import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import { toast } from 'sonner';
import {
  auth,
  FIREBASE_DATABASE_ID,
  FIREBASE_PROJECT_ID,
  googleProvider,
  isQuotaExceededError,
  testConnection,
} from '../lib/firebase';
import {
  clearFirestoreQuotaBlock,
  FullSyncResult,
  getSavedUploadBatches,
  getStoredSyncMeta,
  isFirestoreQuotaBlocked,
  markFirestoreQuotaBlocked,
  pushSingleStorageKeyToFirestore,
  saveStoredSyncMeta,
  subscribeToRealtimeCoreModules,
  syncAllModulesWithFirestore,
  syncUploadBatchChunked,
  UploadBatchSummary,
  wipeOperationalFirestoreCollections,
} from '../lib/firebaseSyncService';
import { SOVEREIGN_KV_CHANGED_EVENT } from '../lib/sovereignStorageBackend';

export type CloudSyncState = 'disconnected' | 'syncing' | 'synced' | 'error' | 'offline';

const AUTO_SYNC_MIN_INTERVAL_MS = 15 * 60 * 1000;
const QUOTA_ERROR_ARABIC_MSG =
  'تم استنفاد حصة القراءة اليومية المجانية في Firestore (Free daily read units). تستمر بياناتك بالحفظ محلياً بأمان في IndexedDB، وتُعاد الحصة تلقائياً في اليوم التالي أو عند ترقية خطة قاعدة البيانات.';

interface FirebaseContextValue {
  firebaseUser: User | null;
  authReady: boolean;
  connectionStatus: 'checking' | 'connected' | 'offline' | 'error';
  syncState: CloudSyncState;
  syncProgress: { module: string; percent: number } | null;
  lastSyncAt: string | null;
  lastSyncStats: FullSyncResult | null;
  lastError: string | null;
  quotaExceeded: boolean;
  autoSync: boolean;
  uploadBatches: UploadBatchSummary[];
  projectId: string;
  databaseId: string;
  setAutoSync: (enabled: boolean) => void;
  signInWithGoogle: () => Promise<User | null>;
  signOutFirebase: () => Promise<void>;
  syncNow: (options?: { auto?: boolean }) => Promise<FullSyncResult | null>;
  wipeCloudOperationalData: () => Promise<{ deletedDocs: number; collectionsCleared: number } | null>;
  uploadLargeBatch: (params: {
    fileName: string;
    fileType: string;
    totalBytes: number;
    recordsCount: number;
    targetModule: string;
    payloadTextOrRecords: string;
  }) => Promise<UploadBatchSummary | null>;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

export const FirebaseProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const storedMeta = getStoredSyncMeta();
  const initialQuotaBlocked = isFirestoreQuotaBlocked();

  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<'checking' | 'connected' | 'offline' | 'error'>('checking');
  const [syncState, setSyncState] = useState<CloudSyncState>(() =>
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : initialQuotaBlocked ? 'error' : 'disconnected'
  );
  const [syncProgress, setSyncProgress] = useState<{ module: string; percent: number } | null>(null);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(storedMeta.lastSyncAt || null);
  const [lastSyncStats, setLastSyncStats] = useState<FullSyncResult | null>(storedMeta.lastStats || null);
  const [lastError, setLastError] = useState<string | null>(initialQuotaBlocked ? QUOTA_ERROR_ARABIC_MSG : null);
  const [quotaExceeded, setQuotaExceeded] = useState<boolean>(initialQuotaBlocked);
  const [autoSync, setAutoSyncState] = useState<boolean>(storedMeta.autoSync !== false);
  const [uploadBatches, setUploadBatches] = useState<UploadBatchSummary[]>(() => getSavedUploadBatches());

  const pendingDirtyKeysRef = useRef<Set<string>>(new Set());
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isSyncRunningRef = useRef(false);
  const unsubRealtimeRef = useRef<() => void>(() => {});
  const quotaToastShownRef = useRef(false);

  const handleQuotaInterruption = useCallback(() => {
    markFirestoreQuotaBlocked();
    unsubRealtimeRef.current();
    unsubRealtimeRef.current = () => {};
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    setQuotaExceeded(true);
    setLastError(QUOTA_ERROR_ARABIC_MSG);
    setSyncState('error');
    setSyncProgress(null);
    if (!quotaToastShownRef.current) {
      quotaToastShownRef.current = true;
      toast.warning('تم إيقاف المزامنة السحابية مؤقتاً لتجاوز حصة Firestore اليومية المجانية — الحفظ المحلي مستمر بأمان');
    }
  }, []);

  // 1. Validate Firestore connection immediately on mount
  useEffect(() => {
    let active = true;
    void testConnection().then(res => {
      if (!active) return;
      if (res.ok) {
        setConnectionStatus('connected');
      } else if (res.offline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        setConnectionStatus('offline');
      } else if (res.quotaExceeded) {
        setConnectionStatus('connected');
        handleQuotaInterruption();
      } else {
        // Still reachable (e.g., rules returned permission-denied on non-existent probe or network issue)
        setConnectionStatus('connected');
      }
    });

    const handleOnline = () => {
      setConnectionStatus('connected');
      setSyncState(prev => (prev === 'offline' ? (auth.currentUser ? 'synced' : 'disconnected') : prev));
    };
    const handleOffline = () => {
      setConnectionStatus('offline');
      setSyncState('offline');
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      active = false;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [handleQuotaInterruption]);

  // 2. Track Firebase Auth readiness via onAuthStateChanged
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, user => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        setSyncState(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'disconnected');
      } else if (isFirestoreQuotaBlocked()) {
        setQuotaExceeded(true);
        setLastError(QUOTA_ERROR_ARABIC_MSG);
        setSyncState('error');
      } else {
        setSyncState('synced');
      }
    });
    return () => unsub();
  }, []);

  const syncNow = useCallback(
    async (options?: { auto?: boolean }): Promise<FullSyncResult | null> => {
      const user = auth.currentUser;
      if (!user) {
        if (!options?.auto) {
          toast.info('يرجى ربط حساب Google أولاً لتفعيل المزامنة السحابية مع Firebase');
        }
        return null;
      }
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setSyncState('offline');
        if (!options?.auto) {
          toast.warning('الجهاز غير متصل بالإنترنت — ستستمر البيانات بالحفظ محلياً في IndexedDB');
        }
        return null;
      }

      if (!options?.auto) {
        clearFirestoreQuotaBlock();
        quotaToastShownRef.current = false;
        setQuotaExceeded(false);
      } else if (isFirestoreQuotaBlocked()) {
        setQuotaExceeded(true);
        setLastError(QUOTA_ERROR_ARABIC_MSG);
        setSyncState('error');
        return null;
      }

      if (isSyncRunningRef.current) return null;

      isSyncRunningRef.current = true;
      setSyncState('syncing');
      setLastError(null);
      setSyncProgress({ module: 'بدء الاتصال بـ Firestore...', percent: 2 });

      try {
        const result = await syncAllModulesWithFirestore(user, info => {
          setSyncProgress({ module: info.currentModule, percent: info.percent });
        });
        setLastSyncAt(result.syncedAt);
        setLastSyncStats(result);
        setQuotaExceeded(false);
        setSyncState('synced');
        setSyncProgress(null);
        setUploadBatches(getSavedUploadBatches());
        return result;
      } catch (err: any) {
        if (isQuotaExceededError(err)) {
          handleQuotaInterruption();
          console.warn('Firestore daily read quota exceeded; running in local IndexedDB mode.');
          return null;
        }
        const msg = err?.message || 'فشل المزامنة السحابية';
        setLastError(msg);
        setSyncState('error');
        setSyncProgress(null);
        console.error('Firebase full sync failed:', err);
        return null;
      } finally {
        isSyncRunningRef.current = false;
      }
    },
    [handleQuotaInterruption]
  );

  // 3. Initial sync (throttled) & real-time onSnapshot listeners once Auth is ready and user is verified
  useEffect(() => {
    if (!authReady || !firebaseUser || !firebaseUser.emailVerified) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    if (!autoSync) {
      unsubRealtimeRef.current();
      unsubRealtimeRef.current = () => {};
      return;
    }

    if (isFirestoreQuotaBlocked()) {
      setQuotaExceeded(true);
      setLastError(QUOTA_ERROR_ARABIC_MSG);
      setSyncState('error');
      return;
    }

    const meta = getStoredSyncMeta();
    const lastSyncMs = meta.lastSyncAt ? Date.parse(meta.lastSyncAt) || 0 : 0;
    const shouldRunFullAutoSync =
      !meta.skipAutoPullAfterReset && (!lastSyncMs || Date.now() - lastSyncMs > AUTO_SYNC_MIN_INTERVAL_MS);

    if (shouldRunFullAutoSync) {
      void syncNow({ auto: true });
    }

    unsubRealtimeRef.current();
    if (!meta.skipAutoPullAfterReset) {
      unsubRealtimeRef.current = subscribeToRealtimeCoreModules(
        firebaseUser,
        () => {
          setLastSyncAt(new Date().toISOString());
        },
        err => {
          if (isQuotaExceededError(err)) {
            handleQuotaInterruption();
          } else {
            setLastError(err.message);
            setSyncState('error');
          }
        }
      );
    } else {
      unsubRealtimeRef.current = () => {};
    }

    return () => {
      unsubRealtimeRef.current();
      unsubRealtimeRef.current = () => {};
    };
  }, [authReady, firebaseUser, autoSync, syncNow, handleQuotaInterruption]);

  // 4. Listen for local IndexedDB changes and schedule debounced cloud push
  useEffect(() => {
    if (!autoSync || !firebaseUser || !firebaseUser.emailVerified) return;

    const handleKvChange = (e: Event) => {
      const key = (e as CustomEvent<{ key?: string }>).detail?.key;
      if (!key) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      if (isFirestoreQuotaBlocked()) return;

      pendingDirtyKeysRef.current.add(key);
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);

      debounceTimerRef.current = setTimeout(async () => {
        const user = auth.currentUser;
        if (!user || !user.emailVerified || isSyncRunningRef.current || isFirestoreQuotaBlocked()) return;
        const keysToPush = Array.from(pendingDirtyKeysRef.current);
        pendingDirtyKeysRef.current.clear();

        setSyncState('syncing');
        try {
          for (const k of keysToPush) {
            await pushSingleStorageKeyToFirestore(user, k);
          }
          const nowIso = new Date().toISOString();
          setLastSyncAt(nowIso);
          saveStoredSyncMeta({ lastSyncAt: nowIso });
          setSyncState('synced');
        } catch (err: any) {
          if (isQuotaExceededError(err)) {
            handleQuotaInterruption();
          } else {
            setLastError(err?.message || 'خطأ أثناء المزامنة التلقائية');
            setSyncState('error');
          }
        }
      }, 2200);
    };

    window.addEventListener(SOVEREIGN_KV_CHANGED_EVENT, handleKvChange);
    return () => {
      window.removeEventListener(SOVEREIGN_KV_CHANGED_EVENT, handleKvChange);
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    };
  }, [autoSync, firebaseUser, handleQuotaInterruption]);

  const setAutoSync = useCallback((enabled: boolean) => {
    setAutoSyncState(enabled);
    saveStoredSyncMeta({ autoSync: enabled });
  }, []);

  const signInWithGoogle = useCallback(async (): Promise<User | null> => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      toast.error('يرجى الاتصال بالإنترنت لتسجيل الدخول عبر حساب Google');
      return null;
    }
    try {
      const result = await signInWithPopup(auth, googleProvider);
      toast.success(`تم ربط حساب Google والمزامنة مع Firebase (${result.user.email})`);
      return result.user;
    } catch (err: any) {
      const msg = err?.message || 'تعذر تسجيل الدخول عبر Google';
      toast.error(msg);
      return null;
    }
  }, []);

  const signOutFirebase = useCallback(async () => {
    unsubRealtimeRef.current();
    unsubRealtimeRef.current = () => {};
    await signOut(auth);
    setSyncState('disconnected');
    toast.info('تم فصل المزامنة السحابية عن حساب Google مع إبقاء البيانات محفوظة محلياً');
  }, []);

  const uploadLargeBatch = useCallback(
    async (params: {
      fileName: string;
      fileType: string;
      totalBytes: number;
      recordsCount: number;
      targetModule: string;
      payloadTextOrRecords: string;
    }): Promise<UploadBatchSummary | null> => {
      const user = auth.currentUser;
      if (!user || !user.emailVerified) return null;
      if (isFirestoreQuotaBlocked()) {
        handleQuotaInterruption();
        return null;
      }
      try {
        const res = await syncUploadBatchChunked(user, params);
        setUploadBatches(getSavedUploadBatches());
        return res;
      } catch (err: any) {
        if (isQuotaExceededError(err)) {
          handleQuotaInterruption();
        } else {
          setLastError(err?.message || 'فشل رفع الحزمة السحابية المجزأة');
        }
        return null;
      }
    },
    [handleQuotaInterruption]
  );

  const wipeCloudOperationalData = useCallback(async () => {
    const user = auth.currentUser;
    if (!user || !user.emailVerified) return null;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      toast.warning('الجهاز غير متصل بالإنترنت — تم تصفير البيانات محلياً فقط');
      return null;
    }
    if (isFirestoreQuotaBlocked()) {
      handleQuotaInterruption();
      return null;
    }
    setSyncState('syncing');
    try {
      const res = await wipeOperationalFirestoreCollections(user, info => {
        setSyncProgress({ module: info.currentModule, percent: info.percent });
      });
      setLastSyncAt(new Date().toISOString());
      setSyncProgress(null);
      setSyncState('synced');
      return res;
    } catch (err: any) {
      setSyncProgress(null);
      if (isQuotaExceededError(err)) {
        handleQuotaInterruption();
      } else {
        setLastError(err?.message || 'تعذر تصفير البيانات السحابية');
        setSyncState('error');
      }
      return null;
    }
  }, [handleQuotaInterruption]);

  return (
    <FirebaseContext.Provider
      value={{
        firebaseUser,
        authReady,
        connectionStatus,
        syncState,
        syncProgress,
        lastSyncAt,
        lastSyncStats,
        lastError,
        quotaExceeded,
        autoSync,
        uploadBatches,
        projectId: FIREBASE_PROJECT_ID,
        databaseId: FIREBASE_DATABASE_ID,
        setAutoSync,
        signInWithGoogle,
        signOutFirebase,
        syncNow,
        wipeCloudOperationalData,
        uploadLargeBatch,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
};

export function useFirebaseSync() {
  const ctx = useContext(FirebaseContext);
  if (!ctx) {
    throw new Error('useFirebaseSync must be used within a FirebaseProvider');
  }
  return ctx;
}
