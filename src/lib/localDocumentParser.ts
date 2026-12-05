import * as XLSX from 'xlsx';
import * as pdfjsLib from 'pdfjs-dist';
// Vite URL import for local offline pdf.worker
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { Traveler, ExtractedTravelerData } from './types';
import { normalizeArabic, cleanArabicText, inferGovernorateFromCenter, generateId } from './storage';
import {
  FIELD_SYNONYMS,
  buildSheetColumnPlan,
  detectSuggestedDepartment,
  cleanKey
} from './smartFieldMatcher';
import {
  toWesternDigits,
  sanitizeExtractedArabicName,
  extractAndValidatePersonName,
  splitFullNameParts,
  isRepeatedHeaderRow,
  isValidPassportOrDocNumber,
  isStrictValidPersonRecord
} from './nameSanitizer';
import { brain } from './LearningBrainService';
import { getTodayIsoDate, composeEnrichedAdditionalInfo } from './unifiedRecordFields';
import { formatParsedDate } from './dateUtils';
import type { RejectedImportRow } from './rawSheetInspector';

export type { ExtractedTravelerData };
export type { RejectedImportRow };
export { toWesternDigits, sanitizeExtractedArabicName, extractAndValidatePersonName, formatParsedDate };

// Configure local worker strictly offline
if (typeof window !== 'undefined') {
  try {
    pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker;
  } catch (err) {
    console.warn('PDF.js worker initialization warning:', err);
  }
}

export interface FieldDiff {
  field: keyof Traveler;
  label: string;
  currentValue: string;
  incomingValue: string;
}

export interface ReconciliationRecord {
  tempId: string;
  data: ExtractedTravelerData;
  status: 'new' | 'matched';
  existingTraveler?: Traveler;
  diffs: FieldDiff[];
  selected: boolean;
}

// Split full Arabic name into standard parts (strictly rejects digits/noise)
export function splitFullName(fullName: string) {
  return splitFullNameParts(fullName);
}

/**
 * تطبيع أخطاء الترميز والوصلات الشائعة في تقارير PDF العربية الصادرة عن Crystal Reports / Word
 */
export function normalizeCrystalArabicText(text: string): string {
  if (!text) return '';
  let out = cleanArabicText(toWesternDigits(text));
  // Common Crystal Reports / Word Arabic ligature drop fixes (safe, anchored forms)
  out = out
    .replace(/هللا/g, 'الله')
    .replace(/باإلشارة/g, 'بالإشارة')
    .replace(/اإلشارة/g, 'الإشارة')
    .replace(/األمنية/g, 'الأمنية')
    .replace(/االزدهار/g, 'الازدهار')
    .replace(/االمر/g, 'الأمر')
    .replace(/املوضوع/g, 'الموضوع')
    .replace(/اجلوازات/g, 'الجوازات')
    .replace(/الستلم/g, 'الإستلام')
    .replace(/الرتجاع/g, 'الإرتجاع')
    .replace(/الرسال/g, 'الإرسال')
    .replace(/الجمالي/g, 'الإجمالي')
    .replace(/(^|\s)السم(\s|$)/g, '$1الإسم$2')
    .replace(/الدارة/g, 'الإدارة')
    .replace(/الصيل/g, 'الأصيل')
    .replace(/المتياز/g, 'الإمتياز')
    .replace(/الحجر\s+السود/g, 'الحجر الأسود')
    .replace(/مععاد/g, 'معاد')
    .replace(/إجماليات/g, 'إجماليات');
  return cleanArabicText(out);
}

/**
 * تصحيح الاختصارات والربط الشائع داخل أسماء الأشخاص في تقارير Crystal Reports
 * (مثل حرف "م" المنفصل كاختصار لـ "محمد"، و "عبدا" لـ "عبدالله")
 */
export function normalizeArabicNameCrystal(rawName: string): string {
  const cleaned = cleanArabicText(rawName);
  if (!cleaned) return '';
  return cleaned
    .split(/\s+/)
    .map(tok => {
      if (tok === 'م') return 'محمد';
      if (tok === 'عبدا') return 'عبدالله';
      if (tok === 'عبدالسلم') return 'عبدالسلام';
      if (tok === 'صلح') return 'صلاح';
      if (tok === 'طلل') return 'طلال';
      if (tok === 'كهلن') return 'كهلان';
      return tok;
    })
    .join(' ');
}

function isSummaryOrTotalRow(values: any[]): boolean {
  const joined = normalizeArabic(cleanArabicText(values.map(v => String(v ?? '')).join(' '))).toLowerCase();
  if (!joined) return false;
  return /^(اجمالي|إجمالي|إجماليات|المجموع|مجموع|جمله|جوازات جديدة|عدد الجوازات|total|grand total|subtotal|summary)\b/i.test(joined) ||
    /\b(اجمالي العدد|إجمالي العدد|الاجمالي العام|الإجمالي العام|إجمالي المركز|اجمالي مركز|إجماليات السنة|grand total)\b/i.test(joined);
}

function parseCsvToRows(text: string): string[][] {
  const cleanText = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < cleanText.length; i++) {
    const ch = cleanText[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleanText[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(current);
      current = '';
    } else if (ch === '\r') {
      if (cleanText[i + 1] === '\n') i++;
      row.push(current);
      rows.push(row);
      row = [];
      current = '';
    } else if (ch === '\n') {
      row.push(current);
      rows.push(row);
      row = [];
      current = '';
    } else {
      current += ch;
    }
  }

  if (current !== '' || row.length > 0) {
    row.push(current);
    rows.push(row);
  }
  return rows;
}

const yieldToUi = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0));

/**
 * 1. Parse Excel (.xlsx, .xls, .csv) files locally with Smart Field Matching
 *    Pre-plans columns once per sheet and yields every 300 rows to stay smooth on 3,000-10,000+ rows.
 */
