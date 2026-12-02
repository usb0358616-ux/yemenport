import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, Auth } from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDocFromServer,
  Firestore,
  serverTimestamp
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIREBASE_DATABASE_ID = firebaseConfig.firestoreDatabaseId;
export const BOOTSTRAP_ADMIN_EMAIL = 'saddamm2006@gmail.com';
export const FIRESTORE_PRICING_URL = 'https://firebase.google.com/pricing#cloud-firestore';
export const FIRESTORE_UPGRADE_URL = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/firestore/databases/${FIREBASE_DATABASE_ID}/data?openUpgradeDialog=true`;

export const app: FirebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const db: Firestore = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth: Auth = getAuth(app);

export const googleProvider = new GoogleAuthProvider();
const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/forms.body',
  'https://www.googleapis.com/auth/forms.responses.readonly'
];
WORKSPACE_SCOPES.forEach(scope => googleProvider.addScope(scope));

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

export function isQuotaExceededError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? '');
  const lower = msg.toLowerCase();
  return (
    lower.includes('resource-exhausted') ||
    lower.includes('quota limit exceeded') ||
    lower.includes('quota exceeded') ||
    lower.includes('free daily read units')
  );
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
        auth.currentUser?.providerData?.map(provider => ({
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

export interface ConnectionCheckResult {
  ok: boolean;
  offline: boolean;
  quotaExceeded?: boolean;
  error?: string;
}

export async function testConnection(): Promise<ConnectionCheckResult> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { ok: true, offline: false, quotaExceeded: false };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    const isOffline = msg.includes('the client is offline');
    const quotaExceeded = isQuotaExceededError(error);
    if (isOffline) {
      console.error('Please check your Firebase configuration.');
    }
    return {
      ok: false,
      offline: isOffline,
      quotaExceeded,
      error: msg
    };
  }
}

/**
 * Schema bounds synchronized verbatim with firebase-blueprint.json & firestore.rules
 */
export const BLUEPRINT_LIMITS = {
  ID_PATTERN: /^[a-zA-Z0-9_\-]+$/,
  MAX_ID_LEN: 128,
  TRAVELER_FULLNAME: 220,
  TRAVELER_PART: 80,
  ID_NUMBER: 64,
  COUNTRY: 100,
  GOVERNORATE: 100,
  DESTINATION: 160,
  VISIT_REASON: 240,
  VETTING_RESULT: 240,
  STATUS: 100,
  PROFESSION: 120,
  AGENCY: 160,
  CENTER: 160,
  DATE_STR: 32,
  ADDITIONAL_INFO: 4000,
  REPORT_TITLE: 280,
  REPORT_DESC: 8000,
  AUTHORITY: 240,
  ORGANIZATION: 240,
  MEMO_NUMBER: 120,
  AUDIT_DETAILS: 2000,
  CHUNK_DATA_SLICE: 700_000,
  MAX_FIRESTORE_STRING_IN_PAYLOAD: 48_000,
};

export function sanitizeFirestoreId(rawId: string | undefined, fallbackPrefix = 'rec'): string {
  const raw = String(rawId || '').trim();
  if (raw && raw.length <= BLUEPRINT_LIMITS.MAX_ID_LEN && BLUEPRINT_LIMITS.ID_PATTERN.test(raw)) {
    return raw;
  }
  const asciiSafe = raw
    .replace(/[^a-zA-Z0-9_\-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  // Deterministic short hash suffix to avoid collisions if Arabic/special chars were stripped
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hex = (hash >>> 0).toString(36);
  const base = asciiSafe ? `${asciiSafe.slice(0, 96)}_${hex}` : `${fallbackPrefix}_${hex}`;
  return base.slice(0, BLUEPRINT_LIMITS.MAX_ID_LEN);
}

export function clampStr(value: unknown, maxLen: number, fallback = ''): string {
  const s = value === undefined || value === null ? fallback : String(value).trim();
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

/**
 * Strips undefined values and oversized inline blobs (> 48KB) so every Firestore document
 * safely remains well below Firestore's 1 MiB document size ceiling.
 */
export function sanitizePayloadMap(
  input: Record<string, any>,
  extractedBlobs?: { fieldPath: string; value: string }[]
): Record<string, any> {
  const clean: Record<string, any> = {};
  for (const [k, v] of Object.entries(input || {})) {
    if (v === undefined) continue;
    if (typeof v === 'string') {
      if (v.length > BLUEPRINT_LIMITS.MAX_FIRESTORE_STRING_IN_PAYLOAD) {
        if (extractedBlobs) {
          extractedBlobs.push({ fieldPath: k, value: v });
        }
        continue;
      }
      clean[k] = v;
    } else if (typeof v === 'number') {
      if (Number.isFinite(v)) clean[k] = v;
    } else if (typeof v === 'boolean' || v === null) {
      clean[k] = v;
    } else if (Array.isArray(v)) {
      const compactArr: any[] = [];
      for (let i = 0; i < Math.min(v.length, 300); i++) {
        const item = v[i];
        if (typeof item === 'string') {
          if (item.length > BLUEPRINT_LIMITS.MAX_FIRESTORE_STRING_IN_PAYLOAD) {
            if (extractedBlobs) extractedBlobs.push({ fieldPath: `${k}[${i}]`, value: item });
          } else {
            compactArr.push(item);
          }
        } else if (item && typeof item === 'object' && !Array.isArray(item)) {
          compactArr.push(sanitizePayloadMap(item, extractedBlobs));
        } else if (typeof item === 'number' || typeof item === 'boolean') {
          compactArr.push(item);
        }
      }
      clean[k] = compactArr;
    } else if (typeof v === 'object') {
      clean[k] = sanitizePayloadMap(v, extractedBlobs);
    }
  }
  return clean;
}

export function buildFirestoreTravelerDoc(
  record: Record<string, any>,
  ownerId: string,
  options?: { isUpdate?: boolean; existingCreatedAt?: any; attachmentBatchId?: string }
): Record<string, any> {
  const id = sanitizeFirestoreId(record.id, 'trv');
  const fullName = clampStr(
    record.fullName ||
      [record.firstName, record.secondName, record.thirdName, record.fourthName, record.lastName]
        .filter(Boolean)
        .join(' ') ||
      record.passportName ||
      'مسافر',
    BLUEPRINT_LIMITS.TRAVELER_FULLNAME,
    'مسافر'
  );
  const travelAllowed = record.travelAllowed === 'لا' ? 'لا' : 'نعم';
  const docData: Record<string, any> = {
    id,
    ownerId,
    fullName,
    firstName: clampStr(record.firstName, BLUEPRINT_LIMITS.TRAVELER_PART),
    secondName: clampStr(record.secondName, BLUEPRINT_LIMITS.TRAVELER_PART),
    thirdName: clampStr(record.thirdName, BLUEPRINT_LIMITS.TRAVELER_PART),
    fourthName: clampStr(record.fourthName, BLUEPRINT_LIMITS.TRAVELER_PART),
    lastName: clampStr(record.lastName, BLUEPRINT_LIMITS.TRAVELER_PART),
    idNumber: clampStr(record.idNumber || '', BLUEPRINT_LIMITS.ID_NUMBER),
    idType: clampStr(record.idType || 'جواز', 64),
    country: clampStr(record.country || 'اليمن', BLUEPRINT_LIMITS.COUNTRY),
    governorate: clampStr(record.governorate || '', BLUEPRINT_LIMITS.GOVERNORATE),
    destination: clampStr(record.destination || '', BLUEPRINT_LIMITS.DESTINATION),
    visitReason: clampStr(record.visitReason || '', BLUEPRINT_LIMITS.VISIT_REASON),
    travelAllowed,
    vettingResult: clampStr(record.vettingResult || '', BLUEPRINT_LIMITS.VETTING_RESULT),
    status: clampStr(record.status || '', BLUEPRINT_LIMITS.STATUS),
    passportName: clampStr(record.passportName || '', BLUEPRINT_LIMITS.TRAVELER_FULLNAME),
    passportStatus: clampStr(record.passportStatus || '', 80),
    profession: clampStr(record.profession || '', BLUEPRINT_LIMITS.PROFESSION),
    placeOfIssue: clampStr(record.placeOfIssue || '', 120),
    birthDate: clampStr(record.birthDate || '', BLUEPRINT_LIMITS.DATE_STR),
    issueDate: clampStr(record.issueDate || '', BLUEPRINT_LIMITS.DATE_STR),
    expiryDate: clampStr(record.expiryDate || '', BLUEPRINT_LIMITS.DATE_STR),
    gender: clampStr(record.gender || '', 32),
    agency: clampStr(record.agency || '', BLUEPRINT_LIMITS.AGENCY),
    center: clampStr(record.center || '', BLUEPRINT_LIMITS.CENTER),
    serialNumber: clampStr(record.serialNumber || '', 64),
    receiveDate: clampStr(record.receiveDate || '', BLUEPRINT_LIMITS.DATE_STR),
    exitDate: clampStr(record.exitDate || '', BLUEPRINT_LIMITS.DATE_STR),
    additionalInfo: clampStr(record.additionalInfo || '', BLUEPRINT_LIMITS.ADDITIONAL_INFO),
    payload: sanitizePayloadMap(record),
    recordUpdatedAt: clampStr(record.updatedAt || record.createdAt || new Date().toISOString(), 64),
    createdAt: options?.isUpdate && options.existingCreatedAt ? options.existingCreatedAt : serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (options?.attachmentBatchId) {
    docData.attachmentBatchId = clampStr(options.attachmentBatchId, BLUEPRINT_LIMITS.MAX_ID_LEN);
  }
  return docData;
}

export function buildFirestoreReportDoc(
  record: Record<string, any>,
  ownerId: string,
  options?: { isUpdate?: boolean; existingCreatedAt?: any; attachmentBatchId?: string }
): Record<string, any> {
  const id = sanitizeFirestoreId(record.id, 'rep');
  const validStatuses = ['جديد', 'قيد التحقيق', 'معتمد', 'مرفوض'];
  const status = validStatuses.includes(record.status) ? record.status : 'جديد';
  const linkedTravelerIds = Array.isArray(record.linkedTravelerIds)
    ? record.linkedTravelerIds
        .slice(0, 200)
        .map((tid: unknown) => clampStr(tid, BLUEPRINT_LIMITS.MAX_ID_LEN))
        .filter(Boolean)
    : [];
  const docData: Record<string, any> = {
    id,
    ownerId,
    title: clampStr(record.title || 'بلاغ أمني', BLUEPRINT_LIMITS.REPORT_TITLE, 'بلاغ أمني'),
    description: clampStr(record.description || '', BLUEPRINT_LIMITS.REPORT_DESC),
    type: clampStr(record.type || 'إداري', 120),
    status,
    priority: clampStr(record.priority || 'عادي', 40),
    autoNumber: clampStr(record.autoNumber || '', 64),
    reportDate: clampStr(record.reportDate || '', BLUEPRINT_LIMITS.DATE_STR),
    sendingAuthority: clampStr(record.sendingAuthority || '', BLUEPRINT_LIMITS.AUTHORITY),
    linkedTravelerIds,
    payload: sanitizePayloadMap(record),
    recordUpdatedAt: clampStr(record.updatedAt || record.createdAt || new Date().toISOString(), 64),
    createdAt: options?.isUpdate && options.existingCreatedAt ? options.existingCreatedAt : serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (options?.attachmentBatchId) {
    docData.attachmentBatchId = clampStr(options.attachmentBatchId, BLUEPRINT_LIMITS.MAX_ID_LEN);
  }
  return docData;
}

export function buildFirestoreMofaDoc(
  record: Record<string, any>,
  ownerId: string,
  options?: { isUpdate?: boolean; existingCreatedAt?: any; attachmentBatchId?: string }
): Record<string, any> {
  const id = sanitizeFirestoreId(record.id, 'mofa');
  const docData: Record<string, any> = {
    id,
    ownerId,
    memoNumber: clampStr(record.memoNumber || id, BLUEPRINT_LIMITS.MEMO_NUMBER, id),
    memoDate: clampStr(record.memoDate || '', 40),
    organization: clampStr(record.organization || 'جهة دولية', BLUEPRINT_LIMITS.ORGANIZATION, 'جهة دولية'),
    organizationType: clampStr(record.organizationType || '', 120),
    requestType: clampStr(record.requestType || '', 120),
    approvalStatus: clampStr(record.approvalStatus || 'قيد الفحص', 80, 'قيد الفحص'),
    securityClearanceStatus: clampStr(record.securityClearanceStatus || 'بانتظار الفحص', 80),
    beneficiariesCount: Array.isArray(record.beneficiaries)
      ? Math.min(record.beneficiaries.length, 50000)
      : 0,
    payload: sanitizePayloadMap(record),
    recordUpdatedAt: clampStr(record.updatedAt || record.createdAt || new Date().toISOString(), 64),
    createdAt: options?.isUpdate && options.existingCreatedAt ? options.existingCreatedAt : serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (options?.attachmentBatchId) {
    docData.attachmentBatchId = clampStr(options.attachmentBatchId, BLUEPRINT_LIMITS.MAX_ID_LEN);
  }
  return docData;
}

export function buildFirestoreSeizureDoc(
  record: Record<string, any>,
  ownerId: string,
  options?: { isUpdate?: boolean; existingCreatedAt?: any; attachmentBatchId?: string }
): Record<string, any> {
  const id = sanitizeFirestoreId(record.id, 'sz');
  const docData: Record<string, any> = {
    id,
    ownerId,
    recordNumber: clampStr(record.recordNumber || id, BLUEPRINT_LIMITS.MEMO_NUMBER, id),
    travelerName: clampStr(record.travelerName || 'غير محدد', BLUEPRINT_LIMITS.TRAVELER_FULLNAME, 'غير محدد'),
    passportNumber: clampStr(record.passportNumber || '', BLUEPRINT_LIMITS.ID_NUMBER),
    nationality: clampStr(record.nationality || 'اليمن', BLUEPRINT_LIMITS.COUNTRY),
    seizurePort: clampStr(record.seizurePort || '', BLUEPRINT_LIMITS.CENTER),
    seizureDate: clampStr(record.seizureDate || '', 40),
    status: clampStr(record.status || 'جديد', 80, 'جديد'),
    payload: sanitizePayloadMap(record),
    recordUpdatedAt: clampStr(record.updatedAt || record.createdAt || new Date().toISOString(), 64),
    createdAt: options?.isUpdate && options.existingCreatedAt ? options.existingCreatedAt : serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (options?.attachmentBatchId) {
    docData.attachmentBatchId = clampStr(options.attachmentBatchId, BLUEPRINT_LIMITS.MAX_ID_LEN);
  }
  return docData;
}

export function buildFirestoreSovereignDoc(
  moduleKey: string,
  record: Record<string, any>,
  ownerId: string,
  options?: { isUpdate?: boolean; existingCreatedAt?: any; attachmentBatchId?: string }
): Record<string, any> {
  const id = sanitizeFirestoreId(record.id, moduleKey.slice(0, 4));
  const primaryTitle = clampStr(
    record.fullName ||
      record.companyName ||
      record.delegationName ||
      record.applicantName ||
      record.subject ||
      record.driverName ||
      record.name ||
      record.fileNumber ||
      id,
    280,
    id
  );
  const identifier = clampStr(
    record.fileNumber ||
      record.unhcrNumber ||
      record.residenceNumber ||
      record.permitCode ||
      record.licenseNumber ||
      record.caseNumber ||
      record.incomingOutgoingNumber ||
      record.plateNumber ||
      record.militaryNumber ||
      record.passportNumber ||
      '',
    120
  );
  const status = clampStr(
    record.status ||
      record.deportationStatus ||
      record.permitStatus ||
      record.securityClearanceStatus ||
      record.approvalStatus ||
      'نشط',
    100
  );
  const docData: Record<string, any> = {
    id,
    ownerId,
    moduleKey,
    primaryTitle,
    identifier,
    status,
    payload: sanitizePayloadMap(record),
    recordUpdatedAt: clampStr(record.updatedAt || record.createdAt || new Date().toISOString(), 64),
    createdAt: options?.isUpdate && options.existingCreatedAt ? options.existingCreatedAt : serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (options?.attachmentBatchId) {
    docData.attachmentBatchId = clampStr(options.attachmentBatchId, BLUEPRINT_LIMITS.MAX_ID_LEN);
  }
  return docData;
}

export function buildFirestoreAuditLogDoc(
  record: Record<string, any>,
  ownerId: string
): Record<string, any> {
  const id = sanitizeFirestoreId(record.id, 'log');
  return {
    id,
    ownerId,
    timestamp: clampStr(record.timestamp || new Date().toISOString(), 64, new Date().toISOString()),
    officerUsername: clampStr(record.officerUsername || 'system', 120, 'system'),
    officerName: clampStr(record.officerName || 'ضابط النظام', 180),
    officerRole: clampStr(record.officerRole || 'ضابط منفذ', 100),
    portOrDepartment: clampStr(record.portOrDepartment || 'المركز الرئيسي', 200),
    action: clampStr(record.action || 'تعديل', 80, 'تعديل'),
    targetModule: clampStr(record.targetModule || 'الأمان والصلاحيات', 120, 'الأمان والصلاحيات'),
    targetRecordId: clampStr(record.targetRecordId || '', 128),
    details: clampStr(record.details || 'عملية نظامية', BLUEPRINT_LIMITS.AUDIT_DETAILS, 'عملية نظامية'),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

export function buildFirestoreBrainRuleDoc(
  rule: Record<string, any>,
  ownerId: string,
  options?: { isUpdate?: boolean; existingCreatedAt?: any }
): Record<string, any> {
  const id = sanitizeFirestoreId(rule.id, 'rule');
  const allowedTypes = ['routing', 'extraction', 'validation', 'translation', 'handwriting'];
  const ruleType = allowedTypes.includes(rule.ruleType) ? rule.ruleType : 'routing';
  const keywords = Array.isArray(rule.keywords)
    ? rule.keywords.map((k: any) => clampStr(k, 80)).filter(Boolean).slice(0, 40)
    : [];
  const rawConf = Number(rule.confidence);
  const confidence = Number.isFinite(rawConf) ? Math.min(100, Math.max(0, rawConf)) : 90;
  const rawHits = Math.round(Number(rule.hits) || 0);
  const hits = Math.min(1000000, Math.max(0, rawHits));

  return {
    id,
    ownerId,
    instructionText: clampStr(rule.instructionText || 'قاعدة معرفة', 1000, 'قاعدة معرفة'),
    keywords,
    targetCategory: clampStr(rule.targetCategory || 'traveler', 80, 'traveler'),
    ruleType,
    isFoundational: Boolean(rule.isFoundational),
    enabled: rule.enabled !== false,
    hits,
    confidence,
    recordUpdatedAt: clampStr(rule.updatedAt || rule.createdAt || new Date().toISOString(), 64),
    createdAt: options?.isUpdate && options.existingCreatedAt ? options.existingCreatedAt : serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

export function buildFirestoreBrainSnapshotDoc(
  snapshotId: string,
  knowledgeVersion: number,
  snapshotPayload: Record<string, any>,
  ownerId: string,
  options?: { isUpdate?: boolean; existingCreatedAt?: any }
): Record<string, any> {
  const id = sanitizeFirestoreId(snapshotId, 'brain');
  const safeVersion = Math.min(1000000, Math.max(1, Math.round(Number(knowledgeVersion) || 1)));
  return {
    id,
    ownerId,
    knowledgeVersion: safeVersion,
    payload: sanitizePayloadMap(snapshotPayload),
    recordUpdatedAt: clampStr(new Date().toISOString(), 64),
    createdAt: options?.isUpdate && options.existingCreatedAt ? options.existingCreatedAt : serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

