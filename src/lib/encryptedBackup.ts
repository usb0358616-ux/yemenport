import { kvGet, kvSet } from './sovereignStorageBackend';
import { notifySovereignDataUpdated } from './unifiedImportHub';
import { addAuditLog } from './storage';

export interface EncryptedExchangeEnvelope {
  format: 'SOVEREIGN-MOI-EXCHANGE-V1';
  createdAt: string;
  sourcePlatform: 'web' | 'android';
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  cipher: 'AES-256-GCM';
  saltB64: string;
  ivB64: string;
  ciphertextB64: string;
  recordsSummary: Record<string, number>;
}

const BACKUP_KEYS = [
  'travelers',
  'reports',
  'mofa_visa_requests',
  'sovereign_seizures',
  'sovereign_migrants',
  'sovereign_refugees',
  'sovereign_foreigners',
  'sovereign_permits',
  'sovereign_companies',
  'sovereign_citizenship_cases',
  'sovereign_correspondence',
  'movements',
  'sovereign_port_officers',
  'pre_entry_permits',
  'qr_checkpoint_events',
  'sponsor_stay_controls',
  'held_passport_settlements',
  'officer_shift_roster',
  'sovereign_import_profiles_v1',
  'sovereign_audit_logs'
];

const LAST_ENCRYPTED_BACKUP_KEY = 'sovereign_last_encrypted_backup_at';
const PBKDF2_ITERATIONS = 120_000;

function getWebCrypto(): Crypto {
  if (typeof globalThis !== 'undefined' && globalThis.crypto && globalThis.crypto.subtle) {
    return globalThis.crypto;
  }
  throw new Error('واجهة التشفير WebCrypto غير متوفرة في هذه البيئة');
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function deriveAesKey(password: string, salt: Uint8Array, usage: KeyUsage[]): Promise<CryptoKey> {
  const cryptoObj = getWebCrypto();
  const passBytes = new TextEncoder().encode(password);
  const keyMaterial = await cryptoObj.subtle.importKey('raw', passBytes, 'PBKDF2', false, ['deriveKey']);
  const saltBuf = new Uint8Array(salt).buffer;
  return cryptoObj.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBuf,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256'
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    usage
  );
}

export function getLastEncryptedBackupAt(): string | null {
  return kvGet(LAST_ENCRYPTED_BACKUP_KEY);
}

export function isEncryptedBackupOverdue24h(): { overdue: boolean; hoursSince: number | null } {
  const raw = getLastEncryptedBackupAt();
  if (!raw) return { overdue: true, hoursSince: null };
  const ts = Date.parse(raw);
  if (isNaN(ts)) return { overdue: true, hoursSince: null };
  const hours = (Date.now() - ts) / (1000 * 60 * 60);
  return { overdue: hours >= 24, hoursSince: Math.round(hours) };
}

/**
 * إنشاء حزمة نسخ احتياطي وتبادل ميداني مشفرة بـ AES-256-GCM + PBKDF2
 * متوافقة بالكامل مع EncryptedExchangeManager في تطبيق الأندرويد.
 */
export async function buildEncryptedExchangeEnvelope(
  password: string
): Promise<EncryptedExchangeEnvelope> {
  if (!password || password.trim().length < 6) {
    throw new Error('يجب إدخال كلمة مرور لا تقل عن 6 أحرف لتشفير الحزمة');
  }

  const cryptoObj = getWebCrypto();
  const payloadData: Record<string, any[]> = {};
  const recordsSummary: Record<string, number> = {};

  for (const key of BACKUP_KEYS) {
    const raw = kvGet(key);
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        payloadData[key] = parsed;
        recordsSummary[key] = parsed.length;
      }
    } catch {
      // skip invalid entries
    }
  }

  const jsonString = JSON.stringify({
    exportedAt: new Date().toISOString(),
    version: 1,
    modules: payloadData
  });

  const salt = cryptoObj.getRandomValues(new Uint8Array(16));
  const iv = cryptoObj.getRandomValues(new Uint8Array(12));
  const aesKey = await deriveAesKey(password.trim(), salt, ['encrypt']);
  const encoded = new TextEncoder().encode(jsonString);
  const cipherBuffer = await cryptoObj.subtle.encrypt(
    { name: 'AES-GCM', iv: new Uint8Array(iv).buffer },
    aesKey,
    new Uint8Array(encoded).buffer
  );

  const nowIso = new Date().toISOString();
  kvSet(LAST_ENCRYPTED_BACKUP_KEY, nowIso);

  return {
    format: 'SOVEREIGN-MOI-EXCHANGE-V1',
    createdAt: nowIso,
    sourcePlatform: 'web',
    kdf: 'PBKDF2-SHA256',
    iterations: PBKDF2_ITERATIONS,
    cipher: 'AES-256-GCM',
    saltB64: bytesToBase64(salt),
    ivB64: bytesToBase64(iv),
    ciphertextB64: bytesToBase64(new Uint8Array(cipherBuffer)),
    recordsSummary
  };
}