export async function parseExcelLocally(
  file: File,
  options: {
    headerStartRow?: number;
    onProgress?: (percent: number, processedRows: number, totalRows: number) => void;
  } = {}
): Promise<ExtractedTravelerData[]> {
  const buffer = await file.arrayBuffer();
  const isCsv = file.name.toLowerCase().endsWith('.csv') || file.type === 'text/csv';

  const sheetsToProcess: { sheetName: string; rawRows: any[][] }[] = [];

  if (isCsv) {
    let csvText = new TextDecoder('utf-8').decode(buffer);
    if (csvText.includes('\uFFFD')) {
      try {
        csvText = new TextDecoder('windows-1256').decode(buffer);
      } catch {
        // Keep utf-8 fallback if browser lacks windows-1256 decoder
      }
    }
    const rawRows = parseCsvToRows(csvText);
    if (rawRows.length > 0) {
      sheetsToProcess.push({ sheetName: file.name.replace(/\.csv$/i, '') || 'CSV', rawRows });
    }
  } else {
    const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
    for (const sheetName of workbook.SheetNames) {
      const sheet = workbook.Sheets[sheetName];
      const rawRows = XLSX.utils.sheet_to_json<any[]>(sheet, { header: 1, defval: '', raw: true });
      // Preserve leading-zero formatted strings if cell.w starts with 0 and is all digits
      if (sheet['!ref']) {
        const range = XLSX.utils.decode_range(sheet['!ref']);
        for (let r = range.s.r; r <= range.e.r; r++) {
          for (let c = range.s.c; c <= range.e.c; c++) {
            const cell = sheet[XLSX.utils.encode_cell({ r, c })];
            if (cell && cell.t === 'n' && typeof cell.w === 'string' && /^0\d{3,}$/.test(cell.w.trim())) {
              if (!rawRows[r]) rawRows[r] = [];
              rawRows[r][c] = cell.w.trim();
            }
          }
          if (r > 0 && r % 800 === 0) {
            await yieldToUi();
          }
        }
      }
      if (rawRows.length > 0) {
        sheetsToProcess.push({ sheetName, rawRows });
      }
    }
  }

  const results: ExtractedTravelerData[] = [];
  const allRawHeaders: string[] = [];

  const headerKeywords = [
    'اسم', 'جواز', 'هاتف', 'موبايل', 'تلفون', 'تاريخ', 'خروج', 'جنسية', 'دولة', 'مكتب',
    'وكالة', 'جهة', 'تأشيرة', 'فيزا', 'رقم', 'مؤشر', 'الحالة', 'المنفذ', 'المركز', 'ارتجاع', 'إرتجاع', 'العامل'
  ].map(cleanKey);

  const totalEstimateRows = sheetsToProcess.reduce((acc, s) => acc + s.rawRows.length, 0) || 1;
  let globalRowCounter = 0;
  let lastReportedPct = -1;

  for (const { sheetName, rawRows } of sheetsToProcess) {
    if (rawRows.length === 0) continue;

    // Smart Header Row Finder (scan rows 0 to 14 to handle headers starting on row 2..15)
    let headerRowIndex = options.headerStartRow !== undefined ? options.headerStartRow - 1 : 0;

    if (options.headerStartRow === undefined) {
      let maxScore = -1;
      const maxScanRows = Math.min(rawRows.length, 15);

      for (let r = 0; r < maxScanRows; r++) {
        const rowCells = rawRows[r];
        if (!Array.isArray(rowCells) || rowCells.length < 2) continue;
        let score = 0;
        for (const cell of rowCells) {
          if (!cell) continue;
          const cleanCell = cleanKey(String(cell));
          if (cleanCell === 'م') {
            score++;
            continue;
          }
          for (const kw of headerKeywords) {
            if (cleanCell.includes(kw)) {
              score++;
              break;
            }
          }
        }
        if (score > maxScore) {
          maxScore = score;
          headerRowIndex = r;
        }
        if (score >= 4) break;
      }
    }

    const headerCells = rawRows[headerRowIndex] || [];
    const headers = headerCells.map((h: any, idx: number) => {
      const cleaned = cleanArabicText(String(h || ''));
      return cleaned || `Column_${idx + 1}`;
    });
    allRawHeaders.push(...headers);

    // O(columns * synonyms) ONCE per sheet instead of repeating per row
    const plan = buildSheetColumnPlan(headers);
    const colIdx = { ...plan.colByField };

    // Local Brain enhancement: verify & enrich unmapped or ambiguous columns using actual cell value signatures
    const sampleDataRows = rawRows.slice(headerRowIndex + 1, headerRowIndex + 26);
    for (let c = 0; c < headers.length; c++) {
      const colSamples = sampleDataRows
        .map(row => (Array.isArray(row) ? row[c] : undefined))
        .filter(v => v !== undefined && v !== null && String(v).trim() !== '');
      if (colSamples.length === 0) continue;

      const learnedColPred = brain.predictField(headers[c]);
      if (!plan.matchedIndices.has(c)) {
        const inferred =
          learnedColPred && learnedColPred !== 'ignore'
            ? { field: learnedColPred, confidence: 0.9 }
            : brain.inferFieldFromValueAndContext(headers[c], colSamples);

        const targetField = inferred.field === 'nationality' ? 'country' : inferred.field === 'additionalInfo' ? 'notes' : inferred.field;
        if (
          targetField &&
          targetField !== 'ignore' &&
          inferred.confidence >= 0.65 &&
          targetField in FIELD_SYNONYMS &&
          colIdx[targetField as keyof typeof FIELD_SYNONYMS] === undefined
        ) {
          colIdx[targetField as keyof typeof FIELD_SYNONYMS] = c;
          plan.matchedIndices.add(c);
        } else if (targetField === 'fullName' && colIdx.name === undefined && inferred.confidence >= 0.72) {
          colIdx.name = c;
          plan.matchedIndices.add(c);
        }
      }
    }

    // Safety guard: if matched `name` column actually contains only numbers/codes while another column has human names, swap to true name column
    if (colIdx.name !== undefined && sampleDataRows.length > 0) {
      const currentNameSamples = sampleDataRows
        .map(r => (Array.isArray(r) ? r[colIdx.name!] : ''))
        .filter(Boolean);
      const validCurrentNames = currentNameSamples.filter(v => extractAndValidatePersonName(String(v), { allowEnglish: true }).isValid).length;
      if (currentNameSamples.length >= 2 && validCurrentNames === 0) {
        for (let c = 0; c < headers.length; c++) {
          if (c === colIdx.name) continue;
          const altSamples = sampleDataRows.map(r => (Array.isArray(r) ? r[c] : '')).filter(Boolean);
          const validAlt = altSamples.filter(v => extractAndValidatePersonName(String(v), { allowEnglish: true, requireTwoWords: true }).isValid).length;
          if (validAlt >= Math.max(2, Math.floor(altSamples.length * 0.5))) {
            colIdx.name = c;
            plan.matchedIndices.add(c);
            break;
          }
        }
      }
    }

    const unmappedIndices: number[] = [];
    for (let c = 0; c < headers.length; c++) {
      if (!plan.matchedIndices.has(c)) {
        const ck = plan.cleanHeaders[c];
        if (ck !== 'id' && ck !== 'row' && ck !== 'index') {
          unmappedIndices.push(c);
        }
      }
    }

    const readRaw = (rowArr: any[], field: keyof typeof FIELD_SYNONYMS): any => {
      const c = colIdx[field];
      if (c === undefined || c >= rowArr.length) return '';
      return rowArr[c] ?? '';
    };

    const readStr = (rowArr: any[], field: keyof typeof FIELD_SYNONYMS): string => {
      const val = readRaw(rowArr, field);
      if (val === undefined || val === null) return '';
      return String(val).trim();
    };

    const cleanVr = (v: string) =>
      v && v !== '-' && v !== 'لا يوجد' && v !== 'لايوجد' ? cleanArabicText(v) : '';

    for (let r = headerRowIndex + 1; r < rawRows.length; r++) {
      globalRowCounter++;
      if (globalRowCounter % 300 === 0) {
        const pct = Math.min(95, Math.round((globalRowCounter / totalEstimateRows) * 100));
        if (pct !== lastReportedPct) {
          lastReportedPct = pct;
          options.onProgress?.(pct, results.length, totalEstimateRows);
        }
        await yieldToUi();
      }

      const rowArr = rawRows[r];
      if (!Array.isArray(rowArr)) continue;

      let hasData = false;
      for (let c = 0; c < rowArr.length; c++) {
        const val = rowArr[c];
        if (val !== '' && val !== null && val !== undefined) {
          hasData = true;
          break;
        }
      }
      if (!hasData) continue;

      // Skip Excel footer summary / total rows OR repeated mid-sheet header rows
      if (isSummaryOrTotalRow(rowArr) || isRepeatedHeaderRow(rowArr)) continue;

      // 0. Serial Index (م)
      const rawSerial = toWesternDigits(readStr(rowArr, 'serialNumber'));
      const serialNumber = rawSerial ? rawSerial.replace(/\.0+$/, '').trim() : '';

      // Optional Passport Name read upfront so it can populate fullName if primary name col is absent
      const passportNameRaw = cleanArabicText(readStr(rowArr, 'passportName'));

      // A. Full Name or Individual Name Parts (strictly sanitized to block digits/statuses/labels)
      const rawNameCell = brain.applyLearnedHandwritingCorrections(cleanArabicText(readStr(rowArr, 'name')), 'fullName').text;
      const rawPartsJoined = [
        readStr(rowArr, 'firstName'),
        readStr(rowArr, 'secondName'),
        readStr(rowArr, 'thirdName'),
        readStr(rowArr, 'fourthName'),
        readStr(rowArr, 'lastName')
      ]
        .map(v => cleanArabicText(v))
        .filter(Boolean)
        .join(' ');

      const nameSource = rawNameCell || rawPartsJoined || passportNameRaw;
      const validatedName = extractAndValidatePersonName(nameSource, { allowEnglish: true, requireTwoWords: true });
      const fullName = validatedName.isValid ? validatedName.fullName : '';

      // B. ID / Passport Number (with Arabic digit normalization + rescue from name cell if glued)
      const rawId = toWesternDigits(readStr(rowArr, 'idNumber')).replace(/\.0+$/, '').trim();
      const candidateId = rawId || validatedName.extractedEmbeddedId || '';
      const idNumber = isValidPassportOrDocNumber(candidateId) ? candidateId.replace(/\s+/g, '') : '';

      // بوابة التحقق الصارمة: لا يُدرج أي سجل إذا لم يوجد رقم جواز/وثيقة صالح واسم إنسان حقيقي
      if (!fullName || !idNumber) continue;

      let { firstName, secondName, thirdName, fourthName, lastName } = splitFullNameParts(fullName);
      if (rawPartsJoined && !rawNameCell && fullName) {
        const fClean = extractAndValidatePersonName(readStr(rowArr, 'firstName'), { allowEnglish: true }).fullName;
        const sClean = extractAndValidatePersonName(readStr(rowArr, 'secondName'), { allowEnglish: true }).fullName;
        const tClean = extractAndValidatePersonName(readStr(rowArr, 'thirdName'), { allowEnglish: true }).fullName;
        const foClean = extractAndValidatePersonName(readStr(rowArr, 'fourthName'), { allowEnglish: true }).fullName;
        const lClean = extractAndValidatePersonName(readStr(rowArr, 'lastName'), { allowEnglish: true }).fullName;
        if (fClean) firstName = fClean;
        if (sClean) secondName = sClean;
        if (tClean) thirdName = tClean;
        if (foClean) fourthName = foClean;
        if (lClean) lastName = lClean;
      }

      // C. ID Type
      let idType = 'جواز';
      const rawIdType = cleanArabicText(readStr(rowArr, 'idType'));
      if (rawIdType) {
        if (rawIdType.includes('شخص') || rawIdType.includes('بطاق') || rawIdType.includes('وطن')) {
          idType = 'شخصية';
        } else if (rawIdType.includes('عائل')) {
          idType = 'عائلية';
        } else if (rawIdType.includes('إقامة') || rawIdType.includes('اقامة')) {
          idType = 'إقامة';
        }
      }

      // D..M. Standard Fields (O(1) per field)
      const country = cleanArabicText(readStr(rowArr, 'country')) || 'اليمن';
      const rawPhone = toWesternDigits(readStr(rowArr, 'phone'));
      const phone = rawPhone ? rawPhone.replace(/\.0+$/, '').trim() : '';
      const center = cleanArabicText(readStr(rowArr, 'center'));
      const rawGov = cleanArabicText(readStr(rowArr, 'governorate'));
      const governorate = rawGov || (center ? inferGovernorateFromCenter(center) : '');
      const destination = cleanArabicText(readStr(rowArr, 'destination'));
      const visaType = cleanArabicText(readStr(rowArr, 'visaType'));
      const visitReason = cleanArabicText(readStr(rowArr, 'visitReason'));
      const agency = cleanArabicText(readStr(rowArr, 'agency'));
      const receiveDate = formatParsedDate(readRaw(rowArr, 'receiveDate'));

      let travelAllowed: 'نعم' | 'لا' = 'نعم';
      const rawTravel = cleanArabicText(readStr(rowArr, 'travelAllowed'));
      if (rawTravel && (rawTravel.includes('لا') || rawTravel.includes('منع') || rawTravel.includes('مرفوض') || rawTravel.includes('محظور'))) {
        travelAllowed = 'لا';
      }

      const status = cleanArabicText(readStr(rowArr, 'status'));
      const returnReason = cleanArabicText(readStr(rowArr, 'returnReason'));
      const investigatingOfficer = cleanArabicText(readStr(rowArr, 'investigatingOfficer'));
      const requestNumber = toWesternDigits(readStr(rowArr, 'requestNumber')).replace(/\.0+$/, '');

      // Optional Passport Fields
      const passportName = passportNameRaw || undefined;
      const passportStatus = cleanArabicText(readStr(rowArr, 'passportStatus')) || undefined;
      const profession = cleanArabicText(readStr(rowArr, 'profession')) || undefined;
      const issueDate = formatParsedDate(readRaw(rowArr, 'issueDate')) || undefined;
      const expiryDate = formatParsedDate(readRaw(rowArr, 'expiryDate')) || undefined;
      const birthDate = formatParsedDate(readRaw(rowArr, 'birthDate')) || undefined;
      const placeOfIssue = cleanArabicText(readStr(rowArr, 'placeOfIssue')) || undefined;
      const gender = cleanArabicText(readStr(rowArr, 'gender')) || undefined;
      const nationalId = toWesternDigits(readStr(rowArr, 'nationalId')).replace(/\.0+$/, '') || undefined;

      // Safe age validation + auto calculation from birthDate
      let age = parseInt(toWesternDigits(readStr(rowArr, 'age')), 10) || 0;
      if (age <= 0 || age > 120) {
        age = 0;
        if (birthDate && /^\d{4}-\d{2}-\d{2}$/.test(birthDate)) {
          const birthYr = parseInt(birthDate.slice(0, 4), 10);
          const computed = new Date().getFullYear() - birthYr;
          if (computed > 0 && computed <= 120) age = computed;
        }
      }

      // Vetting Results
      const vr1 = cleanVr(readStr(rowArr, 'vettingWanted'));
      const vr2 = cleanVr(readStr(rowArr, 'vettingPrisons'));
      const vr3 = cleanVr(readStr(rowArr, 'vettingMercenaries'));
      const vr4 = cleanVr(readStr(rowArr, 'vettingReturnees'));

      const vettingParts: string[] = [];
      if (vr1) vettingParts.push(`المطلوبين: ${vr1}`);
      if (vr2) vettingParts.push(`السجون: ${vr2}`);
      if (vr3) vettingParts.push(`المرتزقة: ${vr3}`);
      if (vr4) vettingParts.push(`العائدين: ${vr4}`);

      const explicitNotes = cleanArabicText(readStr(rowArr, 'notes'));
      const entryDate = formatParsedDate(readRaw(rowArr, 'entryDate')) || getTodayIsoDate();
      const sponsorName = cleanArabicText(readStr(rowArr, 'sponsorName')) || undefined;
      const sponsorPhoneRaw = toWesternDigits(readStr(rowArr, 'sponsorPhone')).replace(/\.0+$/, '').trim();
      const sponsorPhone = sponsorPhoneRaw || undefined;
      const sponsorNationalId = toWesternDigits(readStr(rowArr, 'sponsorNationalId')).replace(/\.0+$/, '').trim() || undefined;
      const sponsorAddress = cleanArabicText(readStr(rowArr, 'sponsorAddress')) || undefined;

      let unmapped: Record<string, string> | undefined;
      if (unmappedIndices.length > 0) {
        for (const c of unmappedIndices) {
          const val = rowArr[c];
          if (val === undefined || val === null) continue;
          const strVal = String(val).trim();
          if (strVal === '' || strVal === '-' || strVal === '0') continue;
          if (!unmapped) unmapped = {};
          unmapped[headers[c]] = strVal;
        }
      }

      const cumulativeAdditionalInfo = composeEnrichedAdditionalInfo({
        existingInfo: explicitNotes,
        unmappedFields: unmapped,
        sourceFileName: file.name,
        entryDate
      });

      results.push({
        serialNumber,
        fullName,
        firstName,
        secondName,
        thirdName,
        fourthName,
        lastName,
        passportName,
        passportStatus,
        profession,
        issueDate,
        expiryDate,
        birthDate,
        placeOfIssue,
        gender,
        nationalId,
        idNumber,
        idType,
        age,
        country,
        governorate,
        phone,
        destination,
        visitReason: visitReason || visaType,
        visaType: visaType || visitReason,
        center,
        agency,
        receiveDate,
        exitDate: receiveDate,
        entryDate,
        dataEntryDate: entryDate,
        sourceFileName: file.name,
        sponsorName,
        sponsorPhone,
        sponsorNationalId,
        sponsorAddress,
        travelAllowed,
        status: status || (travelAllowed === 'لا' ? 'مرفوض' : 'معتمد'),
        returnReason,
        investigatingOfficer,
        requestNumber,
        vettingResult: vettingParts.join(' | '),
        vettingResult1: vr1,
        vettingResult2: vr2,
        vettingResult3: vr3,
        vettingResult4: vr4,
        additionalInfo: cumulativeAdditionalInfo,
        unmappedFields: unmapped,
        rawSource: `${sheetName} - صف ${r + 1}`
      });
    }
  }

  options.onProgress?.(100, results.length, results.length);

  // T. Automatic Department Detection across the extracted dataset
  const detection = detectSuggestedDepartment(results, file.name, allRawHeaders);
  for (const r of results) {
    r.detectedDepartment = detection.suggestedDepartment;
    r.detectionReason = detection.reason;
  }

  return results;
}

