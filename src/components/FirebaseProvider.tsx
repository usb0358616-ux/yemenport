import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import { toast } from 'sonner';
import { auth, FIREBASE_DATABASE_ID, FIREBASE_PROJECT_ID, googleProvider, testConnection } from '../lib/firebase';
import {
  FullSyncResult,
  getSavedUploadBatches,
  getStoredSyncMeta,
  pushSingleStorageKeyToFirestore,
  saveStoredSyncMeta,
  subscribeToRealtimeCoreModules,
  syncAllModulesWithFirestore,
  syncUploadBatchChunked,
  UploadBatchSummary,
} from '../lib/firebaseSyncService';
import { SOVEREIGN_KV_CHANGED_EVENT } from '../lib/sovereignStorageBackend';

export type CloudSyncState = 'disconnected' | 'syncing' | 'synced' | 'error' | 'offline';

interface FirebaseContextValue {
  firebaseUser: User | null;
  authReady: boolean;
  connectionStatus: 'checking' | 'connected' | 'offline' | 'error';
  syncState: CloudSyncState;
  syncProgress: { module: string; percent: number } | null;
  lastSyncAt: string | null;
  lastSyncStats: FullSyncResult | null;
  lastError: string | null;
  autoSync: boolean;
  uploadBatches: UploadBatchSummary[];
  projectId: string;
  databaseId: string;
  setAutoSync: (enabled: boolean) => void;
  signInWithGoogle: () => Promise<User | null>;
  signOutFirebase: () => Promise<void>;
  syncNow: () => Promise<FullSyncResult | null>;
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

  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<'checking' | 'connected' | 'offline' | 'error'>('checking');
  const [syncState, setSyncState] = useState<CloudSyncState>(() =>
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'disconnected'
  );
  const [syncProgress, setSyncProgress] = useState<{ module: string; percent: number } | null>(null);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(storedMeta.lastSyncAt || null);
  const [lastSyncStats, setLastSyncStats] = useState<FullSyncResult | null>(storedMeta.lastStats || null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [autoSync, setAutoSyncState] = useState<boolean>(storedMeta.autoSync !== false);
  const [uploadBatches, setUploadBatches] = useState<UploadBatchSummary[]>(() => getSavedUploadBatches());

  const pendingDirtyKeysRef = useRef<Set<string>>(new Set());
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isSyncRunningRef = useRef(false);

  // 1. Validate Firestore connection immediately on mount
  useEffect(() => {
    let active = true;
    void testConnection().then(res => {
      if (!active) return;
      if (res.ok) {
        setConnectionStatus('connected');
      } else if (res.offline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        setConnectionStatus('offline');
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
  }, []);

  // 2. Track Firebase Auth readiness via onAuthStateChanged
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, user => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        setSyncState(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'disconnected');
      } else {
        setSyncState('synced');
      }
    });
    return () => unsub();
  }, []);

  const syncNow = useCallback(async (): Promise<FullSyncResult | null> => {
    const user = auth.currentUser;
    if (!user) {
      toast.info('يرجى ربط حساب Google أولاً لتفعيل المزامنة السحابية مع Firebase');
      return null;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setSyncState('offline');
      toast.warning('الجهاز غير متصل بالإنترنت — ستستمر البيانات بالحفظ محلياً في IndexedDB');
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
      setSyncState('synced');
      setSyncProgress(null);
      setUploadBatches(getSavedUploadBatches());
      return result;
    } catch (err: any) {
      const msg = err?.message || 'فشل المزامنة السحابية';
      setLastError(msg);
      setSyncState('error');
      setSyncProgress(null);
      console.error('Firebase full sync failed:', err);
      return null;
    } finally {
      isSyncRunningRef.current = false;
    }
  }, []);

  // 3. Initial sync & real-time onSnapshot listeners once Auth is ready and user is verified
  useEffect(() => {
    if (!authReady || !firebaseUser || !firebaseUser.emailVerified) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    let unsubRealtime = () => {};
    if (autoSync) {
      void syncNow();
      unsubRealtime = subscribeToRealtimeCoreModules(
        firebaseUser,
        () => {
          setLastSyncAt(new Date().toISOString());
        },
        err => {
          setLastError(err.message);
          setSyncState('error');
        }
      );
    }

    return () => {
      unsubRealtime();
    };
  }, [authReady, firebaseUser, autoSync, syncNow]);

  // 4. Listen for local IndexedDB changes and schedule debounced cloud push
  useEffect(() => {
    if (!autoSync || !firebaseUser || !firebaseUser.emailVerified) return;

    const handleKvChange = (e: Event) => {
      const key = (e as CustomEvent<{ key?: string }>).detail?.key;
      if (!key) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;

      pendingDirtyKeysRef.current.add(key);
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);

      debounceTimerRef.current = setTimeout(async () => {
        const user = auth.currentUser;
        if (!user || !user.emailVerified || isSyncRunningRef.current) return;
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
          setLastError(err?.message || 'خطأ أثناء المزامنة التلقائية');
          setSyncState('error');
        }
      }, 2200);
    };

    window.addEventListener(SOVEREIGN_KV_CHANGED_EVENT, handleKvChange);
    return () => {
      window.removeEventListener(SOVEREIGN_KV_CHANGED_EVENT, handleKvChange);
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    };
  }, [autoSync, firebaseUser]);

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
      try {
        const res = await syncUploadBatchChunked(user, params);
        setUploadBatches(getSavedUploadBatches());
        return res;
      } catch (err: any) {
        setLastError(err?.message || 'فشل رفع الحزمة السحابية المجزأة');
        return null;
      }
    },
    []
  );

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
        autoSync,
        uploadBatches,
        projectId: FIREBASE_PROJECT_ID,
        databaseId: FIREBASE_DATABASE_ID,
        setAutoSync,
        signInWithGoogle,
        signOutFirebase,
        syncNow,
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
