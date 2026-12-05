/**
 * محرك استخراج البيانات الذكي من الصور (جوازات سفر، وثائق إقامة، ومحاضر ضبط أمنية)
 * Intelligent Image OCR & Document Data Extractor
 */

import { ExtractedTravelerData } from './types';
import { cleanArabicText, normalizeArabic } from './storage';
import { formatParsedDate, splitFullName } from './localDocumentParser';
import {
  extractAndValidatePersonName,
  isStrictValidPersonRecord,
  isValidPassportOrDocNumber,
  toWesternDigits,
} from './nameSanitizer';
import { brain } from './LearningBrainService';
import { preprocessImageForOcr, runTesseractOcr } from '../services/tesseractOcrService';
import { getTodayIsoDate, composeEnrichedAdditionalInfo } from './unifiedRecordFields';

export interface VisaDetailsMeta {
  visaNumber?: string;
  applicationNumber?: string;
  refNumber?: string;
  sponsorName?: string;
  validFrom?: string;
  validUntil?: string;
  stayDuration?: string;
  occupation?: string;
  placeOfIssue?: string;
  entryType?: string;
}

export interface AgencyReceiptMeta {
  agencyName?: string;
  branch?: string;
  licenseNumber?: string;
  bondNumber?: string;
  agencyPhone?: string;
  clientPhones?: string;
  destination?: string;
  receiptDate?: string;
  notes?: string;
}

export interface MemoDataMeta {
  memoNumber?: string;
  memoDate?: string;
  senderEntity?: string;
  recipientEntity?: string;
  subject?: string;
  letterType?: string;
  agencyPhone?: string;
  representativeName?: string;
  representativeRelation?: string;
  representativeIdNumber?: string;
  representativePhone?: string;
  summaryText?: string;
  requestedPassports?: Array<{
    travelerName: string;
    passportNumber: string;
    nationality?: string;
    notes?: string;
  }>;
}

export interface HandoverDeclarationMeta {
  isSignedHandover?: boolean;
  ownerName?: string;
  ownerPassportNumber?: string;
  recipientName?: string;
  relationToOwner?: string;
  recipientPhone?: string;
  recipientIdOrPassport?: string;
  declarationText?: string;
  hasFingerprint?: boolean;
  handoverDate?: string;
}

export interface PermitDetailsMeta {
  permitCode?: string;
  delegationName?: string;
  organizationType?: string;
  authorizedRoute?: string;
  delegationHead?: string;
  passportNumber?: string;
  passengersCount?: number;
  validFrom?: string;
  validTo?: string;
}

export interface ImageExtractionResult {
  docType:
    | 'passport'
    | 'seizure_memo'
    | 'id_card'
    | 'visa'
    | 'agency_voucher'
    | 'agency_handover_memo'
    | 'handover_declaration'
    | 'movement_permit'
    | 'official_memo'
    | 'handwritten_memo'
    | 'handwritten_list'
    | 'unknown';
  docTypeLabel: string;
  suggestedDepartment:
    | 'travelers'
    | 'foreigners'
    | 'seizures'
    | 'refugees'
    | 'migrants'
    | 'correspondence'
    | 'permits'
    | 'mofa_visas'
    | 'reports';
  confidence: number;
  isHandwritten?: boolean;
  rejectedInvalidCount?: number;
  appliedBrainCorrections?: Array<{ from: string; to: string }>;
  travelerData?: ExtractedTravelerData;
  records?: ExtractedTravelerData[];
  seizureData?: {
    recordNumber: string;
    sendingUnit?: string;
    seizurePort: string;
    seizureDate: string;
    driverName: string;
    driverPhone?: string;
    carPlate: string;
    direction: string;
    reason: string;
    handoverStatusNote?: string;
    passports: Array<{
      travelerName: string;
      passportNumber: string;
      nationality: string;
      issueDate?: string;
      issueGovernorate?: string;
    }>;
  };
  visaDetails?: VisaDetailsMeta;
  agencyReceipt?: AgencyReceiptMeta;
  memoData?: MemoDataMeta;
  handoverDeclaration?: HandoverDeclarationMeta;
  permitDetails?: PermitDetailsMeta;
  rawTextSample?: string;
  sourceImageName: string;
}

export const ATTACHED_IMAGE_SAMPLES: Array<{
  name: string;
  filename: string;
  url: string;
  tag: string;
  department: 'travelers' | 'foreigners' | 'seizures' | 'refugees' | 'migrants';
  desc: string;
}> = [];

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function resizeImageDataUrl(dataUrl: string, maxDim = 1600): Promise<{ dataUrl: string; mimeType: string }> {
  if (typeof document === 'undefined' || !dataUrl.startsWith('data:image/')) {
    return { dataUrl, mimeType: 'image/jpeg' };
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const { width, height } = img;
        if (!width || !height || (width <= maxDim && height <= maxDim)) {
          resolve({ dataUrl, mimeType: 'image/jpeg' });
          return;
        }
        const scale = Math.min(maxDim / width, maxDim / height);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({ dataUrl, mimeType: 'image/jpeg' });
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve({ dataUrl: canvas.toDataURL('image/jpeg', 0.9), mimeType: 'image/jpeg' });
      } catch {
        resolve({ dataUrl, mimeType: 'image/jpeg' });
      }
    };
    img.onerror = () => resolve({ dataUrl, mimeType: 'image/jpeg' });
    img.src = dataUrl;
  });
}

async function enhanceDataUrlForLocalOcr(dataUrl: string): Promise<string> {
  if (typeof document === 'undefined' || !dataUrl.startsWith('data:image/')) {
    return dataUrl;
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const enhanced = preprocessImageForOcr(img, { contrast: 45, adaptiveBinarize: true });
        resolve(enhanced || dataUrl);
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

function calcAge(isoDate?: string, explicitAge?: any): number {
  const numAge = Number(explicitAge);
  if (Number.isFinite(numAge) && numAge > 0 && numAge < 120) return numAge;
  if (isoDate && /^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    const yr = parseInt(isoDate.slice(0, 4), 10);
    const diff = new Date().getFullYear() - yr;
    if (diff >= 0 && diff < 120) return diff;
  }
  return 0;
}

function cleanPhoneString(raw?: any): string {
  const w = toWesternDigits(String(raw || '')).replace(/[^\d+\s\/,-]/g, '').trim();
  return w;
}

function cleanVisaDetails(raw: any): VisaDetailsMeta | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const meta: VisaDetailsMeta = {
    visaNumber: toWesternDigits(String(raw.visaNumber || '')).trim(),
    applicationNumber: toWesternDigits(String(raw.applicationNumber || '')).trim(),
    refNumber: toWesternDigits(String(raw.refNumber || '')).trim(),
    sponsorName: cleanArabicText(String(raw.sponsorName || '')),
    validFrom: formatParsedDate(toWesternDigits(String(raw.validFrom || ''))),
    validUntil: formatParsedDate(toWesternDigits(String(raw.validUntil || ''))),
    stayDuration: cleanArabicText(toWesternDigits(String(raw.stayDuration || ''))),
    occupation: cleanArabicText(String(raw.occupation || '')),
    placeOfIssue: cleanArabicText(String(raw.placeOfIssue || '')),
    entryType: cleanArabicText(String(raw.entryType || '')),
  };
  return Object.values(meta).some(Boolean) ? meta : undefined;
}

function cleanAgencyReceipt(raw: any): AgencyReceiptMeta | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const meta: AgencyReceiptMeta = {
    agencyName: cleanArabicText(String(raw.agencyName || '')),
    branch: cleanArabicText(String(raw.branch || '')),
    licenseNumber: toWesternDigits(String(raw.licenseNumber || '')).trim(),
    bondNumber: toWesternDigits(String(raw.bondNumber || '')).trim(),
    agencyPhone: cleanPhoneString(raw.agencyPhone),
    clientPhones: cleanPhoneString(raw.clientPhones),
    destination: cleanArabicText(String(raw.destination || '')),
    receiptDate: formatParsedDate(toWesternDigits(String(raw.receiptDate || ''))),
    notes: cleanArabicText(String(raw.notes || '')),
  };
  return Object.values(meta).some(Boolean) ? meta : undefined;
}

