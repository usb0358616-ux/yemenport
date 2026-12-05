import { cleanArabicText, normalizeArabic } from './arabicTextUtils';
import { COUNTRIES, YEMEN_GOVERNORATES } from './constants';

export function toWesternDigits(val: string): string {
  return String(val || '')
    .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
}

// Non-name Arabic tokens (prepositions, table labels, statuses, nationalities, cities/ports, aviation/cargo/roles)
// Kept free of genuine given/surname roots (e.g. عبد، الله، بن، علي، عمر، صالح، مقبول، عمران، محمد، الدين، معلم)
const NON_NAME_NORMALIZED_WORDS = new Set([
  // Prepositions, particles, connectors ('على' with alef maqsura is checked separately vs 'علي')
  'في', 'من', 'الي', 'عن', 'مع', 'عند', 'بين', 'حتي', 'منذ', 'خلال',
  'حسب', 'وفق', 'بموجب', 'ضد', 'نحو', 'قبل', 'بعد', 'فوق', 'تحت', 'امام',
  'خلف', 'بدون', 'غير', 'سوي', 'او', 'ثم', 'لكن', 'بل', 'لا', 'نعم', 'لم',
  'لن', 'قد', 'ما', 'هذا', 'هذه', 'تلك', 'ذلك', 'الذي', 'التي', 'الذين',
  'ان', 'بان', 'لدي', 'كذلك', 'ايضا', 'حيث', 'كما', 'فقط', 'كل', 'بعض', 'لاغير',
  // Table / document / field labels
  'جدول', 'جداول', 'كشف', 'كشوف', 'كشوفات', 'بيان', 'بيانات', 'مرفق', 'مرفقات',
  'صفحه', 'صفحات', 'سطر', 'سطور', 'عمود', 'اعمده', 'رقم', 'ارقام',
  'اسم', 'اسماء', 'لقب', 'القاب', 'جواز', 'جوازات', 'بطاقه', 'بطائق',
  'هويه', 'هويات', 'وثيقه', 'وثائق', 'اقامه', 'اقامات', 'تاشيره', 'تاشيرات', 'فيزا',
  'مسافر', 'مسافرين', 'مسافرون', 'وافد', 'وافدين', 'وافدون',
  'مقيم', 'مقيمين', 'مقيمون', 'مرحل', 'مرحلين', 'مغترب', 'مغتربين',
  'راكب', 'ركاب', 'مستفيد', 'مستفيدين', 'مرافق', 'مرافقين', 'مواطنين', 'اجانب',
  'جنسيه', 'جنسيات', 'دوله', 'دول', 'وجهه', 'وجهات', 'منفذ', 'منافذ',
  'مركز', 'مراكز', 'محافظه', 'محافظات', 'مديريه', 'مكتب', 'مكاتب', 'وكاله', 'وكالات',
  'شركه', 'شركات', 'كفيل', 'كفلاء', 'تاريخ', 'تواريخ', 'هاتف', 'جوال', 'موبايل', 'تلفون',
  'حاله', 'حالات', 'ملاحظه', 'ملاحظات', 'تفاصيل', 'بيانات', 'معلومات', 'اخري',
  'قرار', 'قرارات', 'سبب', 'اسباب', 'مهنه', 'مهن', 'وظيفه', 'وظائف',
  'عمر', 'سن', 'نوع', 'انواع', 'جنس', 'ذكر', 'انثي', 'متزوج', 'اعزب',
  'مذكره', 'مذكرات', 'تقرير', 'تقارير', 'طلب', 'طلبات', 'توجيه', 'توجيهات',
  'موضوع', 'ملف', 'ملفات', 'قيد', 'مسلسل', 'تسلسل',
  'مدرج', 'مدرجه', 'مدرجين', 'موضح', 'موضحه', 'موضحين',
  'مذكور', 'مذكوره', 'مذكورين', 'وارد', 'وارده', 'صادر', 'صادره',
  'مسجل', 'مسجله', 'مسجلين', 'مضاف', 'مضافه', 'مضافين',
  'ادناه', 'اعلاه', 'التالي', 'التاليه', 'الاتي', 'الاتيه', 'المبين', 'المبينه',
  'السابق', 'السابقه', 'الحالي', 'الحاليه', 'شخصيه', 'عائليه', 'وطني', 'عادي', 'دبلوماسي',
  'سفاره', 'قنصليه', 'وزاره', 'اداره', 'مؤسسه', 'جمعيه', 'منظمه', 'مفوضيه', 'هيئه', 'بعثه', 'لجنه',
  'حفظ', 'ختم', 'توقيع', 'اعتماد', 'تصديق', 'مراجعه', 'تدقيق', 'صلاحيه', 'فحص', 'معاينه',
  // Titles / prefixes
  'اخ', 'اخت', 'سيد', 'سيده', 'استاذ', 'استاذه', 'دكتور', 'دكتوره',
  'مواطن', 'مواطنه', 'مدعو', 'مدعوه', 'صاحب', 'حامل', 'باسم', 'برفقه',
  'فندم', 'عميد', 'عقيد', 'مقدم', 'رائد', 'نقيب', 'ملازم',
  // Statuses & travel terms
  'مؤشر', 'مؤشره', 'مؤشرات', 'مرتجع', 'مرتجعه', 'مرتجعات', 'مدقق', 'مرفوع', 'مرسل', 'مستلم',
  'مسموح', 'ممنوع', 'مرفوض', 'مرفوضه', 'معتمد', 'معتمده', 'مقيد', 'معلق', 'ملغي', 'ملغى',
  'منتهي', 'منتهيه', 'مضبوط', 'مضبوطه', 'مضبوطين', 'محجوز', 'مفقود', 'مبعد', 'موقوف', 'مفرج', 'مسحوب',
  'مغادر', 'مغادره', 'قادم', 'واصل', 'عبور', 'مرور', 'خروج', 'دخول', 'عوده',
  'زياره', 'عمل', 'علاج', 'سياحه', 'دراسه', 'حج', 'عمره', 'ترانزيت', 'سفر',
  'تم', 'جاري', 'مطلوب', 'معمم', 'محظور', 'يسمح', 'يرفض', 'مجهول', 'محدد', 'متوفر', 'سليمه', 'مسلمه',
  'اجمالي', 'اجماليات', 'مجموع', 'جمله', 'عدد', 'نسخه', 'صوره', 'اصل', 'طيه', 'كلي', 'جزئي', 'فعلي', 'مجدول',
  // Aviation, Freight, Cargo & Organization boilerplate
  'رحله', 'رحلات', 'طيران', 'طائره', 'طائرات', 'مطار', 'مطارات', 'مدرج', 'اقلاع', 'هبوط', 'توقف', 'قطاع',
  'شحن', 'شحنه', 'شحنات', 'بضاعه', 'بضائع', 'امتعه', 'طرود', 'طرد', 'صندوق', 'صناديق', 'وزن', 'كيلو', 'كجم', 'طن', 'لتر',
  'ملابس', 'شخصيه', 'ادويه', 'دواء', 'معدات', 'مستلزمات', 'سلسله', 'تبريد', 'طوارئ', 'اغاثه', 'اغاثي', 'انساني', 'انسانيه',
  'وقود', 'تزود', 'محطه', 'طيار', 'طاقم', 'مشروع', 'مشاريع', 'برنامج', 'برامج', 'تنميه', 'تمويل', 'تغذيه', 'صحه',
  'مانيفست', 'تخليص', 'جمركي', 'جمركيه', 'بوليصه', 'ارساليه', 'تسهيل', 'مركبه', 'سياره', 'لوحه',
  'لوجستي', 'لوجستيه', 'تنسيق', 'منسق', 'منسقه', 'مدير', 'مديره', 'نائب', 'مساعد', 'مستشار', 'خبير', 'محلل',
  'امين', 'موظف', 'موظفه', 'طبيب', 'طبيبه', 'ممرض', 'ممرضه', 'جراح', 'قابله', 'صيدلي', 'صيدلانيه', 'اداري', 'مالي',
  'يعملون', 'تعمل', 'بشأن', 'حول', 'نظرا', 'نود', 'نفيدكم', 'عليه', 'علما', 'بانه', 'للعلم', 'للتكرم',
  // Nationalities & common cities/ports (avoid عمران which is also a personal name)
  'يمني', 'يمنيه', 'يمن', 'جمهوريه', 'امانه',
  'سعودي', 'سعوديه', 'امريكي', 'بريطاني', 'فرنسي', 'فرنسيه', 'فلبيني', 'فلبينيه', 'فلبين',
  'مصري', 'مصريه', 'مصر', 'سوري', 'سوريه', 'سوريا', 'سوداني', 'سودانيه', 'سودان',
  'اردني', 'اردنيه', 'اردن', 'اماراتي', 'امارات', 'عماني', 'عمان', 'قطري', 'قطر',
  'كويتي', 'كويت', 'بحريني', 'بحرين', 'صومالي', 'صوماليه', 'صومال', 'اثيوبي', 'اثيوبيه', 'اثيوبيا',
  'هندي', 'هنديه', 'هند', 'باكستاني', 'باكستانيه', 'باكستان', 'كيني', 'كينيه', 'كينيا', 'نيجيري', 'نيجيريا',
  'نرويجي', 'نرويج', 'ايطالي', 'ايطاليا', 'اسبانيا', 'اسباني', 'بلجيكا', 'بلجيكي', 'استراليا', 'استرالي', 'كندا', 'كندي',
  'جيبوتي', 'امبولي', 'نيروبي', 'القاهره', 'الرياض', 'جده', 'باريس', 'لندن', 'بروكسل',
  'صنعاء', 'عدن', 'تعز', 'حديده', 'حضرموت', 'مكلا', 'سيئون', 'مارب', 'مخا',
  'ذمار', 'حجه', 'صعده', 'بيضاء', 'لحج', 'ضالع', 'ابين', 'محويت', 'ريمه', 'جوف',
  'مهره', 'شبوه', 'وديعه', 'شحن', 'صرفيت', 'يسلح', 'راهده', 'كرش', 'عفر',
  // Memo, handover, receipt, and administrative boilerplate terms
  'جوازين', 'استلمت', 'اقرار', 'تعهد', 'سند', 'وصل', 'ايصال', 'قبض', 'صرف',
  'تسليم', 'استلام', 'توصيل', 'نرجو', 'يرجي', 'يرجى', 'تكرم', 'بصفه', 'بصفتي',
  'بصمه', 'محضر', 'ضبط', 'شعبه', 'نقطه', 'استخبارات',
  'امن', 'نقل', 'تلفزيون', 'فرز', 'بنجلادش', 'بنجلاديش', 'دكا',
  'ممثليه', 'ترخيص', 'رخصه', 'مستند', 'مستندات', 'تصريح', 'تصاريح',
  'للسفريات', 'للسياحه', 'للنقل', 'بالتكرم', 'بالافراج', 'افراج', 'اصل'
]);

