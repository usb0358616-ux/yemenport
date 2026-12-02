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
}

/**
 * مزامنة الحقول العامة الموحدة مع الحقول التخصصية لكل وحدة
 * لضمان توحيد البحث والربط والتقارير والتصدير بين الويب والأندرويد دون فقدان أي حقل تخصصي.
 */
export function syncUnifiedCommonFields<T extends Record<string, any> & UnifiedCommonRecordFields>(
  record: T,
  aliases: UnifiedAliasMapping = {}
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

  // 7. notes <-> specialized notes key (additionalInfo)
  const notes = resolveString(next.notes, aliases.notesKey);
  if (notes) {
    next.notes = notes;
    if (aliases.notesKey && !String(next[aliases.notesKey] || '').trim()) {
      next[aliases.notesKey] = notes;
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
