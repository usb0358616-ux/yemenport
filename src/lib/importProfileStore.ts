import { kvGet, kvSet } from './sovereignStorageBackend';
import { normalizeArabic } from './arabicTextUtils';
import type { UnifiedImportCategory } from './unifiedImportHub';

export interface BatchImportDefaults {
  defaultPort?: string;
  defaultAgency?: string;
  defaultCountry?: string;
  defaultEntryDate?: string;
  defaultOfficer?: string;
  defaultSponsorName?: string;
}

export interface ImportProfile {
  id: string;
  name: string;
  category: UnifiedImportCategory;
  headerRowIndex: number;
  headerSignature: string[];
  columnMappings: Record<string, string>;
  batchDefaults?: BatchImportDefaults;
  useCount: number;
  createdAt: string;
  updatedAt: string;
}

const PROFILES_STORAGE_KEY = 'sovereign_import_profiles_v1';

function normalizeHeaderToken(h: string): string {
  return normalizeArabic(String(h || ''))
    .toLowerCase()
    .replace(/[\s_\-\.\/:：#()]+/g, ' ')
    .trim();
}

export function getImportProfiles(): ImportProfile[] {
  try {
    const raw = kvGet(PROFILES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveAllProfiles(profiles: ImportProfile[]): void {
  kvSet(PROFILES_STORAGE_KEY, JSON.stringify(profiles.slice(0, 60)));
}

export function saveImportProfile(input: {
  id?: string;
  name: string;
  category: UnifiedImportCategory;
  headerRowIndex: number;
  headers: string[];
  columnMappings: Record<string, string>;
  batchDefaults?: BatchImportDefaults;
}): ImportProfile {
  const existing = getImportProfiles();
  const now = new Date().toISOString();
  const cleanName = input.name.trim() || `قالب ${input.category}`;
  const cleanSignature = Array.from(
    new Set(input.headers.map(h => h.trim()).filter(Boolean))
  );

  const matchIdx = input.id
    ? existing.findIndex(p => p.id === input.id)
    : existing.findIndex(p => normalizeArabic(p.name).toLowerCase() === normalizeArabic(cleanName).toLowerCase());

  if (matchIdx >= 0) {
    const updated: ImportProfile = {
      ...existing[matchIdx],
      name: cleanName,
      category: input.category,
      headerRowIndex: input.headerRowIndex,
      headerSignature: cleanSignature,
      columnMappings: { ...input.columnMappings },
      batchDefaults: input.batchDefaults ? { ...input.batchDefaults } : existing[matchIdx].batchDefaults,
      useCount: (existing[matchIdx].useCount || 0) + 1,
      updatedAt: now
    };
    const next = [...existing];
    next[matchIdx] = updated;
    saveAllProfiles(next);
    return updated;
  }

  const created: ImportProfile = {
    id: `prof-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    category: input.category,
    headerRowIndex: input.headerRowIndex,
    headerSignature: cleanSignature,
    columnMappings: { ...input.columnMappings },
    batchDefaults: input.batchDefaults ? { ...input.batchDefaults } : undefined,
    useCount: 1,
    createdAt: now,
    updatedAt: now
  };
  saveAllProfiles([created, ...existing]);
  return created;
}

export function deleteImportProfile(id: string): ImportProfile[] {
  const next = getImportProfiles().filter(p => p.id !== id);
  saveAllProfiles(next);
  return next;
}

export function incrementProfileUsage(id: string): void {
  const existing = getImportProfiles();
  const idx = existing.findIndex(p => p.id === id);
  if (idx >= 0) {
    existing[idx] = {
      ...existing[idx],
      useCount: (existing[idx].useCount || 0) + 1,
      updatedAt: new Date().toISOString()
    };
    saveAllProfiles(existing);
  }
}

/**
 * يبحث عن أفضل قالب محفوظ يطابق أعمدة الملف الحالي بنسبة تشابه >= 60%.
 */
export function findMatchingImportProfile(headers: string[]): { profile: ImportProfile; score: number } | null {
  const profiles = getImportProfiles();
  if (profiles.length === 0 || headers.length === 0) return null;

  const incomingSet = new Set(headers.map(normalizeHeaderToken).filter(Boolean));
  if (incomingSet.size === 0) return null;

  let best: { profile: ImportProfile; score: number } | null = null;

  for (const profile of profiles) {
    const sigTokens = (profile.headerSignature || []).map(normalizeHeaderToken).filter(Boolean);
    if (sigTokens.length === 0) continue;

    let overlap = 0;
    for (const tok of sigTokens) {
      if (incomingSet.has(tok)) overlap++;
    }

    const score = overlap / Math.max(sigTokens.length, incomingSet.size);
    if (score >= 0.6 && (!best || score > best.score)) {
      best = { profile, score };
    }
  }

  return best;
}
