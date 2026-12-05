import { UnifiedCommonRecordFields } from './types';
import { cleanArabicText } from './arabicTextUtils';

export interface UnifiedAliasMapping {
  nameKey?: string;
  docNumberKey?: string;
  nationalityKey?: string;
  portKey?: string;
  officerKey?: string;
  governorateKey?: string;
  notesKey?: string;
  entryDateKey?: string;
  sponsorNameKey?: string;
  sponsorPhoneKey?: string;
  sponsorNationalIdKey?: string;
  sponsorAddressKey?: string;
}

export function getTodayIsoDate(): string {
  return new Date().toISOString().split('T')[0];
}

export interface ComposeAdditionalInfoParams {
  existingInfo?: string;
  unmappedFields?: Record<string, unknown>;
  extraPairs?: Record<string, unknown>;
  sourceFileName?: string;
  entryDate?: string;
}

/**
 * تجميع وإثراء حقل "معلومات إضافية" ليشمل:
 * 1) الملاحظات أو المعلومات السابقة دون تكرار
 * 2) كافة الحقول أو الأعمدة التي لم يُتعرف على مكانها أو لم تُدرج في الحقول الأساسية
 * 3) اسم الملف الذي تم استيراد البيانات منه
 * 4) تاريخ الإدخال
 */
export function composeEnrichedAdditionalInfo(params: ComposeAdditionalInfoParams): string {
  const existingRaw = typeof params.existingInfo === 'string' ? cleanArabicText(params.existingInfo) : '';
  const sections: string[] = [];

  if (existingRaw) {
    sections.push(existingRaw);
  }

  const existingNormalized = existingRaw.toLowerCase();

  const mergedUnmapped: [string, string][] = [];
  const collectPairs = (obj?: Record<string, unknown>) => {
    if (!obj || typeof obj !== 'object') return;
    for (const [rawKey, rawVal] of Object.entries(obj)) {
      const k = cleanArabicText(String(rawKey || '')).trim();
      const v = cleanArabicText(String(rawVal ?? '')).trim();
      if (!k || !v || v === '-' || v === '—' || v === 'غير محدد') continue;
      const needle = `${k}: ${v}`.toLowerCase();
      if (existingNormalized.includes(needle)) continue;
      if (!mergedUnmapped.some(([ek, ev]) => ek === k && ev === v)) {
        mergedUnmapped.push([k, v]);
      }
    }
  };

  collectPairs(params.unmappedFields);
  collectPairs(params.extraPairs);

  if (mergedUnmapped.length > 0) {
    const header = '--- بيانات إضافية وحقول غير مصنفة ---';
    const lines = mergedUnmapped.map(([k, v]) => `${k}: ${v}`);
    if (!existingRaw.includes(header)) {
      sections.push(`${header}\n${lines.join('\n')}`);
    } else {
      sections.push(lines.join('\n'));
    }
  }

  const cleanFile = typeof params.sourceFileName === 'string' ? cleanArabicText(params.sourceFileName).trim() : '';
  if (cleanFile) {
    const fileTag = `اسم الملف المستورد: ${cleanFile}`;
    if (!existingRaw.includes(cleanFile) && !existingRaw.includes(fileTag)) {
      sections.push(fileTag);
    }
  }

  const cleanDate = typeof params.entryDate === 'string' ? params.entryDate.trim() : '';
  if (cleanDate) {
    const dateTag = `تاريخ الإدخال: ${cleanDate}`;
    if (!existingRaw.includes(dateTag)) {
      sections.push(dateTag);
    }
  }

  return sections.filter(Boolean).join('\n').trim();
}

/**
 * مزامنة الحقول العامة الموحدة مع الحقول التخصصية لكل وحدة
 * لضمان توحيد البحث والربط والتقارير والتصدير بين الويب والأندرويد دون فقدان أي حقل تخصصي.
 */
