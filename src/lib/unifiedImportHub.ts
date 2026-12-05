import {
  Traveler,
  MofaVisaRequest,
  MofaBeneficiary,
  PassportSeizure,
  ForeignerResident,
  UndocumentedMigrant,
  RefugeeRecord,
  InternalMovementPermit,
  OfficialCorrespondence,
  Report
} from './types';
import {
  generateId,
  normalizeArabic,
  cleanArabicText,
  inferGovernorateFromCenter,
  smartBatchUpsertTravelers,
  smartBatchUpsertTravelersAsync,
  addMofaRequest,
  getSeizures,
  saveSeizures,
  getForeigners,
  saveForeigners,
  getMigrants,
  saveMigrants,
  getRefugees,
  saveRefugees,
  getMovementPermits,
  saveMovementPermits,
  getCorrespondence,
  saveCorrespondence,
  findOrCreateTravelAgency,
  getMonitoredCompanies,
  saveMonitoredCompanies,
  getReports,
  saveReports,
  addAuditLog,
  getCurrentUser
} from './storage';
import { kvGet } from './sovereignStorageBackend';
import { formatParsedDate } from './dateUtils';
import {
  extractAndValidatePersonName,
  isStrictValidPersonRecord,
  isValidPassportOrDocNumber,
  splitFullNameParts,
  toWesternDigits,
  validateRecordForDepartment
} from './nameSanitizer';
import type {
  VisaDetailsMeta,
  AgencyReceiptMeta,
  MemoDataMeta,
  HandoverDeclarationMeta,
  PermitDetailsMeta
} from './imageDocumentParser';
import { getTodayIsoDate, composeEnrichedAdditionalInfo } from './unifiedRecordFields';

export type UnifiedImportCategory =
  | 'traveler'
  | 'visa'
  | 'report'
  | 'seizure'
  | 'foreigner'
  | 'migrant'
  | 'refugee'
  | 'permit'
  | 'correspondence';

export const CATEGORY_LABELS: Record<UnifiedImportCategory, string> = {
  traveler: 'المسافرين وحركة المنافذ',
  visa: 'مذكرات وتأشيرات الخارجية',
  report: 'بلاغات الضبط والتحري',
  seizure: 'المضبوطات والجوازات المحتجزة',
  foreigner: 'الوافدون الأجانب والإقامات',
  migrant: 'المهاجرون غير الشرعيين',
  refugee: 'شؤون اللاجئين وتصاريح (UNHCR)',
  permit: 'تصاريح التنقل الداخلي',
  correspondence: 'المكاتبات والطلبات وإقرارات التسليم'
};

export interface OpenUnifiedImportOptions {
  category?: UnifiedImportCategory;
  files?: File[];
  sourceTitle?: string;
  autoStartAnalysis?: boolean;
}

export interface WatchlistHit {
  travelerName: string;
  idNumber: string;
  matchedReportTitle: string;
}

export interface DistributeExtraPayload {
  mofaRequest?: MofaVisaRequest;
  seizureMeta?: {
    recordNumber?: string;
    sendingUnit?: string;
    seizurePort?: string;
    seizureDate?: string;
    driverName?: string;
    driverPhone?: string;
    carPlate?: string;
    direction?: string;
    reason?: string;
    handoverStatusNote?: string;
  };
  visaDetails?: VisaDetailsMeta;
  agencyReceipt?: AgencyReceiptMeta;
  memoData?: MemoDataMeta;
  handoverDeclaration?: HandoverDeclarationMeta;
  permitDetails?: PermitDetailsMeta;
}

export interface DistributeResult {
  added: number;
  updated: number;
  skippedInvalid?: number;
  watchlistHits: WatchlistHit[];
  moduleLabel: string;
  linkedAgenciesCount?: number;
  createdAgencies?: string[];
}

export const UNIFIED_IMPORT_EVENT = 'open-unified-import';
export const SOVEREIGN_DATA_UPDATED_EVENT = 'sovereign-data-updated';
export type OpenUnifiedImportPayload = OpenUnifiedImportOptions;

export function openUnifiedImport(options: OpenUnifiedImportOptions = {}): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(UNIFIED_IMPORT_EVENT, { detail: options }));
}

export function notifySovereignDataUpdated(module?: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(SOVEREIGN_DATA_UPDATED_EVENT, { detail: { module } }));
  window.dispatchEvent(new CustomEvent('data-imported'));
}

export function mapDepartmentToUnifiedCategory(dep?: string): UnifiedImportCategory {
  switch (dep) {
    case 'foreigners':
    case 'foreigner':
    case 'الوافدون الأجانب':
      return 'foreigner';
    case 'refugees':
    case 'refugee':
    case 'شؤون اللاجئين':
    case 'اللاجئون':
      return 'refugee';
    case 'migrants':
    case 'migrant':
    case 'المهاجرين غير النظاميين':
    case 'المهاجرون غير الشرعيين':
      return 'migrant';
    case 'seizures':
    case 'seizure':
    case 'المضبوطات والجوازات':
      return 'seizure';
    case 'mofa_visas':
    case 'visa':
    case 'مذكرات الخارجية':
    case 'مذكرات وتأشيرات الخارجية':
      return 'visa';
    case 'permits':
    case 'permit':
    case 'تصاريح التنقل':
      return 'permit';
    case 'correspondence':
    case 'المكاتبات والطلبات':
    case 'المكاتبات والبرقيات':
      return 'correspondence';
    case 'reports':
    case 'report':
    case 'البلاغات':
    case 'بلاغات الضبط':
      return 'report';
    default:
      return 'traveler';
  }
}

export function extractFullNameFromRecord(rec: any): string {
  const candidates = [
    rec.fullName ? String(rec.fullName).trim() : '',
    rec.travelerName ? String(rec.travelerName).trim() : '',
    [rec.firstName, rec.secondName, rec.thirdName, rec.fourthName, rec.lastName]
      .map(p => (p ? String(p).trim() : ''))
      .filter(Boolean)
      .join(' '),
    rec.passportName ? String(rec.passportName).trim() : ''
  ].filter(Boolean);

  for (const raw of candidates) {
    const validated = extractAndValidatePersonName(raw, { allowEnglish: true });
    if (validated.isValid && validated.fullName) {
      return validated.fullName;
    }
  }
  return '';
}

function splitNameParts(fullName: string) {
  if (!fullName) {
    return {
      firstName: '',
      secondName: '',
      thirdName: '',
      fourthName: '',
      lastName: ''
    };
  }
  const parts = splitFullNameParts(fullName);
  return {
    firstName: parts.firstName,
    secondName: parts.secondName,
    thirdName: parts.thirdName,
    fourthName: parts.fourthName,
    lastName: parts.lastName
  };
}

function syncAgencyWithPhone(agencyName?: string, phone?: string, centerOrGov?: string) {
  if (!agencyName || !agencyName.trim()) return;
  const linked = findOrCreateTravelAgency(agencyName, centerOrGov);
  if (linked && phone && phone.trim()) {
    const companies = getMonitoredCompanies();
    const target = companies.find(c => c.id === linked.id);
    if (target && !target.phone) {
      target.phone = toWesternDigits(phone).trim();
      target.updatedAt = new Date().toISOString();
      saveMonitoredCompanies(companies);
    }
  }
}