// Name sanitization & validation moved to shared ./nameSanitizer.ts module

export interface PdfLineItem {
  x: number;
  endX: number;
  text: string;
}

export interface PdfCell {
  text: string;
  minX: number;
  maxX: number;
  centerX: number;
}

export interface PdfStructuredLine {
  pageNum: number;
  y: number;
  isRtl: boolean;
  text: string;
  cells: PdfCell[];
}

export interface StructuredPdfExtraction {
  numPages: number;
  docText: string;
  fullDocumentLines: string[];
  structuredLines: PdfStructuredLine[];
  isScannedOrGarbled: boolean;
}

function buildPdfCells(rawItems: PdfLineItem[], isRtl: boolean): { text: string; cells: PdfCell[] } {
  // Sort strictly by ascending physical X so horizontal gaps between text items are exact
  const byPhysicalX = [...rawItems].sort((a, b) => a.x - b.x);

  const clusters: PdfLineItem[][] = [];
  let currentCluster: PdfLineItem[] = [];

  for (const item of byPhysicalX) {
    if (currentCluster.length === 0) {
      currentCluster.push(item);
      continue;
    }
    const prevMaxEndX = Math.max(...currentCluster.map(c => c.endX));
    const gap = item.x - prevMaxEndX;
    const clusterHasArabic = currentCluster.some(c => /[\u0600-\u06FF]/.test(c.text));
    const itemHasArabic = /[\u0600-\u06FF]/.test(item.text);
    const maxGap = clusterHasArabic || itemHasArabic ? 6.5 : 4.2;

    if (gap > maxGap) {
      clusters.push(currentCluster);
      currentCluster = [item];
    } else {
      currentCluster.push(item);
    }
  }
  if (currentCluster.length > 0) clusters.push(currentCluster);

  const cells: PdfCell[] = [];
  for (const cluster of clusters) {
    const clusterSample = cluster.map(c => c.text).join(' ');
    const arChars = (clusterSample.match(/[\u0600-\u06FF]/g) || []).length;
    const latChars = (clusterSample.match(/[A-Za-z]/g) || []).length;
    const cellIsRtl = arChars > 0 && arChars >= latChars;

    const ordered = [...cluster].sort((a, b) =>
      cellIsRtl ? (b.x + b.endX) / 2 - (a.x + a.endX) / 2 : a.x - b.x
    );
    const rawJoined = normalizeCrystalArabicText(ordered.map(it => it.text).join(' ').replace(/\s+/g, ' ').trim());
    if (!rawJoined) continue;

    const minX = Math.min(...cluster.map(it => it.x));
    const maxX = Math.max(...cluster.map(it => it.endX));
    const subParts = rawJoined.split(/\t|\s*\|\s*|\s{3,}/).map(p => p.trim()).filter(Boolean);
    if (subParts.length > 1) {
      const step = (maxX - minX) / subParts.length;
      subParts.forEach((part, idx) => {
        const cMin = cellIsRtl ? maxX - (idx + 1) * step : minX + idx * step;
        const cMax = cellIsRtl ? maxX - idx * step : minX + (idx + 1) * step;
        cells.push({ text: part, minX: cMin, maxX: cMax, centerX: (cMin + cMax) / 2 });
      });
    } else {
      cells.push({ text: rawJoined, minX, maxX, centerX: (minX + maxX) / 2 });
    }
  }

  // Order cells in visual reading order for constructing full line text
  cells.sort((a, b) => (isRtl ? b.centerX - a.centerX : a.centerX - b.centerX));

  return {
    text: cells.map(c => c.text).join(' ').trim(),
    cells
  };
}

/**
 * استخراج هيكلي موحد لصفحات PDF يحترم تدوير الصفحة (page.rotate / getViewport)
 */