function cleanMemoData(raw: any): MemoDataMeta | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const reqList = Array.isArray(raw.requestedPassports)
    ? raw.requestedPassports
        .map((p: any) => {
          const check = isStrictValidPersonRecord({
            fullName: p?.travelerName || p?.fullName,
            passportNumber: p?.passportNumber || p?.idNumber,
          });
          if (!check.isValid) return null;
          return {
            travelerName: check.fullName,
            passportNumber: check.idNumber,
            nationality: cleanArabicText(String(p?.nationality || 'اليمن')) || 'اليمن',
            notes: cleanArabicText(String(p?.notes || '')),
          };
        })
        .filter((x: { travelerName: string; passportNumber: string; nationality: string; notes: string } | null): x is { travelerName: string; passportNumber: string; nationality: string; notes: string } => x !== null)
    : [];

  const repCheck = extractAndValidatePersonName(cleanArabicText(String(raw.representativeName || '')), {
    allowEnglish: true,
    requireTwoWords: true,
  });
  const repIdRaw = toWesternDigits(String(raw.representativeIdNumber || '')).replace(/\s+/g, '').trim();

  const meta: MemoDataMeta = {
    memoNumber: toWesternDigits(String(raw.memoNumber || '')).trim(),
    memoDate: formatParsedDate(toWesternDigits(String(raw.memoDate || ''))),
    senderEntity: cleanArabicText(String(raw.senderEntity || '')),
    recipientEntity: cleanArabicText(String(raw.recipientEntity || '')),
    subject: cleanArabicText(String(raw.subject || '')),
    letterType: cleanArabicText(String(raw.letterType || '')),
    agencyPhone: cleanPhoneString(raw.agencyPhone),
    representativeName: repCheck.isValid ? repCheck.fullName : '',
    representativeRelation: cleanArabicText(String(raw.representativeRelation || '')),
    representativeIdNumber: isValidPassportOrDocNumber(repIdRaw) ? repIdRaw : '',
    representativePhone: cleanPhoneString(raw.representativePhone),
    summaryText: cleanArabicText(String(raw.summaryText || '')),
    requestedPassports: reqList.length > 0 ? reqList : undefined,
  };
  return Object.values(meta).some(v => (Array.isArray(v) ? v.length > 0 : Boolean(v))) ? meta : undefined;
}

function cleanHandoverDeclaration(raw: any): HandoverDeclarationMeta | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const ownerNameCheck = extractAndValidatePersonName(cleanArabicText(String(raw.ownerName || '')), {
    allowEnglish: true,
    requireTwoWords: true,
  });
  const ownerPass = toWesternDigits(String(raw.ownerPassportNumber || '')).replace(/\s+/g, '').trim();
  const recNameCheck = extractAndValidatePersonName(cleanArabicText(String(raw.recipientName || '')), {
    allowEnglish: true,
    requireTwoWords: true,
  });
  const recId = toWesternDigits(String(raw.recipientIdOrPassport || '')).replace(/\s+/g, '').trim();

  const meta: HandoverDeclarationMeta = {
    isSignedHandover: Boolean(raw.isSignedHandover),
    ownerName: ownerNameCheck.isValid ? ownerNameCheck.fullName : '',
    ownerPassportNumber: isValidPassportOrDocNumber(ownerPass) ? ownerPass : '',
    recipientName: recNameCheck.isValid ? recNameCheck.fullName : '',
    relationToOwner: cleanArabicText(String(raw.relationToOwner || '')),
    recipientPhone: cleanPhoneString(raw.recipientPhone),
    recipientIdOrPassport: isValidPassportOrDocNumber(recId) ? recId : '',
    declarationText: cleanArabicText(String(raw.declarationText || '')),
    hasFingerprint: Boolean(raw.hasFingerprint),
    handoverDate: formatParsedDate(toWesternDigits(String(raw.handoverDate || ''))),
  };

  if (!meta.declarationText && !meta.recipientName && !meta.ownerPassportNumber && !meta.isSignedHandover) {
    return undefined;
  }
  return meta;
}

function cleanPermitDetails(raw: any): PermitDetailsMeta | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const headCheck = extractAndValidatePersonName(cleanArabicText(String(raw.delegationHead || '')), {
    allowEnglish: true,
    requireTwoWords: true,
  });
  const passRaw = toWesternDigits(String(raw.passportNumber || '')).replace(/\s+/g, '').trim();
  const meta: PermitDetailsMeta = {
    permitCode: toWesternDigits(String(raw.permitCode || '')).trim(),
    delegationName: cleanArabicText(String(raw.delegationName || '')),
    organizationType: cleanArabicText(String(raw.organizationType || '')),
    authorizedRoute: cleanArabicText(String(raw.authorizedRoute || '')),
    delegationHead: headCheck.isValid ? headCheck.fullName : '',
    passportNumber: isValidPassportOrDocNumber(passRaw) ? passRaw : '',
    passengersCount: Number(raw.passengersCount) > 0 ? Number(raw.passengersCount) : undefined,
    validFrom: formatParsedDate(toWesternDigits(String(raw.validFrom || ''))),
    validTo: formatParsedDate(toWesternDigits(String(raw.validTo || ''))),
  };
  return Object.values(meta).some(Boolean) ? meta : undefined;
}

