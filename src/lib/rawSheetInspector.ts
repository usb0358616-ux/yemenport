import * as XLSX from 'xlsx';
import { cleanArabicText, inferGovernorateFromCenter, normalizeArabic } from './storage';
import { formatParsedDate } from './dateUtils';
import { cleanKey, detectSuggestedDepartment, FIELD_SYNONYMS } from './smartFieldMatcher';
import { localMatchColumn } from './dynamicColumnMapper';
import { brain } from './LearningBrainService';
import {
  extractAndValidatePersonName,
  isRepeatedHeaderRow,
  splitFullNameParts,
  toWesternDigits,
  validateRecordForDepartment,
  DepartmentValidationCategory
} from './nameSanitizer';
import { composeEnrichedAdditionalInfo, getTodayIsoDate } from './unifiedRecordFields';
import { BatchImportDefaults, findMatchingImportProfile, ImportProfile } from './importProfileStore';
import { ExtractedTravelerData } from './types';
import type { UnifiedImportCategory } from './unifiedImportHub';
import { mapDepartmentToUnifiedCategory } from './unifiedImportHub';

export interface RawSheetData {
  sheetName: string;
  rawRows: string[][];
  previewRows: string[][];
  detectedHeaderRowIndex: number;
  headers: string[];
  totalRowsCount: number;
}

export interface RejectedImportRow {
  id: string;
  rowIndex: number; // 1-based row number in original sheet
  reasons: string[];
  rawCells: Record<string, string>;
  partialRecord: Record<string, any>;
}

const HEADER_SCORE_KEYWORDS = [
  'اسم', 'جواز', 'هاتف', 'موبايل', 'تلفون', 'تاريخ', 'خروج', 'جنسية', 'دولة', 'مكتب',
  'وكالة', 'جهة', 'تأشيرة', 'فيزا', 'رقم', 'مؤشر', 'الحالة', 'المنفذ', 'المركز', 'ارتجاع', 'إرتجاع',
  'كفيل', 'هوية', 'إقامة', 'اقامة', 'name', 'passport', 'nationality', 'phone', 'visa', 'date'
].map(cleanKey);

function formatRawCellValue(val: any, formattedText?: string): string {
  if (formattedText && /^0\d{3,}$/.test(formattedText.trim())) {
    return formattedText.trim();
  }
  if (val === undefined || val === null) return '';
  if (val instanceof Date && !isNaN(val.getTime())) {
    return val.toISOString().split('T')[0];
  }
  if (typeof val === 'number') {
    // Only preserve as formatted string if cell.w looks like an Excel date
    if (formattedText && /^\d{1,4}[\/\-]\d{1,2}[\/\-]\d{1,4}$/.test(formattedText.trim())) {
      return formatParsedDate(formattedText.trim());
    }
    return String(val);
  }
  return cleanArabicText(String(val));
}

function parseCsvToMatrix(text: string): string[][] {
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
      row.push(cleanArabicText(current));
      current = '';
    } else if (ch === '\r') {
      if (cleanText[i + 1] === '\n') i++;
      row.push(cleanArabicText(current));
      rows.push(row);
      row = [];
      current = '';
    } else if (ch === '\n') {
      row.push(cleanArabicText(current));
      rows.push(row);
      row = [];
      current = '';
    } else {
      current += ch;
    }
  }
  if (current !== '' || row.length > 0) {
    row.push(cleanArabicText(current));
    rows.push(row);
  }
  return rows;
}

export function detectBestHeaderRowIndex(rawRows: string[][]): number {
  let bestIdx = 0;
  let maxScore = -1;
  const maxScan = Math.min(rawRows.length, 20);

  for (let r = 0; r < maxScan; r++) {
    const cells = rawRows[r] || [];
    const nonEmptyCount = cells.filter(c => String(c || '').trim() !== '').length;
    if (nonEmptyCount < 2) continue;

    let score = 0;
    for (const cell of cells) {
      const cleaned = cleanKey(String(cell || ''));
      if (!cleaned) continue;
      if (cleaned === 'م' || cleaned === 'م.') {
        score += 1;
        continue;
      }
      for (const kw of HEADER_SCORE_KEYWORDS) {
        if (cleaned.includes(kw)) {
          score += 1;
          break;
        }
      }
    }
    if (score > maxScore) {
      maxScore = score;
      bestIdx = r;
    }
    if (score >= 4) break;
  }
  return bestIdx;
}

