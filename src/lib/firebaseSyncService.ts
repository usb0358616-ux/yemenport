import { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Unsubscribe,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  BLUEPRINT_LIMITS,
  buildFirestoreAuditLogDoc,
  buildFirestoreBrainRuleDoc,
  buildFirestoreBrainSnapshotDoc,
  buildFirestoreMofaDoc,
  buildFirestoreReportDoc,
  buildFirestoreSeizureDoc,
  buildFirestoreSovereignDoc,
  buildFirestoreTravelerDoc,
  clampStr,
  db,
  handleFirestoreError,
  isQuotaExceededError,
  OperationType,
  sanitizeFirestoreId,
} from './firebase';
import { kvGet, kvSet } from './sovereignStorageBackend';
import { SOVEREIGN_DATA_UPDATED_EVENT } from './unifiedImportHub';
import { brain, BrainKnowledgeRule } from './LearningBrainService';

export interface SyncModuleDescriptor {
  storageKey: string;
  collectionName: string;
  label: string;
  kind: 'travelers' | 'reports' | 'mofa' | 'seizures' | 'sovereign' | 'auditLogs';
  moduleKey?: string;
}

export const SYNC_MODULES: SyncModuleDescriptor[] = [
  { storageKey: 'travelers', collectionName: 'travelers', label: 'المسافرون والتأشيرات', kind: 'travelers' },
  { storageKey: 'reports', collectionName: 'reports', label: 'بلاغات الضبط والتقارير', kind: 'reports' },
  { storageKey: 'mofa_visa_requests', collectionName: 'mofaRequests', label: 'مذكرات الخارجية والرحلات', kind: 'mofa' },
  { storageKey: 'sovereign_seizures', collectionName: 'seizures', label: 'محاضر الضبط', kind: 'seizures' },
  { storageKey: 'sovereign_migrants', collectionName: 'migrants', label: 'المهاجرون', kind: 'sovereign', moduleKey: 'migrants' },
  { storageKey: 'sovereign_refugees', collectionName: 'refugees', label: 'اللاجئون', kind: 'sovereign', moduleKey: 'refugees' },
  { storageKey: 'sovereign_foreigners', collectionName: 'foreigners', label: 'الوافدون الأجانب', kind: 'sovereign', moduleKey: 'foreigners' },
  { storageKey: 'sovereign_permits', collectionName: 'permits', label: 'تصاريح التنقل', kind: 'sovereign', moduleKey: 'permits' },
  { storageKey: 'sovereign_companies', collectionName: 'companies', label: 'الشركات والوكالات', kind: 'sovereign', moduleKey: 'companies' },
  { storageKey: 'sovereign_citizenship_cases', collectionName: 'citizenshipCases', label: 'الجنسية والزواج', kind: 'sovereign', moduleKey: 'citizenshipCases' },
  { storageKey: 'sovereign_correspondence', collectionName: 'correspondence', label: 'المكاتبات الرسمية', kind: 'sovereign', moduleKey: 'correspondence' },
  { storageKey: 'movements', collectionName: 'movements', label: 'حركة الأطقم', kind: 'sovereign', moduleKey: 'movements' },
  { storageKey: 'sovereign_port_officers', collectionName: 'portOfficers', label: 'ضباط المنافذ', kind: 'sovereign', moduleKey: 'portOfficers' },
  { storageKey: 'pre_entry_permits', collectionName: 'preEntryPermits', label: 'أذونات الدخول المسبق وOSINT', kind: 'sovereign', moduleKey: 'preEntryPermits' },
  { storageKey: 'qr_checkpoint_events', collectionName: 'qrCheckpoints', label: 'نقاط تتبع باركود QR والمغادرة', kind: 'sovereign', moduleKey: 'qrCheckpoints' },
  { storageKey: 'sponsor_stay_controls', collectionName: 'sponsorControls', label: 'الضامن المحلي والفنادق وبطاقات الضمان', kind: 'sovereign', moduleKey: 'sponsorControls' },
  { storageKey: 'held_passport_settlements', collectionName: 'heldPassports', label: 'تسوية الجوازات المحتجزة', kind: 'sovereign', moduleKey: 'heldPassports' },
  { storageKey: 'officer_shift_roster', collectionName: 'officerShifts', label: 'مناوبات الضباط 24 ساعة', kind: 'sovereign', moduleKey: 'officerShifts' },
  { storageKey: 'sovereign_audit_logs', collectionName: 'auditLogs', label: 'سجلات التدقيق', kind: 'auditLogs' },
];

export interface UploadBatchSummary {
  id: string;
  fileName: string;
  fileType: string;
  totalBytes: number;
  totalChunks: number;
  recordsCount: number;
  targetModule: string;
  status: 'uploading' | 'completed' | 'failed';
  syncedAt: string;
}

export interface ModuleSyncStats {
  collectionName: string;
  label: string;
  localCount: number;
  cloudCount: number;
  pushedCount: number;
  pulledCount: number;
}

export interface FullSyncResult {
  syncedAt: string;
  totalPushed: number;
  totalPulled: number;
  modules: ModuleSyncStats[];
}

