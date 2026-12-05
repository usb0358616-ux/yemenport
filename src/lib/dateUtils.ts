import { toWesternDigits } from './nameSanitizer';

/**
 * تحويل تواريخ الإكسل التسلسلية أو كائنات Date أو النصوص إلى تنسيق YYYY-MM-DD الموحد
 */
export function formatParsedDate(val: any): string {
  if (val === undefined || val === null || val === '') return '';
  if (val instanceof Date && !isNaN(val.getTime())) {
    return val.toISOString().split('T')[0];
  }

  // Handle numeric Excel 1900 serial date (e.g. 46295 or "46295.0" -> 2026-09-30)
  if (typeof val === 'number' && val >= 20000 && val <= 80000) {
    const serial = Math.floor(val);
    const utcDate = new Date(Math.round((serial - 25569) * 86400 * 1000));
    if (!isNaN(utcDate.getTime())) return utcDate.toISOString().split('T')[0];
  }

  const str = toWesternDigits(String(val)).trim();
  if (/^\d{5}(\.\d+)?$/.test(str)) {
    const num = Number(str);
    if (num >= 20000 && num <= 80000) {
      const serial = Math.floor(num);
      const utcDate = new Date(Math.round((serial - 25569) * 86400 * 1000));
      if (!isNaN(utcDate.getTime())) return utcDate.toISOString().split('T')[0];
    }
  }

  // Match standard YYYY-MM-DD or DD/MM/YYYY
  const isoMatch = str.match(/(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})/);
  if (isoMatch) {
    const y = isoMatch[1];
    const m = isoMatch[2].padStart(2, '0');
    const d = isoMatch[3].padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const dmyMatch = str.match(/(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})/);
  if (dmyMatch) {
    const d = dmyMatch[1].padStart(2, '0');
    const m = dmyMatch[2].padStart(2, '0');
    const y = dmyMatch[3];
    return `${y}-${m}-${d}`;
  }
  return str;
}