export function extractHeadersFromRow(rawRows: string[][], headerRowIndex: number): string[] {
  const row = rawRows[headerRowIndex] || [];
  const maxCols = Math.max(
    row.length,
    ...rawRows.slice(headerRowIndex + 1, headerRowIndex + 15).map(r => (Array.isArray(r) ? r.length : 0)),
    0
  );
  const seen = new Map<string, number>();
  const headers: string[] = [];

  for (let c = 0; c < maxCols; c++) {
    const base = cleanArabicText(String(row[c] ?? '')) || `عمود_${c + 1}`;
    const count = (seen.get(base) || 0) + 1;
    seen.set(base, count);
    headers.push(count > 1 ? `${base} (${count})` : base);
  }
  return headers;
}

export function extractRawSampleObjects(
  rawRows: string[][],
  headerRowIndex: number,
  headers: string[],
  limit = 10
): Record<string, string>[] {
  const samples: Record<string, string>[] = [];
  for (let r = headerRowIndex + 1; r < rawRows.length && samples.length < limit; r++) {
    const row = rawRows[r] || [];
    if (!row.some(c => String(c || '').trim() !== '')) continue;
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = String(row[idx] ?? '').trim();
    });
    samples.push(obj);
  }
  return samples;
}

function inspectViaWebWorker(buffer: ArrayBuffer, fileName: string, fileType: string): Promise<RawSheetData[] | null> {
  if (typeof Worker === 'undefined') return Promise.resolve(null);
  return new Promise(resolve => {
    try {
      const worker = new Worker(new URL('../workers/sheetInspectorWorker.ts', import.meta.url), {
        type: 'module'
      });
      const reqId = Date.now();
      const timeout = setTimeout(() => {
        worker.terminate();
        resolve(null);
      }, 45_000);

      worker.onmessage = (ev: MessageEvent<{ id: number; ok: boolean; sheets?: RawSheetData[] }>) => {
        if (ev.data?.id !== reqId) return;
        clearTimeout(timeout);
        worker.terminate();
        if (ev.data.ok && Array.isArray(ev.data.sheets)) {
          resolve(ev.data.sheets);
        } else {
          resolve(null);
        }
      };
      worker.onerror = () => {
        clearTimeout(timeout);
        worker.terminate();
        resolve(null);
      };

      const clone = buffer.slice(0);
      worker.postMessage({ id: reqId, buffer: clone, fileName, fileType }, [clone]);
    } catch {
      resolve(null);
    }
  });
}

/**
 * قراءة جدول الإكسل/CSV بالكامل دون إسقاط أو ترجمة مسبقة للأعمدة (يعمل في خيط Web Worker منفصل لتجنب تجميد الواجهة).
 */
export async function inspectRawSpreadsheet(file: File): Promise<RawSheetData[]> {
  const buffer = await file.arrayBuffer();
  const workerSheets = await inspectViaWebWorker(buffer, file.name, file.type);
  if (workerSheets) {
    return workerSheets;
  }

  const isCsv = file.name.toLowerCase().endsWith('.csv') || file.type === 'text/csv';
  const sheets: RawSheetData[] = [];

  if (isCsv) {
    let csvText = new TextDecoder('utf-8').decode(buffer);
    if (csvText.includes('\uFFFD')) {
      try {
        csvText = new TextDecoder('windows-1256').decode(buffer);
      } catch {
        // Fallback to UTF-8
      }
    }
    const rawRows = parseCsvToMatrix(csvText);
    if (rawRows.length > 0) {
      const detectedHeaderRowIndex = detectBestHeaderRowIndex(rawRows);
      const headers = extractHeadersFromRow(rawRows, detectedHeaderRowIndex);
      sheets.push({
        sheetName: file.name.replace(/\.csv$/i, '') || 'CSV',
        rawRows,
        previewRows: rawRows.slice(0, 20),
        detectedHeaderRowIndex,
        headers,
        totalRowsCount: rawRows.length
      });
    }
    return sheets;
  }

  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    const matrix = XLSX.utils.sheet_to_json<any[]>(sheet, { header: 1, defval: '', raw: true });
    if (!matrix || matrix.length === 0) continue;

    const rawRows: string[][] = [];
    for (let r = 0; r < matrix.length; r++) {
      const srcRow = Array.isArray(matrix[r]) ? matrix[r] : [];
      const outRow: string[] = [];
      for (let c = 0; c < srcRow.length; c++) {
        const cellAddr = XLSX.utils.encode_cell({ r, c });
        const cellObj = sheet[cellAddr];
        const formatted = cellObj && typeof cellObj.w === 'string' ? cellObj.w : undefined;
        outRow.push(formatRawCellValue(srcRow[c], formatted));
      }
      rawRows.push(outRow);
      if (r > 0 && r % 800 === 0) {
        await new Promise<void>(res => setTimeout(res, 0));
      }
    }

    const detectedHeaderRowIndex = detectBestHeaderRowIndex(rawRows);
    const headers = extractHeadersFromRow(rawRows, detectedHeaderRowIndex);
    sheets.push({
      sheetName,
      rawRows,
      previewRows: rawRows.slice(0, 20),
      detectedHeaderRowIndex,
      headers,
      totalRowsCount: rawRows.length
    });
  }

  return sheets;
}