function normalizeRecordWithBrainAndSanitizer(
  src: any,
  fileName: string,
  extraMeta: { isHandwritten?: boolean; visaDetails?: VisaDetailsMeta; agencyReceipt?: AgencyReceiptMeta } = {}
): {
  record: ExtractedTravelerData | null;
  corrections: Array<{ from: string; to: string }>;
  rejectionReason?: string;
} {
  const allCorrections: Array<{ from: string; to: string }> = [];

  const applyField = (raw: any, hint: string): string => {
    const str = cleanArabicText(toWesternDigits(String(raw || '')));
    if (!str) return '';
    const res = brain.applyLearnedHandwritingCorrections(str, hint);
    if (res.appliedCorrections.length > 0) {
      allCorrections.push(...res.appliedCorrections);
    }
    return res.text;
  };

  const rawJoinedName = cleanArabicText(
    src.fullNameArabic ||
      src.fullName ||
      [src.firstName, src.secondName, src.thirdName, src.fourthName, src.lastName].filter(Boolean).join(' ') ||
      src.fullNameEnglish ||
      src.passportName
  );
  const correctedName = applyField(rawJoinedName, 'fullName');

  const rawId = toWesternDigits(String(src.idNumber || src.passportNumber || '')).replace(/\s+/g, '').trim();
  const rawNationalId = toWesternDigits(String(src.nationalId || '')).replace(/\s+/g, '').trim();

  // Strict Zero-Fake-Data Gate: must have BOTH valid passport/ID number AND plausible multi-word human name
  const strict = isStrictValidPersonRecord({
    fullName: correctedName,
    idNumber: rawId || rawNationalId,
    passportName: src.fullNameEnglish || src.passportName,
  });

  if (!strict.isValid) {
    return {
      record: null,
      corrections: allCorrections,
      rejectionReason: strict.rejectionReason,
    };
  }

  const splitParts = splitFullName(strict.fullName);
  const fClean = extractAndValidatePersonName(applyField(src.firstName, 'fullName'), { allowEnglish: true }).fullName;
  const sClean = extractAndValidatePersonName(applyField(src.secondName, 'fullName'), { allowEnglish: true }).fullName;
  const tClean = extractAndValidatePersonName(applyField(src.thirdName, 'fullName'), { allowEnglish: true }).fullName;
  const foClean = extractAndValidatePersonName(applyField(src.fourthName, 'fullName'), { allowEnglish: true }).fullName;
  const lClean = extractAndValidatePersonName(applyField(src.lastName, 'fullName'), { allowEnglish: true }).fullName;

  const firstName = fClean || splitParts.firstName;
  const secondName = sClean || splitParts.secondName;
  const thirdName = tClean || splitParts.thirdName;
  const fourthName = foClean || splitParts.fourthName;
  const lastName = lClean || splitParts.lastName;

  const birthDate = formatParsedDate(toWesternDigits(String(src.birthDate || src.dateOfBirth || '')));
  const issueDate = formatParsedDate(toWesternDigits(String(src.issueDate || '')));
  const expiryDate = formatParsedDate(toWesternDigits(String(src.expiryDate || '')));
  const receiveDate = formatParsedDate(toWesternDigits(String(src.receiveDate || src.exitDate || '')));
  const age = calcAge(birthDate, src.age);

  const countryRaw = applyField(src.country || src.nationality || 'اليمن', 'country') || 'اليمن';
  const country = /اليمن|يمني|YEM/i.test(countryRaw) ? 'اليمن' : countryRaw;
  const governorate = applyField(src.governorate || src.placeOfBirth, 'governorate');
  const placeOfIssue = applyField(src.placeOfIssue || extraMeta.visaDetails?.placeOfIssue, 'placeOfIssue');
  const profession = applyField(src.profession || extraMeta.visaDetails?.occupation, 'profession');
  const destination = applyField(src.destination || extraMeta.agencyReceipt?.destination, 'destination');
  const agency = applyField(src.agency || extraMeta.agencyReceipt?.agencyName, 'agency');
  const center = applyField(src.center, 'center');
  const visitReason = applyField(src.visitReason || (extraMeta.visaDetails?.visaNumber ? 'تأشيرة عمل/زيارة' : ''), 'visitReason');
  const visaType = applyField(
    src.visaType || (extraMeta.visaDetails?.entryType || (extraMeta.visaDetails?.visaNumber ? 'تأشيرة سعودية' : '')),
    'visaType'
  );
  const gender = cleanArabicText(String(src.gender || ''));
  const statusRaw = applyField(src.status, 'status');
  const fullNameEnglish = String(src.fullNameEnglish || src.passportName || '').trim();
  const phone = cleanPhoneString(src.phone || extraMeta.agencyReceipt?.clientPhones);
  const entryDate = formatParsedDate(toWesternDigits(String(src.entryDate || ''))) || getTodayIsoDate();
  const sponsorName = cleanArabicText(String(src.sponsorName || extraMeta.visaDetails?.sponsorName || '')) || undefined;
  const sponsorPhone = cleanPhoneString(src.sponsorPhone) || undefined;
  const sponsorNationalId = toWesternDigits(String(src.sponsorNationalId || '')).replace(/\s+/g, '').trim() || undefined;
  const sponsorAddress = cleanArabicText(String(src.sponsorAddress || '')) || undefined;
  const requestNumber =
    toWesternDigits(String(src.requestNumber || extraMeta.visaDetails?.visaNumber || extraMeta.visaDetails?.applicationNumber || '')).trim();

  const knownKeys = new Set([
    'docType', 'isHandwritten', 'rawTranscribedText', 'serialNumber', 'fullName', 'fullNameArabic',
    'firstName', 'secondName', 'thirdName', 'fourthName', 'lastName', 'fullNameEnglish', 'passportName',
    'idNumber', 'passportNumber', 'nationalId', 'phone', 'country', 'nationality', 'governorate',
    'placeOfBirth', 'placeOfIssue', 'birthDate', 'dateOfBirth', 'issueDate', 'expiryDate', 'receiveDate',
    'exitDate', 'entryDate', 'age', 'profession', 'destination', 'agency', 'center', 'visitReason',
    'visaType', 'gender', 'status', 'requestNumber', 'notes', 'mrzText', 'sponsorName', 'sponsorPhone',
    'sponsorNationalId', 'sponsorAddress', 'visaDetails', 'agencyReceipt', 'memoData', 'handoverDeclaration',
    'permitDetails', 'seizureData', 'records', 'suggestedDepartment'
  ]);
  const unmappedFields: Record<string, string> = {};
  Object.entries(src).forEach(([k, v]) => {
    if (knownKeys.has(k) || v === undefined || v === null || typeof v === 'object') return;
    const strV = cleanArabicText(String(v)).trim();
    if (strV && strV !== '-' && strV !== '0') {
      unmappedFields[k] = strV;
    }
  });

  const infoParts = [
    extraMeta.isHandwritten ? 'مستخرج من نص/خط يد' : '',
    fullNameEnglish ? `الاسم بالإنجليزية: ${fullNameEnglish}` : '',
    birthDate ? `الميلاد: ${birthDate}` : '',
    gender ? `الجنس: ${gender}` : '',
    governorate ? `محل الميلاد: ${governorate}` : '',
    profession ? `المهنة: ${profession}` : '',
    placeOfIssue ? `جهة الإصدار: ${placeOfIssue}` : '',
    issueDate ? `تاريخ الإصدار: ${issueDate}` : '',
    expiryDate ? `تاريخ الانتهاء: ${expiryDate}` : '',
    extraMeta.visaDetails?.visaNumber ? `رقم التأشيرة: ${extraMeta.visaDetails.visaNumber}` : '',
    extraMeta.visaDetails?.applicationNumber ? `رقم الطلب: ${extraMeta.visaDetails.applicationNumber}` : '',
    extraMeta.visaDetails?.sponsorName ? `الكفيل: ${extraMeta.visaDetails.sponsorName}` : '',
    extraMeta.agencyReceipt?.bondNumber ? `سند وكالة رقم: ${extraMeta.agencyReceipt.bondNumber}` : '',
    src.mrzText ? `MRZ: ${String(src.mrzText).replace(/\s+/g, ' ').trim()}` : '',
    src.notes ? cleanArabicText(String(src.notes)) : ''
  ].filter(Boolean);

  const enrichedAdditionalInfo = composeEnrichedAdditionalInfo({
    existingInfo: infoParts.join(' | ') || `تم الاستخراج من صورة`,
    unmappedFields,
    sourceFileName: fileName,
    entryDate
  });

  return {
    record: {
      serialNumber: src.serialNumber ? toWesternDigits(String(src.serialNumber)).trim() : undefined,
      fullName: strict.fullName,
      firstName: firstName || strict.firstName || strict.fullName,
      secondName: secondName || strict.secondName,
      thirdName: thirdName || strict.thirdName,
      fourthName: fourthName || strict.fourthName,
      lastName: lastName || strict.lastName,
      passportName: fullNameEnglish,
      idNumber: strict.idNumber,
      nationalId: isValidPassportOrDocNumber(rawNationalId) && rawNationalId !== strict.idNumber ? rawNationalId : undefined,
      idType: src.docType === 'id_card' ? 'بطاقة' : 'جواز',
      phone,
      country,
      governorate,
      placeOfIssue,
      birthDate,
      issueDate,
      expiryDate,
      receiveDate,
      exitDate: receiveDate,
      entryDate,
      dataEntryDate: entryDate,
      sourceFileName: fileName,
      sponsorName,
      sponsorPhone,
      sponsorNationalId,
      sponsorAddress,
      gender,
      profession,
      age,
      destination,
      agency,
      center,
      visitReason,
      visaType,
      requestNumber: requestNumber || undefined,
      travelAllowed: /ممنوع|مرفوض|حظر|ضبط/.test(`${statusRaw} ${src.notes || ''}`) ? 'لا' : 'نعم',
      status: statusRaw || (extraMeta.visaDetails?.visaNumber ? 'مؤشر' : 'مستخرج آلياً'),
      unmappedFields: Object.keys(unmappedFields).length > 0 ? unmappedFields : undefined,
      additionalInfo: enrichedAdditionalInfo,
    },
    corrections: allCorrections,
  };
}