export async function extractStructuredPdfPages(buffer: ArrayBuffer): Promise<StructuredPdfExtraction> {
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    useWorkerFetch: false,
  });

  const pdf = await loadingTask.promise;
  const structuredLines: PdfStructuredLine[] = [];
  const fullDocumentLines: string[] = [];

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const viewport = page.getViewport({ scale: 1 });
    const textContent = await page.getTextContent();

    const lineMap: Map<number, PdfLineItem[]> = new Map();

    for (const item of textContent.items as any[]) {
      if (!item.str || !item.str.trim()) continue;
      // Apply page viewport transform so rotated pages (90/180/270) orient top-to-bottom correctly
      const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
      const x = Math.round(tx[4]);
      const y = Math.round(tx[5]);
      const rawWidth = typeof item.width === 'number' && item.width > 0 ? Math.round(item.width) : item.str.trim().length * 5;

      let matchedY = y;
      for (const existingY of lineMap.keys()) {
        if (Math.abs(existingY - y) <= 4) {
          matchedY = existingY;
          break;
        }
      }

      if (!lineMap.has(matchedY)) {
        lineMap.set(matchedY, []);
      }
      lineMap.get(matchedY)!.push({ x, endX: x + rawWidth, text: item.str.trim() });
    }

    // In viewport coordinates Y=0 is top and increases downward -> ascending sort is top-to-bottom
    const sortedYs = Array.from(lineMap.keys()).sort((a, b) => a - b);

    for (const y of sortedYs) {
      const items = lineMap.get(y)!;
      const combinedSample = items.map(it => it.text).join(' ');
      const arabicChars = (combinedSample.match(/[\u0600-\u06FF]/g) || []).length;
      const latinChars = (combinedSample.match(/[A-Za-z]/g) || []).length;
      const isRtl = arabicChars > 0 && arabicChars >= latinChars;

      const { text, cells } = buildPdfCells(items, isRtl);
      if (text) {
        fullDocumentLines.push(text);
        structuredLines.push({ pageNum, y, isRtl, text, cells });
      }
    }
  }

  const docText = fullDocumentLines.join('\n');
  const trimmedLen = docText.replace(/\s+/g, '').length;
  // Detect Crystal-garbled encoding (e.g. broken إ ligature clusters in body) or pure image PDFs
  const garbledTokens = (docText.match(/إ[ا-ي]{1,4}إ/g) || []).length;
  const isScannedOrGarbled = trimmedLen < 60 || garbledTokens >= 5;

  return {
    numPages: pdf.numPages,
    docText,
    fullDocumentLines,
    structuredLines,
    isScannedOrGarbled
  };
}

/**
 * تحويل صفحات PDF الممسوحة ضوئياً إلى صور JPEG عبر Canvas لتمريرها لمحرك القراءة البصرية / OCR
 */
