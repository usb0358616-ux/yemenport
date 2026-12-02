/**
 * محرك التدقيق الجنائي الرقمي والإنذار المبكر والمطابقة الصوتية ثنائية اللغة
 * يغطي:
 * 1. كاشف الهويات الوطنية الوهمية/المزورة التي تبدأ بـ 000 أو ذات الأرقام المتكررة
 * 2. المطابقة الصوتية للأسماء العربية والإنجليزية (لمنع تعدد التهجئة والتنصل)
 * 3. رصد المناطق الجغرافية الحساسة والمقيدة (مثل عبس وعيدنة)
 * 4. حاسبة مهلة المنفيست المبكر (6-8 ساعات) وإخطار الفنادق (24 ساعة)
 * 5. محرك الإنذار المبكر لانتهاء الإقامات والوثائق وحساب الغرامات المقررة
 */
import { normalizeArabic, cleanArabicText } from './arabicTextUtils';
import {
  CARRIER_MANIFEST_DEADLINE_HOURS,
  DEFAULT_OVERSTAY_DAILY_FINE_YER,
  HOTEL_CHECKIN_DEADLINE_HOURS,
  SENSITIVE_GEO_ZONES
} from './constants';

export interface NationalIdInspectionResult {
  isValid: boolean;
  isSuspicious000: boolean;
  severity: 'clean' | 'medium' | 'critical';
  reason: string;
  normalizedDigits: string;
}

export function toAsciiDigits(val?: string | number | null): string {
  return String(val ?? '')
    .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
}

/**
 * فاحص الهوية الوطنية لكشف الأرقام التي تبدأ بـ 000 أو الأنماط الوهمية المتكررة
 */
export function inspectNationalIdPattern(rawId?: string | null): NationalIdInspectionResult {
  const digits = toAsciiDigits(rawId).replace(/[\s\-_]/g, '').trim();
  if (!digits) {
    return {
      isValid: true,
      isSuspicious000: false,
      severity: 'clean',
      reason: '',
      normalizedDigits: ''
    };
  }

  if (/^0{3,}/.test(digits)) {
    return {
      isValid: false,
      isSuspicious000: true,
      severity: 'critical',
      reason: `اشتباه تزوير/هوية وهمية: الرقم الوطني (${digits}) يبدأ بثلاثة أصفار (000) محظورة نظامياً`,
      normalizedDigits: digits
    };
  }

  if (/^(.)\1{5,}$/.test(digits) || digits === '123456' || digits === '123456789') {
    return {
      isValid: false,
      isSuspicious000: false,
      severity: 'critical',
      reason: `رقم هوية متكرر أو تسلسلي وهمي (${digits})`,
      normalizedDigits: digits
    };
  }

  if (digits.length < 5) {
    return {
      isValid: false,
      isSuspicious000: false,
      severity: 'medium',
      reason: `طول الرقم الوطني غير مكتمل (${digits.length} أرقام)`,
      normalizedDigits: digits
    };
  }

  return {
    isValid: true,
    isSuspicious000: false,
    severity: 'clean',
    reason: '',
    normalizedDigits: digits
  };
}

/**
 * تحويل الاسم العربي أو الإنجليزي إلى مفتاح صوتي موحد (Bilingual Arabic-Latin Phonetic Key)
 * يطابق مثلاً: "محمد علي صالح" === "Mohammed Ali Saleh" === "Mohamed Ali Salih"
 */