function mapAiParsedToResult(
  parsed: any,
  rawText: string,
  fileName: string
): ImageExtractionResult | null {
  if (!parsed || typeof parsed !== 'object') return null;

  const isHandwritten = Boolean(
    parsed.isHandwritten ||
      parsed.docType === 'handwritten_memo' ||
      parsed.docType === 'handwritten_list' ||
      parsed.docType === 'handover_declaration'
  );
  const transcribedSample = cleanArabicText(String(parsed.rawTranscribedText || rawText || ''));

  const visaDetails = cleanVisaDetails(parsed.visaDetails);
  const agencyReceipt = cleanAgencyReceipt(parsed.agencyReceipt);
  const memoData = cleanMemoData(parsed.memoData);
  const handoverDeclaration = cleanHandoverDeclaration(parsed.handoverDeclaration);
  const permitDetails = cleanPermitDetails(parsed.permitDetails);

  let rejectedInvalidCount = 0;

  // 1. Seizure memo (including Bangladeshi/foreign passports & handwritten Arabic-Indic numbers)
  if (
    parsed.docType === 'seizure_memo' &&
    parsed.seizureData &&
    Array.isArray(parsed.seizureData.passports)
  ) {
    const cleanedPassports: NonNullable<ImageExtractionResult['seizureData']>['passports'] = [];
    for (const p of parsed.seizureData.passports) {
      const corrected = brain.applyLearnedHandwritingCorrections(cleanArabicText(p?.travelerName || ''), 'fullName').text;
      const strict = isStrictValidPersonRecord({
        fullName: corrected,
        passportNumber: p?.passportNumber,
      });
      if (!strict.isValid) {
        rejectedInvalidCount++;
        continue;
      }
      cleanedPassports.push({
        travelerName: strict.fullName,
        passportNumber: strict.idNumber,
        nationality: cleanArabicText(String(p?.nationality || 'اليمن')) || 'اليمن',
        issueDate: formatParsedDate(toWesternDigits(String(p?.issueDate || ''))),
        issueGovernorate: cleanArabicText(String(p?.issueGovernorate || '')),
      });
    }

    if (cleanedPassports.length > 0) {
      return {
        docType: 'seizure_memo',
        docTypeLabel: `محضر ضبط أمني (${cleanedPassports.length} جواز ساري التحقق)`,
        suggestedDepartment: 'seizures',
        confidence: 0.96,
        isHandwritten,
        rejectedInvalidCount,
        seizureData: {
          recordNumber: toWesternDigits(String(parsed.seizureData.recordNumber || '')).trim(),
          sendingUnit: cleanArabicText(String(parsed.seizureData.sendingUnit || '')),
          seizurePort: cleanArabicText(String(parsed.seizureData.seizurePort || '')),
          seizureDate: formatParsedDate(toWesternDigits(String(parsed.seizureData.seizureDate || ''))),
          driverName: cleanArabicText(String(parsed.seizureData.driverName || '')),
          driverPhone: cleanPhoneString(parsed.seizureData.driverPhone),
          carPlate: cleanArabicText(toWesternDigits(String(parsed.seizureData.carPlate || ''))),
          direction: cleanArabicText(String(parsed.seizureData.direction || '')),
          reason: cleanArabicText(String(parsed.seizureData.reason || '')),
          handoverStatusNote: cleanArabicText(String(parsed.seizureData.handoverStatusNote || '')),
          passports: cleanedPassports,
        },
        rawTextSample: transcribedSample.slice(0, 600),
        sourceImageName: fileName,
      };
    }
  }

  // 2. Agency Handover Memo / Official Memo (document-level entity even without full traveler table)
  if (parsed.docType === 'agency_handover_memo' || parsed.docType === 'official_memo') {
    const requestedCount = memoData?.requestedPassports?.length || 0;
    return {
      docType: parsed.docType,
      docTypeLabel:
        parsed.docType === 'agency_handover_memo'
          ? `مذكرة طلب تسليم جوازات (${memoData?.senderEntity || 'وكالة سفر'} — ${requestedCount} جواز)`
          : `مذكرة رسمية (${memoData?.senderEntity || memoData?.subject || 'مراسلات'})`,
      suggestedDepartment: 'correspondence',
      confidence: 0.95,
      isHandwritten,
      rejectedInvalidCount,
      memoData,
      handoverDeclaration,
      rawTextSample: transcribedSample.slice(0, 700),
      sourceImageName: fileName,
    };
  }

  // 3. Movement Permit
  if (parsed.docType === 'movement_permit' && permitDetails) {
    const { record } = normalizeRecordWithBrainAndSanitizer(parsed, fileName, { isHandwritten });
    return {
      docType: 'movement_permit',
      docTypeLabel: `تصريح تنقل (${permitDetails.delegationName || permitDetails.permitCode || 'وفد/بعثة'})`,
      suggestedDepartment: 'permits',
      confidence: 0.94,
      isHandwritten,
      permitDetails,
      travelerData: record || undefined,
      records: record ? [record] : undefined,
      rawTextSample: transcribedSample.slice(0, 600),
      sourceImageName: fileName,
    };
  }

  // 4. Agency Receipt / Voucher (standalone page without passport)
  if (parsed.docType === 'agency_voucher' && agencyReceipt) {
    const { record } = normalizeRecordWithBrainAndSanitizer(parsed, fileName, {
      isHandwritten,
      visaDetails,
      agencyReceipt,
    });
    return {
      docType: 'agency_voucher',
      docTypeLabel: `سند مكتب سفريات (${agencyReceipt.agencyName || 'وكالة سفر'}${agencyReceipt.bondNumber ? ` #${agencyReceipt.bondNumber}` : ''})`,
      suggestedDepartment: 'travelers',
      confidence: 0.93,
      isHandwritten,
      agencyReceipt,
      visaDetails,
      travelerData: record || undefined,
      records: record ? [record] : undefined,
      rawTextSample: transcribedSample.slice(0, 600),
      sourceImageName: fileName,
    };
  }

  // 5. Multi-row handwritten list or scanned table returned in `parsed.records`
  if (Array.isArray(parsed.records) && parsed.records.length > 0) {
    const normalizedList: ExtractedTravelerData[] = [];
    const totalCorrections: Array<{ from: string; to: string }> = [];

    for (const row of parsed.records) {
      const { record, corrections } = normalizeRecordWithBrainAndSanitizer(row, fileName, {
        isHandwritten,
        visaDetails,
        agencyReceipt,
      });
      totalCorrections.push(...corrections);
      if (record) {
        normalizedList.push(record);
      } else {
        rejectedInvalidCount++;
      }
    }

    if (normalizedList.length > 0) {
      const firstCountry = normalizedList[0].country || 'اليمن';
      const suggestedDepartment: ImageExtractionResult['suggestedDepartment'] =
        parsed.suggestedDepartment === 'seizures'
          ? 'seizures'
          : parsed.suggestedDepartment === 'correspondence'
          ? 'correspondence'
          : firstCountry === 'اليمن'
          ? 'travelers'
          : 'foreigners';
      const docType: ImageExtractionResult['docType'] =
        parsed.docType === 'handwritten_list' || isHandwritten ? 'handwritten_list' : 'passport';

      return {
        docType,
        docTypeLabel: isHandwritten
          ? `كشف مكتوب بخط اليد (${normalizedList.length} سجل صالح)`
          : `جدول / قائمة وثائق (${normalizedList.length} سجل صالح)`,
        suggestedDepartment,
        confidence: 0.94,
        isHandwritten,
        rejectedInvalidCount,
        appliedBrainCorrections: totalCorrections,
        travelerData: normalizedList[0],
        records: normalizedList,
        visaDetails,
        agencyReceipt,
        memoData,
        handoverDeclaration,
        rawTextSample: transcribedSample.slice(0, 600),
        sourceImageName: fileName,
      };
    }
  }

  // 6. Single document: Passport, ID Card, Visa, or Handover Declaration attached on a Passport
  const { record, corrections } = normalizeRecordWithBrainAndSanitizer(parsed, fileName, {
    isHandwritten,
    visaDetails,
    agencyReceipt,
  });

  if (!record) {
    // If it's a signed handover declaration without a clear passport on this page
    if (handoverDeclaration && (handoverDeclaration.isSignedHandover || handoverDeclaration.declarationText)) {
      return {
        docType: 'handover_declaration',
        docTypeLabel: 'إقرار استلام جواز باليد (موقّع/مبصوم)',
        suggestedDepartment: 'correspondence',
        confidence: 0.9,
        isHandwritten: true,
        rejectedInvalidCount: 1,
        handoverDeclaration,
        rawTextSample: transcribedSample.slice(0, 600),
        sourceImageName: fileName,
      };
    }

    // Attempt local Brain fallback ONLY on strict validated records from rawTranscribedText
    if (transcribedSample.length >= 8) {
      const localUnstructured = brain.parseUnstructuredOrHandwrittenLines(transcribedSample);
      const validUnstructured = localUnstructured.records.filter(r => isStrictValidPersonRecord(r).isValid);
      if (validUnstructured.length > 0) {
        return {
          docType: 'handwritten_memo',
          docTypeLabel: `مذكرة مكتوبة بخط اليد (${validUnstructured.length} سجل صالح)`,
          suggestedDepartment: 'travelers',
          confidence: 0.85,
          isHandwritten: true,
          rejectedInvalidCount: localUnstructured.records.length - validUnstructured.length,
          appliedBrainCorrections: localUnstructured.appliedCorrections,
          travelerData: validUnstructured[0] as ExtractedTravelerData,
          records: validUnstructured as ExtractedTravelerData[],
          rawTextSample: transcribedSample.slice(0, 600),
          sourceImageName: fileName,
        };
      }
    }
    return null;
  }

  const normalizedCountry = record.country || 'اليمن';
  let suggestedDepartment: ImageExtractionResult['suggestedDepartment'] =
    normalizedCountry === 'اليمن' ? 'travelers' : 'foreigners';
  if (
    parsed.suggestedDepartment === 'travelers' ||
    parsed.suggestedDepartment === 'foreigners' ||
    parsed.suggestedDepartment === 'seizures' ||
    parsed.suggestedDepartment === 'refugees' ||
    parsed.suggestedDepartment === 'migrants' ||
    parsed.suggestedDepartment === 'correspondence' ||
    parsed.suggestedDepartment === 'permits'
  ) {
    suggestedDepartment = parsed.suggestedDepartment;
  }

  const isHandoverDoc =
    parsed.docType === 'handover_declaration' ||
    Boolean(handoverDeclaration?.isSignedHandover && handoverDeclaration?.declarationText);

  if (isHandoverDoc) {
    suggestedDepartment = 'correspondence';
  }

  const docType: ImageExtractionResult['docType'] = isHandoverDoc
    ? 'handover_declaration'
    : parsed.docType === 'id_card' ||
      parsed.docType === 'visa' ||
      parsed.docType === 'passport' ||
      parsed.docType === 'handwritten_memo' ||
      parsed.docType === 'handwritten_list'
    ? parsed.docType
    : isHandwritten
    ? 'handwritten_memo'
    : 'passport';

  const docTypeLabel =
    docType === 'handover_declaration'
      ? `إقرار استلام جواز باليد (${record.fullName})`
      : docType === 'handwritten_memo'
      ? `مذكرة / وثيقة مكتوبة بخط اليد (${normalizedCountry})`
      : docType === 'id_card'
      ? `بطاقة هوية (${normalizedCountry})`
      : docType === 'visa'
      ? `تأشيرة سفر (${visaDetails?.visaNumber || normalizedCountry})`
      : `جواز سفر (${normalizedCountry})`;

  return {
    docType,
    docTypeLabel,
    suggestedDepartment,
    confidence: 0.96,
    isHandwritten,
    rejectedInvalidCount,
    appliedBrainCorrections: corrections,
    travelerData: record,
    records: [record],
    visaDetails,
    agencyReceipt,
    memoData,
    handoverDeclaration,
    permitDetails,
    rawTextSample: transcribedSample.slice(0, 500),
    sourceImageName: fileName,
  };
}