interface RemoteDocMeta {
  id: string;
  ownerId: string;
  createdAt: any;
  recordUpdatedAt?: string;
  status?: string;
}

const FIREBASE_SYNC_META_KEY = 'sovereign_firebase_sync_meta';
const UPLOAD_BATCHES_LOCAL_KEY = 'sovereign_upload_batches';
const MAX_BATCH_OPS = 320; // Safe ceiling under Firestore's 500-write batch limit
const DEFAULT_QUOTA_COOLDOWN_MS = 30 * 60 * 1000;

const ensuredProfileUids = new Set<string>();
const remoteMetaByModule = new Map<string, Map<string, RemoteDocMeta>>();

export interface StoredSyncMeta {
  lastSyncAt?: string;
  autoSync?: boolean;
  lastStats?: FullSyncResult;
  quotaBlockedUntil?: number;
  resetAt?: string;
  skipAutoPullAfterReset?: boolean;
}

export function getSavedUploadBatches(): UploadBatchSummary[] {
  const raw = kvGet(UPLOAD_BATCHES_LOCAL_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveUploadBatchSummary(summary: UploadBatchSummary) {
  const existing = getSavedUploadBatches().filter(b => b.id !== summary.id);
  kvSet(UPLOAD_BATCHES_LOCAL_KEY, JSON.stringify([summary, ...existing].slice(0, 100)), { silentSync: true });
}

export function getStoredSyncMeta(): StoredSyncMeta {
  const raw = kvGet(FIREBASE_SYNC_META_KEY);
  if (!raw) return { autoSync: true };
  try {
    const parsed = JSON.parse(raw);
    return { autoSync: parsed.autoSync !== false, ...parsed };
  } catch {
    return { autoSync: true };
  }
}

export function saveStoredSyncMeta(meta: StoredSyncMeta) {
  const current = getStoredSyncMeta();
  kvSet(FIREBASE_SYNC_META_KEY, JSON.stringify({ ...current, ...meta }), { silentSync: true });
}

export function getQuotaBlockedUntil(): number {
  const meta = getStoredSyncMeta();
  return typeof meta.quotaBlockedUntil === 'number' ? meta.quotaBlockedUntil : 0;
}

export function isFirestoreQuotaBlocked(): boolean {
  return getQuotaBlockedUntil() > Date.now();
}

export function markFirestoreQuotaBlocked(durationMs = DEFAULT_QUOTA_COOLDOWN_MS): number {
  const until = Date.now() + durationMs;
  saveStoredSyncMeta({ quotaBlockedUntil: until });
  return until;
}

export function clearFirestoreQuotaBlock(): void {
  saveStoredSyncMeta({ quotaBlockedUntil: 0 });
}

function handleAndCheckQuota(err: unknown, op: OperationType, path: string): never {
  if (isQuotaExceededError(err)) {
    markFirestoreQuotaBlocked();
  }
  return handleFirestoreError(err, op, path);
}

function readLocalRecords(storageKey: string): Record<string, any>[] {
  const raw = kvGet(storageKey);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function extractDomainRecordFromDocData(
  desc: SyncModuleDescriptor,
  docData: Record<string, any>
): Record<string, any> {
  if (desc.kind === 'auditLogs') {
    return {
      id: docData.id,
      timestamp: docData.timestamp || new Date().toISOString(),
      officerUsername: docData.officerUsername || 'system',
      officerName: docData.officerName || 'ضابط النظام',
      officerRole: docData.officerRole || 'ضابط منفذ',
      portOrDepartment: docData.portOrDepartment || 'المركز الرئيسي',
      action: docData.action || 'تعديل',
      targetModule: docData.targetModule || 'الأمان والصلاحيات',
      targetRecordId: docData.targetRecordId || '',
      details: docData.details || '',
      ipAddress: 'سحابي (Firebase)',
      deviceInfo: 'مزامنة سحابية'
    };
  }

  const basePayload = docData.payload && typeof docData.payload === 'object' ? { ...docData.payload } : {};
  const merged: Record<string, any> = {
    ...basePayload,
    id: basePayload.id || docData.id,
  };

  if (desc.kind === 'travelers') {
    if (docData.fullName && !merged.fullName) merged.fullName = docData.fullName;
    if (docData.firstName && !merged.firstName) merged.firstName = docData.firstName;
    if (docData.lastName && !merged.lastName) merged.lastName = docData.lastName;
    if (docData.idNumber) merged.idNumber = docData.idNumber;
    if (docData.travelAllowed) merged.travelAllowed = docData.travelAllowed;
    if (docData.country) merged.country = docData.country;
    if (docData.vettingResult) merged.vettingResult = docData.vettingResult;
  } else if (desc.kind === 'reports') {
    if (docData.title) merged.title = docData.title;
    if (docData.status) merged.status = docData.status;
    if (docData.description !== undefined && !merged.description) merged.description = docData.description;
  } else if (desc.kind === 'mofa') {
    if (docData.memoNumber) merged.memoNumber = docData.memoNumber;
    if (docData.organization) merged.organization = docData.organization;
    if (docData.approvalStatus) merged.approvalStatus = docData.approvalStatus;
  } else if (desc.kind === 'seizures') {
    if (docData.recordNumber) merged.recordNumber = docData.recordNumber;
    if (docData.travelerName) merged.travelerName = docData.travelerName;
    if (docData.status) merged.status = docData.status;
  }

  if (docData.recordUpdatedAt && !merged.updatedAt) {
    merged.updatedAt = docData.recordUpdatedAt;
  }
  return merged;
}

function buildDocForDescriptor(
  desc: SyncModuleDescriptor,
  record: Record<string, any>,
  ownerId: string,
  options?: { isUpdate?: boolean; existingCreatedAt?: any }
): Record<string, any> {
  switch (desc.kind) {
    case 'travelers':
      return buildFirestoreTravelerDoc(record, ownerId, options);
    case 'reports':
      return buildFirestoreReportDoc(record, ownerId, options);
    case 'mofa':
      return buildFirestoreMofaDoc(record, ownerId, options);
    case 'seizures':
      return buildFirestoreSeizureDoc(record, ownerId, options);
    case 'auditLogs':
      return buildFirestoreAuditLogDoc(record, ownerId);
    case 'sovereign':
    default:
      return buildFirestoreSovereignDoc(desc.moduleKey || desc.collectionName, record, ownerId, options);
  }
}

export function buildModuleQuery(collectionName: string, user: User) {
  const colRef = collection(db, collectionName);
  const isBootstrap = user.emailVerified && user.email === BOOTSTRAP_ADMIN_EMAIL;
  return isBootstrap ? query(colRef) : query(colRef, where('ownerId', '==', user.uid));
}

/**
 * Ensures /users/{uid}, /users/{uid}/private/contact, and /admins/{uid} (for bootstrap admin) exist cleanly.
 */
export async function ensureFirebaseUserProfile(user: User, displayNameOverride?: string): Promise<void> {
  if (!user.emailVerified) return;
  if (ensuredProfileUids.has(user.uid) && !displayNameOverride) return;
  if (isFirestoreQuotaBlocked()) {
    throw new Error('Quota limit exceeded: Firestore daily read quota is currently exhausted.');
  }

  const isBootstrap = user.email === BOOTSTRAP_ADMIN_EMAIL;
  const userDocRef = doc(db, 'users', user.uid);
  const privateDocRef = doc(db, 'users', user.uid, 'private', 'contact');
  const displayName = clampStr(displayNameOverride || user.displayName || user.email?.split('@')[0] || 'ضابط منفذ', 160, 'ضابط منفذ');
  const portOrDepartment = clampStr(kvGet('config_centerName') || 'المركز الرئيسي - العاصمة صنعاء', 200);

  try {
    const existingProfile = await getDoc(userDocRef);
    if (!existingProfile.exists()) {
      await setDoc(userDocRef, {
        uid: user.uid,
        displayName,
        role: isBootstrap ? 'admin' : 'officer',
        portOrDepartment,
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const prev = existingProfile.data();
      const targetRole = prev.role || (isBootstrap ? 'admin' : 'officer');
      const targetStatus = prev.status || 'active';
      if (
        prev.displayName !== displayName ||
        prev.portOrDepartment !== portOrDepartment ||
        prev.role !== targetRole ||
        prev.status !== targetStatus
      ) {
        await setDoc(userDocRef, {
          uid: user.uid,
          displayName,
          role: targetRole,
          portOrDepartment,
          status: targetStatus,
          createdAt: prev.createdAt || serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (err) {
    handleAndCheckQuota(err, OperationType.WRITE, `users/${user.uid}`);
  }

  try {
    const existingPrivate = await getDoc(privateDocRef);
    const targetEmail = clampStr(user.email || `${user.uid}@local.user`, 200);
    if (!existingPrivate.exists() || existingPrivate.data().email !== targetEmail) {
      const createdAt = existingPrivate.exists() ? existingPrivate.data().createdAt : serverTimestamp();
      await setDoc(privateDocRef, {
        uid: user.uid,
        email: targetEmail,
        createdAt,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleAndCheckQuota(err, OperationType.WRITE, `users/${user.uid}/private/contact`);
  }

  if (isBootstrap) {
    const adminRef = doc(db, 'admins', user.uid);
    try {
      const existingAdmin = await getDoc(adminRef);
      if (!existingAdmin.exists()) {
        await setDoc(adminRef, {
          uid: user.uid,
          email: clampStr(user.email, 200),
          grantedBy: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleAndCheckQuota(err, OperationType.WRITE, `admins/${user.uid}`);
    }
  }

  ensuredProfileUids.add(user.uid);
}

/**
 * Splits any large uploaded file summary / extracted payload / heavy attachments (> 200KB)
 * into < 650KB Firestore chunks under /uploadBatches/{batchId}/chunks/{chunkId}.
 */
export async function syncUploadBatchChunked(
  user: User,
  params: {
    fileName: string;
    fileType: string;
    totalBytes: number;
    recordsCount: number;
    targetModule: string;
    payloadTextOrRecords: string;
  },
  onProgress?: (pct: number) => void
): Promise<UploadBatchSummary> {
  if (!user.emailVerified) {
    throw new Error('يجب توثيق البريد الإلكتروني لحساب Google قبل الرفع السحابي');
  }
  if (isFirestoreQuotaBlocked()) {
    throw new Error('Quota limit exceeded: تم تعليق الرفع السحابي مؤقتاً بسبب استنفاد حصة Firestore اليومية.');
  }

  const batchId = sanitizeFirestoreId(`batch_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, 'batch');
  const sliceSize = 620_000; // < 750KB rule cap with generous UTF-8 margin
  const sourceStr = params.payloadTextOrRecords || '{}';
  const totalChunks = Math.max(1, Math.min(1999, Math.ceil(sourceStr.length / sliceSize)));

  const batchDocRef = doc(db, 'uploadBatches', batchId);
  const createdTs = serverTimestamp();

  try {
    await setDoc(batchDocRef, {
      id: batchId,
      ownerId: user.uid,
      fileName: clampStr(params.fileName, 260, 'uploaded_file'),
      fileType: clampStr(params.fileType, 80, 'unknown'),
      totalBytes: Math.min(Math.max(0, Math.round(params.totalBytes)), 200_000_000),
      totalChunks,
      recordsCount: Math.min(Math.max(0, Math.round(params.recordsCount)), 500_000),
      targetModule: clampStr(params.targetModule, 80, 'travelers'),
      status: 'uploading',
      createdAt: createdTs,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleAndCheckQuota(err, OperationType.CREATE, `uploadBatches/${batchId}`);
  }

  try {
    let chunkCursor = 0;
    while (chunkCursor < totalChunks) {
      const writeB = writeBatch(db);
      let ops = 0;
      while (chunkCursor < totalChunks && ops < 12) {
        const start = chunkCursor * sliceSize;
        const dataSlice = sourceStr.slice(start, start + sliceSize);
        const chunkId = `chunk_${String(chunkCursor).padStart(4, '0')}`;
        const chunkRef = doc(db, 'uploadBatches', batchId, 'chunks', chunkId);
        writeB.set(chunkRef, {
          batchId,
          ownerId: user.uid,
          chunkIndex: chunkCursor,
          dataSlice,
          recordKey: clampStr(`${params.targetModule}_${chunkCursor}`, 160),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        chunkCursor++;
        ops++;
      }
      await writeB.commit();
      if (onProgress) {
        onProgress(Math.round((chunkCursor / totalChunks) * 90));
      }
    }

    await setDoc(batchDocRef, {
      id: batchId,
      ownerId: user.uid,
      fileName: clampStr(params.fileName, 260, 'uploaded_file'),
      fileType: clampStr(params.fileType, 80, 'unknown'),
      totalBytes: Math.min(Math.max(0, Math.round(params.totalBytes)), 200_000_000),
      totalChunks,
      recordsCount: Math.min(Math.max(0, Math.round(params.recordsCount)), 500_000),
      targetModule: clampStr(params.targetModule, 80, 'travelers'),
      status: 'completed',
      createdAt: createdTs,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleAndCheckQuota(err, OperationType.WRITE, `uploadBatches/${batchId}/chunks`);
  }

  if (onProgress) onProgress(100);

  const summary: UploadBatchSummary = {
    id: batchId,
    fileName: params.fileName,
    fileType: params.fileType,
    totalBytes: params.totalBytes,
    totalChunks,
    recordsCount: params.recordsCount,
    targetModule: params.targetModule,
    status: 'completed',
    syncedAt: new Date().toISOString(),
  };
  saveUploadBatchSummary(summary);
  return summary;
}

function mergeLocalAndCloudRecords(
  localList: Record<string, any>[],
  cloudRecords: Record<string, any>[]
): { merged: Record<string, any>[]; pulledDelta: number } {
  const byId = new Map<string, Record<string, any>>();
  for (const item of localList) {
    const key = sanitizeFirestoreId(item.id, 'rec');
    byId.set(key, item);
  }

  let pulledDelta = 0;
  for (const remote of cloudRecords) {
    const key = sanitizeFirestoreId(remote.id, 'rec');
    const existing = byId.get(key);
    if (!existing) {
      byId.set(key, remote);
      pulledDelta++;
    } else {
      const localTime = Date.parse(existing.updatedAt || existing.createdAt || '') || 0;
      const remoteTime = Date.parse(remote.updatedAt || remote.createdAt || '') || 0;
      if (remoteTime > localTime) {
        // Keep heavy local base64 attachments intact if stripped from Firestore payload
        byId.set(key, {
          ...existing,
          ...remote,
          photoUrl: remote.photoUrl || existing.photoUrl,
          documentsUrls: remote.documentsUrls || existing.documentsUrls,
          attachments: remote.attachments || existing.attachments,
        });
        pulledDelta++;
      }
    }
  }

  return { merged: Array.from(byId.values()), pulledDelta };
}

/**
 * Full bidirectional chunked synchronization across all 14 sovereign modules.
 */
export async function syncAllModulesWithFirestore(
  user: User,
  onProgress?: (info: { currentModule: string; percent: number }) => void
): Promise<FullSyncResult> {
  if (!user.emailVerified) {
    throw new Error('حساب Google غير موثق البريد الإلكتروني');
  }
  if (isFirestoreQuotaBlocked()) {
    throw new Error('Quota limit exceeded: تم إيقاف المزامنة مؤقتاً لتجاوز حصة القراءة اليومية المجانية في Firestore.');
  }

  const isBootstrap = user.email === BOOTSTRAP_ADMIN_EMAIL;
  await ensureFirebaseUserProfile(user);

  const stats: ModuleSyncStats[] = [];
  let totalPushed = 0;
  let totalPulled = 0;

  for (let mIdx = 0; mIdx < SYNC_MODULES.length; mIdx++) {
    const desc = SYNC_MODULES[mIdx];
    if (onProgress) {
      onProgress({
        currentModule: desc.label,
        percent: Math.round((mIdx / SYNC_MODULES.length) * 100),
      });
    }

    const q = buildModuleQuery(desc.collectionName, user);
    const existingMetaMap = new Map<string, RemoteDocMeta>();
    const cloudDomainRecords: Record<string, any>[] = [];

    try {
      const snap = await getDocs(q);
      snap.forEach(d => {
        const data = d.data();
        existingMetaMap.set(d.id, {
          id: d.id,
          ownerId: data.ownerId,
          createdAt: data.createdAt,
          recordUpdatedAt: data.recordUpdatedAt,
          status: data.status,
        });
        cloudDomainRecords.push(extractDomainRecordFromDocData(desc, data));
      });
      remoteMetaByModule.set(desc.collectionName, existingMetaMap);
    } catch (err) {
      handleAndCheckQuota(err, OperationType.LIST, desc.collectionName);
    }

    const localList = readLocalRecords(desc.storageKey);
    const { merged, pulledDelta } = mergeLocalAndCloudRecords(localList, cloudDomainRecords);
    if (pulledDelta > 0) {
      kvSet(desc.storageKey, JSON.stringify(merged), { silentSync: true });
      totalPulled += pulledDelta;
    }

    // Determine records requiring create or update push to Firestore
    const toPush: { id: string; docData: Record<string, any> }[] = [];
    // Limit auditLogs push to last 300 most recent entries so initial sync stays super fast
    const sourceForPush = desc.kind === 'auditLogs' ? merged.slice(0, 300) : merged;

    for (const rec of sourceForPush) {
      const docId = sanitizeFirestoreId(rec.id, desc.collectionName.slice(0, 4));
      const remoteMeta = existingMetaMap.get(docId);

      if (desc.kind === 'auditLogs' && remoteMeta) {
        continue; // Audit logs are append-only in Firestore rules
      }

      if (remoteMeta) {
        const localStamp = String(rec.updatedAt || rec.createdAt || '');
        if (remoteMeta.recordUpdatedAt && localStamp && remoteMeta.recordUpdatedAt === localStamp) {
          continue; // Already up to date
        }
        if (!isBootstrap) {
          if (desc.kind === 'reports' && (remoteMeta.status === 'معتمد' || remoteMeta.status === 'مرفوض')) {
            continue; // Terminal state lock respected
          }
          if (desc.kind === 'seizures' && remoteMeta.status === 'تم التسليم') {
            continue;
          }
        }
        toPush.push({
          id: docId,
          docData: buildDocForDescriptor(desc, { ...rec, id: docId }, remoteMeta.ownerId || user.uid, {
            isUpdate: true,
            existingCreatedAt: remoteMeta.createdAt,
          }),
        });
      } else {
        toPush.push({
          id: docId,
          docData: buildDocForDescriptor(desc, { ...rec, id: docId }, user.uid, { isUpdate: false }),
        });
      }
    }

    // Commit in safe chunks (<= 320 writes per writeBatch)
    for (let i = 0; i < toPush.length; i += MAX_BATCH_OPS) {
      const slice = toPush.slice(i, i + MAX_BATCH_OPS);
      const batch = writeBatch(db);
      for (const item of slice) {
        batch.set(doc(db, desc.collectionName, item.id), item.docData);
      }
      try {
        await batch.commit();
        for (const item of slice) {
          existingMetaMap.set(item.id, {
            id: item.id,
            ownerId: item.docData.ownerId || user.uid,
            createdAt: item.docData.createdAt,
            recordUpdatedAt: item.docData.recordUpdatedAt,
            status: item.docData.status,
          });
        }
      } catch (err) {
        handleAndCheckQuota(err, OperationType.WRITE, desc.collectionName);
      }
      if (i + MAX_BATCH_OPS < toPush.length) {
        await new Promise<void>(r => setTimeout(r, 0));
      }
    }

    totalPushed += toPush.length;
    stats.push({
      collectionName: desc.collectionName,
      label: desc.label,
      localCount: merged.length,
      cloudCount: existingMetaMap.size,
      pushedCount: toPush.length,
      pulledCount: pulledDelta,
    });
  }

  // Sync Evolving AI Brain Database (Rules & Knowledge Snapshot)
  if (!isFirestoreQuotaBlocked()) {
    try {
      if (onProgress) onProgress({ currentModule: 'قاعدة بيانات الدماغ الذكي', percent: 96 });
      const brainSync = await syncBrainDatabaseWithFirestore(user);
      totalPushed += brainSync.pushedCount;
      totalPulled += brainSync.pulledCount;
      stats.push({
        collectionName: 'aiBrainRules',
        label: 'قاعدة بيانات الدماغ الذكي',
        localCount: brain.getAllKnowledgeRules().length,
        cloudCount: brainSync.cloudRulesCount,
        pushedCount: brainSync.pushedCount,
        pulledCount: brainSync.pulledCount,
      });
    } catch (err) {
      if (isQuotaExceededError(err)) {
        markFirestoreQuotaBlocked();
      } else {
        console.warn('Brain DB sync warning:', err);
      }
    }
  }

  if (totalPulled > 0 && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SOVEREIGN_DATA_UPDATED_EVENT, { detail: { source: 'firebase_sync' } }));
  }

  const result: FullSyncResult = {
    syncedAt: new Date().toISOString(),
    totalPushed,
    totalPulled,
    modules: stats,
  };
  saveStoredSyncMeta({
    lastSyncAt: result.syncedAt,
    lastStats: result,
    quotaBlockedUntil: 0,
    skipAutoPullAfterReset: false,
  });
  if (onProgress) onProgress({ currentModule: 'اكتملت المزامنة', percent: 100 });
  return result;
}

/**
 * حذف البيانات المدخلة والتجريبية من سحابة Firestore مع الإبقاء على سجلات التدقيق غير القابلة للحذف وضباط المنافذ وقواعد الدماغ.
 */
export async function wipeOperationalFirestoreCollections(
  user: User,
  onProgress?: (info: { currentModule: string; percent: number }) => void
): Promise<{ deletedDocs: number; collectionsCleared: number }> {
  if (!user.emailVerified) {
    throw new Error('حساب Google غير موثق البريد الإلكتروني');
  }
  if (isFirestoreQuotaBlocked()) {
    throw new Error('تم إيقاف عمليات Firestore مؤقتاً بسبب حصة القراءة اليومية.');
  }

  const wipeTargets = SYNC_MODULES.filter(
    m => m.collectionName !== 'auditLogs' && m.collectionName !== 'portOfficers'
  ).map(m => ({ collectionName: m.collectionName, label: m.label }));

  wipeTargets.push({ collectionName: 'uploadBatches', label: 'حزم الرفع السحابي' });

  let deletedDocs = 0;
  let collectionsCleared = 0;

  for (let idx = 0; idx < wipeTargets.length; idx++) {
    const target = wipeTargets[idx];
    if (onProgress) {
      onProgress({
        currentModule: `تصفير سحابة: ${target.label}`,
        percent: Math.round(((idx + 1) / wipeTargets.length) * 100),
      });
    }
    try {
      const q = buildModuleQuery(target.collectionName, user);
      const snap = await getDocs(q);
      if (!snap.empty) {
        const docs = snap.docs;
        for (let i = 0; i < docs.length; i += MAX_BATCH_OPS) {
          const slice = docs.slice(i, i + MAX_BATCH_OPS);
          const batch = writeBatch(db);
          slice.forEach(d => batch.delete(d.ref));
          await batch.commit();
          deletedDocs += slice.length;
        }
      }
      remoteMetaByModule.delete(target.collectionName);
      collectionsCleared++;
    } catch (err) {
      if (isQuotaExceededError(err)) {
        markFirestoreQuotaBlocked();
        throw err;
      }
      console.warn(`Cloud wipe skipped for ${target.collectionName}:`, err);
    }
  }

  saveStoredSyncMeta({
    lastSyncAt: new Date().toISOString(),
    resetAt: new Date().toISOString(),
    skipAutoPullAfterReset: false,
  });

  return { deletedDocs, collectionsCleared };
}

/**
 * Bidirectional sync for the AI Brain's dedicated rule collection (/aiBrainRules) & snapshot (/aiBrainSnapshots).
 */
export async function syncBrainDatabaseWithFirestore(user: User): Promise<{
  pushedCount: number;
  pulledCount: number;
  cloudRulesCount: number;
}> {
  if (!user.emailVerified || isFirestoreQuotaBlocked()) {
    return { pushedCount: 0, pulledCount: 0, cloudRulesCount: 0 };
  }

  const rulesQ = buildModuleQuery('aiBrainRules', user);
  const remoteRulesMeta = new Map<string, RemoteDocMeta>();
  const remoteRules: BrainKnowledgeRule[] = [];

  try {
    const snap = await getDocs(rulesQ);
    snap.forEach(d => {
      const data = d.data();
      remoteRulesMeta.set(d.id, {
        id: d.id,
        ownerId: data.ownerId,
        createdAt: data.createdAt,
        recordUpdatedAt: data.recordUpdatedAt,
      });
      remoteRules.push({
        id: data.id || d.id,
        instructionText: data.instructionText || '',
        keywords: Array.isArray(data.keywords) ? data.keywords : [],
        targetCategory: data.targetCategory || 'traveler',
        ruleType: data.ruleType || 'routing',
        isFoundational: Boolean(data.isFoundational),
        enabled: data.enabled !== false,
        hits: Number(data.hits) || 0,
        confidence: Number(data.confidence) || 90,
        createdAt: data.recordUpdatedAt || new Date().toISOString(),
        updatedAt: data.recordUpdatedAt || new Date().toISOString(),
      });
    });
  } catch (err) {
    handleAndCheckQuota(err, OperationType.LIST, 'aiBrainRules');
  }

  const snapshotDocId = sanitizeFirestoreId(`brain_${user.uid}`, 'brain');
  let remoteSnapshotMeta: RemoteDocMeta | null = null;
  let remotePayload: Record<string, any> = {};

  try {
    const snapDoc = await getDoc(doc(db, 'aiBrainSnapshots', snapshotDocId));
    if (snapDoc.exists()) {
      const sdata = snapDoc.data();
      remoteSnapshotMeta = {
        id: snapDoc.id,
        ownerId: sdata.ownerId,
        createdAt: sdata.createdAt,
        recordUpdatedAt: sdata.recordUpdatedAt,
      };
      remotePayload = sdata.payload && typeof sdata.payload === 'object' ? sdata.payload : {};
    }
  } catch (err) {
    handleAndCheckQuota(err, OperationType.GET, `aiBrainSnapshots/${snapshotDocId}`);
  }

  const localBeforeRules = brain.getAllKnowledgeRules().length;
  const mergedRemote = brain.mergeRemoteBrainSnapshot(remotePayload, remoteRules);
  const pulledCount = mergedRemote ? Math.max(1, remoteRules.length + (Object.keys(remotePayload).length ? 1 : 0)) : 0;

  const { knowledgeVersion, rules, snapshotPayload } = brain.getBrainSnapshotForCloud();
  const toPushRules: { id: string; docData: Record<string, any> }[] = [];

  for (const rule of rules) {
    const rid = sanitizeFirestoreId(rule.id, 'rule');
    const meta = remoteRulesMeta.get(rid);
    if (meta) {
      if (meta.recordUpdatedAt && rule.updatedAt && meta.recordUpdatedAt === rule.updatedAt) {
        continue;
      }
      toPushRules.push({
        id: rid,
        docData: buildFirestoreBrainRuleDoc({ ...rule, id: rid }, meta.ownerId || user.uid, {
          isUpdate: true,
          existingCreatedAt: meta.createdAt,
        }),
      });
    } else {
      toPushRules.push({
        id: rid,
        docData: buildFirestoreBrainRuleDoc({ ...rule, id: rid }, user.uid, { isUpdate: false }),
      });
    }
  }

  for (let i = 0; i < toPushRules.length; i += MAX_BATCH_OPS) {
    const slice = toPushRules.slice(i, i + MAX_BATCH_OPS);
    const batch = writeBatch(db);
    for (const item of slice) {
      batch.set(doc(db, 'aiBrainRules', item.id), item.docData);
    }
    try {
      await batch.commit();
    } catch (err) {
      handleAndCheckQuota(err, OperationType.WRITE, 'aiBrainRules');
    }
  }

  const snapDocData = buildFirestoreBrainSnapshotDoc(
    snapshotDocId,
    knowledgeVersion,
    snapshotPayload,
    remoteSnapshotMeta?.ownerId || user.uid,
    {
      isUpdate: Boolean(remoteSnapshotMeta),
      existingCreatedAt: remoteSnapshotMeta?.createdAt,
    }
  );

  try {
    await setDoc(doc(db, 'aiBrainSnapshots', snapshotDocId), snapDocData);
  } catch (err) {
    handleAndCheckQuota(err, OperationType.WRITE, `aiBrainSnapshots/${snapshotDocId}`);
  }

  const pushedCount = toPushRules.length + 1;
  return {
    pushedCount,
    pulledCount: mergedRemote ? Math.max(pulledCount, brain.getAllKnowledgeRules().length - localBeforeRules + 1) : 0,
    cloudRulesCount: Math.max(remoteRulesMeta.size, rules.length),
  };
}

/**
 * Push a single modified storageKey to Firestore in chunked batches (used by debounced auto-sync).
 */
export async function pushSingleStorageKeyToFirestore(user: User, storageKey: string): Promise<number> {
  if (!user.emailVerified || isFirestoreQuotaBlocked()) return 0;
  if (storageKey === 'sovereign_ai_brain_memory') {
    const res = await syncBrainDatabaseWithFirestore(user);
    return res.pushedCount;
  }
  const desc = SYNC_MODULES.find(m => m.storageKey === storageKey);
  if (!desc) return 0;

  const isBootstrap = user.email === BOOTSTRAP_ADMIN_EMAIL;
  let existingMetaMap = remoteMetaByModule.get(desc.collectionName);

  if (!existingMetaMap) {
    existingMetaMap = new Map<string, RemoteDocMeta>();
    const q = buildModuleQuery(desc.collectionName, user);
    try {
      const snap = await getDocs(q);
      snap.forEach(d => {
        const data = d.data();
        existingMetaMap!.set(d.id, {
          id: d.id,
          ownerId: data.ownerId,
          createdAt: data.createdAt,
          recordUpdatedAt: data.recordUpdatedAt,
          status: data.status,
        });
      });
      remoteMetaByModule.set(desc.collectionName, existingMetaMap);
    } catch (err) {
      handleAndCheckQuota(err, OperationType.LIST, desc.collectionName);
    }
  }

  const localList = readLocalRecords(desc.storageKey);
  const sourceForPush = desc.kind === 'auditLogs' ? localList.slice(0, 100) : localList;
  const toPush: { id: string; docData: Record<string, any> }[] = [];

  for (const rec of sourceForPush) {
    const docId = sanitizeFirestoreId(rec.id, desc.collectionName.slice(0, 4));
    const remoteMeta = existingMetaMap.get(docId);
    if (desc.kind === 'auditLogs' && remoteMeta) continue;

    if (remoteMeta) {
      const localStamp = String(rec.updatedAt || rec.createdAt || '');
      if (remoteMeta.recordUpdatedAt && localStamp && remoteMeta.recordUpdatedAt === localStamp) continue;
      if (!isBootstrap) {
        if (desc.kind === 'reports' && (remoteMeta.status === 'معتمد' || remoteMeta.status === 'مرفوض')) continue;
        if (desc.kind === 'seizures' && remoteMeta.status === 'تم التسليم') continue;
      }
      toPush.push({
        id: docId,
        docData: buildDocForDescriptor(desc, { ...rec, id: docId }, remoteMeta.ownerId || user.uid, {
          isUpdate: true,
          existingCreatedAt: remoteMeta.createdAt,
        }),
      });
    } else {
      toPush.push({
        id: docId,
        docData: buildDocForDescriptor(desc, { ...rec, id: docId }, user.uid, { isUpdate: false }),
      });
    }
  }

  for (let i = 0; i < toPush.length; i += MAX_BATCH_OPS) {
    const slice = toPush.slice(i, i + MAX_BATCH_OPS);
    const batch = writeBatch(db);
    for (const item of slice) {
      batch.set(doc(db, desc.collectionName, item.id), item.docData);
    }
    try {
      await batch.commit();
      for (const item of slice) {
        existingMetaMap.set(item.id, {
          id: item.id,
          ownerId: item.docData.ownerId || user.uid,
          createdAt: item.docData.createdAt,
          recordUpdatedAt: item.docData.recordUpdatedAt,
          status: item.docData.status,
        });
      }
    } catch (err) {
      handleAndCheckQuota(err, OperationType.WRITE, desc.collectionName);
    }
  }

  return toPush.length;
}

/**
 * Attaches real-time onSnapshot listeners ONLY when authenticated, verified, and quota is not exhausted.
 * Every listener includes an explicit error callback delegating to handleFirestoreError and tears down cleanly on quota exhaustion.
 */
export function subscribeToRealtimeCoreModules(
  user: User,
  onRemoteDelta: (collectionName: string, pulledCount: number) => void,
  onListenerError: (err: Error) => void
): () => void {
  if (!user.emailVerified || isFirestoreQuotaBlocked()) return () => {};

  const realtimeDescs = SYNC_MODULES.filter(m =>
    ['travelers', 'reports', 'mofaRequests', 'seizures'].includes(m.collectionName)
  );
  const unsubs: Unsubscribe[] = [];
  let tornDown = false;

  const teardownAll = () => {
    if (tornDown) return;
    tornDown = true;
    unsubs.forEach(u => {
      try {
        u();
      } catch {
        // ignore unsubscribe errors
      }
    });
  };

  for (const desc of realtimeDescs) {
    const q = buildModuleQuery(desc.collectionName, user);
    const unsub = onSnapshot(
      q,
      snapshot => {
        if (tornDown || snapshot.metadata.hasPendingWrites || snapshot.empty) return;
        const metaMap = remoteMetaByModule.get(desc.collectionName) || new Map<string, RemoteDocMeta>();
        const cloudRecords: Record<string, any>[] = [];
        snapshot.forEach(d => {
          const data = d.data();
          metaMap.set(d.id, {
            id: d.id,
            ownerId: data.ownerId,
            createdAt: data.createdAt,
            recordUpdatedAt: data.recordUpdatedAt,
            status: data.status,
          });
          cloudRecords.push(extractDomainRecordFromDocData(desc, data));
        });
        remoteMetaByModule.set(desc.collectionName, metaMap);
        const localList = readLocalRecords(desc.storageKey);
        const { merged, pulledDelta } = mergeLocalAndCloudRecords(localList, cloudRecords);
        if (pulledDelta > 0) {
          kvSet(desc.storageKey, JSON.stringify(merged), { silentSync: true });
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent(SOVEREIGN_DATA_UPDATED_EVENT, { detail: { source: 'firebase_realtime' } }));
          }
          onRemoteDelta(desc.collectionName, pulledDelta);
        }
      },
      error => {
        const isQuota = isQuotaExceededError(error);
        if (isQuota) {
          markFirestoreQuotaBlocked();
          teardownAll();
        }
        try {
          handleFirestoreError(error, OperationType.GET, desc.collectionName);
        } catch (wrapped) {
          onListenerError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }
    );
    unsubs.push(unsub);
  }

  return teardownAll;
}