export function computeBilingualPhoneticKey(rawName?: string): string {
  const cleaned = cleanArabicText(toAsciiDigits(rawName || ''));
  if (!cleaned) return '';

  // Transliterate Arabic consonants to canonical Latin phonetic skeleton
  const arNorm = normalizeArabic(cleaned)
    .replace(/\b(?:عبد)\s+/g, 'عبد')
    .replace(/\b(?:ال|بن|بنت|ابو|با)\b/g, ' ');

  const arMap: Record<string, string> = {
    'ا': '', 'أ': '', 'إ': '', 'آ': '', 'ء': '', 'ئ': 'y', 'ؤ': 'w',
    'ب': 'b', 'ت': 't', 'ث': 's', 'ج': 'j', 'ح': 'h', 'خ': 'kh',
    'د': 'd', 'ذ': 'z', 'ر': 'r', 'ز': 'z', 'س': 's', 'ش': 'sh',
    'ص': 's', 'ض': 'd', 'ط': 't', 'ظ': 'z', 'ع': '', 'غ': 'gh',
    'ف': 'f', 'ق': 'k', 'ك': 'k', 'ل': 'l', 'م': 'm', 'ن': 'n',
    'ه': 'h', 'ة': 'h', 'و': 'w', 'ي': 'y', 'ى': 'y'
  };

  let latinized = '';
  for (const ch of arNorm) {
    if (ch in arMap) {
      latinized += arMap[ch];
    } else {
      latinized += ch;
    }
  }

  // Canonicalize Latin phonetic equivalents (Mohammed/Mohamed/Muhamad, Saleh/Salih, etc.)
  const tokens = latinized
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .filter(t => !['al', 'el', 'bin', 'ibn', 'ben', 'abu', 'mr', 'mrs', 'ms', 'dr'].includes(t))
    .map(tok => {
      let s = tok
        .replace(/ph/g, 'f')
        .replace(/kh/g, 'h')
        .replace(/gh/g, 'g')
        .replace(/sh/g, 's')
        .replace(/th/g, 's')
        .replace(/dh/g, 'z')
        .replace(/ou|oo|uu/g, 'u')
        .replace(/ee|ei|ie|ey|ay/g, 'i')
        .replace(/aa|ae|ea/g, 'a')
        .replace(/q/g, 'k')
        .replace(/c/g, 'k')
        .replace(/x/g, 'ks')
        .replace(/w/g, 'w')
        .replace(/([a-z])\1+/g, '$1');

      // Strip internal short vowels after first char for robust consonant skeleton matching
      if (s.length > 2) {
        s = s[0] + s.slice(1).replace(/[aeiouyh]/g, '');
      }
      return s;
    })
    .filter(Boolean);

  return tokens.join(' ');
}

export function phoneticTokenOverlapScore(a?: string, b?: string): number {
  const keyA = computeBilingualPhoneticKey(a);
  const keyB = computeBilingualPhoneticKey(b);
  if (!keyA || !keyB) return 0;
  if (keyA === keyB) return 100;

  const setA = new Set(keyA.split(' ').filter(t => t.length >= 2));
  const setB = new Set(keyB.split(' ').filter(t => t.length >= 2));
  if (setA.size === 0 || setB.size === 0) return 0;

  let matches = 0;
  setA.forEach(tok => {
    if (setB.has(tok)) matches++;
  });

  const denom = Math.max(setA.size, setB.size);
  return Math.round((matches / denom) * 100);
}

/**
 * كاشف المناطق الجغرافية الحساسة والمقيدة (مثل عبس وعيدنة وحرض وميدي)
 */
export function detectSensitiveZoneRisk(locationText?: string): {
  isSensitive: boolean;
  matchedZones: typeof SENSITIVE_GEO_ZONES;
} {
  const norm = normalizeArabic(locationText || '').toLowerCase();
  if (!norm) return { isSensitive: false, matchedZones: [] };
  const matchedZones = SENSITIVE_GEO_ZONES.filter(z =>
    norm.includes(normalizeArabic(z.name).toLowerCase())
  );
  return {
    isSensitive: matchedZones.length > 0,
    matchedZones
  };
}

/**
 * تقييم مهلة رفع المنفيست الرقمي قبل الوصول بـ 6-8 ساعات
 */