const STANDALONE_NON_NAME_PROFESSIONS = new Set([
  'عامل', 'سائق', 'طبيب', 'طبيبه', 'مهندس', 'مهندسه', 'ممرض', 'ممرضه',
  'طالب', 'طالبه', 'ربه منزل', 'متسبب', 'تاجر', 'موظف', 'موظفه', 'عسكري', 'جندي', 'ضابط',
  'حرفي', 'فني', 'نجار', 'حداد', 'طباخ', 'مزارع', 'مدرس', 'مدرسه', 'معلم',
  'محاسب', 'مترجم', 'مشرف', 'مدير', 'باحث', 'خبير', 'منسق', 'سفير', 'قنصل', 'دبلوماسي',
  'مرافق', 'اعمال حره', 'لا يعمل', 'بدون عمل', 'عاطل', 'حر', 'حره', 'متقاعد', 'كادر',
  'محلل', 'مستشار', 'صيدلي', 'جراح', 'قابله', 'طيار', 'امين عام'
]);

const LATIN_NON_NAME_WORDS = new Set([
  // Salutations & honorifics
  'MR', 'MS', 'MRS', 'MISS', 'DR', 'CAPT', 'CPT', 'FO', 'CREW', 'PROF', 'ENG', 'SIR', 'MADAM',
  // Countries, nationalities & cities/airports
  'REPUBLIC', 'UNITED', 'KINGDOM', 'OF', 'YEMEN', 'YEMENI', 'YEM', 'KENYA', 'KENYAN',
  'PHILIPPINES', 'PHILIPPINE', 'FILIPINO', 'ETHIOPIA', 'ETHIOPIAN', 'SOMALIA', 'SOMALI',
  'ERITREA', 'ERITREAN', 'SUDAN', 'SUDANESE', 'EGYPT', 'EGYPTIAN', 'FRANCE', 'FRENCH',
  'ITALY', 'ITALIAN', 'NORWAY', 'NORWEGIAN', 'SPAIN', 'SPANISH', 'AUSTRALIA', 'AUSTRALIAN',
  'BELGIUM', 'BELGIAN', 'CANADA', 'CANADIAN', 'CAMEROON', 'CAMEROONIAN', 'NIGER', 'NIGERIA', 'NIGERIAN',
  'RWANDA', 'RWANDAN', 'NEPAL', 'NEPALESE', 'INDIA', 'INDIAN', 'PAKISTAN', 'PAKISTANI',
  'AFGHANISTAN', 'AFGHAN', 'GEORGIA', 'GEORGIAN', 'MALAYSIA', 'MALAYSIAN', 'KYRGYZSTAN',
  'TANZANIA', 'TANZANIAN', 'SRI', 'LANKA', 'IRISH', 'IRELAND', 'LEBANON', 'LEBANESE',
  'JORDAN', 'JORDANIAN', 'SYRIA', 'SYRIAN', 'DJIBOUTI', 'AMBOULI', 'NAIROBI', 'PARIS', 'LONDON', 'CAIRO',
  'SANA', 'SANAA', 'ADEN', 'TAIZ', 'ALMAHWEET', 'MOKHA', 'MOCHA', 'MARIB', 'HODEIDAH',
  'HDAM', 'OYSN', 'OYAA', 'JIB', 'SAH', 'ADE', 'AIRPORT', 'INTERNATIONAL', 'OFFICE',
  // Document, manifest & aviation terms
  'PASSPORT', 'TYPE', 'COUNTRY', 'CODE', 'SURNAME', 'GIVEN', 'NAMES', 'NAME', 'FULL',
  'PLACE', 'BIRTH', 'DATE', 'ISSUE', 'EXPIRY', 'SEX', 'ISSUING', 'AUTHORITY',
  'MALE', 'FEMALE', 'VISA', 'STATUS', 'ISSUED', 'RETURNED', 'APPROVED', 'PRINTED', 'REPORT', 'PAGE',
  'REMARKS', 'REMARK', 'COMMENT', 'COMMENTS', 'NOTES', 'NOTE', 'DETAILS', 'SUMMARY',
  'TOTAL', 'SUBTOTAL', 'SERIAL', 'NUMBER', 'NO', 'NR', 'ID', 'BOOK', 'ACCOUNT', 'COUNT', 'BLANK',
  'PASSENGER', 'PASSENGERS', 'PAX', 'TRAVELER', 'TRAVELERS', 'NATIONALITY', 'DESTINATION', 'ORIGIN',
  'PORT', 'CENTER', 'AGENCY', 'ORGANIZATION', 'ORG', 'PROJET', 'PROJECT', 'CATEGORY', 'SUBCATEGORY', 'SUB',
  'FLIGHT', 'FREIGHT', 'CARGO', 'MANIFEST', 'MANIFESTO', 'AIRCRAFT', 'BEECH', 'AIRTEC', 'OPERATED', 'BY',
  'CALLSIGN', 'CALL', 'SIGN', 'SECTOR', 'ROUTE', 'ROUTING', 'ROUTINGS', 'STOP', 'STOPS',
  'CONNECT', 'FROM', 'TO', 'START', 'END', 'ON', 'OFF', 'IN', 'AT', 'AND', 'THE', 'FOR', 'WITH',
  'FUEL', 'REFUELING', 'TRUCK', 'DRUMS', 'AFIV', 'ETD', 'ETA', 'ZULU', 'UTC', 'LOCAL', 'TIME',
  'REGULAR', 'CHARTER', 'MAX', 'ONBOARD', 'BOARD', 'TRIP', 'LOAD', 'PAXLOAD', 'CARGOLOAD', 'PAYLOAD',
  'PACKS', 'PACK', 'QTY', 'WEIGHT', 'VOL', 'KG', 'KGS', 'DM', 'OUTBOUND', 'INBOUND', 'TRANSIT', 'EXTRA',
  // Cargo & item words
  'USED', 'PERSONAL', 'CLOTHES', 'CLOTHING', 'EFFECTS', 'ITEMS', 'ITEM', 'BELONGING', 'COLD', 'CHAIN',
  'MEDECIN', 'PEF', 'MED', 'AWB', 'SHIP', 'SHIPPING', 'CLASS', 'SPEC', 'PROV',
  // Professions, roles & NGOs/UN agencies
  'PROFESSION', 'OCCUPATION', 'LABORER', 'WORKER', 'DRIVER', 'DOCTOR', 'ENGINEER', 'NURSE', 'MIDWIFE',
  'SURGEON', 'GYNECOLOGIST', 'PHARMACY', 'COORDINATOR', 'MANAGER', 'DIRECTOR', 'OFFICER',
  'ADVISER', 'ADVISOR', 'SECRETARY', 'GENERAL', 'ANALYST', 'ADMIN', 'ADMINISTRATIVE',
  'FINANCE', 'FINANCIAL', 'SUPPLY', 'SUPPLYCO', 'LOG', 'LOGCO', 'LOGISTICS', 'TRAINER',
  'SPECIALIST', 'RECOVERY', 'RESILIENCE', 'LIVELIHOODS', 'MEDICAL', 'HEALTH', 'MENTAL', 'ACTIVITY',
  'REFERENT', 'REF', 'DEPUTY', 'HEAD', 'HUMANITARIAN', 'QUALITY', 'PROGRAMME', 'PROGRAM',
  'EMERGENCY', 'MOBILE', 'COMMS', 'OPERATIONS', 'SECURITY', 'SUPERVISOR', 'TEAM', 'LEADER',
  'RESIDENCY', 'RES', 'EXPERT', 'INDIVIDUAL', 'STAFF', 'IMS', 'FOUNDATION', 'DEVELOPMENT',
  'MICROFINANCE', 'RELIEF', 'CIVIL', 'PROTECTION', 'HUMANITY', 'WAR', 'CHILD', 'ACTION', 'AGAINST', 'HUNGER',
  'MEDECINS', 'SANS', 'FRONTIERES', 'AVIATION',
  'NONE', 'NULL', 'UNKNOWN', 'NA', 'YES', 'UNHCR', 'MSF', 'MSFCH', 'MSFB', 'MSFE', 'MSFF', 'MSFH',
  'OCA', 'OCB', 'OCBA', 'OCG', 'OCP', 'ECHO', 'WFP', 'WHO', 'IOM', 'UNDP', 'UNFPA', 'UNDSS', 'UNICEF',
  'OCHA', 'OSESGY', 'NRC', 'DRC', 'ACF', 'ZOA', 'ICRC', 'SSTF', 'DHOM', 'HOM', 'PMR', 'MAM',
  'HVAC', 'WASH', 'MEDREF', 'LTL', 'FC', 'HOE', 'DEP', 'UNLP', 'LP', 'NP', 'EU', 'UK', 'USA', 'UN'
]);