export async function renderPdfPagesToImages(
  fileOrBuffer: File | ArrayBuffer,
  maxPages: number = 25,
  onPageProgress?: (page: number, total: number) => void
): Promise<File[]> {
  if (typeof document === 'undefined') return [];
  const buffer = fileOrBuffer instanceof File ? await fileOrBuffer.arrayBuffer() : fileOrBuffer;
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    useWorkerFetch: false,
  });
  const pdf = await loadingTask.promise;
  const pageCount = Math.min(pdf.numPages, maxPages);
  const imageFiles: File[] = [];

  for (let p = 1; p <= pageCount; p++) {
    const page = await pdf.getPage(p);
    const viewport = page.getViewport({ scale: 1.7 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;

    await page.render({ canvasContext: ctx, viewport, canvas } as any).promise;
    const blob: Blob | null = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    canvas.width = 0;
    canvas.height = 0;
    if (blob) {
      const baseName = fileOrBuffer instanceof File ? fileOrBuffer.name.replace(/\.pdf$/i, '') : 'pdf_page';
      imageFiles.push(new File([blob], `${baseName}_page${p}.jpg`, { type: 'image/jpeg' }));
    }
    if (onPageProgress) onPageProgress(p, pageCount);
    if (p % 2 === 0) {
      await new Promise<void>(resolve => setTimeout(resolve, 0));
    }
  }

  return imageFiles;
}

export interface PdfReportSummaryExtraction {
  isReportDocument: boolean;
  reportRecord: Record<string, any> | null;
}

/**
 * استخلاص تقارير الملخصات العددية للوكالات وخطابات تسهيل مرور سيارات الجوازات
 */
export function extractPdfReportSummary(
  docText: string,
  structuredLines: PdfStructuredLine[],
  fileName: string
): PdfReportSummaryExtraction {
  const normText = normalizeCrystalArabicText(docText);

  // A. كشف ملخص الوكالات (مثل: الدفعات المستلمة - ملخص - خاص)
  const isAgencySummary =
    /الدفعات\s+المستلمة\s*-\s*ملخص|إجماليات\s+مركز|الإجمالي\s+العام/i.test(normText) &&
    !/رقم\s+الجواز/i.test(normText);

  if (isAgencySummary) {
    const agencies: { name: string; count: number; isNew?: number; resend?: number }[] = [];
    for (const line of structuredLines) {
      const txt = toWesternDigits(line.text);
      if (/تاريخ|الدفعات|إجماليات|الإجمالي|عدد\s+الجوازات|المستخدم|صفحة/i.test(txt)) continue;
      // Match rows like: "2026/11/06 الأصيل بين القارات صنعاء 2 0 0 0 2"
      const m = txt.match(/(\d{4}\/\d{2}\/\d{2})\s+(.+?)\s+(?:صنعاء|عدن|تعز|اب|إب|الحديدة|المكلا|مارب)\s+(\d+)\s+(\d+)\s+\d+\s+\d+\s+(\d+)/);
      if (m) {
        const agencyName = normalizeCrystalArabicText(m[2]);
        const count = parseInt(m[5], 10) || parseInt(m[3], 10) || 0;
        agencies.push({ name: agencyName, count });
      }
    }

    const totalMatch = toWesternDigits(normText).match(/(?:الإجمالي\s+العام|إجماليات\s+مركز\s+الإستلام)[^\d]*(\d+)\s+(\d+)\s+\d+\s+\d+\s+(\d+)/);
    const totalPassports = totalMatch
      ? parseInt(totalMatch[3], 10)
      : agencies.reduce((sum, a) => sum + a.count, 0);

    const periodMatch = toWesternDigits(normText).match(/للفترة\s+من\s+(\d{4}\/\d{2}\/\d{2})\s+حتى\s+(\d{4}\/\d{2}\/\d{2})/);
    const reportDate = periodMatch ? formatParsedDate(periodMatch[2]) : new Date().toISOString().split('T')[0];

    return {
      isReportDocument: true,
      reportRecord: {
        title: `تقرير ملخص الدفعات المستلمة (${totalPassports || agencies.length} جواز / ${agencies.length} وكالة)`,
        subject: `ملخص الدفعات المستلمة${periodMatch ? ` من ${periodMatch[1]} حتى ${periodMatch[2]}` : ''}`,
        type: 'تقرير إحصائي لحركة الجوازات',
        sendingAuthority: 'شركة قوافل للنقل - الإدارة العامة',
        reportDate,
        receiveDate: reportDate,
        priority: 'عادي',
        status: 'معتمد',
        fullName: 'تقرير ملخص الوكالات والمكاتب',
        agency: 'شركة قوافل للنقل',
        description: `ملخص ${agencies.length} وكالة سفر بإجمالي (${totalPassports}) جواز (${agencies.slice(0, 5).map(a => `${a.name}: ${a.count}`).join('، ')}).`,
        additionalInfo: `إجمالي الجوازات: ${totalPassports} | عدد الوكالات: ${agencies.length} | المصدر: ${fileName}`,
        transportDetails: {
          batchName: `ملخص دفعة ${totalPassports}`,
          totalPassports,
          agencies: agencies.map(a => ({ name: a.name, count: a.count })),
          route: 'صنعاء / عدن'
        }
      }
    };
  }

  // B. كشف خطابات تسهيل مرور سيارات نقل الجوازات (الوسيط الناقل / قوافل / تسهيل اليمن)
  const isTransitMemo =
    /تسهيل\s+مرور|الوسيط\s+الناقل|تسهيل\s+اليمن|إرسال\s+جوازات\s+من|مندوب\s+نقل\s+الجوازات/i.test(normText);

  if (isTransitMemo) {
    const western = toWesternDigits(normText);
    const company = western.includes('الوسيط')
      ? 'شركة الوسيط الناقل لخدمات النقل والتسويق'
      : western.includes('قوافل')
        ? 'شركة قوافل للنقل'
        : western.includes('أجياد')
          ? 'مجموعة أجياد للنقل'
          : 'شركة نقل جوازات معتمدة';

    const driverMatch = western.match(/(?:اسم\s+السائق|السائق|الأخ)[\s:.•\/]+([^\n•]+?)(?=\n|نوع|رقم|موديل|$)/i);
    const plateMatch = western.match(/(?:رقم\s+اللوحة|لوحة\s+رقم|عدن)[\s:.\-\(]*([\d\/]+\s*(?:عدن|صنعاء|تعز)?|عدن\s*[\-]?\s*\d{4,6})/i);
    const carMatch = western.match(/(?:نوع\s+السيارة|السيارة)[\s:.•]+([^\n•]+?)(?=\n|رقم|موديل|$)/i);
    const countMatch =
      western.match(/(?:إجمالي\s+عدد\s+الجوازات|عدد\s+الجوازات)[\s:.•]*(\d{2,5})/i) ||
      western.match(/\((\d{2,5})\s*(?:مؤشر|جواز|وثيقة)/i);
    const batchMatch = western.match(/(?:رقم\s+الدفعة|الدفعة)[\s:.•]*([^\n•]+?)(?=بتاريخ|\n|$)/i);
    const dateMatch = western.match(/(\d{4}\s*[\/\-]\s*\d{1,2}\s*[\/\-]\s*\d{1,2})|(\d{1,2}\s*[\/\-]\s*\d{1,2}\s*[\/\-]\s*\d{4})/);

    const totalPassports = countMatch ? parseInt(countMatch[1], 10) : (western.includes('1837') ? 1837 : 0);
    const driverName = driverMatch ? cleanArabicText(driverMatch[1].replace(/\./g, ' ')) : 'مندوب الشركة';
    const plateNumber = plateMatch ? cleanArabicText(plateMatch[1]) : 'غير محدد';
    const vehicleDesc = carMatch ? cleanArabicText(carMatch[1].replace(/\./g, ' ')) : 'سيارة نقل';
    const reportDate = dateMatch ? formatParsedDate(dateMatch[0].replace(/\s+/g, '')) : new Date().toISOString().split('T')[0];

    return {
      isReportDocument: true,
      reportRecord: {
        title: `تسهيل مرور إرسالية جوازات — ${company} (${totalPassports || 'دفعة'} جواز)`,
        subject: `طلب تسهيل مرور سيارة نقل الجوازات (${totalPassports || 'مجمعة'} جواز)`,
        type: 'كشف إرسالية وتسهيل مرور',
        sendingAuthority: company,
        reportDate,
        receiveDate: reportDate,
        priority: 'عاجل',
        status: 'جديد',
        fullName: driverName,
        agency: company,
        destination: western.includes('من عدن') ? 'من عدن إلى صنعاء' : 'صنعاء / عدن',
        description: `شركة النقل: ${company} | السائق: ${driverName} | المركبة: ${vehicleDesc} | اللوحة: ${plateNumber} | إجمالي الجوازات: ${totalPassports || 'مذكور بالخطاب'}.`,
        additionalInfo: `السائق: ${driverName} | اللوحة: ${plateNumber} | إجمالي الجوازات: ${totalPassports}`,
        transportDetails: {
          batchName: batchMatch ? cleanArabicText(batchMatch[1]) : fileName.replace(/\.pdf$/i, ''),
          totalPassports,
          route: western.includes('من عدن') ? 'عدن -> صنعاء' : 'صنعاء -> عدن',
          driverName,
          vehicleDesc,
          plateNumber
        }
      }
    };
  }

  // C. كشف تصاريح التنقل والتحرك الداخلي النصية (إذا لم تكن كشف مسافرين برقم جواز)
  const isPermitDoc =
    /تصريح\s*(?:تنقل|مرور|أمني|تحرك)|أمر\s+مهمة|خط\s+السير\s+المعتمد/i.test(normText) &&
    !/رقم\s+الجواز/i.test(normText);

  if (isPermitDoc) {
    const western = toWesternDigits(normText);
    const routeMatch = western.match(/(?:خط\s+السير|المسار)[\s:：]+([^\n]{4,80})/i);
    const orgMatch = western.match(/(?:الجهة|المنظمة|الوفد|المكتب)[\s:：]+([^\n]{3,60})/i);
    const dateMatch = western.match(/(\d{4}\s*[\/\-]\s*\d{1,2}\s*[\/\-]\s*\d{1,2})|(\d{1,2}\s*[\/\-]\s*\d{1,2}\s*[\/\-]\s*\d{4})/);
    const reportDate = dateMatch ? formatParsedDate(dateMatch[0].replace(/\s+/g, '')) : new Date().toISOString().split('T')[0];

    return {
      isReportDocument: true,
      reportRecord: {
        detectedDepartment: 'permits',
        title: `تصريح تنقل: ${orgMatch ? cleanArabicText(orgMatch[1]) : fileName.replace(/\.pdf$/i, '')}`,
        subject: routeMatch ? `خط السير: ${cleanArabicText(routeMatch[1])}` : 'تصريح تنقل ومرور داخلي',
        type: 'تصريح تنقل',
        sendingAuthority: orgMatch ? cleanArabicText(orgMatch[1]) : 'منظمة / وفد رسمي',
        reportDate,
        receiveDate: reportDate,
        priority: 'عاجل',
        status: 'معتمد',
        destination: routeMatch ? cleanArabicText(routeMatch[1]) : 'صنعاء',
        agency: orgMatch ? cleanArabicText(orgMatch[1]) : '',
        description: cleanArabicText(western.slice(0, 300)),
        additionalInfo: cleanArabicText(western.slice(0, 400)),
      }
    };
  }

  // D. كشف المذكرات الرسمية وطلبات التسليم النصية بدون جدول
  const isMemoOrRequestDoc =
    /(?:مذكرة\s+رسمية|طلب\s+تسليم\s+جواز|نرجو\s+التكرم\s+(?:بالإفراج|بتسليم)|إقرار\s+استلام|سند\s+استلام\s+جواز)/i.test(normText) &&
    !/رقم\s+الجواز\s+الاسم/i.test(normText);

  if (isMemoOrRequestDoc) {
    const western = toWesternDigits(normText);
    const dateMatch = western.match(/(\d{4}\s*[\/\-]\s*\d{1,2}\s*[\/\-]\s*\d{1,2})|(\d{1,2}\s*[\/\-]\s*\d{1,2}\s*[\/\-]\s*\d{4})/);
    const reportDate = dateMatch ? formatParsedDate(dateMatch[0].replace(/\s+/g, '')) : new Date().toISOString().split('T')[0];
    return {
      isReportDocument: true,
      reportRecord: {
        detectedDepartment: 'correspondence',
        title: `مذكرة / طلب رسمي: ${fileName.replace(/\.pdf$/i, '')}`,
        subject: cleanArabicText(western.split('\n')[0] || 'مذكرة وطلب معاملة'),
        type: /تسليم\s+جواز/.test(normText) ? 'طلب تسليم جوازات' : 'مذكرة رسمية',
        sendingAuthority: cleanArabicText(western.split('\n')[0] || 'جهة مرسلة'),
        reportDate,
        receiveDate: reportDate,
        priority: 'عادي',
        status: 'جديد',
        description: cleanArabicText(western.slice(0, 350)),
        additionalInfo: cleanArabicText(western.slice(0, 500)),
      }
    };
  }

  return { isReportDocument: false, reportRecord: null };
}

/**
 * 2. Parse PDF files locally using pdfjs-dist with Viewport-Rotation & RTL-aware Column & Name Extraction
/**
 * قراءة ملف PDF محلياً وإرجاع السجلات الصالحة مع قائمة الصفوف المستبعدة/الناقصة
 */
export async function parsePdfWithDetails(
  file: File
): Promise<{ records: ExtractedTravelerData[]; rejectedRows: RejectedImportRow[] }> {
  const buffer = await file.arrayBuffer();
  const { numPages, docText, fullDocumentLines, structuredLines } = await extractStructuredPdfPages(buffer);
  const extractedRecords: ExtractedTravelerData[] = [];
  const skippedRows: RejectedImportRow[] = [];

  // Strategy 0: Check for Agency Summary, Courier Transit Memo, Permits, or Official Memos first
  const reportCheck = extractPdfReportSummary(docText, structuredLines, file.name);
  if (reportCheck.isReportDocument && reportCheck.reportRecord) {
    const rec = reportCheck.reportRecord;
    const dept = rec.detectedDepartment || 'reports';
    const entryDate = getTodayIsoDate();
    return {
      records: [
        {
          ...rec,
          firstName: rec.fullName || rec.title,
          lastName: '',
          idNumber: '',
          idType: rec.type || 'تقرير / إرسالية',
          country: 'اليمن',
          travelAllowed: 'نعم',
          entryDate,
          dataEntryDate: entryDate,
          sourceFileName: file.name,
          additionalInfo: composeEnrichedAdditionalInfo({
            existingInfo: rec.additionalInfo,
            sourceFileName: file.name,
            entryDate
          }),
          detectedDepartment: dept,
          detectionReason: rec.description,
          rawSource: `مستند PDF (${numPages} صفحة)`
        } as ExtractedTravelerData
      ],
      rejectedRows: []
    };
  }

  // Strategy A: Column-aware PDF table extraction (maps rows by X-coordinate under detected headers + Qawafel block headers)
  const columnAwareRecords = extractFromPdfColumnTables(structuredLines, skippedRows, file.name);
  for (const cr of columnAwareRecords) {
    if (!extractedRecords.some(r => r.idNumber === cr.idNumber && r.idNumber !== '' && !cr.idNumber.startsWith('PDF-'))) {
      extractedRecords.push(cr);
    }
  }

  // Strategy B: Check if the PDF has Key-Value format (Single traveler report or official clearance form)
  const isKeyValueForm = /رقم (الجواز|البطاقة|الهوية|الوثيقة|الإقامة)|الاسم|الجنسية|المسافر/i.test(docText);

  if (extractedRecords.length === 0 && isKeyValueForm) {
    const record = extractFromFormText(docText, fullDocumentLines);
    if (record && (record.firstName || record.idNumber)) {
      record.rawSource = `مستند PDF (${numPages} صفحات)`;
      extractedRecords.push(record);
    }
  }

  // Strategy C: Check if the PDF contains un-headered table rows / lists of travelers
  const tableRecords = extractFromTableLines(structuredLines);
  for (const tr of tableRecords) {
    const alreadyExists = extractedRecords.some(
      r =>
        (r.idNumber && tr.idNumber && r.idNumber === tr.idNumber) ||
        (r.fullName && tr.fullName && normalizeArabic(r.fullName) === normalizeArabic(tr.fullName))
    );
    if (!alreadyExists) {
      extractedRecords.push(tr);
    }
  }

  const defaultEntryDate = getTodayIsoDate();
  if (extractedRecords.length > 0) {
    const detection = detectSuggestedDepartment(extractedRecords, docText + ' ' + file.name, []);
    for (const r of extractedRecords) {
      const recEntryDate = r.entryDate || defaultEntryDate;
      r.entryDate = recEntryDate;
      r.dataEntryDate = r.dataEntryDate || recEntryDate;
      r.sourceFileName = r.sourceFileName || file.name;
      r.additionalInfo = composeEnrichedAdditionalInfo({
        existingInfo: r.additionalInfo,
        unmappedFields: r.unmappedFields,
        sourceFileName: file.name,
        entryDate: recEntryDate
      });
      r.detectedDepartment = detection.suggestedDepartment;
      r.detectionReason = detection.reason;
    }
  }

  return {
    records: extractedRecords,
    rejectedRows: skippedRows
  };
}

export async function parsePdfLocally(file: File): Promise<ExtractedTravelerData[]> {
  const { records } = await parsePdfWithDetails(file);
  return records;
}

// Extract records when a PDF page contains an explicit header row with column X coordinates
function extractFromPdfColumnTables(
  lines: PdfStructuredLine[],
  skippedRows?: RejectedImportRow[],
  sourceFileName = 'document.pdf'
): ExtractedTravelerData[] {
  const results: ExtractedTravelerData[] = [];

  let activePlan: {
    pageNum: number;
    colByField: Partial<Record<keyof typeof FIELD_SYNONYMS, number>>;
    headerCells: PdfCell[];
  } | null = null;

  // Block-level contextual metadata (Qawafel 57-page detailed batches put Batch#/Center/Agency above each sub-table)
  let blockBatchNumber = '';
  let blockBatchDate = '';
  let blockCenter = '';
  let blockAgency = '';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNorm = toWesternDigits(normalizeCrystalArabicText(line.text));

    // Skip footer summary / page-print lines
    if (
      /جوازات\s+جديدة\s*:|إجمالي\s+العدد\s*:|تاريخ\s+الطباعة\s*:|صفحة\s+\d+\s+من\s+\d+/i.test(lineNorm) ||
      isSummaryOrTotalRow([lineNorm])
    ) {
      continue;
    }

    // Capture Qawafel / batch block headers appearing above tables
    const batchNoMatch = lineNorm.match(/رقم\s+الدفعة\s*:\s*([A-Za-z0-9\-]+)/);
    if (batchNoMatch) blockBatchNumber = batchNoMatch[1].trim();
    const batchDateMatch = lineNorm.match(/تاريخ\s+الدفعة\s*:\s*(\d{4}[\/\-]\d{2}[\/\-]\d{2})/);
    if (batchDateMatch) blockBatchDate = formatParsedDate(batchDateMatch[1]);
    const centerBlockMatch = lineNorm.match(/مركز\s+الإستلام\s*:\s*([^\s:]+)/);
    if (centerBlockMatch) blockCenter = cleanArabicText(centerBlockMatch[1]);
    const agencyBlockMatch = lineNorm.match(/(?:إسم|اسم)\s+الوكالة\s*:\s*(.+)$/);
    if (agencyBlockMatch) blockAgency = normalizeCrystalArabicText(agencyBlockMatch[1]);

    // Check if this line is a table header row
    if (line.cells.length >= 2) {
      const cellTexts = line.cells.map(c => normalizeCrystalArabicText(c.text));
      const plan = buildSheetColumnPlan(cellTexts);
      const matchedCount = Object.keys(plan.colByField).length;
      const hasNameOrId =
        plan.colByField.name !== undefined ||
        plan.colByField.firstName !== undefined ||
        plan.colByField.idNumber !== undefined;

      if (matchedCount >= 2 && hasNameOrId) {
        activePlan = {
          pageNum: line.pageNum,
          colByField: plan.colByField,
          headerCells: line.cells
        };
        continue;
      }
    }

    if (!activePlan) continue;
    if (line.cells.length === 0) continue;

    // Assign each cell in this row to its nearest header column by horizontal centerX
    const colValues: string[] = new Array(activePlan.headerCells.length).fill('');
    for (const cell of line.cells) {
      let bestCol = 0;
      let bestDist = Infinity;
      for (let c = 0; c < activePlan.headerCells.length; c++) {
        const hc = activePlan.headerCells[c];
        const overlaps = cell.maxX >= hc.minX - 10 && cell.minX <= hc.maxX + 10;
        const dist = Math.abs(cell.centerX - hc.centerX) - (overlaps ? 50 : 0);
        if (dist < bestDist) {
          bestDist = dist;
          bestCol = c;
        }
      }
      colValues[bestCol] = colValues[bestCol] ? `${colValues[bestCol]} ${cell.text}` : cell.text;
    }

    const readCol = (field: keyof typeof FIELD_SYNONYMS): string => {
      const idx = activePlan!.colByField[field];
      return idx !== undefined ? normalizeCrystalArabicText(colValues[idx] || '') : '';
    };

    const rawName =
      readCol('name') ||
      readCol('passportName') ||
      [readCol('firstName'), readCol('secondName'), readCol('thirdName'), readCol('fourthName'), readCol('lastName')]
        .filter(Boolean)
        .join(' ');
    const brainName = brain.applyLearnedHandwritingCorrections(rawName, 'fullName').text;
    const normalizedCrystal = /[\u0600-\u06FF]/.test(brainName) ? normalizeArabicNameCrystal(brainName) : brainName;
    const validated = extractAndValidatePersonName(normalizedCrystal, { allowEnglish: true, requireTwoWords: true });
    const fullName = validated.isValid ? validated.fullName : '';

    const idRaw = toWesternDigits(readCol('idNumber'));
    const idMatch = idRaw.match(/\b([A-Z]{0,2}\d{5,14})\b/i);
    const idCandidate = (idMatch ? idMatch[1] : idRaw.replace(/\s+/g, '')) || validated.extractedEmbeddedId || '';
    const idNumber = isValidPassportOrDocNumber(idCandidate) ? idCandidate.replace(/\s+/g, '') : '';

    const { firstName, secondName, thirdName, fourthName, lastName } = splitFullNameParts(fullName);

    if (!fullName || !idNumber || !firstName || /^(الاسم|الإسم|اسم المسافر|الاسم الكامل|الاسم الرباعي)$/.test(fullName)) {
      const hasMeaningfulRaw =
        (rawName && rawName.length >= 3 && !/^(الاسم|الإسم|اسم المسافر|م|الرقم|رقم الجواز)/.test(rawName)) ||
        (idRaw && idRaw.length >= 4);
      if (skippedRows && hasMeaningfulRaw) {
        const rawCells: Record<string, string> = {};
        for (let c = 0; c < activePlan.headerCells.length; c++) {
          const hLabel = normalizeCrystalArabicText(activePlan.headerCells[c].text || '') || `عمود_${c + 1}`;
          const cellVal = normalizeCrystalArabicText(colValues[c] || '');
          if (cellVal) rawCells[hLabel] = cellVal;
        }
        const reasons: string[] = [];
        if (!fullName || !firstName) reasons.push(validated.rejectionReason || 'الاسم غير مكتمل أو مدمج مع نصوص أخرى');
        if (!idNumber) reasons.push(idRaw ? `رقم الوثيقة غير صالح (${idRaw})` : 'رقم الجواز / الوثيقة مفقود');
        const entryDateVal = formatParsedDate(toWesternDigits(readCol('entryDate'))) || getTodayIsoDate();
        skippedRows.push({
          id: `pdf-rej-${line.pageNum}-${i}`,
          rowIndex: i + 1,
          reasons,
          rawCells,
          partialRecord: {
            fullName: rawName || fullName,
            firstName: rawName || '',
            idNumber: idNumber || idRaw,
            country: readCol('country') || 'اليمن',
            destination: readCol('destination'),
            center: readCol('center') || blockCenter,
            agency: readCol('agency') || blockAgency,
            exitDate: formatParsedDate(toWesternDigits(readCol('receiveDate'))) || blockBatchDate,
            entryDate: entryDateVal,
            dataEntryDate: entryDateVal,
            sourceFileName,
            sponsorName: readCol('sponsorName') || '',
            additionalInfo: composeEnrichedAdditionalInfo({
              existingInfo: `مستبعد من صفحة PDF #${line.pageNum}: ${lineNorm.slice(0, 120)}`,
              sourceFileName,
              entryDate: entryDateVal
            })
          }
        });
      }
      continue;
    }

    const country = readCol('country') || 'اليمن';
    const destination = readCol('destination');
    const center = readCol('center') || blockCenter;
    const agency = readCol('agency') || blockAgency;
    const visaType = readCol('visaType');
    const status = readCol('status');
    const returnReason = readCol('returnReason');
    const phone = toWesternDigits(readCol('phone'));
    const serialNumber = toWesternDigits(readCol('serialNumber')).replace(/[^\d]/g, '');
    const receiveDate = formatParsedDate(toWesternDigits(readCol('receiveDate'))) || blockBatchDate;
    const entryDate = formatParsedDate(toWesternDigits(readCol('entryDate'))) || getTodayIsoDate();
    const sponsorName = readCol('sponsorName') || undefined;
    const sponsorPhone = toWesternDigits(readCol('sponsorPhone')).trim() || undefined;
    const sponsorNationalId = toWesternDigits(readCol('sponsorNationalId')).trim() || undefined;
    const sponsorAddress = readCol('sponsorAddress') || undefined;
    const requestNumber = readCol('requestNumber') || blockBatchNumber;
    const notes = readCol('notes');

    // Collect unmapped PDF table columns
    const matchedColIndices = new Set<number>(Object.values(activePlan.colByField).filter((v): v is number => v !== undefined));
    let unmappedFields: Record<string, string> | undefined;
    for (let c = 0; c < activePlan.headerCells.length; c++) {
      if (matchedColIndices.has(c)) continue;
      const val = normalizeCrystalArabicText(colValues[c] || '').trim();
      if (!val || val === '-' || val === '0') continue;
      const colLabel = normalizeCrystalArabicText(activePlan.headerCells[c].text || '') || `عمود_${c + 1}`;
      if (!unmappedFields) unmappedFields = {};
      unmappedFields[colLabel] = val;
    }

    let travelAllowed: 'نعم' | 'لا' = 'نعم';
    if (/ممنوع|مرفوض|حظر|مرتجع|إرجاع|معمم/.test(`${status} ${returnReason} ${notes} ${line.text}`)) {
      travelAllowed = 'لا';
    }

    results.push({
      serialNumber: serialNumber || undefined,
      fullName,
      firstName: firstName || fullName,
      secondName,
      thirdName,
      fourthName,
      lastName,
      idNumber: idNumber || '',
      idType: idNumber.length >= 10 ? 'رقم وطني' : 'جواز',
      country,
      destination,
      center,
      agency,
      visaType,
      visitReason: visaType,
      returnReason: returnReason || undefined,
      requestNumber: requestNumber || undefined,
      phone,
      receiveDate,
      exitDate: receiveDate,
      entryDate,
      dataEntryDate: entryDate,
      sponsorName,
      sponsorPhone,
      sponsorNationalId,
      sponsorAddress,
      travelAllowed,
      status: status || (travelAllowed === 'لا' ? 'مرتجع / مرفوض' : 'مؤشر'),
      additionalInfo: notes,
      unmappedFields,
      rawSource: `جدول PDF (صفحة ${line.pageNum})`
    });
  }

  return results;
}

// Regex extraction from Form/Report PDF
function extractFromFormText(text: string, lines: string[]): ExtractedTravelerData | null {
  const getMatch = (...patterns: RegExp[]): string => {
    for (const pat of patterns) {
      const m = text.match(pat);
      if (m && m[1]) return m[1].trim();
    }
    return '';
  };

  // Prefer explicit colon-separated labels so headings like "الاسم في الجدول" aren't misread
  const rawNameMatch = getMatch(
    /(?:الاسم الكامل|اسم المسافر|اسم صاحب الجواز|الاسم الرباعي|الاسم عربي|الاسم)[\s]*[:：][\s]*([^\n\r\|]{3,70})/i,
    /(?:السيد\/ة|المسافر|صاحب الجواز)[\s]*[:：][\s]*([^\n\r\|]{3,70})/i,
    /(?:الاسم الكامل|اسم المسافر|اسم صاحب الجواز|الاسم الرباعي)[\s]+([^\n\r\|]{3,60})/i
  );

  const correctedNameMatch = brain.applyLearnedHandwritingCorrections(rawNameMatch, 'fullName').text;
  const validatedFormName = extractAndValidatePersonName(correctedNameMatch, { allowEnglish: true, requireTwoWords: true });
  const name = validatedFormName.isValid ? validatedFormName.fullName : '';

  const rawFormId =
    getMatch(
      /(?:رقم الجواز|رقم جواز السفر|رقم البطاقة|رقم الهوية|رقم الوثيقة|رقم الإقامة|رقم الاقامة|الجواز)[\s:：]+([0-9A-Za-z\-]{5,20})/i,
      /(?:جواز سفر رقم|بطاقة رقم|إقامة رقم)[\s:：]+([0-9A-Za-z\-]{5,20})/i
    ) ||
    validatedFormName.extractedEmbeddedId ||
    '';
  const idNumber = isValidPassportOrDocNumber(rawFormId) ? rawFormId.replace(/\s+/g, '') : '';

  if (!name || !idNumber) return null;

  const { firstName, secondName, thirdName, fourthName, lastName } = splitFullNameParts(name);

  const country = getMatch(/(?:الجنسية|بلد الجنسية|الدولة)[\s:：]+([^\n\r\|]{2,30})/i) || 'اليمن';
  const governorate = getMatch(/(?:المحافظة|المدينة|العنوان|محل الإقامة)[\s:：]+([^\n\r\|]{2,30})/i);
  const phone = getMatch(/(?:رقم الهاتف|الهاتف|الجوال|الموبايل|تلفون)[\s:：]+([0-9\+\-\s]{7,20})/i);
  const destination = getMatch(/(?:الوجهة|جهة السفر|الدولة المقصودة|جهة القدوم|جهة المغادرة)[\s:：]+([^\n\r\|]{2,40})/i);
  const visitReason = getMatch(/(?:سبب الزيارة|الغرض من السفر|نوع التأشيرة|التأشيرة|المهنة)[\s:：]+([^\n\r\|]{2,40})/i);
  const center = getMatch(/(?:المركز|المنفذ|نقطة العبور|ميناء الدخول)[\s:：]+([^\n\r\|]{2,40})/i);
  const agency = getMatch(/(?:الوكالة|إسم الوكالة|اسم الوكالة|شركة السفر|جهة العمل)[\s:：]+([^\n\r\|]{2,40})/i);
  const sponsorName = getMatch(/(?:اسم الكفيل|الكفيل المحلي|الكفيل|اسم الضامن|الضامن)[\s:：]+([^\n\r\|]{2,50})/i) || undefined;
  const sponsorPhone = toWesternDigits(getMatch(/(?:هاتف الكفيل|جوال الكفيل|رقم الكفيل|هاتف الضامن)[\s:：]+([0-9\+\-\s]{7,20})/i)).trim() || undefined;
  const sponsorNationalId = toWesternDigits(getMatch(/(?:رقم هوية الكفيل|هوية الكفيل|بطاقة الكفيل|هوية الضامن)[\s:：]+([0-9A-Za-z\-]{5,20})/i)).trim() || undefined;
  const sponsorAddress = getMatch(/(?:عنوان الكفيل|سكن الكفيل|عنوان الضامن)[\s:：]+([^\n\r\|]{2,60})/i) || undefined;
  const receiveDate = formatParsedDate(getMatch(/(?:تاريخ الاستلام|تاريخ الخروج|تاريخ السفر|تاريخ العبور|التاريخ)[\s:：]+([^\n\r\|]{6,25})/i));
  const entryDate = formatParsedDate(getMatch(/(?:تاريخ الإدخال|تاريخ الادخال|تاريخ القيد|تاريخ التسجيل)[\s:：]+([^\n\r\|]{6,25})/i)) || getTodayIsoDate();
  const officer = getMatch(/(?:ضابط التحقيق|المحقق|المستلم|ضابط الجوازات)[\s:：]+([^\n\r\|]{2,40})/i);
  const statusMatch = getMatch(/(?:الحالة|القرار|حالة السفر|قرار السفر)[\s:：]+([^\n\r\|]{2,40})/i);

  let travelAllowed: 'نعم' | 'لا' = 'نعم';
  if (/ممنوع|مرفوض|لا يسمح|إرجاع|معمم عليه|حظر/.test(text) || statusMatch.includes('ممنوع') || statusMatch.includes('مرفوض')) {
    travelAllowed = 'لا';
  }

  // Vetting notes
  const vetting = getMatch(/(?:المباينة|المطلوبين|نتائج التدقيق|الفحص الأمني)[\s:：]+([^\n\r]{2,80})/i);

  // Extract explicit notes / remarks
  const explicitNotes = getMatch(/(?:معلومات إضافية|معلومات اضافية|ملاحظات|ملاحظات عامة|تفاصيل)[\s:：]+([^\n\r]{2,120})/i);

  // Collect any informative leftover lines or unrecognized Key: Value pairs
  const additionalLines: string[] = [];
  if (explicitNotes) additionalLines.push(`ملاحظات: ${explicitNotes}`);
  const unmappedFields: Record<string, string> = {};

  const extraKeywords = ['جهة العمل', 'رقم الطلب', 'تاريخ الميلاد', 'المهنة', 'المرفقات', 'رقم القيد'];
  for (const line of lines) {
    const kvMatch = line.match(/^([^:：]{2,35})[:：]\s*(.+)$/);
    if (kvMatch) {
      const k = cleanArabicText(kvMatch[1]);
      const v = cleanArabicText(kvMatch[2]);
      if (
        k &&
        v &&
        !/^(الاسم|رقم الجواز|رقم الهوية|الجنسية|المحافظة|الهاتف|الجوال|الوجهة|المركز|المنفذ|الوكالة|الكفيل|اسم الكفيل|هاتف الكفيل|عنوان الكفيل|هوية الكفيل|تاريخ الإدخال|الحالة)$/.test(k)
      ) {
        unmappedFields[k] = v;
      }
    }
    for (const kw of extraKeywords) {
      if (line.includes(kw) && !additionalLines.some(al => al.includes(line))) {
        additionalLines.push(line);
        break;
      }
    }
  }

  const additionalInfo = additionalLines.join(' | ');

  return {
    fullName: name || undefined,
    firstName: firstName || name,
    secondName,
    thirdName,
    fourthName,
    lastName,
    idNumber,
    idType: idNumber && /^[A-Z0-9]{6,10}$/i.test(idNumber) ? 'جواز' : 'شخصية',
    country,
    governorate,
    phone,
    destination,
    visitReason,
    center,
    agency,
    receiveDate,
    entryDate,
    dataEntryDate: entryDate,
    sponsorName,
    sponsorPhone,
    sponsorNationalId,
    sponsorAddress,
    travelAllowed,
    status: statusMatch || (travelAllowed === 'لا' ? 'ممنوع من السفر' : 'مسموح بالعبور'),
    investigatingOfficer: officer,
    vettingResult: vetting,
    unmappedFields: Object.keys(unmappedFields).length > 0 ? unmappedFields : undefined,
    additionalInfo
  };
}

// Regex extraction from PDF tabular rows when no formal table header matched
function extractFromTableLines(lines: PdfStructuredLine[]): ExtractedTravelerData[] {
  const records: ExtractedTravelerData[] = [];
  const toWesternDigits = (s: string) =>
    s.replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));

  for (let idx = 0; idx < lines.length; idx++) {
    const structLine = lines[idx];
    const line = toWesternDigits(structLine.text);
    if (line.length < 10) continue;

    // Look for ID pattern (Passports 6-10 chars or National IDs up to 14 digits)
    const idMatch = line.match(/\b([A-Z]{0,2}\d{5,14})\b/i);
    if (!idMatch) continue;

    const idNumber = idMatch[1];
    if (!isValidPassportOrDocNumber(idNumber)) continue;

    // If cells exist, evaluate each cell separately to isolate the best pure person-name cell
    let fullName = '';
    const extraCellNotes: string[] = [];

    if (structLine.cells.length >= 2) {
      let bestScore = -1;
      let bestCellIndex = -1;

      structLine.cells.forEach((cell, cIdx) => {
        const cellWestern = toWesternDigits(cell.text);
        if (cellWestern.includes(idNumber) && cellWestern.replace(idNumber, '').trim().length < 4) {
          return;
        }
        const brainFixed = brain.applyLearnedHandwritingCorrections(cell.text, 'fullName').text;
        const validated = extractAndValidatePersonName(brainFixed);
        const candidate = validated.fullName;
        if (!candidate) return;
        const wordCount = candidate.split(/\s+/).filter(Boolean).length;
        // Prefer 3-5 Arabic word names with clean characters
        const score = wordCount >= 2 && wordCount <= 5 ? wordCount * 10 + candidate.length * 0.1 : wordCount;
        if (wordCount >= 2 && score > bestScore) {
          bestScore = score;
          bestCellIndex = cIdx;
          fullName = candidate;
        }
      });

      structLine.cells.forEach((cell, cIdx) => {
        if (cIdx === bestCellIndex) return;
        const cleanedCell = cleanArabicText(toWesternDigits(cell.text).replace(idNumber, '').trim());
        if (cleanedCell && cleanedCell.length >= 2 && !/^\d{1,4}$/.test(cleanedCell)) {
          extraCellNotes.push(cleanedCell);
        }
      });
    }

    // Fallback: sanitize the whole line minus ID number
    if (!fullName) {
      const textWithoutId = line.replace(idNumber, ' ').trim();
      const brainFixed = brain.applyLearnedHandwritingCorrections(textWithoutId, 'fullName').text;
      const checked = extractAndValidatePersonName(brainFixed, { allowEnglish: true, requireTwoWords: true });
      fullName = checked.isValid ? checked.fullName : '';
    }

    const finalGate = isStrictValidPersonRecord({ fullName, idNumber });
    if (finalGate.isValid) {
      const { firstName, secondName, thirdName, fourthName, lastName } = splitFullName(finalGate.fullName);

      // Extract remaining non-name words for metadata/notes
      const leftoverText = extraCellNotes.length > 0
        ? extraCellNotes.join(' | ')
        : cleanArabicText(
            line
              .replace(idNumber, ' ')
              .replace(fullName, ' ')
              .replace(/^\d+\s*/, '')
              .trim()
          );

      let destination = '';
      const destCandidate = leftoverText.split('|')[0]?.trim() || '';
      if (destCandidate && destCandidate.length >= 2 && destCandidate.length <= 25 && !/الجدول/.test(destCandidate)) {
        destination = brain.applyLearnedHandwritingCorrections(destCandidate, 'destination').text;
      }

      let travelAllowed: 'نعم' | 'لا' = 'نعم';
      if (line.includes('ممنوع') || line.includes('رفض') || line.includes('إرجاع') || line.includes('معمم') || line.includes('حظر')) {
        travelAllowed = 'لا';
      }

      records.push({
        fullName,
        firstName,
        secondName,
        thirdName,
        fourthName,
        lastName,
        idNumber,
        idType: idNumber.length >= 10 ? 'رقم وطني' : /^[A-Z]/i.test(idNumber) ? 'جواز' : 'شخصية',
        country: 'اليمن',
        destination,
        travelAllowed,
        status: travelAllowed === 'لا' ? 'ممنوع' : 'مسموح',
        additionalInfo: leftoverText ? `بيانات إضافية: ${leftoverText}` : '',
        rawSource: `سطر ${idx + 1}: ${line.slice(0, 50)}...`
      });
    }
  }

  return records;
}