export function syncUnifiedCommonFields<T extends Record<string, any> & UnifiedCommonRecordFields>(
  record: T,
  aliases: UnifiedAliasMapping = {},
  options?: { enrichAdditionalInfo?: boolean }
): T {
  const next: Record<string, any> = { ...record };

  const resolveString = (primaryVal: unknown, aliasKey?: string): string => {
    const a = typeof primaryVal === 'string' ? primaryVal.trim() : '';
    const b = aliasKey && typeof next[aliasKey] === 'string' ? String(next[aliasKey]).trim() : '';
    return cleanArabicText(a || b);
  };

  // 1. fullName <-> specialized name key
  const fullName = resolveString(next.fullName, aliases.nameKey);
  if (fullName) {
    next.fullName = fullName;
    if (aliases.nameKey && !String(next[aliases.nameKey] || '').trim()) {
      next[aliases.nameKey] = fullName;
    }
  }

  // 2. passportOrIdNumber <-> specialized document number key
  const docNum = resolveString(next.passportOrIdNumber, aliases.docNumberKey);
  if (docNum) {
    next.passportOrIdNumber = docNum;
    if (aliases.docNumberKey && !String(next[aliases.docNumberKey] || '').trim()) {
      next[aliases.docNumberKey] = docNum;
    }
  }

  // 3. nationality <-> specialized nationality key
  const nationality = resolveString(next.nationality, aliases.nationalityKey);
  if (nationality) {
    next.nationality = nationality;
    if (aliases.nationalityKey && !String(next[aliases.nationalityKey] || '').trim()) {
      next[aliases.nationalityKey] = nationality;
    }
  }

  // 4. portName <-> specialized port key (seizurePort / entryPort / heldAtPort / center)
  const portName = resolveString(next.portName, aliases.portKey);
  if (portName) {
    next.portName = portName;
    if (aliases.portKey && !String(next[aliases.portKey] || '').trim()) {
      next[aliases.portKey] = portName;
    }
  }

  // 5. investigatingOfficer <-> specialized officer key (officerInCharge / vettingOfficer / approvedBy / signatoryName)
  const officer = resolveString(next.investigatingOfficer, aliases.officerKey);
  if (officer) {
    next.investigatingOfficer = officer;
    if (aliases.officerKey && !String(next[aliases.officerKey] || '').trim()) {
      next[aliases.officerKey] = officer;
    }
  }

  // 6. governorate <-> specialized governorate key (destinationGovernorate)
  const governorate = resolveString(next.governorate, aliases.governorateKey);
  if (governorate) {
    next.governorate = governorate;
    if (aliases.governorateKey && !String(next[aliases.governorateKey] || '').trim()) {
      next[aliases.governorateKey] = governorate;
    }
  }

  // 7. entryDate / dataEntryDate (default to today if blank)
  const entryDateKey = aliases.entryDateKey || 'entryDate';
  const resolvedEntryDate =
    String(next[entryDateKey] || '').trim() ||
    String(next.dataEntryDate || '').trim() ||
    (entryDateKey === 'entryDate' ? String(next.entryDate || '').trim() : '') ||
    (typeof next.createdAt === 'string' && next.createdAt.length >= 10 ? next.createdAt.slice(0, 10) : '') ||
    getTodayIsoDate();

  next[entryDateKey] = resolvedEntryDate;
  if (entryDateKey === 'dataEntryDate') {
    next.dataEntryDate = resolvedEntryDate;
  } else {
    next.entryDate = resolvedEntryDate;
  }

  // 8. Sponsor fields bidirectional sync (sponsorName/Phone/NationalId/Address <-> localSponsor*)
  const sponsorNameAlias = aliases.sponsorNameKey || 'localSponsorName';
  const sponsorPhoneAlias = aliases.sponsorPhoneKey || 'localSponsorPhone';
  const sponsorIdAlias = aliases.sponsorNationalIdKey || 'localSponsorNationalId';
  const sponsorAddressAlias = aliases.sponsorAddressKey || 'localSponsorAddress';

  const sponsorName = resolveString(next.sponsorName, sponsorNameAlias);
  if (sponsorName) {
    next.sponsorName = sponsorName;
    if (next[sponsorNameAlias] !== undefined || aliases.sponsorNameKey) {
      next[sponsorNameAlias] = sponsorName;
    }
  }

  const sponsorPhone = resolveString(next.sponsorPhone, sponsorPhoneAlias);
  if (sponsorPhone) {
    next.sponsorPhone = sponsorPhone;
    if (next[sponsorPhoneAlias] !== undefined || aliases.sponsorPhoneKey) {
      next[sponsorPhoneAlias] = sponsorPhone;
    }
  }

  const sponsorNationalId = resolveString(next.sponsorNationalId, sponsorIdAlias);
  if (sponsorNationalId) {
    next.sponsorNationalId = sponsorNationalId;
    if (next[sponsorIdAlias] !== undefined || aliases.sponsorNationalIdKey) {
      next[sponsorIdAlias] = sponsorNationalId;
    }
  }

  const sponsorAddress = resolveString(next.sponsorAddress, sponsorAddressAlias);
  if (sponsorAddress) {
    next.sponsorAddress = sponsorAddress;
    if (next[sponsorAddressAlias] !== undefined || aliases.sponsorAddressKey) {
      next[sponsorAddressAlias] = sponsorAddress;
    }
  }

  if (typeof next.sourceFileName === 'string') {
    next.sourceFileName = cleanArabicText(next.sourceFileName).trim();
  }

  // 9. notes <-> additionalInfo & optional auto-enrichment
  const baseNotes = resolveString(next.additionalInfo, aliases.notesKey || 'notes') || resolveString(next.notes, aliases.notesKey);
  const shouldEnrich =
    options?.enrichAdditionalInfo === true ||
    (options?.enrichAdditionalInfo !== false &&
      (Boolean(next.sourceFileName) || Boolean(next.unmappedFields && Object.keys(next.unmappedFields).length > 0) || Boolean(baseNotes)));

  const finalNotes = shouldEnrich
    ? composeEnrichedAdditionalInfo({
        existingInfo: baseNotes,
        unmappedFields: next.unmappedFields,
        sourceFileName: next.sourceFileName,
        entryDate: resolvedEntryDate,
      })
    : baseNotes;

  if (finalNotes) {
    next.additionalInfo = finalNotes;
    next.notes = finalNotes;
    if (aliases.notesKey && aliases.notesKey !== 'notes' && aliases.notesKey !== 'additionalInfo') {
      next[aliases.notesKey] = finalNotes;
    }
  }

  if (typeof next.nationalId === 'string') {
    next.nationalId = next.nationalId.trim();
  }
  if (typeof next.phone === 'string') {
    next.phone = next.phone.trim();
  }

  return next as T;
}