/**
 * محرك استخراج البيانات من الصور (ملف File محلي أو صورة مستوردة)
 */
export async function parseImageDocument(file: File): Promise<ImageExtractionResult> {
  const fileName = file.name;

  const rawBase64 = await readFileAsDataUrl(file);
  const { dataUrl: optimizedDataUrl, mimeType } = await resizeImageDataUrl(rawBase64, 1600);

  // التشغيل المباشر على المحرك المحلي المدمج (تحسين التباين + Tesseract OCR ثنائي اللغة + الدماغ المحلي بدون مفتاح)
  try {
    const contrastDataUrl = await enhanceDataUrlForLocalOcr(optimizedDataUrl);
    const ocrRes = await runTesseractOcr(contrastDataUrl, undefined, { skipSyntheticFallback: true });
    const t = ocrRes.traveler as ExtractedTravelerData & { fullName?: string };

    const rawJoined = cleanArabicText(
      t.fullName || [t.firstName, t.secondName, t.thirdName, t.fourthName, t.lastName].filter(Boolean).join(' ')
    );
    const brainApplied = brain.applyLearnedHandwritingCorrections(rawJoined, 'fullName');

    const strict = isStrictValidPersonRecord({
      fullName: brainApplied.text,
      idNumber: t.idNumber,
      passportName: t.passportName,
    });

    if (strict.isValid) {
      const country = cleanArabicText(t.country || 'اليمن') || 'اليمن';
      const suggestedDepartment: ImageExtractionResult['suggestedDepartment'] =
        country === 'اليمن' ? 'travelers' : 'foreigners';

      const entryDate = getTodayIsoDate();
      const singleRec: ExtractedTravelerData = {
        fullName: strict.fullName,
        firstName: strict.firstName || '',
        secondName: strict.secondName || '',
        thirdName: strict.thirdName || '',
        fourthName: strict.fourthName || '',
        lastName: strict.lastName || '',
        passportName: t.passportName || '',
        idNumber: strict.idNumber,
        idType: t.idType || 'جواز',
        country,
        governorate: t.governorate || '',
        placeOfIssue: t.placeOfIssue || '',
        birthDate: t.birthDate || '',
        issueDate: t.issueDate || '',
        expiryDate: t.expiryDate || '',
        entryDate,
        dataEntryDate: entryDate,
        sourceFileName: fileName,
        gender: t.gender || '',
        profession: t.profession || '',
        age: t.age || calcAge(t.birthDate),
        travelAllowed: 'نعم',
        status: 'مستخرج محلياً (OCR)',
        additionalInfo: composeEnrichedAdditionalInfo({
          existingInfo: [
            t.passportName ? `الاسم بالإنجليزية: ${t.passportName}` : '',
            t.birthDate ? `الميلاد: ${t.birthDate}` : '',
            t.profession ? `المهنة: ${t.profession}` : '',
            t.placeOfIssue ? `جهة الإصدار: ${t.placeOfIssue}` : '',
            t.expiryDate ? `تاريخ الانتهاء: ${t.expiryDate}` : '',
          ]
            .filter(Boolean)
            .join(' | ') || 'تمت القراءة عبر محرك Tesseract OCR',
          sourceFileName: fileName,
          entryDate
        }),
      };

      return {
        docType: 'passport',
        docTypeLabel: `جواز سفر (${country}) — تعرف ضوئي محلي (OCR)`,
        suggestedDepartment,
        confidence: Math.max(0.55, Math.min(0.88, (ocrRes.confidence || 70) / 100)),
        appliedBrainCorrections: brainApplied.appliedCorrections,
        travelerData: singleRec,
        records: [singleRec],
        rawTextSample: (ocrRes.rawText || '').slice(0, 400),
        sourceImageName: fileName,
      };
    }

    if (ocrRes.rawText && ocrRes.rawText.trim().length >= 8) {
      const unstructured = brain.parseUnstructuredOrHandwrittenLines(ocrRes.rawText);
      const validUnstructured = unstructured.records.filter(r => isStrictValidPersonRecord(r).isValid);
      if (validUnstructured.length > 0) {
        return {
          docType: validUnstructured.length > 1 ? 'handwritten_list' : 'handwritten_memo',
          docTypeLabel: `مذكرة/قائمة محلية (${validUnstructured.length} سجل صالح) — OCR والدماغ المحلي`,
          suggestedDepartment: 'travelers',
          confidence: 0.72,
          isHandwritten: true,
          rejectedInvalidCount: unstructured.records.length - validUnstructured.length,
          appliedBrainCorrections: unstructured.appliedCorrections,
          travelerData: validUnstructured[0] as ExtractedTravelerData,
          records: validUnstructured as ExtractedTravelerData[],
          rawTextSample: ocrRes.rawText.slice(0, 500),
          sourceImageName: fileName,
        };
      }
    }
  } catch (ocrErr) {
    console.warn('Local Tesseract OCR fallback failed:', ocrErr);
  }

  // بوابة الرفض الصارمة: لا يُدرج أي سجل وهمي أو فارغ إذا لم يُعثر على رقم جواز صالح واسم إنسان حقيقي
  return {
    docType: 'unknown',
    docTypeLabel: 'لم يُعثر على رقم جواز صالح واسم إنسان (مرفوض آلياً)',
    suggestedDepartment: 'travelers',
    confidence: 0.15,
    rejectedInvalidCount: 1,
    rawTextSample: '',
    sourceImageName: fileName,
  };
}