/**
 * Distribute extracted records from any analyzed file into the appropriate sovereign module
 * using strict Zero-Fake-Data validation, SmartMerge (anti-duplicate), and cross-linking.
 */
export function distributeRecordsToModule(
  category: UnifiedImportCategory,
  records: any[],
  sourceName: string,
  extra?: DistributeExtraPayload
): DistributeResult {
  const now = new Date().toISOString();
  const today = now.split('T')[0];
  const user = getCurrentUser();
  const officerName = user?.name || kvGet('config_default_officer') || 'ضابط المناوبة بالمنفذ';
  const defaultPort = kvGet('config_centerName') || 'مطار صنعاء الدولي';

  let added = 0;
  let updated = 0;
  let skippedInvalid = 0;
  const watchlistHits: WatchlistHit[] = [];

  const indexedReports = getReports().map(r => {
    const norm = normalizeArabic(`${r.title || ''} ${r.description || ''}`);
    return {
      title: r.title,
      normText: norm,
      normLower: norm.toLowerCase()
    };
  });

  const checkRowWatchlist = (name: string, idNum: string) => {
    if (indexedReports.length === 0) return;
    const cleanId = idNum ? normalizeArabic(idNum).toLowerCase() : '';
    const cleanName = name ? normalizeArabic(name) : '';
    if (cleanId.length < 4 && cleanName.length < 6) return;

    const hit = indexedReports.find(r => {
      if (cleanId.length >= 4 && r.normLower.includes(cleanId)) return true;
      if (cleanName.length >= 6 && r.normText.includes(cleanName)) return true;
      return false;
    });
    if (hit) {
      watchlistHits.push({
        travelerName: name || idNum,
        idNumber: idNum || '-',
        matchedReportTitle: hit.title
      });
    }
  };

  // 1. Official Correspondence, Handover Memos & Signed Declarations
  if (category === 'correspondence') {
    const existingCorr = getCorrespondence();
    const memo = extra?.memoData;
    const decl = extra?.handoverDeclaration;
    const firstRec = records[0] || {};

    let letterType: OfficialCorrespondence['letterType'] = 'مذكرة رسمية';
    if (decl?.isSignedHandover || decl?.declarationText) {
      letterType = 'إقرار استلام ومرفقات';
    } else if (
      memo?.letterType?.includes('تسليم') ||
      memo?.requestedPassports?.length ||
      /تسليم\s+جواز|إفراج/.test(`${memo?.subject || ''} ${memo?.summaryText || ''} ${firstRec.type || ''}`)
    ) {
      letterType = 'طلب تسليم جوازات';
    }

    const senderEntity =
      memo?.senderEntity ||
      firstRec.sendingAuthority ||
      firstRec.agency ||
      (decl?.recipientName ? `المستلم: ${decl.recipientName} (${decl.relationToOwner || 'قريب/مندوب'})` : '') ||
      sourceName;

    const recipientEntity =
      memo?.recipientEntity ||
      'الإدارة العامة للمنافذ والرقابة الحدودية / فرع استخبارات الشرطة';

    const requestedPassports = memo?.requestedPassports || [];
    const ownerListDesc = requestedPassports.length
      ? requestedPassports.map(p => `${p.travelerName} (${p.passportNumber})`).join('، ')
      : records
          .filter(r => isStrictValidPersonRecord(r).isValid)
          .map(r => `${extractFullNameFromRecord(r)} (${r.idNumber || r.passportNumber})`)
          .join('، ');

    const introParts: string[] = [];
    if (memo?.summaryText) introParts.push(memo.summaryText);
    if (decl?.declarationText) introParts.push(`نص الإقرار: "${decl.declarationText}"`);
    if (decl?.ownerName || decl?.ownerPassportNumber) {
      introParts.push(`صاحب الجواز: ${decl.ownerName || ''} (${decl.ownerPassportNumber || ''})`);
    }
    if (decl?.recipientName) {
      introParts.push(
        `المستلم الفعلي: ${decl.recipientName}${decl.recipientIdOrPassport ? ` — وثيقة: ${decl.recipientIdOrPassport}` : ''}${
          decl.recipientPhone ? ` — هاتف: ${decl.recipientPhone}` : ''
        }${decl.hasFingerprint ? ' (موثق بالبصمة والتوقيع)' : ''}`
      );
    }
    if (ownerListDesc) introParts.push(`الجوازات المشمولة: ${ownerListDesc}`);
    if (!introParts.length && firstRec.description) introParts.push(firstRec.description);

    const entryDate = firstRec.entryDate || getTodayIsoDate();
    const enrichedCorrNotes = composeEnrichedAdditionalInfo({
      existingInfo: firstRec.additionalInfo || introParts.join(' | '),
      unmappedFields: firstRec.unmappedFields,
      sourceFileName: sourceName,
      entryDate
    });

    const corrRecord: OfficialCorrespondence = {
      id: generateId(),
      incomingOutgoingNumber: memo?.memoNumber || `و-${today.slice(0, 4)}-${String(existingCorr.length + 1).padStart(3, '0')}`,
      letterType,
      gregorianDate: memo?.memoDate || decl?.handoverDate || firstRec.reportDate || today,
      hijriDate: '',
      senderEntity,
      recipientEntity,
      referenceText: `وارد عبر مركز الاستيراد الموحد من ملف: ${sourceName}`,
      subject:
        memo?.subject ||
        firstRec.subject ||
        (decl?.isSignedHandover
          ? `إقرار استلام جواز السفر (${decl.ownerName || decl.ownerPassportNumber || sourceName})`
          : `طلب تسليم / مكاتبة رسمية (${senderEntity})`),
      introClause: introParts.join(' | ') || `مكاتبة مستوردة من ${sourceName}`,
      actionRequired: memo?.representativeName
        ? `التسليم للمندوب/المفوض: ${memo.representativeName}${memo.representativeIdNumber ? ` (${memo.representativeIdNumber})` : ''}`
        : decl?.isSignedHandover
        ? 'تم التوثيق والأرشفة وتحديث حالة الجواز في وحدة المضبوطات إلى تم التسليم'
        : 'للاطلاع والمطابقة مع سجل المضبوطات واتخاذ اللازم',
      closingClause: 'وتقبلوا خالص التحية والتقدير،،،',
      signatoryTitle: memo?.representativeName ? 'مفوض الجهة / المستلم' : 'ضابط المناوبة والأرشفة',
      signatoryName: memo?.representativeName || decl?.recipientName || officerName,
      isUrgent: Boolean(decl?.isSignedHandover || requestedPassports.length > 0),
      status: decl?.isSignedHandover ? 'تم الرد' : 'معتمد ومرسل',
      attachedDocuments: [sourceName],
      entryDate,
      sourceFileName: sourceName,
      sponsorName: firstRec.sponsorName || undefined,
      sponsorPhone: firstRec.sponsorPhone || undefined,
      sponsorNationalId: firstRec.sponsorNationalId || undefined,
      sponsorAddress: firstRec.sponsorAddress || undefined,
      additionalInfo: enrichedCorrNotes,
      notes: enrichedCorrNotes,
      structuredMeta: {
        memoData: memo,
        handoverDeclaration: decl,
        linkedPersonsCount: records.length,
      },
      createdAt: now,
      updatedAt: now,
    };

    saveCorrespondence([corrRecord, ...existingCorr]);
    added = 1;

    // Sync Agency phone if memo came from a travel agency
    if (memo?.senderEntity) {
      syncAgencyWithPhone(memo.senderEntity, memo.agencyPhone);
    }

    // Cross-link with Seizures table
    const seizures = getSeizures();
    let seizuresChanged = false;

    if (decl?.isSignedHandover) {
      const targetPass = (decl.ownerPassportNumber || records[0]?.idNumber || '').trim().toLowerCase();
      if (targetPass) {
        for (const s of seizures) {
          if (s.passportNumber.trim().toLowerCase() === targetPass) {
            s.status = 'تم التسليم';
            s.recipientName = decl.recipientName || s.recipientName;
            s.recipientIdNumber = decl.recipientIdOrPassport || s.recipientIdNumber;
            s.deliveredAt = decl.handoverDate || today;
            s.referralNotes = `${s.referralNotes || ''}\n[إقرار تسليم موثق - ${today}]: استلم ${decl.recipientName || 'المستلم'} (${decl.relationToOwner || ''}) هاتف: ${decl.recipientPhone || '-'} — مصدر: ${sourceName}`.trim();
            s.updatedAt = now;
            seizuresChanged = true;
            updated++;
          }
        }
      }
    }

    if (requestedPassports.length > 0) {
      for (const reqP of requestedPassports) {
        const reqNo = reqP.passportNumber.trim().toLowerCase();
        checkRowWatchlist(reqP.travelerName, reqP.passportNumber);
        for (const s of seizures) {
          if (s.passportNumber.trim().toLowerCase() === reqNo && s.status !== 'تم التسليم') {
            s.status = 'جاهز للتسليم';
            if (memo?.representativeName) s.recipientName = memo.representativeName;
            if (memo?.representativeIdNumber) s.recipientIdNumber = memo.representativeIdNumber;
            s.referralNotes = `${s.referralNotes || ''}\n[مذكرة طلب تسليم - ${today}]: من ${senderEntity} عبر ${memo?.representativeName || 'مندوب المكتب'}`.trim();
            s.updatedAt = now;
            seizuresChanged = true;
            updated++;
          }
        }
      }
    }

    if (seizuresChanged) {
      saveSeizures(seizures);
      notifySovereignDataUpdated('seizure');
    }

    addAuditLog(
      'استيراد كشف',
      'المكاتبات والبرقيات',
      `قيد ${letterType} (${corrRecord.subject}) من ${sourceName}`,
      corrRecord.id
    );
    notifySovereignDataUpdated('correspondence');
    notifySovereignDataUpdated('companies');
    return {
      added,
      updated,
      skippedInvalid,
      watchlistHits,
      moduleLabel: CATEGORY_LABELS.correspondence
    };
  }

  // 2. MOFA Visas & Flight/Freight Manifests
  if (category === 'visa') {
    if (extra?.mofaRequest) {
      const reqEntryDate = extra.mofaRequest.entryDate || today;
      const reqSourceFile = extra.mofaRequest.sourceFileName || sourceName;
      const mofaReq: MofaVisaRequest = {
        ...extra.mofaRequest,
        id: extra.mofaRequest.id || generateId(),
        entryDate: reqEntryDate,
        sourceFileName: reqSourceFile,
        additionalInfo: composeEnrichedAdditionalInfo({
          existingInfo: extra.mofaRequest.additionalInfo,
          sourceFileName: reqSourceFile,
          entryDate: reqEntryDate
        }),
        updatedAt: now
      };
      addMofaRequest(mofaReq);
      const paxCount = mofaReq.beneficiaries?.length || 0;
      const cargoCount = mofaReq.flightDetails?.cargoItems?.length || 0;
      added = paxCount > 0 ? paxCount : (cargoCount > 0 ? cargoCount : 1);
      mofaReq.beneficiaries?.forEach(b => checkRowWatchlist(b.fullName, b.passportNumber));
      addAuditLog(
        'استيراد كشف',
        'تصاريح التنقل',
        `إيداع ${mofaReq.requestType} (${mofaReq.memoNumber}${cargoCount > 0 ? ` — ${cargoCount} طرد/شحنة` : ''}) من ${sourceName}`,
        mofaReq.id
      );
    } else {
      const beneficiaries: MofaBeneficiary[] = [];
      for (const r of records) {
        const strict = isStrictValidPersonRecord(r);
        if (!strict.isValid) {
          skippedInvalid++;
          continue;
        }
        checkRowWatchlist(strict.fullName, strict.idNumber);
        beneficiaries.push({
          id: `ben-${generateId()}`,
          fullName: strict.fullName,
          passportNumber: strict.idNumber,
          passportType: 'عادي',
          nationality: r.nationality || r.country || 'أجنبي',
          profession: r.profession || r.visitReason || 'خبير / مستفيد',
          missionDuration: r.missionDuration || '03 أشهر',
          workLocation: r.workLocation || r.destination || 'الجمهورية اليمنية'
        });
      }

      if (beneficiaries.length > 0) {
        const firstRec = records[0] || {};
        const reqEntryDate = firstRec.entryDate || today;
        const mofaReq: MofaVisaRequest = {
          id: generateId(),
          memoNumber: firstRec.requestNumber || `مذكرة-${Date.now().toString().slice(-5)}`,
          memoDate: firstRec.receiveDate || today,
          organization: firstRec.agency || firstRec.organization || 'جهة معتمدة عبر الاستيراد الموحد',
          organizationType: 'منظمة دولية (INGO)',
          requestType: firstRec.visaType || 'طلب تأشيرة دخول',
          beneficiaries,
          mofaDirective: 'للاطلاع وعمل اللازم وفق النظام والقانون والترتيبات والموافقة الأمنية',
          approvalStatus: 'معتمد رسمياً',
          securityClearanceStatus: 'معتمد',
          entryDate: reqEntryDate,
          sourceFileName: sourceName,
          sponsorName: firstRec.sponsorName || undefined,
          sponsorPhone: firstRec.sponsorPhone || undefined,
          sponsorNationalId: firstRec.sponsorNationalId || undefined,
          sponsorAddress: firstRec.sponsorAddress || undefined,
          attachedDocuments: [sourceName],
          additionalInfo: composeEnrichedAdditionalInfo({
            existingInfo: firstRec.additionalInfo || `تم الاستيراد عبر المركز الموحد (${beneficiaries.length} مستفيد)`,
            unmappedFields: firstRec.unmappedFields,
            sourceFileName: sourceName,
            entryDate: reqEntryDate
          }),
          createdAt: now,
          updatedAt: now
        };
        addMofaRequest(mofaReq);
        added = beneficiaries.length;
        addAuditLog('استيراد كشف', 'تصاريح التنقل', `استيراد مذكرة وتأشيرات (${added} مستفيد) من ${sourceName}`, mofaReq.id);
      }
    }

    notifySovereignDataUpdated('visa');
    return { added, updated, skippedInvalid, watchlistHits, moduleLabel: CATEGORY_LABELS.visa };
  }

  // 3. Seizures & Confiscated Passports (strictly rejects rows missing valid passport/name)
  if (category === 'seizure') {
    const existingSeizures = getSeizures();
    const isAlreadyHandedOver = Boolean(
      extra?.seizureMeta?.handoverStatusNote &&
        /استلمت|تم\s+التسليم/.test(extra.seizureMeta.handoverStatusNote)
    );

    records.forEach((rec, i) => {
      const strict = isStrictValidPersonRecord(rec);
      if (!strict.isValid) {
        skippedInvalid++;
        return;
      }
      const passportNo = strict.idNumber;
      const travelerName = strict.fullName;
      checkRowWatchlist(travelerName, passportNo);

      const existing = existingSeizures.find(s => s.passportNumber.trim().toLowerCase() === passportNo.toLowerCase());
      const recEntryDate = rec.entryDate || today;
      const seizureBaseNotes = [
        'تم الاستيراد والتحريز عبر مركز الاستيراد الموحد',
        extra?.seizureMeta?.sendingUnit ? `الجهة المرسلة: ${extra.seizureMeta.sendingUnit}` : '',
        extra?.seizureMeta?.driverName ? `السائق: ${extra.seizureMeta.driverName}` : '',
        extra?.seizureMeta?.driverPhone ? `هاتف السائق: ${extra.seizureMeta.driverPhone}` : '',
        extra?.seizureMeta?.handoverStatusNote || '',
        rec.additionalInfo || ''
      ]
        .filter(Boolean)
        .join(' | ');
      const enrichedSeizureNotes = composeEnrichedAdditionalInfo({
        existingInfo: seizureBaseNotes,
        unmappedFields: rec.unmappedFields,
        sourceFileName: rec.sourceFileName || sourceName,
        entryDate: recEntryDate
      });

      if (existing) {
        existing.referralNotes = `${existing.referralNotes || ''}\n[تحديث الاستيراد الموحد - ${today}]: من ${sourceName}`;
        existing.additionalInfo = composeEnrichedAdditionalInfo({
          existingInfo: existing.additionalInfo || existing.referralNotes,
          unmappedFields: rec.unmappedFields,
          sourceFileName: rec.sourceFileName || sourceName,
          entryDate: recEntryDate
        });
        existing.sponsorName = existing.sponsorName || rec.sponsorName;
        existing.sponsorPhone = existing.sponsorPhone || rec.sponsorPhone;
        existing.sponsorNationalId = existing.sponsorNationalId || rec.sponsorNationalId;
        existing.sponsorAddress = existing.sponsorAddress || rec.sponsorAddress;
        if (isAlreadyHandedOver && existing.status !== 'تم التسليم') {
          existing.status = 'تم التسليم';
          existing.deliveredAt = extra?.seizureMeta?.seizureDate || today;
        }
        existing.updatedAt = now;
        updated++;
      } else {
        existingSeizures.unshift({
          id: generateId(),
          recordNumber: extra?.seizureMeta?.recordNumber || `محضر-${today.slice(0, 4)}-${String(existingSeizures.length + i + 1).padStart(4, '0')}`,
          travelerName,
          passportNumber: passportNo,
          nationality: rec.country || rec.nationality || 'اليمن',
          seizurePort: rec.center || extra?.seizureMeta?.seizurePort || 'نقطة يسلح الأمنية',
          seizureDate: rec.receiveDate || extra?.seizureMeta?.seizureDate || today,
          officerInCharge: rec.investigatingOfficer || officerName,
          reason: rec.vettingResult || extra?.seizureMeta?.reason || 'محضر ضبط جوازات سفر مخالفة',
          status: isAlreadyHandedOver ? 'تم التسليم' : 'جديد',
          referredTo: 'فرع استخبارات الشرطة',
          referralDate: today,
          deliveredAt: isAlreadyHandedOver ? (extra?.seizureMeta?.seizureDate || today) : undefined,
          entryDate: recEntryDate,
          sourceFileName: rec.sourceFileName || sourceName,
          sponsorName: rec.sponsorName || undefined,
          sponsorPhone: rec.sponsorPhone || undefined,
          sponsorNationalId: rec.sponsorNationalId || undefined,
          sponsorAddress: rec.sponsorAddress || undefined,
          additionalInfo: enrichedSeizureNotes,
          referralNotes: enrichedSeizureNotes,
          createdAt: now,
          updatedAt: now
        });
        added++;
      }
    });

    if (added > 0 || updated > 0) {
      saveSeizures(existingSeizures);
      addAuditLog('استيراد كشف', 'المضبوطات والجوازات', `استيراد وإيداع ${added} محضر ضبط جديد و ${updated} تحديث من ${sourceName}`);
      notifySovereignDataUpdated('seizure');
    }
    return { added, updated, skippedInvalid, watchlistHits, moduleLabel: CATEGORY_LABELS.seizure };
  }

  // 4. Foreigners & Residents
  if (category === 'foreigner') {
    const existingForeigners = getForeigners();
    records.forEach((rec, i) => {
      const strict = isStrictValidPersonRecord(rec);
      if (!strict.isValid) {
        skippedInvalid++;
        return;
      }
      const passportNo = strict.idNumber;
      const fullName = strict.fullName;
      checkRowWatchlist(fullName, passportNo);

      const recEntryDate = rec.dataEntryDate || rec.entryDate || today;
      const recSourceFile = rec.sourceFileName || sourceName;
      const sponsorName = rec.sponsorName || rec.localSponsorName || '';
      const sponsorPhone = rec.sponsorPhone || rec.localSponsorPhone || '';
      const sponsorNationalId = rec.sponsorNationalId || rec.localSponsorNationalId || '';
      const sponsorAddress = rec.sponsorAddress || rec.localSponsorAddress || '';
      const enrichedForeignerNotes = composeEnrichedAdditionalInfo({
        existingInfo: rec.additionalInfo || rec.notes,
        unmappedFields: rec.unmappedFields,
        sourceFileName: recSourceFile,
        entryDate: recEntryDate
      });

      const existing = existingForeigners.find(f => f.passportNumber.trim().toUpperCase() === passportNo.toUpperCase());

      if (existing) {
        if (!existing.employer && (rec.agency || rec.organization || sponsorName)) {
          existing.employer = rec.agency || rec.organization || sponsorName;
        }
        if (!existing.profession && (rec.profession || rec.visitReason)) {
          existing.profession = rec.profession || rec.visitReason;
        }
        existing.dataEntryDate = existing.dataEntryDate || recEntryDate;
        existing.sourceFileName = existing.sourceFileName || recSourceFile;
        existing.sponsorName = existing.sponsorName || sponsorName || undefined;
        existing.localSponsorName = existing.localSponsorName || sponsorName || undefined;
        existing.sponsorPhone = existing.sponsorPhone || sponsorPhone || undefined;
        existing.localSponsorPhone = existing.localSponsorPhone || sponsorPhone || undefined;
        existing.sponsorNationalId = existing.sponsorNationalId || sponsorNationalId || undefined;
        existing.localSponsorNationalId = existing.localSponsorNationalId || sponsorNationalId || undefined;
        existing.sponsorAddress = existing.sponsorAddress || sponsorAddress || undefined;
        existing.localSponsorAddress = existing.localSponsorAddress || sponsorAddress || undefined;
        const mergedFNotes = composeEnrichedAdditionalInfo({
          existingInfo: existing.notes || existing.additionalInfo,
          unmappedFields: rec.unmappedFields,
          sourceFileName: recSourceFile,
          entryDate: recEntryDate
        });
        existing.notes = mergedFNotes;
        existing.additionalInfo = mergedFNotes;
        existing.updatedAt = now;
        updated++;
      } else {
        existingForeigners.unshift({
          id: generateId(),
          residenceNumber: `إقامة-${today.slice(0, 4)}-${String(existingForeigners.length + i + 1).padStart(4, '0')}`,
          fullName,
          passportNumber: passportNo,
          nationality: rec.nationality || rec.country || 'أجنبي',
          employer: rec.agency || rec.organization || sponsorName || 'منشأة معتمدة',
          profession: rec.profession || rec.visitReason || 'مهني / مقيم',
          entryDate: rec.receiveDate || today,
          dataEntryDate: recEntryDate,
          sourceFileName: recSourceFile,
          entryPort: rec.center || defaultPort,
          residenceExpiryDate: rec.expiryDate || new Date(Date.now() + 365 * 86400000).toISOString().split('T')[0],
          medicalExamResult: 'لائق طبياً',
          reEntryVisaStatus: 'سارية',
          securityClearanceStatus: 'معتمد',
          sponsorName: sponsorName || undefined,
          localSponsorName: sponsorName || undefined,
          sponsorPhone: sponsorPhone || undefined,
          localSponsorPhone: sponsorPhone || undefined,
          sponsorNationalId: sponsorNationalId || undefined,
          localSponsorNationalId: sponsorNationalId || undefined,
          sponsorAddress: sponsorAddress || undefined,
          localSponsorAddress: sponsorAddress || undefined,
          notes: enrichedForeignerNotes,
          additionalInfo: enrichedForeignerNotes,
          createdAt: now,
          updatedAt: now
        });
        added++;
      }
    });

    if (added > 0 || updated > 0) {
      saveForeigners(existingForeigners);
      addAuditLog('استيراد كشف', 'الوافدون الأجانب', `استيراد ${added} وافد جديد و ${updated} تحديث من ${sourceName}`);
      notifySovereignDataUpdated('foreigner');
    }
    return { added, updated, skippedInvalid, watchlistHits, moduleLabel: CATEGORY_LABELS.foreigner };
  }

  // 5. Undocumented Migrants
  if (category === 'migrant') {
    const existingMigrants = getMigrants();
    const newMigrants: UndocumentedMigrant[] = [];
    records.forEach((rec, i) => {
      const nameCheck = extractAndValidatePersonName(extractFullNameFromRecord(rec), {
        allowEnglish: true,
        requireTwoWords: true
      });
      if (!nameCheck.isValid) {
        skippedInvalid++;
        return;
      }
      const docNo = String(rec.idNumber || '').trim();
      const validDoc = isValidPassportOrDocNumber(docNo) ? docNo : '';
      checkRowWatchlist(nameCheck.fullName, validDoc);
      const recEntryDate = rec.entryDate || today;
      const recSourceFile = rec.sourceFileName || sourceName;
      const enrichedNotes = composeEnrichedAdditionalInfo({
        existingInfo: rec.additionalInfo || rec.notes,
        unmappedFields: rec.unmappedFields,
        sourceFileName: recSourceFile,
        entryDate: recEntryDate
      });
      newMigrants.push({
        id: generateId(),
        fileNumber: `هجرة-${today.slice(0, 4)}-${String(existingMigrants.length + i + 1).padStart(4, '0')}`,
        fullName: nameCheck.fullName,
        nationality: rec.nationality || rec.country || 'إثيوبيا',
        countryOfOrigin: rec.country || rec.nationality || 'إثيوبيا',
        infiltrationPoint: rec.center || 'شريط الساحل التهامي',
        apprehensionDate: rec.receiveDate || today,
        apprehensionPlace: rec.governorate || 'منطقة ساحلية',
        gender: rec.gender === 'أنثى' ? 'أنثى' : 'ذكر',
        approximateAge: Number(rec.age) || 26,
        medicalCheckStatus: 'سليم',
        fingerprintRegistered: true,
        shelterCenter: 'مركز الإيواء المؤقت المركزي',
        deportationStatus: 'قيد الإيواء والتحقيق',
        entryDate: recEntryDate,
        sourceFileName: recSourceFile,
        sponsorName: rec.sponsorName || undefined,
        sponsorPhone: rec.sponsorPhone || undefined,
        sponsorNationalId: rec.sponsorNationalId || undefined,
        sponsorAddress: rec.sponsorAddress || undefined,
        notes: enrichedNotes,
        additionalInfo: enrichedNotes,
        createdAt: now,
        updatedAt: now
      });
    });
    if (newMigrants.length > 0) {
      saveMigrants([...newMigrants, ...existingMigrants]);
      added = newMigrants.length;
      addAuditLog('استيراد كشف', 'المهاجرون غير الشرعيين', `استيراد ${added} سجل مهاجر من ${sourceName}`);
      notifySovereignDataUpdated('migrant');
    }
    return { added, updated, skippedInvalid, watchlistHits, moduleLabel: CATEGORY_LABELS.migrant };
  }

  // 6. Refugees
  if (category === 'refugee') {
    const existingRefugees = getRefugees();
    const newRefugees: RefugeeRecord[] = [];
    records.forEach((rec, i) => {
      const deptVal = validateRecordForDepartment(rec, 'refugee');
      if (!deptVal.isValid) {
        skippedInvalid++;
        return;
      }
      const docRef = deptVal.idNumber || `PENDING-${today.replace(/-/g, '')}-${String(existingRefugees.length + i + 1).padStart(3, '0')}`;
      checkRowWatchlist(deptVal.fullName, deptVal.idNumber);
      const recEntryDate = rec.entryDate || today;
      const recSourceFile = rec.sourceFileName || sourceName;
      const enrichedNotes = composeEnrichedAdditionalInfo({
        existingInfo: rec.additionalInfo || rec.notes,
        unmappedFields: rec.unmappedFields,
        sourceFileName: recSourceFile,
        entryDate: recEntryDate
      });
      newRefugees.push({
        id: generateId(),
        unhcrNumber: docRef.startsWith('UNHCR') ? docRef : `UNHCR-${docRef}`,
        temporaryPermitNumber: `تصريح-لجوء-${today.slice(0, 4)}-${String(existingRefugees.length + i + 1).padStart(3, '0')}`,
        fullName: deptVal.fullName,
        nationality: rec.nationality || rec.country || 'الصومال',
        arrivalDate: rec.receiveDate || today,
        familyMembersCount: 1,
        securityVettingStatus: 'مبرأ ومطابق',
        vettingOfficer: rec.investigatingOfficer || officerName,
        permitStatus: 'ساري',
        permitExpiryDate: rec.expiryDate || new Date(Date.now() + 365 * 86400000).toISOString().split('T')[0],
        qrVerificationCode: `REF:UNHCR:${docRef}:${deptVal.fullName}`,
        residentialAddress: rec.governorate || 'أمانة العاصمة - صنعاء',
        phone: rec.phone || '',
        entryDate: recEntryDate,
        sourceFileName: recSourceFile,
        sponsorName: rec.sponsorName || undefined,
        sponsorPhone: rec.sponsorPhone || undefined,
        sponsorNationalId: rec.sponsorNationalId || undefined,
        sponsorAddress: rec.sponsorAddress || undefined,
        notes: enrichedNotes,
        additionalInfo: enrichedNotes,
        createdAt: now,
        updatedAt: now
      });
    });
    if (newRefugees.length > 0) {
      saveRefugees([...newRefugees, ...existingRefugees]);
      added = newRefugees.length;
      addAuditLog('استيراد كشف', 'اللاجئون', `استيراد ${added} ملف لاجئ من ${sourceName}`);
      notifySovereignDataUpdated('refugee');
    }
    return { added, updated, skippedInvalid, watchlistHits, moduleLabel: CATEGORY_LABELS.refugee };
  }

  // 7. Movement Permits
  if (category === 'permit') {
    const existingPermits = getMovementPermits();
    const first = records[0] || {};
    const pMeta = extra?.permitDetails;
    const validPersons = records
      .map(r => isStrictValidPersonRecord(r))
      .filter(res => res.isValid);
    const firstFullName = pMeta?.delegationHead || validPersons[0]?.fullName || extractFullNameFromRecord(first);
    const permitCode = pMeta?.permitCode || `تصريح-موحد-${Date.now().toString().slice(-4)}`;
    const passNo =
      pMeta?.passportNumber ||
      validPersons[0]?.idNumber ||
      (isValidPassportOrDocNumber(first.idNumber) ? String(first.idNumber).trim() : '');
    const permitEntryDate = first.entryDate || today;
    const enrichedPermitNotes = composeEnrichedAdditionalInfo({
      existingInfo: first.additionalInfo || first.notes,
      unmappedFields: first.unmappedFields,
      sourceFileName: sourceName,
      entryDate: permitEntryDate
    });

    const newPermit: InternalMovementPermit = {
      id: generateId(),
      permitCode,
      delegationName: pMeta?.delegationName || first.agency || first.organization || firstFullName || `وفد مستورد (${sourceName})`,
      organizationType: (pMeta?.organizationType as any) || 'منظمة دولية (INGO)',
      authorizedRoute: pMeta?.authorizedRoute || first.destination || 'صنعاء -> ذمار -> إب -> تعز',
      allowedCheckpoints: ['نقطة العلم', 'نقطة يسلح'],
      vehicleDetails: [{ plate: 'مهمة رسمية', model: 'سيارة بعثة', color: 'أبيض' }],
      delegationHead: firstFullName || pMeta?.delegationName || 'رئيس الوفد',
      passportNumber: passNo,
      passengersCount: pMeta?.passengersCount || validPersons.length || 1,
      passengersList:
        validPersons.length > 0
          ? validPersons.map((vp, idx) => ({
              fullName: vp.fullName,
              passportNumber: vp.idNumber,
              nationality: records[idx]?.country || 'أجنبي',
            }))
          : undefined,
      securityEscortNeeded: false,
      validFrom: pMeta?.validFrom || first.receiveDate || today,
      validTo: pMeta?.validTo || first.expiryDate || new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0],
      accommodationPlace: 'مقر المنظمة الرسمي',
      qrVerificationCode: `PERMIT:${permitCode}:${pMeta?.passengersCount || validPersons.length || 1}`,
      approvalStatus: 'معتمد رسمياً',
      approvedBy: officerName,
      entryDate: permitEntryDate,
      sourceFileName: sourceName,
      sponsorName: first.sponsorName || undefined,
      sponsorPhone: first.sponsorPhone || undefined,
      sponsorNationalId: first.sponsorNationalId || undefined,
      sponsorAddress: first.sponsorAddress || undefined,
      notes: enrichedPermitNotes,
      additionalInfo: enrichedPermitNotes,
      createdAt: now,
      updatedAt: now
    };
    saveMovementPermits([newPermit, ...existingPermits]);
    added = 1;
    validPersons.forEach(vp => checkRowWatchlist(vp.fullName, vp.idNumber));
    addAuditLog('استيراد كشف', 'تصاريح التنقل', `إصدار تصريح تنقل (${newPermit.passengersCount} مرافقين) من ${sourceName}`, newPermit.id);
    notifySovereignDataUpdated('permit');
    return { added, updated, skippedInvalid, watchlistHits, moduleLabel: CATEGORY_LABELS.permit };
  }

  // 8. Reports & Summaries
  if (category === 'report') {
    const existingReports = getReports();
    const newReports: Report[] = records.map((rec, idx) => {
      const fullName = extractFullNameFromRecord(rec) || rec.title || rec.sendingAuthority || sourceName;
      const idNo = isValidPassportOrDocNumber(rec.idNumber || rec.passportNumber) ? (rec.idNumber || rec.passportNumber) : '';
      const fallbackTitle =
        rec.subject ||
        (rec.transportDetails?.batchName ? `تقرير إرسالية / ملخص: ${rec.transportDetails.batchName}` : '') ||
        `بلاغ / تقرير وارد: ${fullName}`;
      const recEntryDate = rec.entryDate || today;
      const recSourceFile = rec.sourceFileName || sourceName;
      const enrichedNotes = composeEnrichedAdditionalInfo({
        existingInfo: rec.additionalInfo || rec.notes,
        unmappedFields: rec.unmappedFields,
        sourceFileName: recSourceFile,
        entryDate: recEntryDate
      });
      return {
        id: generateId(),
        autoNumber: rec.autoNumber || `RPT-${today.replace(/-/g, '')}-${String(existingReports.length + idx + 1).padStart(3, '0')}`,
        reportDate: rec.reportDate || rec.receiveDate || today,
        sendingAuthority: rec.sendingAuthority || rec.agency || rec.organization || defaultPort,
        subject: rec.subject || rec.title || fallbackTitle,
        priority: rec.priority || 'عادي',
        actionsTaken: rec.actionsTaken || 'تم الأرشفة والربط الآلي عبر مركز الاستيراد الموحد',
        title: rec.title || fallbackTitle,
        description:
          rec.description ||
          `مستورد من ${recSourceFile} | الجهة/الاسم: ${fullName}${idNo ? ` | المرجع: ${idNo}` : ''} | التفاصيل: ${rec.vettingResult || enrichedNotes || 'قيد المراجعة'}`,
        type: rec.type || (rec.transportDetails ? 'كشف إرسالية وتسهيل مرور' : 'ضبط أمني'),
        status: rec.status === 'معتمد' ? 'معتمد' : 'جديد',
        entryDate: recEntryDate,
        sourceFileName: recSourceFile,
        sponsorName: rec.sponsorName || undefined,
        sponsorPhone: rec.sponsorPhone || undefined,
        sponsorNationalId: rec.sponsorNationalId || undefined,
        sponsorAddress: rec.sponsorAddress || undefined,
        notes: enrichedNotes,
        additionalInfo: enrichedNotes,
        transportDetails: rec.transportDetails,
        linkedTravelerIds: Array.isArray(rec.linkedTravelerIds) ? rec.linkedTravelerIds : undefined,
        createdAt: now,
        updatedAt: now,
        attachments: Array.isArray(rec.attachments) ? rec.attachments : []
      };
    });
    saveReports([...newReports, ...existingReports]);
    added = newReports.length;
    addAuditLog('استيراد كشف', 'المسافرين', `استيراد وإدراج ${added} تقرير / بلاغ من ${sourceName}`);
    notifySovereignDataUpdated('report');
    return { added, updated, skippedInvalid, watchlistHits, moduleLabel: CATEGORY_LABELS.report };
  }

  // Default: 'traveler' (المسافرين وحركة المنافذ والتأشيرات ووكالات السفر)
  const normalizedTravelers: any[] = [];
  for (const row of records) {
    const normalizedRow: any = { ...row };

    ['fullName', 'passportName', 'firstName', 'secondName', 'thirdName', 'fourthName', 'lastName', 'center', 'agency', 'visaType', 'status', 'returnReason', 'governorate', 'destination', 'visitReason', 'sponsorName', 'sponsorAddress'].forEach(k => {
      if (normalizedRow[k] !== undefined && normalizedRow[k] !== null) {
        normalizedRow[k] = cleanArabicText(String(normalizedRow[k]));
      }
    });

    if (!normalizedRow.country && normalizedRow.nationality) {
      normalizedRow.country = normalizedRow.nationality;
    }
    if (!normalizedRow.idNumber && normalizedRow.passportNumber) {
      normalizedRow.idNumber = String(normalizedRow.passportNumber).trim();
    } else if (normalizedRow.idNumber) {
      normalizedRow.idNumber = String(normalizedRow.idNumber).trim().replace(/\.0$/, '');
    }

    const strict = isStrictValidPersonRecord(normalizedRow);
    if (!strict.isValid) {
      skippedInvalid++;
      continue;
    }

    normalizedRow.fullName = strict.fullName;
    normalizedRow.idNumber = strict.idNumber;
    if (!normalizedRow.firstName) {
      normalizedRow.firstName = strict.firstName;
      normalizedRow.secondName = normalizedRow.secondName || strict.secondName;
      normalizedRow.thirdName = normalizedRow.thirdName || strict.thirdName;
      normalizedRow.fourthName = normalizedRow.fourthName || strict.fourthName;
      normalizedRow.lastName = normalizedRow.lastName || strict.lastName;
    }

    if (!normalizedRow.agency && normalizedRow.organization) {
      normalizedRow.agency = cleanArabicText(String(normalizedRow.organization));
    }
    if (!normalizedRow.destination && normalizedRow.workLocation) {
      normalizedRow.destination = cleanArabicText(String(normalizedRow.workLocation));
    }
    if (normalizedRow.serialNumber !== undefined) {
      normalizedRow.serialNumber = String(normalizedRow.serialNumber).trim().replace(/\.0$/, '');
    }

    const rawDate = normalizedRow.exitDate || normalizedRow.receiveDate;
    if (rawDate) {
      const formattedDate = formatParsedDate(rawDate);
      normalizedRow.exitDate = formattedDate;
      normalizedRow.receiveDate = formattedDate;
    }

    const rowEntryDate = normalizedRow.entryDate ? formatParsedDate(normalizedRow.entryDate) : today;
    normalizedRow.entryDate = rowEntryDate;
    normalizedRow.dataEntryDate = rowEntryDate;
    normalizedRow.sourceFileName = normalizedRow.sourceFileName || sourceName;
    normalizedRow.additionalInfo = composeEnrichedAdditionalInfo({
      existingInfo: normalizedRow.additionalInfo || normalizedRow.notes,
      unmappedFields: normalizedRow.unmappedFields,
      sourceFileName: normalizedRow.sourceFileName,
      entryDate: rowEntryDate
    });

    if (!normalizedRow.governorate && normalizedRow.center) {
      normalizedRow.governorate = inferGovernorateFromCenter(normalizedRow.center);
    }
    if (!normalizedRow.visitReason && normalizedRow.visaType) {
      normalizedRow.visitReason = normalizedRow.visaType;
    }

    checkRowWatchlist(strict.fullName, strict.idNumber);
    normalizedTravelers.push(normalizedRow);
  }

  if (extra?.agencyReceipt?.agencyName) {
    syncAgencyWithPhone(extra.agencyReceipt.agencyName, extra.agencyReceipt.agencyPhone);
  }

  const batchResult = smartBatchUpsertTravelers(normalizedTravelers, `استيراد موحد: ${sourceName}`);
  added = batchResult.added;
  updated = batchResult.updated;

  const agencyNote =
    batchResult.linkedAgenciesCount > 0
      ? ` — وربط ${batchResult.linkedAgenciesCount} وكالة سفر`
      : '';

  if (added > 0 || updated > 0) {
    addAuditLog(
      'استيراد كشف',
      'المسافرين',
      `استيراد ودمج ذكي من المركز الموحد: ${sourceName} (${added} جديد، ${updated} تحديث${agencyNote})`
    );
    notifySovereignDataUpdated('traveler');
    if (batchResult.createdAgencies.length > 0 || batchResult.linkedAgenciesCount > 0) {
      notifySovereignDataUpdated('companies');
    }
  }
  return {
    added,
    updated,
    skippedInvalid,
    watchlistHits,
    moduleLabel: CATEGORY_LABELS.traveler,
    linkedAgenciesCount: batchResult.linkedAgenciesCount,
    createdAgencies: batchResult.createdAgencies
  };
}

