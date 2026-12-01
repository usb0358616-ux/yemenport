/**
 * دوال معالجة وتطبيع النصوص العربية (وحدة مستقلة خالية من الاعتماديات الدائرية)
 * Pure Arabic text normalization & cleaning utilities (cycle-free module)
 */

export const cleanArabicText = (text: string): string => {
  if (!text) return '';
  return String(text)
    .replace(/[\u0640\u200B-\u200F\uFEFF]/g, '')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
};

export const normalizeArabic = (text: string): string => {
  if (!text) return '';
  return cleanArabicText(text)
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .trim();
};