/**
 * اقتراح ربط الأعمدة الأصلية لحقول القاعدة (مع دعم القوالب المحفوظة + الدماغ + التحقق من القيم).
 */
export function buildAutoColumnMapping(
  headers: string[],
  rawRows: string[][],
  headerRowIndex: number,
  explicitProfile?: ImportProfile | null
): {
  columnMappings: Record<string, string>;
  matchedProfile: ImportProfile | null;
} {
  const matchedProfile = explicitProfile || findMatchingImportProfile(headers)?.profile || null;
  const mapping: Record<string, string> = {};
  const sampleRows = rawRows.slice(headerRowIndex + 1, headerRowIndex + 26);

  headers.forEach((col, colIdx) => {
    if (matchedProfile && matchedProfile.columnMappings[col]) {
      mapping[col] = matchedProfile.columnMappings[col];
      return;
    }

    const brainPred = brain.predictField(col);
    if (brainPred && brainPred !== 'ignore') {
      mapping[col] = brainPred === 'country' ? 'nationality' : brainPred;
      return;
    }

    const synMatch = localMatchColumn(col);
    if (synMatch.target !== 'ignore') {
      mapping[col] = synMatch.target;
      return;
    }

    const colSamples = sampleRows
      .map(r => (Array.isArray(r) ? r[colIdx] : ''))
      .filter(v => String(v || '').trim() !== '');
    if (colSamples.length > 0) {
      const inferred = brain.inferFieldFromValueAndContext(col, colSamples);
      if (inferred.field && inferred.field !== 'ignore' && inferred.confidence >= 0.68) {
        mapping[col] = inferred.field === 'country' ? 'nationality' : inferred.field;
        return;
      }
    }

    mapping[col] = 'additionalInfo_auto';
  });

  // Safety guard: ensure mapped fullName/firstName isn't actually numbers while another column has human names
  const nameColIdx = headers.findIndex(h => mapping[h] === 'fullName');
  if (nameColIdx >= 0 && sampleRows.length >= 2) {
    const nameVals = sampleRows.map(r => r[nameColIdx] || '').filter(Boolean);
    const validNamesCount = nameVals.filter(v => extractAndValidatePersonName(v, { allowEnglish: true }).isValid).length;
    if (nameVals.length >= 2 && validNamesCount === 0) {
      for (let c = 0; c < headers.length; c++) {
        if (c === nameColIdx) continue;
        const altVals = sampleRows.map(r => r[c] || '').filter(Boolean);
        const validAlt = altVals.filter(v => extractAndValidatePersonName(v, { allowEnglish: true, requireTwoWords: true }).isValid).length;
        if (validAlt >= Math.max(2, Math.floor(altVals.length * 0.5))) {
          mapping[headers[nameColIdx]] = 'additionalInfo_auto';
          mapping[headers[c]] = 'fullName';
          break;
        }
      }
    }
  }

  return { columnMappings: mapping, matchedProfile };
}

function isSummaryFooterLine(cells: string[]): boolean {
  const joined = normalizeArabic(cleanArabicText(cells.join(' '))).toLowerCase();
  if (!joined) return false;
  return (
    /^(اجمالي|إجمالي|إجماليات|المجموع|مجموع|جمله|total|grand total|subtotal|summary)\b/i.test(joined) ||
    /\b(اجمالي العدد|إجمالي العدد|الاجمالي العام|الإجمالي العام|grand total)\b/i.test(joined)
  );
}

/**
 * تطبيق رقم صف العناوين + خريطة الأعمدة الحقيقية + القيم الافتراضية على كامل الجدول
 * وإرجاع السجلات الصالحة + الصفوف المستبعدة مع ذكر سبب الاستبعاد بدقة دون إسقاط صامت.
 */