const NON_NAME_PHRASE_PATTERNS: RegExp[] = [
  /\((?:في\s+الجدول|في\s+الكشف|في\s+البيان|مرفق|موضح\s+أدناه|أدناه|أعلاه|صورة|أصل|مؤشر|مرتجع)\)/gi,
  /(?:الواردة\s+أسماؤهم|الوارد\s+اسمه|المذكورين|المذكورة|المذكور|المدرجة|المدرج|الموضحة|الموضح|موضح|مدرج|وارد)\s+(?:في|بـ?|ضمن)\s+(?:الجدول|الكشف|البيان|المرفق)(?:\s+(?:التالي|أدناه|أعلاه|المرفق))?/gi,
  /(?:في|من|على|بـ?)\s*(?:هذا\s+)?(?:الجدول|الكشف|البيان|المرفق)(?:\s+(?:التالي|أدناه|أعلاه|المرفق))?/gi,
  /(?:الاسم\s+الكامل|الاسم\s+الرباعي|اسم\s+المسافر|اسم\s+صاحب\s+الجواز|حامل\s+الجواز|صاحب\s+الجواز|ساري\s+المفعول|صالح\s+للسفر|غير\s+محدد|لا\s+يوجد|غير\s+معروف|بدون\s+اسم)/gi,
  /\b(?:Mr|Ms|Mrs|Miss|Dr|Prof|Capt)\.?(?=\s|$)/gi,
  /\b(?:UNLP|EU\s*LP|LP|NP|AWB)#\s*[A-Z0-9\-]*/gi
];