export function evaluateManifestDeadline(
  expectedArrivalIso?: string,
  manifestReceivedAt?: string
): {
  status: 'مكتمل' | 'ضمن المهلة' | 'إنذار 8 ساعات' | 'حرج < 6 ساعات' | 'متأخر عن الموعد';
  hoursRemaining: number | null;
  severity: 'nominal' | 'warning' | 'critical';
} {
  if (manifestReceivedAt) {
    return { status: 'مكتمل', hoursRemaining: null, severity: 'nominal' };
  }
  if (!expectedArrivalIso) {
    return { status: 'ضمن المهلة', hoursRemaining: null, severity: 'nominal' };
  }
  const arrivalMs = Date.parse(expectedArrivalIso);
  if (Number.isNaN(arrivalMs)) {
    return { status: 'ضمن المهلة', hoursRemaining: null, severity: 'nominal' };
  }
  const hoursRemaining = Number(((arrivalMs - Date.now()) / 3_600_000).toFixed(1));
  if (hoursRemaining <= 0) {
    return { status: 'متأخر عن الموعد', hoursRemaining, severity: 'critical' };
  }
  if (hoursRemaining <= CARRIER_MANIFEST_DEADLINE_HOURS.CRITICAL) {
    return { status: 'حرج < 6 ساعات', hoursRemaining, severity: 'critical' };
  }
  if (hoursRemaining <= CARRIER_MANIFEST_DEADLINE_HOURS.WARNING) {
    return { status: 'إنذار 8 ساعات', hoursRemaining, severity: 'warning' };
  }
  return { status: 'ضمن المهلة', hoursRemaining, severity: 'nominal' };
}

/**
 * تقييم مهلة الـ 24 ساعة لإخطار الفنادق والمؤجرين
 */
export function evaluateHotel24hStatus(
  entryTimestamp?: string,
  hotelNotifiedAt?: string
): {
  status: 'مؤكد خلال 24 ساعة' | 'ضمن مهلة 24 ساعة' | 'متجاوز 24 ساعة — إنذار';
  elapsedHours: number;
  isOverdue: boolean;
} {
  const entryMs = Date.parse(entryTimestamp || '') || Date.now();
  if (hotelNotifiedAt) {
    const notifiedMs = Date.parse(hotelNotifiedAt) || Date.now();
    const diffHrs = Math.max(0, Number(((notifiedMs - entryMs) / 3_600_000).toFixed(1)));
    return {
      status: 'مؤكد خلال 24 ساعة',
      elapsedHours: diffHrs,
      isOverdue: false
    };
  }
  const elapsedHours = Math.max(0, Number(((Date.now() - entryMs) / 3_600_000).toFixed(1)));
  const isOverdue = elapsedHours > HOTEL_CHECKIN_DEADLINE_HOURS;
  return {
    status: isOverdue ? 'متجاوز 24 ساعة — إنذار' : 'ضمن مهلة 24 ساعة',
    elapsedHours,
    isOverdue
  };
}

/**
 * محرك الإنذار المبكر لانتهاء الإقامات والتصاريح والوثائق وحساب الغرامات
 */
export function evaluateExpiryAndFines(
  expiryDateStr?: string,
  dailyFineYer = DEFAULT_OVERSTAY_DAILY_FINE_YER
): {
  band: 'valid' | 'warn_30d' | 'warn_7d' | 'expired';
  label: string;
  daysDelta: number | null;
  overstayDays: number;
  estimatedFineYer: number;
} {
  if (!expiryDateStr) {
    return { band: 'valid', label: 'غير محدد', daysDelta: null, overstayDays: 0, estimatedFineYer: 0 };
  }
  const expMs = Date.parse(expiryDateStr);
  if (Number.isNaN(expMs)) {
    return { band: 'valid', label: 'تاريخ غير قياسي', daysDelta: null, overstayDays: 0, estimatedFineYer: 0 };
  }
  const daysDelta = Math.ceil((expMs - Date.now()) / 86_400_000);
  if (daysDelta < 0) {
    const overstayDays = Math.abs(daysDelta);
    return {
      band: 'expired',
      label: `منتهي منذ ${overstayDays} يوم`,
      daysDelta,
      overstayDays,
      estimatedFineYer: overstayDays * dailyFineYer
    };
  }
  if (daysDelta <= 7) {
    return {
      band: 'warn_7d',
      label: `حرج: متبقي ${daysDelta} أيام`,
      daysDelta,
      overstayDays: 0,
      estimatedFineYer: 0
    };
  }
  if (daysDelta <= 30) {
    return {
      band: 'warn_30d',
      label: `إنذار مبكر: متبقي ${daysDelta} يوماً`,
      daysDelta,
      overstayDays: 0,
      estimatedFineYer: 0
    };
  }
  return {
    band: 'valid',
    label: `ساري (${daysDelta} يوماً)`,
    daysDelta,
    overstayDays: 0,
    estimatedFineYer: 0
  };
}