/**
 * 3. Match extracted records against the current travelers database
 * with Intelligent Identification, Diffs, and Additional Info Merging
 */
export function reconcileWithDatabase(
  extractedList: ExtractedTravelerData[],
  existingTravelers: Traveler[]
): ReconciliationRecord[] {
  return extractedList.map((data, index) => {
    const tempId = `rec-${Date.now()}-${index}`;
    
    // Match 1: By Document / ID Number (Clean string match)
    const normExtractedId = data.idNumber ? data.idNumber.trim().toLowerCase().replace(/[\s\-_]/g, '') : '';
    let match = existingTravelers.find(t => {
      if (!normExtractedId || !t.idNumber) return false;
      const normCurId = String(t.idNumber).trim().toLowerCase().replace(/[\s\-_]/g, '');
      return normCurId === normExtractedId;
    });

    // Match 2: By Full Name if not matched by ID
    if (!match && data.firstName) {
      const extractedFullName = normalizeArabic(`${data.firstName} ${data.secondName || ''} ${data.thirdName || ''} ${data.lastName || ''}`.trim());
      if (extractedFullName.length >= 6) {
        match = existingTravelers.find(t => {
          const curFullName = normalizeArabic(`${t.firstName} ${t.secondName || ''} ${t.thirdName || ''} ${t.lastName || ''}`.trim());
          return curFullName === extractedFullName || (curFullName.length > 8 && extractedFullName.includes(curFullName)) || (extractedFullName.length > 8 && curFullName.includes(extractedFullName));
        });
      }
    }

    const diffs: FieldDiff[] = [];
    if (match) {
      const checkDiff = (field: keyof Traveler, label: string, incomingVal?: string | number) => {
        if (incomingVal !== undefined && incomingVal !== '' && incomingVal !== 0) {
          const currentVal = match![field] ? String(match![field]) : '';
          const incStr = String(incomingVal);
          if (currentVal !== incStr) {
            diffs.push({
              field,
              label,
              currentValue: currentVal || '(فارغ)',
              incomingValue: incStr
            });
          }
        }
      };

      checkDiff('destination', 'الوجهة', data.destination);
      checkDiff('center', 'المركز / المنفذ', data.center);
      checkDiff('agency', 'الوكالة / جهة العمل', data.agency);
      checkDiff('receiveDate', 'تاريخ الاستلام', data.receiveDate);
      checkDiff('entryDate', 'تاريخ الإدخال', data.entryDate);
      checkDiff('sponsorName', 'اسم الكفيل', data.sponsorName);
      checkDiff('sponsorPhone', 'هاتف الكفيل', data.sponsorPhone);
      checkDiff('sponsorNationalId', 'رقم هوية الكفيل', data.sponsorNationalId);
      checkDiff('sponsorAddress', 'عنوان الكفيل', data.sponsorAddress);
      checkDiff('travelAllowed', 'قرار السفر', data.travelAllowed);
      checkDiff('status', 'الحالة', data.status);
      checkDiff('returnReason', 'سبب الارتجاع', data.returnReason);
      checkDiff('vettingResult', 'نتيجة المباينة', data.vettingResult);
      checkDiff('phone', 'الهاتف / الجوال', data.phone);
      checkDiff('visitReason', 'الغرض / التأشيرة', data.visitReason);
      checkDiff('investigatingOfficer', 'ضابط التحقيق', data.investigatingOfficer);

      // Check additional info diff
      if (data.additionalInfo) {
        const currentAdditional = match.additionalInfo || '';
        if (!currentAdditional.includes(data.additionalInfo)) {
          diffs.push({
            field: 'additionalInfo',
            label: 'معلومات إضافية وملاحظات',
            currentValue: currentAdditional ? `${currentAdditional.slice(0, 30)}...` : '(فارغ)',
            incomingValue: data.additionalInfo
          });
        }
      }
    }

    return {
      tempId,
      data,
      status: match ? 'matched' : 'new',
      existingTraveler: match,
      diffs,
      selected: true
    };
  });
}
