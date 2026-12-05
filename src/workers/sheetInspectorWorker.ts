/// <reference lib="webworker" />
import * as XLSX from 'xlsx';
import { cleanArabicText, normalizeArabic } from '../lib/arabicTextUtils';

export interface WorkerRawSheetData {
  sheetName: string;
  rawRows: string[][];
  previewRows: string[][];
  detectedHeaderRowIndex: number;
  headers: string[];
  totalRowsCount: number;
}

const HEADER_SCORE_KEYWORDS = [
  'اسم', 'جواز', 'هاتف', 'موبايل', 'تلفون', 'تاريخ', 'خروج', 'جنسية', 'دولة', 'مكتب',
  'وكالة', 'جهة', 'تأشيرة', 'فيزا', 'رقم', 'مؤشر', 'الحالة', 'المنفذ', 'المركز', 'ارتجاع', 'إرتجاع',
  'كفيل', 'هوية', 'إقامة', 'اقامة', 'name', 'passport', 'nationality', 'phone', 'visa', 'date'
].map(k => normalizeArabic(cleanArabicText(k)).toLowerCase().replace(/[\s_\-./:：#()]+/g, ''));

function formatDateText(val: string): string {
  const s = val.trim();
  const dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  const ymd = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
  if (ymd) {
    return `${ymd[1]}-${ymd[2].padStart(2, '0')}-${ymd[3].padStart(2, '0')}`;
  }
  return s;
}

function formatRawCellValue(val: any, formattedText?: string): string {
  if (formattedText && /^0\d{3,}$/.test(formattedText.trim())) {
    return formattedText.trim();
  }
  if (val === undefined || val === null) return '';
  if (val instanceof Date && !isNaN(val.getTime())) {
    return val.toISOString().split('T')[0];
  }
  if (typeof val === 'number') {
    if (formattedText && /^\d{1,4}[\/\-]\d{1,2}[\/\-]\d{1,4}$/.test(formattedText.trim())) {
      return formatDateText(formattedText);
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

function detectBestHeaderRowIndex(rawRows: string[][]): number {
  let bestIdx = 0;
  let maxScore = -1;
  const maxScan = Math.min(rawRows.length, 20);

  for (let r = 0; r < maxScan; r++) {
    const cells = rawRows[r] || [];
    const nonEmptyCount = cells.filter(c => String(c || '').trim() !== '').length;
    if (nonEmptyCount < 2) continue;

    let score = 0;
    for (const cell of cells) {
      const cleaned = normalizeArabic(cleanArabicText(String(cell || '')))
        .toLowerCase()
        .replace(/[\s_\-./:：#()]+/g, '');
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

function extractHeadersFromRow(rawRows: string[][], headerRowIndex: number): string[] {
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

self.onmessage = (event: MessageEvent<{ id: number; buffer: ArrayBuffer; fileName: string; fileType: string }>) => {
  const { id, buffer, fileName, fileType } = event.data;
  try {
    const isCsv = fileName.toLowerCase().endsWith('.csv') || fileType === 'text/csv';
    const sheets: WorkerRawSheetData[] = [];

    if (isCsv) {
      let csvText = new TextDecoder('utf-8').decode(buffer);
      if (csvText.includes('\uFFFD')) {
        try {
          csvText = new TextDecoder('windows-1256').decode(buffer);
        } catch {
          // ignore
        }
      }
      const rawRows = parseCsvToMatrix(csvText);
      if (rawRows.length > 0) {
        const detectedHeaderRowIndex = detectBestHeaderRowIndex(rawRows);
        const headers = extractHeadersFromRow(rawRows, detectedHeaderRowIndex);
        sheets.push({
          sheetName: fileName.replace(/\.csv$/i, '') || 'CSV',
          rawRows,
          previewRows: rawRows.slice(0, 20),
          detectedHeaderRowIndex,
          headers,
          totalRowsCount: rawRows.length
        });
      }
      self.postMessage({ id, ok: true, sheets });
      return;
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

    self.postMessage({ id, ok: true, sheets });
  } catch (err: any) {
    self.postMessage({ id, ok: false, error: err?.message || 'Worker parse error' });
  }
};