export async function applyHeaderRowAndMapping(params: {
  sheet: RawSheetData;
  headerRowIndex: number;
  columnMappings: Record<string, string>;
  batchDefaults?: BatchImportDefaults;
  sourceFileName: string;
  targetCategory?: UnifiedImportCategory;
  onProgress?: (pct: number) => void;
}): Promise<{
  validRecords: ExtractedTravelerData[];
  rejectedRows: RejectedImportRow[];
  detectedCategory: UnifiedImportCategory;
  detectionReason: string;
}> {
  const { sheet, headerRowIndex, columnMappings, batchDefaults, sourceFileName, targetCategory, onProgress } = params;
  const headers = extractHeadersFromRow(sheet.rawRows, headerRowIndex);
  const dataRows = sheet.rawRows.slice(headerRowIndex + 1);
  const today = batchDefaults?.defaultEntryDate || getTodayIsoDate();

  const rawMappedCandidates: Array<{
    rowIndex: number;
    rawCells: Record<string, string>;
    record: Record<string, any>;
    isHeaderOrSummary?: string;
  }> = [];

  for (let i = 0; i < dataRows.length; i++) {
    const rowArr = dataRows[i] || [];
    const sheetRowNumber = headerRowIndex + 1 + i + 1; // 1-based Excel row
    if (!rowArr.some(c => String(c || '').trim() !== '')) continue;

    if (isSummaryFooterLine(rowArr)) continue;
    if (isRepeatedHeaderRow(rowArr)) continue;

    const rawCells: Record<string, string> = {};
    const rec: Record<string, any> = {};
    const unmappedFields: Record<string, string> = {};
    const extraInfoNotes: string[] = [];

    for (let c = 0; c < headers.length; c++) {
      const colName = headers[c];
      const rawVal = String(rowArr[c] ?? '').trim();
      if (!rawVal) continue;
      rawCells[colName] = rawVal;

      const targetField = columnMappings[colName] || 'additionalInfo_auto';
      if (targetField === 'ignore') {
        continue;
      }
      if (targetField === 'additionalInfo_auto') {
        if (rawVal !== '-' && rawVal !== '0') {
          unmappedFields[colName] = rawVal;
        }
        continue;
      }
      if (targetField === 'additionalInfo' || targetField === 'notes') {
        extraInfoNotes.push(`${colName}: ${rawVal}`);
        continue;
      }

      if (['exitDate', 'receiveDate', 'issueDate', 'expiryDate', 'birthDate', 'entryDate'].includes(targetField)) {
        rec[targetField] = formatParsedDate(toWesternDigits(rawVal));
      } else if (['serialNumber', 'idNumber', 'phone', 'nationalId', 'sponsorPhone', 'sponsorNationalId'].includes(targetField)) {
        rec[targetField] = toWesternDigits(rawVal).replace(/\.0+$/, '').trim();
      } else if (targetField === 'nationality') {
        rec.country = cleanArabicText(rawVal);
        rec.nationality = cleanArabicText(rawVal);
      } else {
        rec[targetField] = cleanArabicText(rawVal);
      }
    }

    // Join segmented names if fullName wasn't mapped directly
    if (!rec.fullName) {
      const joinedParts = [rec.firstName, rec.secondName, rec.thirdName, rec.fourthName, rec.lastName]
        .filter(Boolean)
        .join(' ')
        .trim();
      if (joinedParts) {
        rec.fullName = joinedParts;
      } else if (rec.passportName) {
        rec.fullName = rec.passportName;
      }
    }

    // Apply batch-level defaults for empty cells
    if (!rec.center && batchDefaults?.defaultPort) rec.center = batchDefaults.defaultPort;
    if (!rec.agency && batchDefaults?.defaultAgency) rec.agency = batchDefaults.defaultAgency;
    if (!rec.country && !rec.nationality && batchDefaults?.defaultCountry) {
      rec.country = batchDefaults.defaultCountry;
      rec.nationality = batchDefaults.defaultCountry;
    }
    if (!rec.investigatingOfficer && batchDefaults?.defaultOfficer) {
      rec.investigatingOfficer = batchDefaults.defaultOfficer;
    }
    if (!rec.sponsorName && batchDefaults?.defaultSponsorName) {
      rec.sponsorName = batchDefaults.defaultSponsorName;
    }
    if (!rec.country) rec.country = 'اليمن';
    if (!rec.nationality) rec.nationality = rec.country;
    if (!rec.governorate && rec.center) {
      rec.governorate = inferGovernorateFromCenter(rec.center);
    }

    // Travel allowed normalization
    const rawTravel = String(rec.travelAllowed || '').trim();
    rec.travelAllowed =
      rawTravel && (rawTravel.includes('لا') || rawTravel.includes('منع') || rawTravel.includes('مرفوض') || rawTravel.includes('محظور'))
        ? 'لا'
        : 'نعم';

    if (rec.exitDate && !rec.receiveDate) rec.receiveDate = rec.exitDate;
    if (rec.receiveDate && !rec.exitDate) rec.exitDate = rec.receiveDate;

    const entryDate = rec.entryDate || today;
    rec.entryDate = entryDate;
    rec.dataEntryDate = entryDate;
    rec.sourceFileName = sourceFileName;

    if (Object.keys(unmappedFields).length > 0) {
      rec.unmappedFields = unmappedFields;
    }

    rec.additionalInfo = composeEnrichedAdditionalInfo({
      existingInfo: extraInfoNotes.join(' | '),
      unmappedFields: rec.unmappedFields,
      sourceFileName,
      entryDate
    });

    if (rec.age !== undefined) {
      const parsedAge = parseInt(toWesternDigits(String(rec.age)), 10);
      rec.age = parsedAge > 0 && parsedAge <= 120 ? parsedAge : 0;
    } else if (rec.birthDate && /^\d{4}-\d{2}-\d{2}$/.test(rec.birthDate)) {
      const computed = new Date().getFullYear() - parseInt(rec.birthDate.slice(0, 4), 10);
      if (computed > 0 && computed <= 120) rec.age = computed;
    }

    rec.rawSource = `${sheet.sheetName} - صف ${sheetRowNumber}`;
    rawMappedCandidates.push({ rowIndex: sheetRowNumber, rawCells, record: rec });

    if (i > 0 && i % 400 === 0) {
      onProgress?.(Math.round((i / Math.max(1, dataRows.length)) * 75));
      await new Promise<void>(res => setTimeout(res, 0));
    }
  }

  // Detect department if not explicitly forced by user
  const deptDetection = detectSuggestedDepartment(
    rawMappedCandidates.slice(0, 40).map(c => c.record as ExtractedTravelerData),
    sourceFileName,
    headers
  );
  const resolvedCategory: UnifiedImportCategory =
    targetCategory || mapDepartmentToUnifiedCategory(deptDetection.suggestedDepartment);

  const validCategoryForRules: DepartmentValidationCategory =
    resolvedCategory === 'visa' ? 'visa' : (resolvedCategory as DepartmentValidationCategory);

  const validRecords: ExtractedTravelerData[] = [];
  const rejectedRows: RejectedImportRow[] = [];

  for (let i = 0; i < rawMappedCandidates.length; i++) {
    const item = rawMappedCandidates[i];
    const rec = item.record;
    const validation = validateRecordForDepartment(rec, validCategoryForRules);

    if (validation.isValid) {
      rec.fullName = validation.fullName;
      rec.idNumber = validation.idNumber;
      if (!rec.firstName) rec.firstName = validation.firstName;
      if (!rec.secondName) rec.secondName = validation.secondName;
      if (!rec.thirdName) rec.thirdName = validation.thirdName;
      if (!rec.fourthName) rec.fourthName = validation.fourthName;
      if (!rec.lastName) rec.lastName = validation.lastName;
      if (validation.warningNote) {
        rec.additionalInfo = composeEnrichedAdditionalInfo({
          existingInfo: [rec.additionalInfo, validation.warningNote].filter(Boolean).join(' | '),
          unmappedFields: rec.unmappedFields,
          sourceFileName,
          entryDate: rec.entryDate
        });
      }
      rec.detectedDepartment = deptDetection.suggestedDepartment;
      rec.detectionReason = deptDetection.reason;
      validRecords.push(rec as ExtractedTravelerData);
    } else {
      rejectedRows.push({
        id: `rej-${sheet.sheetName}-${item.rowIndex}`,
        rowIndex: item.rowIndex,
        reasons: validation.reasons,
        rawCells: item.rawCells,
        partialRecord: {
          ...rec,
          fullName: rec.fullName || validation.fullName || '',
          idNumber: rec.idNumber || validation.idNumber || ''
        }
      });
    }

    if (i > 0 && i % 500 === 0) {
      onProgress?.(75 + Math.round((i / Math.max(1, rawMappedCandidates.length)) * 25));
      await new Promise<void>(res => setTimeout(res, 0));
    }
  }

  onProgress?.(100);

  return {
    validRecords,
    rejectedRows,
    detectedCategory: resolvedCategory,
    detectionReason: deptDetection.reason
  };
}