const ARABIC_NAME_CONNECTORS = new Set(['بن', 'بنت', 'ابو', 'ابي', 'أبو', 'أبي', 'آل', 'ال', 'عبد', 'با']);

const KNOWN_GEO_SET = new Set([
  ...COUNTRIES.map(c => normalizeArabic(c).toLowerCase()),
  ...YEMEN_GOVERNORATES.map(g => normalizeArabic(g).toLowerCase()),
  'djibouti', 'kenya', 'nigeria', 'niger', 'rwanda', 'nepal', 'norway', 'italy', 'france',
  'spain', 'belgium', 'australia', 'canada', 'georgia', 'cameroon', 'pakistan', 'afghanistan',
  'philippines', 'ethiopia', 'somalia', 'sudan', 'egypt', 'yemen', 'sanaa', "sana'a", 'aden',
  'taiz', 'tanzania', 'sri lanka', 'malaysia', 'kyrgyzstan', 'ireland'
]);

export function isNonNameToken(token: string): boolean {
  const western = toWesternDigits(token).trim();
  if (!western) return true;
  // Pure digits, dates, or passport-like codes
  if (/[\d٠-٩۰-۹]/.test(western)) return true;

  const cleanAr = cleanArabicText(western).replace(/[^\u0600-\u06FF]/g, '');
  if (!cleanAr) {
    // Check Latin token
    const cleanLat = western.replace(/[^A-Za-z]/g, '').toUpperCase();
    if (!cleanLat || cleanLat.length < 2) return true;
    return LATIN_NON_NAME_WORDS.has(cleanLat);
  }

  if (cleanAr.length < 2) return true;
  if (cleanAr === 'على') return true;
  if (cleanAr === 'علي') return false;
  if (ARABIC_NAME_CONNECTORS.has(cleanAr)) return false;

  const norm = normalizeArabic(cleanAr);
  if (NON_NAME_NORMALIZED_WORDS.has(norm)) return true;
  if (cleanAr.length >= 4 && /^[وبلفك]/.test(norm) && NON_NAME_NORMALIZED_WORDS.has(norm.slice(1))) {
    return true;
  }
  if (norm.startsWith('ال') && norm.length >= 4 && NON_NAME_NORMALIZED_WORDS.has(norm.slice(2))) {
    return true;
  }
  if (norm.length >= 5 && /^[وبلفك]ال/.test(norm) && NON_NAME_NORMALIZED_WORDS.has(norm.slice(3))) {
    return true;
  }
  return false;
}