/**
 * دمج ذكي لنتائج صفحات ملف PDF ممسوح ضوئياً (Multi-Page Transaction Bundle Merger)
 * يوحد:
 * 1) محضر الضبط + صور الجوازات المرفقة في نفس الملف
 * 2) مذكرة طلب تسليم جوازات + الجوازات المطلوبة + بطاقة هوية المندوب المستلم
 * 3) إقرار استلام جواز باليد + صورة جواز المالك + هوية/جواز المستلم
 * 4) تأشيرة سفر (KSA Visa) + جواز السفر + سند وكالة السفريات -> سجل مسافر موحد ومُثرى بالكامل
 * 5) توحيد وتنقية الجوازات المتكررة أو وجهي البطاقة الشخصية
 */
export function mergeMultiPagePdfImageResults(
  pageResults: ImageExtractionResult[],
  fileName: string
): ImageExtractionResult | null {
  if (!pageResults || pageResults.length === 0) return null;

  const totalRejected = pageResults.reduce((sum, r) => sum + (r.rejectedInvalidCount || 0), 0);
  const allCorrections = pageResults.flatMap(r => r.appliedBrainCorrections || []);
  const combinedSample = pageResults
    .map(r => r.rawTextSample)
    .filter(Boolean)
    .join('\n---\n')
    .slice(0, 900);

  // Collect all valid person records across pages, deduplicated by idNumber
  const personById = new Map<string, ExtractedTravelerData>();
  const addOrMergePerson = (rec?: ExtractedTravelerData | null) => {
    if (!rec) return;
    const check = isStrictValidPersonRecord(rec);
    if (!check.isValid) return;
    const key = check.idNumber.toUpperCase();
    const existing = personById.get(key);
    if (!existing) {
      personById.set(key, {
        ...rec,
        fullName: check.fullName,
        idNumber: check.idNumber,
        firstName: rec.firstName || check.firstName,
        secondName: rec.secondName || check.secondName,
        thirdName: rec.thirdName || check.thirdName,
        fourthName: rec.fourthName || check.fourthName,
        lastName: rec.lastName || check.lastName,
      });
    } else {
      // Enrich missing fields (e.g. front/back ID card or Visa + Passport)
      personById.set(key, {
        ...existing,
        fullName:
          (rec.fullName && rec.fullName.length > (existing.fullName || '').length ? rec.fullName : existing.fullName) ||
          check.fullName,
        passportName: existing.passportName || rec.passportName,
        phone: [existing.phone, rec.phone].filter(Boolean).join(' / ') || undefined,
        birthDate: existing.birthDate || rec.birthDate,
        issueDate: existing.issueDate || rec.issueDate,
        expiryDate: existing.expiryDate || rec.expiryDate,
        governorate: existing.governorate || rec.governorate,
        placeOfIssue: existing.placeOfIssue || rec.placeOfIssue,
        profession: existing.profession || rec.profession,
        destination: existing.destination || rec.destination,
        agency: existing.agency || rec.agency,
        visaType: existing.visaType || rec.visaType,
        requestNumber: existing.requestNumber || rec.requestNumber,
        status: existing.status && existing.status !== 'مستخرج آلياً' ? existing.status : rec.status || existing.status,
        additionalInfo: [existing.additionalInfo, rec.additionalInfo].filter(Boolean).join(' | '),
      });
    }
  };

  for (const r of pageResults) {
    if (r.records && r.records.length > 0) {
      r.records.forEach(addOrMergePerson);
    } else if (r.travelerData) {
      addOrMergePerson(r.travelerData);
    }
  }

  const seizurePage = pageResults.find(r => r.docType === 'seizure_memo' && r.seizureData);
  const handoverPage = pageResults.find(r => r.docType === 'handover_declaration' || r.handoverDeclaration?.isSignedHandover);
  const agencyMemoPage = pageResults.find(r => r.docType === 'agency_handover_memo' || r.docType === 'official_memo');
  const permitPage = pageResults.find(r => r.docType === 'movement_permit' && r.permitDetails);
  const visaPage = pageResults.find(r => r.docType === 'visa' || Boolean(r.visaDetails?.visaNumber));
  const voucherPage = pageResults.find(r => r.docType === 'agency_voucher' || Boolean(r.agencyReceipt?.agencyName));

  // Case A: Seizure Memo Bundle (e.g. محضر ضبط + صور الجوازات المضبوطة)
  if (seizurePage?.seizureData) {
    const mergedPassportsMap = new Map<string, NonNullable<ImageExtractionResult['seizureData']>['passports'][number]>();
    for (const p of seizurePage.seizureData.passports) {
      const key = p.passportNumber.toUpperCase();
      const matched = personById.get(key);
      mergedPassportsMap.set(key, {
        ...p,
        travelerName: matched?.fullName || p.travelerName,
        nationality: matched?.country || p.nationality || 'اليمن',
        issueDate: p.issueDate || matched?.issueDate,
        issueGovernorate: p.issueGovernorate || matched?.governorate || matched?.placeOfIssue,
      });
    }
    const mergedPassports = Array.from(mergedPassportsMap.values());
    const normalizedRecords: ExtractedTravelerData[] = mergedPassports.map((p, idx) => {
      const parts = splitFullName(p.travelerName);
      return {
        serialNumber: String(idx + 1),
        fullName: p.travelerName,
        ...parts,
        idNumber: p.passportNumber,
        idType: 'جواز',
        country: p.nationality || 'اليمن',
        governorate: p.issueGovernorate || '',
        issueDate: p.issueDate || '',
        center: seizurePage.seizureData?.seizurePort || '',
        status: seizurePage.seizureData?.handoverStatusNote || 'مضبوط',
        additionalInfo: [
          seizurePage.seizureData?.recordNumber ? `محضر: ${seizurePage.seizureData.recordNumber}` : '',
          seizurePage.seizureData?.sendingUnit ? `الجهة: ${seizurePage.seizureData.sendingUnit}` : '',
          seizurePage.seizureData?.driverName ? `السائق: ${seizurePage.seizureData.driverName}` : '',
          seizurePage.seizureData?.reason ? `السبب: ${seizurePage.seizureData.reason}` : '',
        ]
          .filter(Boolean)
          .join(' | '),
      };
    });

    return {
      docType: 'seizure_memo',
      docTypeLabel: `محضر ضبط أمني مدمج (${mergedPassports.length} جواز)`,
      suggestedDepartment: 'seizures',
      confidence: 0.96,
      isHandwritten: pageResults.some(r => r.isHandwritten),
      rejectedInvalidCount: totalRejected,
      appliedBrainCorrections: allCorrections,
      seizureData: { ...seizurePage.seizureData, passports: mergedPassports },
      records: normalizedRecords,
      travelerData: normalizedRecords[0],
      rawTextSample: combinedSample,
      sourceImageName: fileName,
    };
  }

  // Case B: Agency Handover Memo Bundle (مذكرة مكتب سفر لطلب تسليم جوازات + جوازات + هوية المندوب)
  if (agencyMemoPage) {
    const memo: MemoDataMeta = { ...(agencyMemoPage.memoData || {}) };
    const reqSet = new Set((memo.requestedPassports || []).map(p => p.passportNumber.toUpperCase()));
    const mergedPersons = Array.from(personById.values());

    // Find delegate ID card (non-passport ID not in requestedPassports)
    for (const r of pageResults) {
      if (r.docType === 'id_card' && r.travelerData) {
        const key = r.travelerData.idNumber.toUpperCase();
        if (!reqSet.has(key)) {
          if (!memo.representativeName) memo.representativeName = r.travelerData.fullName;
          if (!memo.representativeIdNumber) memo.representativeIdNumber = r.travelerData.idNumber;
          if (!memo.representativePhone && r.travelerData.phone) memo.representativePhone = r.travelerData.phone;
        }
      }
    }

    // Fallback: if a person is NOT in requestedPassports and appears as national ID (>=10 digits)
    if (!memo.representativeIdNumber) {
      const delegate = mergedPersons.find(
        p => !reqSet.has(p.idNumber.toUpperCase()) && (p.idType === 'بطاقة' || /^\d{10,14}$/.test(p.idNumber))
      );
      if (delegate) {
        memo.representativeName = memo.representativeName || delegate.fullName;
        memo.representativeIdNumber = delegate.idNumber;
        memo.representativePhone = memo.representativePhone || delegate.phone;
      }
    }

    return {
      docType: agencyMemoPage.docType,
      docTypeLabel: `مذكرة ${memo.senderEntity || 'وكالة سفر'} (${memo.requestedPassports?.length || mergedPersons.length} جواز)`,
      suggestedDepartment: 'correspondence',
      confidence: 0.95,
      isHandwritten: pageResults.some(r => r.isHandwritten),
      rejectedInvalidCount: totalRejected,
      appliedBrainCorrections: allCorrections,
      memoData: memo,
      records: mergedPersons,
      travelerData: mergedPersons[0],
      rawTextSample: combinedSample,
      sourceImageName: fileName,
    };
  }

  // Case C: Signed Handover Declaration Bundle (إقرار استلام جواز + جواز المالك + هوية/جواز المستلم)
  if (handoverPage) {
    const decl: HandoverDeclarationMeta = { ...(handoverPage.handoverDeclaration || {}), isSignedHandover: true };
    const mergedPersons = Array.from(personById.values());

    // Owner is normally on the declaration page itself or matches ownerPassportNumber
    if (!decl.ownerPassportNumber && handoverPage.travelerData) {
      decl.ownerPassportNumber = handoverPage.travelerData.idNumber;
      decl.ownerName = decl.ownerName || handoverPage.travelerData.fullName;
    }
    const ownerPassUpper = (decl.ownerPassportNumber || '').toUpperCase();

    // Find recipient from companion pages (different ID/name from owner)
    const recipientCandidates = mergedPersons.filter(p => p.idNumber.toUpperCase() !== ownerPassUpper);
    if (recipientCandidates.length > 0) {
      const recByName = decl.recipientName
        ? recipientCandidates.find(p =>
            normalizeArabic(p.fullName || '').includes(normalizeArabic(decl.recipientName || '').split(' ')[0] || '')
          )
        : recipientCandidates[0];
      const chosen = recByName || recipientCandidates[0];
      decl.recipientName = decl.recipientName || chosen.fullName;
      decl.recipientIdOrPassport = decl.recipientIdOrPassport || chosen.idNumber;
      decl.recipientPhone = decl.recipientPhone || chosen.phone;
    }

    // Collect any handwritten phones attached on companion ID pages
    const allPhones = mergedPersons.map(p => p.phone).filter(Boolean);
    if (!decl.recipientPhone && allPhones.length > 0) {
      decl.recipientPhone = Array.from(new Set(allPhones)).join(' / ');
    }

    return {
      docType: 'handover_declaration',
      docTypeLabel: `إقرار استلام جواز موقّع (${decl.ownerName || decl.ownerPassportNumber || 'وثيقة'})`,
      suggestedDepartment: 'correspondence',
      confidence: 0.95,
      isHandwritten: true,
      rejectedInvalidCount: totalRejected,
      appliedBrainCorrections: allCorrections,
      handoverDeclaration: decl,
      records: mergedPersons,
      travelerData: mergedPersons[0],
      rawTextSample: combinedSample,
      sourceImageName: fileName,
    };
  }

  // Case D: Movement Permit Bundle
  if (permitPage) {
    const mergedPersons = Array.from(personById.values());
    return {
      ...permitPage,
      rejectedInvalidCount: totalRejected,
      appliedBrainCorrections: allCorrections,
      records: mergedPersons.length > 0 ? mergedPersons : permitPage.records,
      travelerData: mergedPersons[0] || permitPage.travelerData,
      rawTextSample: combinedSample,
      sourceImageName: fileName,
    };
  }

  // Case E: KSA Visa + Passport + Agency Voucher Bundle -> single unified Traveler record
  const mergedPersons = Array.from(personById.values());
  if ((visaPage || voucherPage) && mergedPersons.length > 0) {
    const visa = visaPage?.visaDetails;
    const voucher = voucherPage?.agencyReceipt;
    const enriched = mergedPersons.map(p => {
      const phones = [p.phone, voucher?.clientPhones].filter(Boolean).join(' / ');
      const entryDate = p.entryDate || getTodayIsoDate();
      const extraNotes = composeEnrichedAdditionalInfo({
        existingInfo: [
          p.additionalInfo,
          visa?.visaNumber ? `رقم التأشيرة: ${visa.visaNumber}` : '',
          visa?.applicationNumber ? `رقم الطلب: ${visa.applicationNumber}` : '',
          visa?.refNumber ? `المرجع: ${visa.refNumber}` : '',
          visa?.sponsorName ? `الكفيل/صاحب العمل: ${visa.sponsorName}` : '',
          visa?.validFrom && visa?.validUntil ? `صلاحية التأشيرة: ${visa.validFrom} إلى ${visa.validUntil}` : '',
          voucher?.agencyName ? `مكتب السفر: ${voucher.agencyName}` : '',
          voucher?.bondNumber ? `رقم السند: ${voucher.bondNumber}` : '',
          voucher?.agencyPhone ? `هاتف الوكالة: ${voucher.agencyPhone}` : '',
        ]
          .filter(Boolean)
          .join(' | '),
        unmappedFields: p.unmappedFields,
        sourceFileName: fileName,
        entryDate
      });

      return {
        ...p,
        entryDate,
        dataEntryDate: entryDate,
        sourceFileName: fileName,
        sponsorName: p.sponsorName || visa?.sponsorName || undefined,
        agency: p.agency || voucher?.agencyName || '',
        destination: p.destination || voucher?.destination || '',
        profession: p.profession || visa?.occupation || '',
        placeOfIssue: p.placeOfIssue || visa?.placeOfIssue || '',
        visaType: p.visaType || visa?.entryType || (visa?.visaNumber ? 'تأشيرة عمل/دخول' : ''),
        requestNumber: p.requestNumber || visa?.visaNumber || visa?.applicationNumber || undefined,
        phone: phones || undefined,
        status: visa?.visaNumber ? 'مؤشر' : p.status,
        additionalInfo: extraNotes,
      };
    });

    const firstCountry = enriched[0].country || 'اليمن';
    return {
      docType: visa ? 'visa' : 'passport',
      docTypeLabel: visa
        ? `ملف تأشيرة وجواز وسند (${enriched[0].fullName})`
        : `ملف جواز وسند وكالة (${enriched[0].fullName})`,
      suggestedDepartment: firstCountry === 'اليمن' ? 'travelers' : 'foreigners',
      confidence: 0.96,
      isHandwritten: pageResults.some(r => r.isHandwritten),
      rejectedInvalidCount: totalRejected,
      appliedBrainCorrections: allCorrections,
      visaDetails: visa,
      agencyReceipt: voucher,
      records: enriched,
      travelerData: enriched[0],
      rawTextSample: combinedSample,
      sourceImageName: fileName,
    };
  }

  // Case F: Generic multi-page Passports / IDs
  if (mergedPersons.length > 0) {
    const firstCountry = mergedPersons[0].country || 'اليمن';
    return {
      docType: mergedPersons.length > 1 ? 'handwritten_list' : pageResults[0].docType,
      docTypeLabel: `ملف وثائق مدمج (${mergedPersons.length} سجل صالح)`,
      suggestedDepartment: firstCountry === 'اليمن' ? 'travelers' : 'foreigners',
      confidence: 0.92,
      isHandwritten: pageResults.some(r => r.isHandwritten),
      rejectedInvalidCount: totalRejected,
      appliedBrainCorrections: allCorrections,
      records: mergedPersons,
      travelerData: mergedPersons[0],
      rawTextSample: combinedSample,
      sourceImageName: fileName,
    };
  }

  return null;
}


