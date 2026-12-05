import { cleanArabicText, normalizeArabic } from './arabicTextUtils';
import { toWesternDigits } from './nameSanitizer';
import type { Traveler } from './types';

export interface IndexedTravelerSearchEngine {
  totalDocs: number;
  normalizedHaystackById: Map<string, string>;
  trigramBuckets: Map<string, Set<string>>;
  exactIdBucket: Map<string, Set<string>>;
}

export function normalizeSearchQuery(raw: string): string {
  return normalizeArabic(cleanArabicText(toWesternDigits(String(raw || ''))))
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTrigrams(text: string): string[] {
  const compact = text.replace(/\s+/g, '');
  if (compact.length <= 3) return compact ? [compact] : [];
  const out: string[] = [];
  for (let i = 0; i <= compact.length - 3; i++) {
    out.push(compact.slice(i, i + 3));
  }
  return out;
}

/**
 * بناء فهرس بحث مقلوب ثلاثي المقاطع (Trigram Inverted Index)
 * يسرّع البحث في عشرات الآلاف من المسافرين دون مسح خطي متكرر.
 */
export function buildTravelerSearchIndex(travelers: Traveler[]): IndexedTravelerSearchEngine {
  const normalizedHaystackById = new Map<string, string>();
  const trigramBuckets = new Map<string, Set<string>>();
  const exactIdBucket = new Map<string, Set<string>>();

  for (const t of travelers) {
    const id = String(t.id);
    const searchable = normalizeSearchQuery(
      [
        t.firstName,
        t.secondName,
        t.thirdName,
        t.fourthName,
        t.lastName,
        t.passportName,
        t.idNumber,
        t.nationalId,
        t.agency,
        t.sponsorName,
        t.returnReason,
        t.center,
        t.destination
      ]
        .filter(Boolean)
        .join(' ')
    );

    normalizedHaystackById.set(id, searchable);

    const normIdNum = normalizeSearchQuery(t.idNumber || '').replace(/\s+/g, '');
    if (normIdNum) {
      let idSet = exactIdBucket.get(normIdNum);
      if (!idSet) {
        idSet = new Set();
        exactIdBucket.set(normIdNum, idSet);
      }
      idSet.add(id);
    }

    const seenTrigrams = new Set(extractTrigrams(searchable));
    for (const tri of seenTrigrams) {
      let bucket = trigramBuckets.get(tri);
      if (!bucket) {
        bucket = new Set();
        trigramBuckets.set(tri, bucket);
      }
      bucket.add(id);
    }
  }

  return {
    totalDocs: travelers.length,
    normalizedHaystackById,
    trigramBuckets,
    exactIdBucket
  };
}

/**
 * استرجاع معرفات السجلات المطابقة عبر تقاطع حزم الـ Trigram أولاً ثم التأكد النصي الدقيق.
 */
export function searchTravelerIndex(
  index: IndexedTravelerSearchEngine,
  rawQuery: string
): Set<string> | null {
  const norm = normalizeSearchQuery(rawQuery);
  if (!norm) return null;

  const compactQuery = norm.replace(/\s+/g, '');
  const exactHit = index.exactIdBucket.get(compactQuery);
  if (exactHit && exactHit.size > 0 && norm.split(' ').length === 1 && /^[a-z0-9\-/]+$/i.test(compactQuery)) {
    const merged = new Set<string>(exactHit);
    // Also check substring match across indexed haystacks for partial passport suffixes
    for (const [id, hay] of index.normalizedHaystackById.entries()) {
      if (hay.includes(norm)) merged.add(id);
    }
    return merged;
  }

  const tokens = norm.split(' ').filter(Boolean);
  const trigrams: string[] = [];
  for (const tok of tokens) {
    if (tok.length >= 3) {
      trigrams.push(...extractTrigrams(tok));
    }
  }

  // Fallback to normalized linear scan only for tiny 1-2 char queries
  if (trigrams.length === 0) {
    const out = new Set<string>();
    for (const [id, hay] of index.normalizedHaystackById.entries()) {
      if (hay.includes(norm)) out.add(id);
    }
    return out;
  }

  // Sort buckets smallest-first to intersect in minimal time
  const candidateSets = trigrams
    .map(tri => index.trigramBuckets.get(tri))
    .filter((s): s is Set<string> => Boolean(s))
    .sort((a, b) => a.size - b.size);

  if (candidateSets.length !== trigrams.length || candidateSets.length === 0) {
    return new Set<string>();
  }

  const smallest = candidateSets[0];
  const matched = new Set<string>();
  for (const docId of smallest) {
    let inAll = true;
    for (let i = 1; i < candidateSets.length; i++) {
      if (!candidateSets[i].has(docId)) {
        inAll = false;
        break;
      }
    }
    if (!inAll) continue;
    const hay = index.normalizedHaystackById.get(docId) || '';
    if (tokens.every(tok => hay.includes(tok))) {
      matched.add(docId);
    }
  }

  return matched;
}