export function isAgencyOrOrganizationText(text: string): boolean {
  const cleaned = cleanArabicText(toWesternDigits(text));
  const norm = normalizeArabic(cleaned).toLowerCase();
  if (!norm) return false;

  // Arabic organization/company/cargo/transport phrases
  if (
    /^(?:شركه|وكاله|مكتب|منظمه|مؤسسه|وزاره|سفاره|قنصليه|جمعيه|مفوضيه|مشروع|مجموعه|بعثه|شحنه|ارساليه)\s+/.test(norm) ||
    /(?:للسفريات|للسياحه|للنقل|للتسويق|للاغاثه|والسفريات|بلا حدود|للتنميه|للتمويل)/.test(norm)
  ) {
    return true;
  }

  // English / International NGO, UN, Cargo, Aviation & Freight phrases
  if (
    /^(?:ECHO|NRC|DRC|ACF|OCHA|UNFPA|UNDSS|UNICEF|WFP|WHO|UNHCR|IOM|MSF[A-Z]*|ZOA)\b/i.test(cleaned) ||
    /-(?:YEMEN|UK|USA|FR|CH)\b/i.test(cleaned) ||
    /\b(?:Foundation|Microfinance|Development|Humanitarian|Air-Tec|Airtec|United Nations|United Republic|Action Against Hunger|Action Contre|Medecins Sans|Médecins Sans|Operated By|War Child|Personal Clothes|Personal Effects|Cold Chain|Outbound Transit|Visa\s*\/|Residency\s*\/|Res\s*\/)\b/i.test(cleaned) ||
    /^(?:PEF|MED|AWB|UNLP|EU\s*LP|LP|NP)\s*[:#]/i.test(cleaned)
  ) {
    return true;
  }

  return false;
}

export function isStandaloneProfessionOrLocation(text: string): boolean {
  const norm = normalizeArabic(cleanArabicText(text)).toLowerCase();
  if (!norm) return true;
  if (STANDALONE_NON_NAME_PROFESSIONS.has(norm)) return true;
  if (KNOWN_GEO_SET.has(norm)) return true;

  // Multi-word combinations consisting entirely of non-name words, jobs, or locations
  const words = norm.split(/\s+/).filter(Boolean);
  if (words.length > 0 && words.every(w => KNOWN_GEO_SET.has(w) || STANDALONE_NON_NAME_PROFESSIONS.has(w) || isNonNameToken(w))) {
    return true;
  }

  // Geographic hyphenated pairs like "اليمن - المحويت" or "Djibouti - SANAA"
  const hyphenParts = norm.split(/\s*[\-\/]\s*/).filter(Boolean);
  if (hyphenParts.length >= 2 && hyphenParts.every(p => KNOWN_GEO_SET.has(p) || NON_NAME_NORMALIZED_WORDS.has(p) || isNonNameToken(p))) {
    return true;
  }
  return false;
}

/**
 * Strip embedded IDs, digits, table phrases, and non-name tokens from Arabic person names.
 */
export function sanitizeExtractedArabicName(
  rawText: string,
  options: { requireTwoWords?: boolean } = {}
): string {
  if (!rawText) return '';
  let text = cleanArabicText(toWesternDigits(rawText));

  for (const pat of NON_NAME_PHRASE_PATTERNS) {
    text = text.replace(pat, ' ');
  }

  // Reject entire string early if it clearly represents an agency/company/organization name or standalone location/profession
  if (isAgencyOrOrganizationText(text) || isStandaloneProfessionOrLocation(text)) {
    return '';
  }

  // Strip numbers, Latin letters/ID codes, punctuation
  text = text
    .replace(/[0-9٠-٩۰-۹]+/g, ' ')
    .replace(/[A-Za-z0-9_\-\/\\|•·:：()\[\]{}«»"''.,،؛!؟*#@%+=~<>]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!text) return '';

  const tokens = text.split(/\s+/).filter(Boolean);
  const runs: string[][] = [];
  let currentRun: string[] = [];

  for (const tok of tokens) {
    if (!isNonNameToken(tok)) {
      currentRun.push(tok);
    } else {
      if (currentRun.length > 0) {
        runs.push(currentRun);
        currentRun = [];
      }
    }
  }
  if (currentRun.length > 0) {
    runs.push(currentRun);
  }

  const validRuns = runs
    .map(run => {
      const trimmed = [...run];
      while (
        trimmed.length > 0 &&
        ARABIC_NAME_CONNECTORS.has(trimmed[trimmed.length - 1]) &&
        trimmed[trimmed.length - 1] !== 'آل'
      ) {
        trimmed.pop();
      }
      while (trimmed.length > 0 && (trimmed[0] === 'بن' || trimmed[0] === 'بنت')) {
        trimmed.shift();
      }
      return trimmed;
    })
    .filter(run => {
      if (run.length === 0) return false;
      const joined = run.join(' ');
      if (isStandaloneProfessionOrLocation(joined) || isAgencyOrOrganizationText(joined)) return false;
      if (run.length === 1) {
        if (options.requireTwoWords) return false;
        const singleNorm = normalizeArabic(run[0]);
        if (STANDALONE_NON_NAME_PROFESSIONS.has(singleNorm)) return false;
        // Reject suspicious single-word plural/feminine/non-name labels
        if (/^(?:ات|ون)$/.test(singleNorm.slice(-2)) && singleNorm.length >= 6) return false;
        return run[0].length >= 3 && !ARABIC_NAME_CONNECTORS.has(run[0]);
      }
      return run.length >= 2;
    });

  if (validRuns.length === 0) return '';

  validRuns.sort((a, b) => b.length - a.length);
  const bestRun = validRuns[0].slice(0, 6);
  return cleanArabicText(bestRun.join(' '));
}

export function sanitizeEnglishPersonName(
  rawText: string,
  options: { requireTwoWords?: boolean } = {}
): string {
  if (!rawText) return '';
  let preClean = toWesternDigits(rawText).trim();

  for (const pat of NON_NAME_PHRASE_PATTERNS) {
    preClean = preClean.replace(pat, ' ');
  }

  // Reject organizations, cargo, roles, or locations immediately
  if (isAgencyOrOrganizationText(preClean) || isStandaloneProfessionOrLocation(preClean)) {
    return '';
  }

  // Normalize SURNAME/FIRSTNAME format cleanly without dropping words
  if (/^[A-Za-z\s\-']+\s*\/\s*[A-Za-z\s\-']+$/.test(preClean)) {
    const [lastPart, firstPart] = preClean.split('/');
    preClean = `${firstPart.trim()} ${lastPart.trim()}`;
  }

  let text = preClean
    .replace(/[<>\[\]{}()0-9_:：;.,،/\\|•·*#@%+=~"&]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return '';

  const rawTokens = text
    .split(/\s+/)
    .map(t => t.replace(/[^A-Za-z\-']/g, ''))
    .filter(t => t.length >= 2);

  if (rawTokens.length === 0) return '';

  // Reject if majority of tokens are domain/manifest/stop words
  const nonNameHits = rawTokens.filter(t => LATIN_NON_NAME_WORDS.has(t.toUpperCase())).length;
  if (nonNameHits > 0 && nonNameHits >= Math.ceil(rawTokens.length / 2)) {
    return '';
  }

  const tokens = rawTokens.filter(t => {
    const upper = t.toUpperCase();
    if (LATIN_NON_NAME_WORDS.has(upper)) return false;
    // Reject ALL-CAPS codes that end with -CO or look like project/airport codes (OCG-YE101 stripped numbers -> OCYYE)
    if (upper.length >= 3 && /^(?:OC[ABGP]|MSF|UN[A-Z]*|ECHO|AWB|PAX|RES)$/.test(upper)) return false;
    return true;
  });

  if (tokens.length === 0) return '';
  if (options.requireTwoWords && tokens.length < 2) return '';
  if (tokens.length === 1 && tokens[0].length < 3) return '';

  const joined = tokens.slice(0, 6).join(' ');
  if (isAgencyOrOrganizationText(joined) || isStandaloneProfessionOrLocation(joined)) return '';
  return joined;
}

export function splitFullNameParts(fullName: string): {
  firstName: string;
  secondName: string;
  thirdName: string;
  fourthName: string;
  lastName: string;
} {
  const cleaned = cleanArabicText(toWesternDigits(fullName));
  const parts = cleaned
    .split(/\s+/)
    .filter(Boolean)
    .filter(p => !/\d/.test(p));

  const firstName = parts[0] || '';
  const lastName = parts.length > 1 ? parts[parts.length - 1] : '';
  const middle = parts.slice(1, -1);
  const secondName = middle[0] || '';
  const thirdName = middle[1] || '';
  const fourthName = middle[2] || '';
  return { firstName, secondName, thirdName, fourthName, lastName };
}

export interface ValidatedPersonNameResult {
  fullName: string;
  firstName: string;
  secondName: string;
  thirdName: string;
  fourthName: string;
  lastName: string;
  isValid: boolean;
  confidence: number;
  extractedEmbeddedId?: string;
  rejectionReason?: string;
}

/**
 * Validate and isolate a real human name (Arabic preferred, English fallback),
 * ensuring NO numbers, dates, statuses, labels, professions, or agency names contaminate name fields.
 */
export function extractAndValidatePersonName(
  rawInput: string,
  options: { allowEnglish?: boolean; requireTwoWords?: boolean } = {}
): ValidatedPersonNameResult {
  const raw = toWesternDigits(String(rawInput || '')).trim();
  if (!raw) {
    return {
      fullName: '',
      firstName: '',
      secondName: '',
      thirdName: '',
      fourthName: '',
      lastName: '',
      isValid: false,
      confidence: 0,
      rejectionReason: 'حقل فارغ'
    };
  }

  // Rescue embedded passport/ID if accidentally glued into the name cell
  const embeddedIdMatch = raw.match(/\b([A-Z]{0,2}\d{6,14})\b/i);
  const extractedEmbeddedId =
    embeddedIdMatch && !/^(19|20)\d{6}$/.test(embeddedIdMatch[1]) ? embeddedIdMatch[1] : undefined;

  // Reject pure numbers, pure dates, pure IDs
  if (/^[\d\s\-\/\.\:]+$/.test(raw)) {
    return {
      fullName: '',
      firstName: '',
      secondName: '',
      thirdName: '',
      fourthName: '',
      lastName: '',
      isValid: false,
      confidence: 0,
      extractedEmbeddedId,
      rejectionReason: 'قيمة رقمية أو تاريخ وليست اسماً'
    };
  }

  // Global guard before Arabic/English parsing: organizations, cargo items, standalone locations/jobs
  if (isAgencyOrOrganizationText(raw) || isStandaloneProfessionOrLocation(raw)) {
    return {
      fullName: '',
      firstName: '',
      secondName: '',
      thirdName: '',
      fourthName: '',
      lastName: '',
      isValid: false,
      confidence: 0,
      extractedEmbeddedId,
      rejectionReason: 'اسم جهة أو منشأة أو موقع جغرافي وليس اسم إنسان'
    };
  }

  const hasArabic = /[\u0600-\u06FF]/.test(raw);
  let candidate = '';

  if (hasArabic) {
    candidate = sanitizeExtractedArabicName(raw, { requireTwoWords: options.requireTwoWords });
  } else if (options.allowEnglish !== false) {
    candidate = sanitizeEnglishPersonName(raw, { requireTwoWords: options.requireTwoWords });
  }

  if (!candidate) {
    return {
      fullName: '',
      firstName: '',
      secondName: '',
      thirdName: '',
      fourthName: '',
      lastName: '',
      isValid: false,
      confidence: 0,
      extractedEmbeddedId,
      rejectionReason: 'لا يحتوي اسماً بشرياً صالحاً'
    };
  }

  const wordCount = candidate.split(/\s+/).filter(Boolean).length;
  if (options.requireTwoWords && wordCount < 2) {
    return {
      fullName: '',
      firstName: '',
      secondName: '',
      thirdName: '',
      fourthName: '',
      lastName: '',
      isValid: false,
      confidence: 0.25,
      extractedEmbeddedId,
      rejectionReason: 'اسم أحادي غير مكتمل'
    };
  }

  const parts = splitFullNameParts(candidate);
  const confidence = wordCount >= 3 ? 0.96 : wordCount === 2 ? 0.85 : 0.6;

  return {
    fullName: candidate,
    ...parts,
    isValid: true,
    confidence,
    extractedEmbeddedId
  };
}

export function isPlausiblePersonName(rawText: string, minWords = 2): boolean {
  const res = extractAndValidatePersonName(rawText, {
    allowEnglish: true,
    requireTwoWords: minWords >= 2
  });
  return res.isValid;
}

/**
 * Detect repeated column header rows embedded mid-sheet in Excel or multi-page PDFs
 * so labels like "الاسم" / "رقم الجواز" are never treated as traveler rows.
 */
export function isRepeatedHeaderRow(cells: any[]): boolean {
  if (!Array.isArray(cells) || cells.length === 0) return false;
  const headerHits = cells.reduce((count, cell) => {
    const val = normalizeArabic(cleanArabicText(toWesternDigits(String(cell ?? '')))).toLowerCase();
    if (!val) return count;
    if (
      /^(م|م\.|مسلسل|الاسم|الإسم|الاسم الكامل|الاسم الرباعي|اسم المسافر|رقم الجواز|رقم الوثيقة|رقم الهوية|الجنسية|تاريخ|تاريخ الميلاد|تاريخ الخروج|تاريخ الاستلام|المركز|المنفذ|الوكالة|اسم الوكالة|التأشيرة|الحالة|سبب الارتجاع|ملاحظات|full name|passport no|passport number|nationality)$/.test(
        val
      )
    ) {
      return count + 1;
    }
    return count;
  }, 0);
  return headerHits >= 2;
}

const SYNTHETIC_ID_REGEX = /^(?:AUTO|PDF|SCAN|SEIZ|FR|PASS|TMP|RPT|BULK|CR-AUTO|UNKNOWN)-/i;
const PLACEHOLDER_ID_VALUES = new Set(['غير محدد', 'لا يوجد', 'بدون', 'na', 'n/a', 'none', 'null', '-', '--', '0']);

/**
 * Strict passport / national ID / residence document number validation.
 * Rejects synthetic placeholder IDs, phone numbers, dates, and row numbers.
 */
export function isValidPassportOrDocNumber(raw?: string | number | null): boolean {
  if (raw === undefined || raw === null) return false;
  const western = toWesternDigits(String(raw)).trim();
  if (!western) return false;

  const lower = western.toLowerCase();
  if (PLACEHOLDER_ID_VALUES.has(lower)) return false;
  if (SYNTHETIC_ID_REGEX.test(western)) return false;

  const compact = western.replace(/[\s]+/g, '').toUpperCase();
  if (compact.length < 5 || compact.length > 20) return false;
  if (!/^[A-Z0-9\-\/]+$/.test(compact)) return false;

  const digitCount = (compact.match(/\d/g) || []).length;
  if (digitCount < 4) return false;

  // Reject 8-digit calendar dates (YYYYMMDD or DDMMYYYY)
  if (/^(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])$/.test(compact)) return false;
  if (/^(?:0[1-9]|[12]\d|3[01])(?:0[1-9]|1[0-2])(?:19|20)\d{2}$/.test(compact)) return false;

  // Reject Yemeni mobile numbers accidentally placed in passport/ID column (9 digits starting 7x, or 9677x)
  if (/^(?:\+?967)?0?7[01378]\d{7}$/.test(compact)) return false;

  return true;
}

export interface StrictPersonValidationResult {
  isValid: boolean;
  fullName: string;
  idNumber: string;
  firstName: string;
  secondName: string;
  thirdName: string;
  fourthName: string;
  lastName: string;
  rejectionReason?: string;
}

/**
 * Zero-Fake-Data Gate:
 * A person record is valid ONLY if it has BOTH a valid passport/document number
 * AND a plausible multi-word human name.
 */
export function isStrictValidPersonRecord(rec: any): StrictPersonValidationResult {
  if (!rec || typeof rec !== 'object') {
    return {
      isValid: false,
      fullName: '',
      idNumber: '',
      firstName: '',
      secondName: '',
      thirdName: '',
      fourthName: '',
      lastName: '',
      rejectionReason: 'سجل فارغ'
    };
  }

  const rawJoinedName = cleanArabicText(
    rec.fullName ||
      rec.travelerName ||
      [rec.firstName, rec.secondName, rec.thirdName, rec.fourthName, rec.lastName]
        .map(v => (v ? String(v).trim() : ''))
        .filter(Boolean)
        .join(' ') ||
      rec.passportName ||
      ''
  );

  const nameRes = extractAndValidatePersonName(rawJoinedName, {
    allowEnglish: true,
    requireTwoWords: true
  });

  const rawIdCandidate = toWesternDigits(
    String(rec.idNumber || rec.passportNumber || rec.nationalId || '')
  )
    .replace(/\.0+$/, '')
    .trim();

  const resolvedId = isValidPassportOrDocNumber(rawIdCandidate)
    ? rawIdCandidate.replace(/\s+/g, '')
    : nameRes.extractedEmbeddedId && isValidPassportOrDocNumber(nameRes.extractedEmbeddedId)
    ? nameRes.extractedEmbeddedId
    : '';

  if (!resolvedId) {
    return {
      isValid: false,
      fullName: '',
      idNumber: '',
      firstName: '',
      secondName: '',
      thirdName: '',
      fourthName: '',
      lastName: '',
      rejectionReason: 'لم يتم العثور على رقم جواز أو وثيقة صالح'
    };
  }

  if (!nameRes.isValid || !nameRes.fullName) {
    return {
      isValid: false,
      fullName: '',
      idNumber: '',
      firstName: '',
      secondName: '',
      thirdName: '',
      fourthName: '',
      lastName: '',
      rejectionReason: nameRes.rejectionReason || 'الاسم المستخرج ليس اسم إنسان صالح'
    };
  }

  return {
    isValid: true,
    fullName: nameRes.fullName,
    idNumber: resolvedId,
    firstName: nameRes.firstName,
    secondName: nameRes.secondName,
    thirdName: nameRes.thirdName,
    fourthName: nameRes.fourthName,
    lastName: nameRes.lastName
  };
}

export type DepartmentValidationCategory =
  | 'traveler'
  | 'visa'
  | 'report'
  | 'seizure'
  | 'foreigner'
  | 'migrant'
  | 'refugee'
  | 'permit'
  | 'correspondence';

export interface DepartmentValidationResult {
  isValid: boolean;
  fullName: string;
  idNumber: string;
  firstName: string;
  secondName: string;
  thirdName: string;
  fourthName: string;
  lastName: string;
  reasons: string[];
  warningNote?: string;
}

/**
 * بوابة تحقق مرنة تراعي طبيعة كل قسم:
 * - المسافرون / المضبوطات / الوافدون: يشترطون اسماً حقيقياً + رقم وثيقة صالح.
 * - المهاجرون غير النظاميين واللاجئون: يُقبلون بالاسم الثنائي/الرباعي حتى بدون رقم جواز (مع وسم تحذيري).
 * - المكاتبات / التصاريح / البلاغات: تُقبل بالاسم أو الموضوع أو اسم الجهة/الوفد.
 * - مذكرات الخارجية: تُقبل بالاسم+جواز أو إذا كانت بيانات شحنة/مذكرة.
 */
export function validateRecordForDepartment(
  rec: any,
  category: DepartmentValidationCategory = 'traveler'
): DepartmentValidationResult {
  if (!rec || typeof rec !== 'object') {
    return {
      isValid: false,
      fullName: '',
      idNumber: '',
      firstName: '',
      secondName: '',
      thirdName: '',
      fourthName: '',
      lastName: '',
      reasons: ['صف فارغ أو غير مقروء']
    };
  }

  const rawJoinedName = cleanArabicText(
    rec.fullName ||
      rec.travelerName ||
      [rec.firstName, rec.secondName, rec.thirdName, rec.fourthName, rec.lastName]
        .map(v => (v ? String(v).trim() : ''))
        .filter(Boolean)
        .join(' ') ||
      rec.passportName ||
      ''
  );

  const nameRes = extractAndValidatePersonName(rawJoinedName, {
    allowEnglish: true,
    requireTwoWords: true
  });

  const rawIdCandidate = toWesternDigits(
    String(rec.idNumber || rec.passportNumber || rec.nationalId || '')
  )
    .replace(/\.0+$/, '')
    .trim();

  const resolvedId = isValidPassportOrDocNumber(rawIdCandidate)
    ? rawIdCandidate.replace(/\s+/g, '')
    : nameRes.extractedEmbeddedId && isValidPassportOrDocNumber(nameRes.extractedEmbeddedId)
    ? nameRes.extractedEmbeddedId
    : '';

  const reasons: string[] = [];

  // أقسام غير فردية (بلاغات / مكاتبات / تصاريح)
  if (category === 'report' || category === 'correspondence' || category === 'permit') {
    const docTitle = cleanArabicText(
      rec.title || rec.subject || rec.sendingAuthority || rec.delegationName || rec.agency || ''
    );
    if (nameRes.isValid && nameRes.fullName) {
      return {
        isValid: true,
        fullName: nameRes.fullName,
        idNumber: resolvedId,
        firstName: nameRes.firstName,
        secondName: nameRes.secondName,
        thirdName: nameRes.thirdName,
        fourthName: nameRes.fourthName,
        lastName: nameRes.lastName,
        reasons: [],
        warningNote: !resolvedId ? 'مدرج بدون رقم جواز فردي (معاملة/تقرير)' : undefined
      };
    }
    if (docTitle && docTitle.length >= 3) {
      const titleParts = splitFullNameParts(docTitle);
      return {
        isValid: true,
        fullName: docTitle,
        idNumber: resolvedId,
        ...titleParts,
        reasons: [],
        warningNote: 'سجل جهة / موضوع إداري'
      };
    }
    reasons.push('يفتقد لاسم الشخص أو عنوان الجهة/الموضوع');
    return {
      isValid: false,
      fullName: '',
      idNumber: resolvedId,
      firstName: '',
      secondName: '',
      thirdName: '',
      fourthName: '',
      lastName: '',
      reasons
    };
  }

  // المهاجرون واللاجئون: لا يُشترط رقم جواز إذا وُجد اسم إنسان مكتمل
  if (category === 'migrant' || category === 'refugee') {
    if (!nameRes.isValid || !nameRes.fullName) {
      reasons.push(nameRes.rejectionReason || 'الاسم غير مكتمل أو غير صالح');
      return {
        isValid: false,
        fullName: '',
        idNumber: resolvedId,
        firstName: '',
        secondName: '',
        thirdName: '',
        fourthName: '',
        lastName: '',
        reasons
      };
    }
    return {
      isValid: true,
      fullName: nameRes.fullName,
      idNumber: resolvedId,
      firstName: nameRes.firstName,
      secondName: nameRes.secondName,
      thirdName: nameRes.thirdName,
      fourthName: nameRes.fourthName,
      lastName: nameRes.lastName,
      reasons: [],
      warningNote: !resolvedId ? 'لا يحمل رقم وثيقة (مهاجر/لاجئ)' : undefined
    };
  }

  // المسافرون / المضبوطات / الوافدون / التأشيرات: الفحص الصارم مع إبراز السبب الدقيق للمستبعدات
  if (!nameRes.isValid || !nameRes.fullName) {
    reasons.push(nameRes.rejectionReason || 'الاسم ناقص (أقل من كلمتين أو يحتوي كلمات غير اسمية)');
  }
  if (!resolvedId) {
    if (!rawIdCandidate) {
      reasons.push('رقم الجواز / الوثيقة مفقود');
    } else {
      reasons.push(`رقم الوثيقة غير قياسي أو هاتف (${rawIdCandidate})`);
    }
  }

  if (reasons.length > 0) {
    return {
      isValid: false,
      fullName: nameRes.fullName || rawJoinedName,
      idNumber: resolvedId || rawIdCandidate,
      firstName: nameRes.firstName,
      secondName: nameRes.secondName,
      thirdName: nameRes.thirdName,
      fourthName: nameRes.fourthName,
      lastName: nameRes.lastName,
      reasons
    };
  }

  return {
    isValid: true,
    fullName: nameRes.fullName,
    idNumber: resolvedId,
    firstName: nameRes.firstName,
    secondName: nameRes.secondName,
    thirdName: nameRes.thirdName,
    fourthName: nameRes.fourthName,
    lastName: nameRes.lastName,
    reasons: []
  };
}