/**
 * فك تشفير حزمة تبادل/نسخة احتياطية ودمج السجلات بدون حذف السجلات الموجودة (Merge by ID).
 */
export async function importEncryptedExchangeEnvelope(
  envelopeOrJson: string | EncryptedExchangeEnvelope,
  password: string
): Promise<{ totalMerged: number; moduleCounts: Record<string, number>; sourcePlatform: string }> {
  if (!password || password.trim().length < 6) {
    throw new Error('يرجى إدخال كلمة مرور فك التشفير');
  }

  const envelope: EncryptedExchangeEnvelope =
    typeof envelopeOrJson === 'string' ? JSON.parse(envelopeOrJson) : envelopeOrJson;

  if (!envelope || envelope.format !== 'SOVEREIGN-MOI-EXCHANGE-V1') {
    throw new Error('تنسيق الحزمة غير مدعوم أو الملف غير صالح');
  }

  const cryptoObj = getWebCrypto();
  const salt = base64ToBytes(envelope.saltB64);
  const iv = base64ToBytes(envelope.ivB64);
  const cipherBytes = base64ToBytes(envelope.ciphertextB64);

  const keyMaterial = await cryptoObj.subtle.importKey(
    'raw',
    new TextEncoder().encode(password.trim()),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  const aesKey = await cryptoObj.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: new Uint8Array(salt).buffer,
      iterations: envelope.iterations || PBKDF2_ITERATIONS,
      hash: 'SHA-256'
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );

  let plainBuf: ArrayBuffer;
  try {
    plainBuf = await cryptoObj.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(iv).buffer },
      aesKey,
      new Uint8Array(cipherBytes).buffer
    );
  } catch {
    throw new Error('كلمة المرور غير صحيحة أو تم العبث بمحتوى الحزمة المشفرة');
  }

  const decoded = JSON.parse(new TextDecoder().decode(plainBuf));
  const modules: Record<string, any[]> = decoded?.modules || {};

  let totalMerged = 0;
  const moduleCounts: Record<string, number> = {};

  for (const [key, incomingList] of Object.entries(modules)) {
    if (!BACKUP_KEYS.includes(key) || !Array.isArray(incomingList)) continue;
    let existingList: any[] = [];
    const existingRaw = kvGet(key);
    if (existingRaw) {
      try {
        const parsed = JSON.parse(existingRaw);
        if (Array.isArray(parsed)) existingList = parsed;
      } catch {
        existingList = [];
      }
    }

    const byId = new Map<string, any>();
    for (const item of existingList) {
      if (item && item.id) byId.set(String(item.id), item);
    }

    let mergedForKey = 0;
    for (const inc of incomingList) {
      if (!inc || !inc.id) continue;
      const id = String(inc.id);
      const cur = byId.get(id);
      if (!cur) {
        byId.set(id, inc);
        mergedForKey++;
      } else {
        const curTs = Date.parse(cur.updatedAt || cur.createdAt || '') || 0;
        const incTs = Date.parse(inc.updatedAt || inc.createdAt || '') || 0;
        if (incTs > curTs) {
          byId.set(id, { ...cur, ...inc });
          mergedForKey++;
        }
      }
    }

    if (mergedForKey > 0) {
      kvSet(key, JSON.stringify(Array.from(byId.values())));
      moduleCounts[key] = mergedForKey;
      totalMerged += mergedForKey;
    }
  }

  if (totalMerged > 0) {
    addAuditLog(
      'استيراد كشف',
      'الأمان والصلاحيات',
      `استيراد ودمج حزمة تبادل مشفرة (${envelope.sourcePlatform}) — ${totalMerged} سجل مدمج`
    );
    notifySovereignDataUpdated();
  }

  return {
    totalMerged,
    moduleCounts,
    sourcePlatform: envelope.sourcePlatform || 'unknown'
  };
}