/**
 * نسخة غير متزامنة ومقسمة (Chunked) من distributeRecordsToModule لمعالجة كشوفات 3000+ سجل بسلاسة
 */
export async function distributeRecordsToModuleAsync(
  category: UnifiedImportCategory,
  records: any[],
  sourceName: string,
  extra?: DistributeExtraPayload & {
    onProgress?: (percent: number) => void;
  }
): Promise<DistributeResult> {
  if (category !== 'traveler') {
    extra?.onProgress?.(50);
    await new Promise<void>(r => setTimeout(r, 0));
    const res = distributeRecordsToModule(category, records, sourceName, extra);
    extra?.onProgress?.(100);
    return res;
  }

  const indexedReports = getReports().map(r => {
    const norm = normalizeArabic(`${r.title || ''} ${r.description || ''}`);
    return {
      title: r.title,
      normText: norm,
      normLower: norm.toLowerCase()
    };
  });

  const watchlistHits: WatchlistHit[] = [];
  const checkRowWatchlist = (name: string, idNum: string) => {
    if (indexedReports.length === 0) return;
    const cleanId = idNum ? normalizeArabic(idNum).toLowerCase() : '';
    const cleanName = name ? normalizeArabic(name) : '';
    if (cleanId.length < 4 && cleanName.length < 6) return;

    const hit = indexedReports.find(r => {
      if (cleanId.length >= 4 && r.normLower.includes(cleanId)) return true;
      if (cleanName.length >= 6 && r.normText.includes(cleanName)) return true;
      return false;
    });
    if (hit) {
      watchlistHits.push({
        travelerName: name || idNum,
        idNumber: idNum || '-',
        matchedReportTitle: hit.title
      });
    }
  };

  const fieldsToClean = [
    'fullName',
    'passportName',
    'firstName',
    'secondName',
    'thirdName',
    'fourthName',
    'lastName',
    'center',
    'agency',
    'visaType',
    'status',
    'returnReason',
    'governorate',
    'destination',
    'visitReason',
    'sponsorName',
    'sponsorAddress'
  ];

  const todayIso = getTodayIsoDate();
  const normalizedTravelers: any[] = [];
  let skippedInvalid = 0;
  const CHUNK_SIZE = 350;
  const total = records.length;

  for (let i = 0; i < total; i++) {
    const normalizedRow: any = { ...records[i] };

    for (let kIdx = 0; kIdx < fieldsToClean.length; kIdx++) {
      const k = fieldsToClean[kIdx];
      if (normalizedRow[k] !== undefined && normalizedRow[k] !== null) {
        normalizedRow[k] = cleanArabicText(String(normalizedRow[k]));
      }
    }

    if (!normalizedRow.country && normalizedRow.nationality) {
      normalizedRow.country = normalizedRow.nationality;
    }
    if (!normalizedRow.idNumber && normalizedRow.passportNumber) {
      normalizedRow.idNumber = String(normalizedRow.passportNumber).trim();
    } else if (normalizedRow.idNumber) {
      normalizedRow.idNumber = String(normalizedRow.idNumber).trim().replace(/\.0$/, '');
    }

    const strict = isStrictValidPersonRecord(normalizedRow);
    if (!strict.isValid) {
      skippedInvalid++;
      if (i > 0 && i % CHUNK_SIZE === 0) {
        extra?.onProgress?.(Math.round((i / total) * 45));
        await new Promise<void>(r => setTimeout(r, 0));
      }
      continue;
    }

    normalizedRow.fullName = strict.fullName;
    normalizedRow.idNumber = strict.idNumber;
    if (!normalizedRow.firstName) {
      normalizedRow.firstName = strict.firstName;
      normalizedRow.secondName = normalizedRow.secondName || strict.secondName;
      normalizedRow.thirdName = normalizedRow.thirdName || strict.thirdName;
      normalizedRow.fourthName = normalizedRow.fourthName || strict.fourthName;
      normalizedRow.lastName = normalizedRow.lastName || strict.lastName;
    }

    if (!normalizedRow.agency && normalizedRow.organization) {
      normalizedRow.agency = cleanArabicText(String(normalizedRow.organization));
    }
    if (!normalizedRow.destination && normalizedRow.workLocation) {
      normalizedRow.destination = cleanArabicText(String(normalizedRow.workLocation));
    }
    if (normalizedRow.serialNumber !== undefined) {
      normalizedRow.serialNumber = String(normalizedRow.serialNumber).trim().replace(/\.0$/, '');
    }

    const rawDate = normalizedRow.exitDate || normalizedRow.receiveDate;
    if (rawDate) {
      const formattedDate = formatParsedDate(rawDate);
      normalizedRow.exitDate = formattedDate;
      normalizedRow.receiveDate = formattedDate;
    }

    const rowEntryDate = normalizedRow.entryDate ? formatParsedDate(normalizedRow.entryDate) : todayIso;
    normalizedRow.entryDate = rowEntryDate;
    normalizedRow.dataEntryDate = rowEntryDate;
    normalizedRow.sourceFileName = normalizedRow.sourceFileName || sourceName;
    normalizedRow.additionalInfo = composeEnrichedAdditionalInfo({
      existingInfo: normalizedRow.additionalInfo || normalizedRow.notes,
      unmappedFields: normalizedRow.unmappedFields,
      sourceFileName: normalizedRow.sourceFileName,
      entryDate: rowEntryDate
    });

    if (!normalizedRow.governorate && normalizedRow.center) {
      normalizedRow.governorate = inferGovernorateFromCenter(normalizedRow.center);
    }
    if (!normalizedRow.visitReason && normalizedRow.visaType) {
      normalizedRow.visitReason = normalizedRow.visaType;
    }

    checkRowWatchlist(strict.fullName, strict.idNumber);
    normalizedTravelers.push(normalizedRow);

    if (i > 0 && i % CHUNK_SIZE === 0) {
      extra?.onProgress?.(Math.round((i / total) * 45));
      await new Promise<void>(r => setTimeout(r, 0));
    }
  }

  if (extra?.agencyReceipt?.agencyName) {
    syncAgencyWithPhone(extra.agencyReceipt.agencyName, extra.agencyReceipt.agencyPhone);
  }

  const batchResult = await smartBatchUpsertTravelersAsync(
    normalizedTravelers,
    `استيراد موحد: ${sourceName}`,
    p => extra?.onProgress?.(45 + Math.round(p * 0.55))
  );

  const agencyNote =
    batchResult.linkedAgenciesCount > 0 ? ` — وربط ${batchResult.linkedAgenciesCount} وكالة سفر` : '';

  if (batchResult.added > 0 || batchResult.updated > 0) {
    addAuditLog(
      'استيراد كشف',
      'المسافرين',
      `استيراد ودمج ذكي من المركز الموحد: ${sourceName} (${batchResult.added} جديد، ${batchResult.updated} تحديث${agencyNote})`
    );
    notifySovereignDataUpdated('traveler');
    if (batchResult.createdAgencies.length > 0 || batchResult.linkedAgenciesCount > 0) {
      notifySovereignDataUpdated('companies');
    }
  }

  return {
    added: batchResult.added,
    updated: batchResult.updated,
    skippedInvalid,
    watchlistHits,
    moduleLabel: CATEGORY_LABELS.traveler,
    linkedAgenciesCount: batchResult.linkedAgenciesCount,
    createdAgencies: batchResult.createdAgencies
  };
}


