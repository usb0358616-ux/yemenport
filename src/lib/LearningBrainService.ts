import Tesseract from 'tesseract.js';
import { cleanArabicText, normalizeArabic } from './arabicTextUtils';
import { kvGet, kvSet } from './sovereignStorageBackend';
import {
  extractAndValidatePersonName,
  isAgencyOrOrganizationText,
  isStandaloneProfessionOrLocation,
  toWesternDigits
} from './nameSanitizer';
import { COUNTRIES, YEMEN_GOVERNORATES } from './constants';

/**
 * خدمة "الدماغ المحلي" المتطور - نظام ذكاء اصطناعي داخلي لا يعتمد على الإنترنت أو مفاتيح خارجية.
 * يوفر: التعلم المستمر من توجيهات المستخدم، الفهم العميق للكشوفات، التلخيص التنفيذي،
 * الترجمة الثنائية (إنجليزي <-> عربي)، واقتراح الوجهات الأساسية والثانوية المناسبة.
 */

export interface LearnedMapping {
  source: string;
  target: string;
  frequency: number;
  lastUsed: string;
}

export interface CustomReaderInstruction {
  id: string;
  instructionText: string;
  keywords: string[];
  targetCategory: string;
  createdAt: string;
}

export interface LearnedFileSignature {
  signatureKey: string;
  sampleFileName: string;
  columns: string[];
  category: string;
  count: number;
  lastUsed: string;
}

export interface SecondaryDestinationSuggestion {
  category: string;
  label: string;
  reason: string;
}

export interface DocumentInsightSummary {
  documentArchetype: string;
  executiveSummary: string;
  translatedSummaryEn: string;
  primaryCategory: string;
  confidence: number;
  learnedFromMemory: boolean;
  matchedInstructionLabel?: string;
  dateRange: { from?: string; to?: string };
  topAgencies: { name: string; count: number }[];
  topNationalities: { name: string; count: number }[];
  topReturnReasons: { reason: string; count: number }[];
  keyHighlights: string[];
  secondaryDestinations: SecondaryDestinationSuggestion[];
  translatedSamplePairs: { fieldLabel: string; original: string; translatedAr: string }[];
  stats: {
    totalRows: number;
    issuedCount: number;
    returnedCount: number;
    allowedCount: number;
    bannedCount: number;
  };
}

export type BrainRuleType = 'routing' | 'extraction' | 'validation' | 'translation' | 'handwriting';

export interface BrainKnowledgeRule {
  id: string;
  instructionText: string;
  keywords: string[];
  targetCategory: string;
  ruleType: BrainRuleType;
  isFoundational: boolean;
  enabled: boolean;
  hits: number;
  confidence: number;
  createdAt: string;
  updatedAt: string;
}

export interface LearnedKnowledgeFact {
  id: string;
  topic: string;
  content: string;
  sourceTerm?: string;
  translatedTerm?: string;
  targetCategory?: string;
  tags: string[];
  hits: number;
  createdAt: string;
  updatedAt: string;
}

export interface BrainEvolutionEvent {
  id: string;
  version: number;
  eventType: 'seed' | 'rule_learned' | 'rule_toggled' | 'mapping_learned' | 'handwriting_learned' | 'fact_learned' | 'classification_learned' | 'cloud_sync';
  summary: string;
  timestamp: string;
}

export interface BrainChatAttachmentSummary {
  fileName: string;
  fileType: string;
  recordsCount: number;
  category?: string;
}

export interface BrainBatchFileAnalysis {
  fileId: string;
  fileName: string;
  fileType: string;
  suggestedCategory: string;
  suggestedModuleLabel: string;
  reason: string;
  recordsCount: number;
  rejectedCount?: number;
  isMofaRequest?: boolean;
  deposited?: boolean;
  addedCount?: number;
  updatedCount?: number;
}

export interface BrainChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  translatedText?: string;
  suggestedCategory?: string;
  suggestedModuleLabel?: string;
  suggestedModuleReason?: string;
  extractedRecords?: Record<string, any>[];
  learnedRuleProposal?: {
    instructionText: string;
    keywords: string[];
    targetCategory: string;
    ruleType: BrainRuleType;
    saved?: boolean;
  };
  learnedFactProposal?: {
    topic: string;
    content: string;
    sourceTerm?: string;
    translatedTerm?: string;
    tags: string[];
    saved?: boolean;
  };
  attachment?: BrainChatAttachmentSummary;
  attachments?: BrainChatAttachmentSummary[];
  batchAnalyses?: BrainBatchFileAnalysis[];
  mode?: 'gemini' | 'local';
}

export interface HandwritingCorrectionEntry {
  rawPattern: string;
  normalizedPattern: string;
  correctedText: string;
  fieldHint?: string;
  hits: number;
  updatedAt: string;
}

interface BrainMemory {
  knowledgeVersion: number;
  mappings: Record<string, LearnedMapping>;
  documentPatterns: Record<string, { category: string; count: number }>;
  fileSignatures: Record<string, LearnedFileSignature>;
  customInstructions: CustomReaderInstruction[];
  knowledgeRules: BrainKnowledgeRule[];
  learnedFacts: LearnedKnowledgeFact[];
  conversations: BrainChatMessage[];
  evolutionLog: BrainEvolutionEvent[];
  handwritingLexicon: Record<string, HandwritingCorrectionEntry>;
  handwrittenFieldCues: Record<string, Record<string, number>>;
}

const MEMORY_KEY = 'sovereign_ai_brain_memory';
export const SOVEREIGN_BRAIN_UPDATED_EVENT = 'sovereign:brain_updated';

const SEED_FOUNDATIONAL_RULES: Omit<BrainKnowledgeRule, 'hits'>[] = [
  {
    id: 'seed-rule-zero-fake',
    instructionText: 'بوابة التحقق الصارمة: رفض أي سجل يفتقد رقم جواز/هوية حقيقي أو اسمه عبارة عن كلمة حالة أو وكالة أو وظيفة، ومنع توليد أي أرقام وهمية.',
    keywords: ['بدون رقم', 'غير محدد', 'مؤشر', 'مرتجع'],
    targetCategory: 'validation_gate',
    ruleType: 'validation',
    isFoundational: true,
    enabled: true,
    confidence: 99,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'seed-rule-visa-embassy-lists',
    instructionText: 'كشوفات التأشيرات الصادرة من السفارة وربط الوكالات (مؤشر / مرتجع / سبب الإرتجاع / إسم الوكالة / ت الخروج) ← وحدة المسافرين وحركة المنافذ + ربط الوكالات.',
    keywords: ['سبب الارتجاع', 'اسم الوكاله', 'حاله التاشيره', 'مؤشر', 'مرتجع', 'ت الخروج'],
    targetCategory: 'traveler',
    ruleType: 'routing',
    isFoundational: true,
    enabled: true,
    confidence: 96,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'seed-rule-seizure-memos',
    instructionText: 'محاضر الضبط ونقاط التفتيش (نقطة يسلح / شعبة النقل والمنافذ / بدون تصريح / جواز مضبوط / استلمت الجوازين) ← وحدة المضبوطات والجوازات المحتجزة.',
    keywords: ['محضر ضبط', 'يسلح', 'بدون تصريح', 'مضبوطات', 'محتجز', 'شعبه النقل والمنافذ'],
    targetCategory: 'seizure',
    ruleType: 'routing',
    isFoundational: true,
    enabled: true,
    confidence: 97,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'seed-rule-correspondence-handover',
    instructionText: 'مذكرات طلب تسليم جوازات المكاتب وإقرارات الاستلام الموقّعة باليد والبصمة ← وحدة المكاتبات والطلبات الرسمية وإقرارات التسليم.',
    keywords: ['طلب تسليم جواز', 'اقرار استلام', 'استلمت الجواز الاصل', 'نرجو التكرم بالافراج', 'بصفته', 'مكتب ابن خلدون'],
    targetCategory: 'correspondence',
    ruleType: 'routing',
    isFoundational: true,
    enabled: true,
    confidence: 96,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'seed-rule-mofa-flights',
    instructionText: 'مذكرات وزارة الخارجية ومانيفست الطيران الإنساني والأممي والمنظمات الدولية (MSF, UNHAS, Air-Tec, UNO132H, ECHO, WHO, UNHCR, OSESGY) ← وحدة مذكرات الخارجية والرحلات + ربط الوافدين.',
    keywords: ['وزاره الخارجيه', 'مانيفست', 'manifest', 'msf', 'echo', 'osesgy', 'unhcr', 'طيران', 'uno132h', 'air-tec', 'unhas', 'callsign', 'yemen passenger manifest', 'yemen freight manifest'],
    targetCategory: 'visa',
    ruleType: 'routing',
    isFoundational: true,
    enabled: true,
    confidence: 97,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'seed-rule-freight-cargo',
    instructionText: 'مانيفست الشحن الجوي والطرود الإغاثية (Freight Manifest / Cargo / AWB# / Cold Chain / Personal Clothes / Packs / Weight) ← تُحفظ في جدول الشحن والبضائع داخل الرحلات ويُمنع تحويلها إلى أسماء ركاب.',
    keywords: ['freight manifest', 'yemen freight manifest', 'awb#', 'cold chain', 'personal clothes', 'packs', 'cargo weight'],
    targetCategory: 'visa',
    ruleType: 'extraction',
    isFoundational: true,
    enabled: true,
    confidence: 98,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'seed-rule-movement-permits',
    instructionText: 'طلبات تصاريح التنقل وخطوط السير وأوامر المهمة للوفود والمركبات بين المحافظات ← وحدة تصاريح التنقل الداخلي.',
    keywords: ['تصريح تنقل', 'تصريح مرور', 'خط السير', 'امر مهمه', 'نقاط التفتيش'],
    targetCategory: 'permit',
    ruleType: 'routing',
    isFoundational: true,
    enabled: true,
    confidence: 95,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'seed-rule-foreigners-residencies',
    instructionText: 'كشوفات الإقامات وتصاريح العمل والكفلاء للوافدين غير اليمنيين ← وحدة الوافدون الأجانب والإقامات.',
    keywords: ['اقامه', 'رقم الاقامه', 'الكفيل', 'عمال اجانب', 'residency', 'work permit'],
    targetCategory: 'foreigner',
    ruleType: 'routing',
    isFoundational: true,
    enabled: true,
    confidence: 94,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'seed-rule-digits-handwriting',
    instructionText: 'توحيد الأرقام العربية الهندية (٠١٢٣٤٥٦٧٨٩) إلى إنجليزية تلقائياً، وتصحيح أخطاء خط اليد المتكررة عبر قاموس الدماغ المتطور.',
    keywords: ['خط اليد', 'تصحيح', 'ارقام هنديه', 'ocr'],
    targetCategory: 'handwriting',
    ruleType: 'handwriting',
    isFoundational: true,
    enabled: true,
    confidence: 95,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  }
];

const SEED_FACTS: Omit<LearnedKnowledgeFact, 'hits'>[] = [
  {
    id: 'seed-fact-msf',
    topic: 'منظمة أطباء بلا حدود (MSF)',
    content: 'اختصار MSF / MSFB / MSFCH يشير إلى بعثات أطباء بلا حدود، وتُوجَّه كشوفات رحلاتها أو تأشيراتها إلى وحدة مذكرات وتأشيرات الخارجية.',
    sourceTerm: 'MSF',
    translatedTerm: 'منظمة أطباء بلا حدود',
    targetCategory: 'visa',
    tags: ['منظمات', 'ترجمة', 'خارجية'],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'seed-fact-yemeni-passport',
    topic: 'صيغ الجواز اليمني والأرقام',
    content: 'رقم الجواز اليمني الحديث يتكون غالباً من 8 أرقام تبدأ بصفرين (مثل 00912345 أو 01234567) وقد يُقرأ يدوياً بأرقام هندية ويُحوَّل تلقائياً إلى أرقام قياسية.',
    targetCategory: 'traveler',
    tags: ['جوازات', 'تحقق', 'استخراج'],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'seed-fact-unhas-freight',
    topic: 'مانيفست الأمم المتحدة (UNHAS / Air-Tec UNO132H) ومانيفست MSF للشحن والركاب',
    content: 'تتضمن كشوفات Air-Tec / UNHAS (رمز UNO132H) ومانيفست MSF (4.1.01) قسمين منفصلين: كشف الركاب بأسماء وأرقام وثائق (LP# / UNLP# / NP# / PM) وكشف الشحن الجوي (Freight Manifest) ببوالص AWB# والطرود والأوزان، ويجب عزل أوصاف البضائع والوكالات والجنسيات تماماً عن أسماء البشر.',
    sourceTerm: 'UNHAS / Air-Tec Freight & Pax Manifest',
    translatedTerm: 'مانيفست الطيران الإنساني للأمم المتحدة وشركة Air-Tec (ركاب وشحن جوي)',
    targetCategory: 'visa',
    tags: ['مانيفست', 'شحن جوي', 'UNHAS', 'MSF'],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  }
];


// تعليمات أولية للدماغ للبدء بسرعة (Seed Knowledge)
const seedMappings: Record<string, string> = {
  'م': 'serialNumber',
  'مسلسل': 'serialNumber',
  'الرقم التسلسلي': 'serialNumber',
  'الاسم': 'fullName',
  'الاسم الكامل': 'fullName',
  'اسم الجواز': 'passportName',
  'إسم الجواز': 'passportName',
  'الاسم بالجواز': 'passportName',
  'اسم المسافر بالجواز': 'passportName',
  'اسم صاحب الجواز': 'passportName',
  'اسم حامل الجواز': 'passportName',
  'حالة الجواز': 'passportStatus',
  'وضع الجواز': 'passportStatus',
  'صلاحية الجواز': 'passportStatus',
  'المهنة': 'profession',
  'الوظيفة': 'profession',
  'تاريخ الإصدار': 'issueDate',
  'تاريخ الاصدار': 'issueDate',
  'تاريخ الانتهاء': 'expiryDate',
  'مكان الإصدار': 'placeOfIssue',
  'جهة الإصدار': 'placeOfIssue',
  'الجنس': 'gender',
  'النوع': 'gender',
  'الرقم الوطني': 'nationalId',
  'اسم العامل': 'firstName',
  'اللقب': 'lastName',
  'رقم الجواز': 'idNumber',
  'رقم الهوية': 'idNumber',
  'الجنسية': 'country',
  'تاريخ الميلاد': 'birthDate',
  'رقم الهاتف': 'phone',
  'رقم الموبايل': 'phone',
  'الجهة': 'agency',
  'الوكالة': 'agency',
  'إسم الوكالة': 'agency',
  'اسم الوكالة': 'agency',
  'وكالة السفر': 'agency',
  'مكتب السفر': 'agency',
  'المنفذ': 'center',
  'المركز': 'center',
  'التأشيرة': 'visaType',
  'نوع التأشيرة': 'visaType',
  'تاريخ الاستلام': 'receiveDate',
  'ت. الخروج': 'exitDate',
  'ت الخروج': 'exitDate',
  'تاريخ الخروج': 'exitDate',
  'الحالة': 'status',
  'حالة التأشيرة': 'status',
  'سبب الإرتجاع': 'returnReason',
  'سبب الارتجاع': 'returnReason',
  'ملاحظة الارتجاع': 'returnReason',
  'مؤشر': 'vettingResult',
  'ملاحظات': 'additionalInfo'
};

// قاموس ترجمة ميداني متخصص (إنجليزي -> عربي) لوثائق السفر والجوازات والمنظمات الدولية بدون إنترنت
const EN_TO_AR_DICTIONARY: Record<string, string> = {
  // Organizations
  'msf': 'منظمة أطباء بلا حدود',
  'msfb': 'منظمة أطباء بلا حدود البلجيكية',
  'msfch': 'منظمة أطباء بلا حدود السويسرية',
  'msf france': 'منظمة أطباء بلا حدود الفرنسية',
  'msf switzerland': 'منظمة أطباء بلا حدود السويسرية',
  'echo': 'مكتب الاتحاد الأوروبي للمساعدات الإنسانية والحماية المدنية',
  'who': 'منظمة الصحة العالمية',
  'unhcr': 'المفوضية السامية لشؤون اللاجئين',
  'unicef': 'منظمة الأمم المتحدة للطفولة (يونيسف)',
  'wfp': 'برنامج الأغذية العالمي',
  'icrc': 'اللجنة الدولية للصليب الأحمر',
  'iom': 'المنظمة الدولية للهجرة',
  'undp': 'برنامج الأمم المتحدة الإنمائي',
  'ocha': 'مكتب تنسيق الشؤون الإنسانية',
  'osesgy': 'مكتب المبعوث الخاص للأمين العام للأمم المتحدة',
  'unhas': 'الخدمات الجوية الإنسانية للأمم المتحدة',
  'air-tec': 'شركة إير-تك للطيران الإنساني',
  'undss': 'إدارة الأمم المتحدة للسلامة والأمن',
  'unfpa': 'صندوق الأمم المتحدة للسكان',
  'echo-yemen': 'مكتب إيكو للمساعدات الإنسانية - اليمن',
  'war child-uk': 'منظمة أطفال الحرب البريطانية',
  'save the children': 'منظمة أنقذوا الأطفال',
  'care international': 'منظمة كير الدولية',
  // Document & Visa & Cargo Terms
  'passport number': 'رقم الجواز',
  'passport no': 'رقم الجواز',
  'passport': 'جواز سفر',
  'full name': 'الاسم الكامل',
  'travel agency': 'وكالة السفر',
  'agency': 'وكالة السفر',
  'book no': 'رقم الحجز',
  'account #': 'رقم الحساب',
  'pax id nr': 'الرقم التعريفي للراكب',
  'visa type': 'نوع التأشيرة',
  'return reason': 'سبب الإرتجاع',
  'exit date': 'تاريخ الخروج',
  'receive date': 'تاريخ الاستلام',
  'diplomatic passport': 'جواز دبلوماسي',
  'diplomatic': 'دبلوماسي',
  'laissez-passer': 'وثيقة مرور رسمية',
  'eu lp': 'جواز مرور الاتحاد الأوروبي',
  'ordinary': 'عادي',
  'visa': 'تأشيرة',
  'entry visa': 'تأشيرة دخول',
  'work visa': 'تأشيرة عمل',
  'family visit': 'زيارة عائلية',
  'transit visa': 'تأشيرة عبور',
  'residence': 'إقامة',
  'residency': 'إقامة',
  'residencies': 'الإقامات',
  'manifest': 'قائمة ركاب الرحلة (مانيفست)',
  'passenger manifest': 'مانيفست ركاب الرحلة',
  'freight manifest': 'مانيفست الشحن الجوي والبضائع',
  'outbound transit': 'عبور / شحنة صادرة',
  'cold chain': 'سلسلة التبريد (أدوية ولقاحات)',
  'personal clothes & items': 'أغراض وملابس شخصية',
  'flight': 'رحلة جوية',
  'issued': 'مؤشر / صادر',
  'returned': 'مرتجع',
  'valid': 'صالح / ساري',
  'expired': 'منتهي الصلاحية',
  'approved': 'معتمد رسمياً',
  'pending': 'قيد المراجعة',
  'rejected': 'مرفوض',
  'banned': 'ممنوع من السفر',
  'allowed': 'مسموح بالعبور',
  'male': 'ذكر',
  'female': 'أنثى',
  // Professions & Humanitarian Roles
  'manager': 'مدير',
  'project manager': 'مدير مشروع',
  'project coordinator': 'منسق مشروع',
  'emergency coordinator': 'منسق طوارئ',
  'humanitarian coordinator': 'المنسق الإنساني',
  'country director': 'المدير القُطري للبعثة',
  'deputy logco': 'نائب منسق اللوجستيات',
  'logistics coordinator': 'منسق الإمداد واللوجستيات',
  'logistics team leader': 'قائد فريق الإمداد واللوجستيات',
  'field communication manager': 'مسؤول التواصل الميداني',
  'project fin/hr manager': 'المدير المالي والإداري للمشروع',
  'secretary general': 'الأمين العام',
  'individual expert': 'خبير مستقل',
  'wash officer': 'مسؤول المياه والإصحاح البيئي',
  'economic recovery specialist': 'أخصائي التعافي الاقتصادي',
  'supplyco': 'منسق التوريد والإمداد',
  'medref': 'المرجع الطبي للبعثة',
  'dhom': 'نائب رئيس البعثة',
  'paediatrician': 'طبيب أطفال',
  'logistician': 'مسؤول لوجستيات',
  'midwife': 'قابلة قانونية',
  'security officer': 'ضابط أمن وسلامة',
  'doctor': 'طبيب',
  'medical doctor': 'طبيب بشري',
  'physician': 'طبيب مختص',
  'surgeon': 'جراح',
  'nurse': 'ممرض / كادر تمريضي',
  'engineer': 'مهندس',
  'driver': 'سائق',
  'technician': 'فني',
  'worker': 'عامل',
  'consultant': 'مستشار',
  'expert': 'خبير',
  // Nationalities & Countries
  'yemen': 'اليمن',
  'yemeni': 'يمني',
  'philippines': 'الفلبين',
  'philippine': 'فلبيني',
  'filipino': 'فلبيني',
  'nigeria': 'نيجيريا',
  'nigerian': 'نيجيري',
  'india': 'الهند',
  'indian': 'هندي',
  'ethiopia': 'إثيوبيا',
  'ethiopian': 'إثيوبي',
  'somalia': 'الصومال',
  'somali': 'صومالي',
  'sudan': 'السودان',
  'sudanese': 'سوداني',
  'egypt': 'مصر',
  'egyptian': 'مصري',
  'syria': 'سوريا',
  'syrian': 'سوري',
  'jordan': 'الأردن',
  'jordanian': 'أردني',
  'lebanon': 'لبنان',
  'palestine': 'فلسطين',
  'saudi arabia': 'المملكة العربية السعودية',
  'belgium': 'بلجيكا',
  'netherlands': 'هولندا',
  'france': 'فرنسا',
  'french': 'فرنسي',
  'italy': 'إيطاليا',
  'italian': 'إيطالي',
  'spain': 'إسبانيا',
  'spanish': 'إسباني',
  'germany': 'ألمانيا',
  'german': 'ألماني',
  'kenya': 'كينيا',
  'kenyan': 'كيني',
  'cameroon': 'الكاميرون',
  'tanzania': 'تنزانيا',
  'nepal': 'نيبال',
  'nepali': 'نيبالي',
  'uganda': 'أوغندا',
  'ghana': 'غانا',
  'uk': 'المملكة المتحدة',
  'united kingdom': 'المملكة المتحدة',
  'usa': 'الولايات المتحدة',
  'djibouti': 'جيبوتي',
  // Yemeni Locations
  'sanaa': 'صنعاء',
  "sana'a": 'صنعاء',
  'aden': 'عدن',
  'taiz': 'تعز',
  'ibb': 'إب',
  'dhamar': 'ذمار',
  'hudaydah': 'الحديدة',
  'hodeidah': 'الحديدة',
  'mokha': 'المخا',
  'mocha': 'المخا',
  'marib': 'مأرب',
  'hadramout': 'حضرموت',
  'al wadiyah': 'منفذ الوديعة'
};

const AR_TO_EN_CATEGORY: Record<string, string> = {
  traveler: 'Travelers, Border Visas & Passports',
  visa: 'MOFA Memos, Diplomatic Missions & International Flights',
  seizure: 'Confiscated Passports & Security Seizures',
  foreigner: 'Foreign Residents & Work Permits',
  migrant: 'Undocumented Migrants & Shelter Cases',
  refugee: 'Refugees & UNHCR Temporary Permits',
  permit: 'Internal Movement Permits & Checkpoints',
  correspondence: 'Official Memos, Agency Handover Requests & Receipts',
  report: 'Watchlist & Security Bulletins'
};

const CATEGORY_TO_AR_LABEL: Record<string, string> = {
  traveler: 'المسافرين وحركة المنافذ',
  visa: 'مذكرات وتأشيرات الخارجية',
  seizure: 'المضبوطات والجوازات المحتجزة',
  foreigner: 'الوافدون الأجانب والإقامات',
  migrant: 'المهاجرون غير الشرعيين',
  refugee: 'شؤون اللاجئين وتصاريح (UNHCR)',
  permit: 'تصاريح التنقل الداخلي',
  correspondence: 'المكاتبات والطلبات وإقرارات التسليم',
  report: 'بلاغات الضبط والتحري'
};

function getSafeStorage(key: string): string | null {
  try {
    return kvGet(key);
  } catch {
    return null;
  }
}

function setSafeStorage(key: string, val: string): void {
  try {
    kvSet(key, val);
  } catch {
    // ignore
  }
}

class LocalLearningBrain {
  private memory: BrainMemory;

  constructor() {
    const saved = getSafeStorage(MEMORY_KEY);
    let parsed: Partial<BrainMemory> = {};
    if (saved) {
      try {
        parsed = JSON.parse(saved);
      } catch {
        parsed = {};
      }
    }

    const existingRules = Array.isArray(parsed.knowledgeRules) ? parsed.knowledgeRules : [];
    const mergedRulesMap = new Map<string, BrainKnowledgeRule>();
    SEED_FOUNDATIONAL_RULES.forEach(seed => {
      mergedRulesMap.set(seed.id, { ...seed, hits: 0 });
    });
    existingRules.forEach(r => {
      if (r && r.id) mergedRulesMap.set(r.id, r);
    });

    const existingFacts = Array.isArray(parsed.learnedFacts) ? parsed.learnedFacts : [];
    const mergedFactsMap = new Map<string, LearnedKnowledgeFact>();
    SEED_FACTS.forEach(sf => mergedFactsMap.set(sf.id, { ...sf, hits: 0 }));
    existingFacts.forEach(f => {
      if (f && f.id) mergedFactsMap.set(f.id, f);
    });

    const initialLog: BrainEvolutionEvent[] = Array.isArray(parsed.evolutionLog) && parsed.evolutionLog.length > 0
      ? parsed.evolutionLog
      : [
          {
            id: 'evo-seed-init',
            version: 1,
            eventType: 'seed',
            summary: `تهيئة قاعدة بيانات الدماغ وتثبيت ${SEED_FOUNDATIONAL_RULES.length} قواعد تأسيسية للبدء بالتعلم المستمر.`,
            timestamp: new Date().toISOString()
          }
        ];

    this.memory = {
      knowledgeVersion: typeof parsed.knowledgeVersion === 'number' && parsed.knowledgeVersion >= 1 ? parsed.knowledgeVersion : 1,
      mappings: parsed.mappings || {},
      documentPatterns: parsed.documentPatterns || {},
      fileSignatures: parsed.fileSignatures || {},
      customInstructions: parsed.customInstructions || [],
      knowledgeRules: Array.from(mergedRulesMap.values()),
      learnedFacts: Array.from(mergedFactsMap.values()),
      conversations: Array.isArray(parsed.conversations) ? parsed.conversations.slice(-80) : [],
      evolutionLog: initialLog.slice(0, 120),
      handwritingLexicon: parsed.handwritingLexicon || {},
      handwrittenFieldCues: parsed.handwrittenFieldCues || {}
    };

    // دمج المعرفة الأولية في الذاكرة لضمان توفر حقول الجواز والتأشيرات فورياً
    Object.entries(seedMappings).forEach(([col, field]) => {
      const key = normalizeArabic(col).toLowerCase();
      if (!this.memory.mappings[key]) {
        this.memory.mappings[key] = {
          source: col,
          target: field,
          frequency: 1,
          lastUsed: new Date().toISOString()
        };
      }
    });

    // Save baseline seed cleanly if first time
    if (!saved || !Array.isArray(parsed.knowledgeRules)) {
      this.save({ silentEvent: true });
    }
  }

  private save(options: { silentEvent?: boolean } = {}) {
    setSafeStorage(MEMORY_KEY, JSON.stringify(this.memory));
    if (!options.silentEvent && typeof window !== 'undefined') {
      try {
        window.dispatchEvent(new CustomEvent(SOVEREIGN_BRAIN_UPDATED_EVENT, { detail: { version: this.memory.knowledgeVersion } }));
      } catch {
        // ignore
      }
    }
  }

  private recordEvolutionInternal(eventType: BrainEvolutionEvent['eventType'], summary: string) {
    this.memory.knowledgeVersion = (this.memory.knowledgeVersion || 1) + 1;
    const evt: BrainEvolutionEvent = {
      id: `evo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      version: this.memory.knowledgeVersion,
      eventType,
      summary,
      timestamp: new Date().toISOString()
    };
    this.memory.evolutionLog = [evt, ...(this.memory.evolutionLog || [])].slice(0, 120);
  }

  private buildColumnSignature(columns: string[]): string {
    return columns
      .map(c => normalizeArabic(c).toLowerCase().trim())
      .filter(Boolean)
      .sort()
      .slice(0, 14)
      .join('|');
  }

  /**
   * 1. التعلم المستمر: تخزين خيارات المستخدم في مطابقة الأعمدة
   */
  learnMapping(sourceColumn: string, targetField: string) {
    const key = normalizeArabic(sourceColumn).toLowerCase();
    if (!key) return;
    const isNew = !this.memory.mappings[key];
    if (isNew) {
      this.memory.mappings[key] = {
        source: sourceColumn,
        target: targetField,
        frequency: 0,
        lastUsed: new Date().toISOString()
      };
    }
    this.memory.mappings[key].frequency += 1;
    this.memory.mappings[key].target = targetField;
    this.memory.mappings[key].lastUsed = new Date().toISOString();
    if (isNew || this.memory.mappings[key].frequency === 2) {
      this.recordEvolutionInternal('mapping_learned', `تعلم ربط العمود "${sourceColumn}" بالحقل [${targetField}]`);
    }
    this.save();
  }

  /**
   * التعلم من توجيه الملف الكامل وبصمة أعمدته لتصنيف الملفات المشابهة مستقبلاً بدقة
   */
  learnFileClassification(fileName: string, columns: string[], targetCategory: string) {
    const sigKey = this.buildColumnSignature(columns);
    if (sigKey) {
      const prev = this.memory.fileSignatures[sigKey];
      this.memory.fileSignatures[sigKey] = {
        signatureKey: sigKey,
        sampleFileName: fileName,
        columns: columns.slice(0, 14),
        category: targetCategory,
        count: (prev?.count || 0) + 1,
        lastUsed: new Date().toISOString()
      };
      if (!prev) {
        this.recordEvolutionInternal(
          'classification_learned',
          `حفظ بصمة ملف "${fileName}" وتوجيهها لوحدة [${CATEGORY_TO_AR_LABEL[targetCategory] || targetCategory}]`
        );
      }
    }

    const tokens = normalizeArabic(fileName.replace(/\.[^.]+$/, ''))
      .toLowerCase()
      .split(/[\s\-_]+/)
      .filter(t => t.length >= 3);
    tokens.forEach(token => {
      const patKey = `tok_${token}`;
      const existing = this.memory.documentPatterns[patKey];
      this.memory.documentPatterns[patKey] = {
        category: targetCategory,
        count: (existing?.count || 0) + 1
      };
    });

    this.save();
  }

  /**
   * حفظ تعليمات وتوجيه مخصصة من الضابط لتوجيه قارئ الملفات مستقبلاً
   */
  learnCustomInstruction(
    instructionText: string,
    keywordsInput: string,
    targetCategory: string,
    ruleType: BrainRuleType = 'routing'
  ): CustomReaderInstruction {
    const cleanKeywords = keywordsInput
      .split(/[،,;|\n]+/)
      .map(k => normalizeArabic(k).toLowerCase().trim())
      .filter(k => k.length >= 2);

    const resolvedKeywords = cleanKeywords.length > 0 ? cleanKeywords : [normalizeArabic(instructionText).toLowerCase().slice(0, 24)];
    const nowIso = new Date().toISOString();
    const ruleId = `inst-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    const newRule: CustomReaderInstruction = {
      id: ruleId,
      instructionText: cleanArabicText(instructionText),
      keywords: resolvedKeywords,
      targetCategory,
      createdAt: nowIso
    };

    const fullRule: BrainKnowledgeRule = {
      id: ruleId,
      instructionText: cleanArabicText(instructionText),
      keywords: resolvedKeywords,
      targetCategory,
      ruleType,
      isFoundational: false,
      enabled: true,
      hits: 0,
      confidence: 96,
      createdAt: nowIso,
      updatedAt: nowIso
    };

    this.memory.customInstructions = [newRule, ...(this.memory.customInstructions || [])].slice(0, 80);
    this.memory.knowledgeRules = [fullRule, ...(this.memory.knowledgeRules || [])];
    this.recordEvolutionInternal(
      'rule_learned',
      `إضافة قاعدة ذكية جديدة: "${newRule.instructionText}" ← [${CATEGORY_TO_AR_LABEL[targetCategory] || targetCategory}]`
    );
    this.save();
    return newRule;
  }

  getCustomInstructions(): CustomReaderInstruction[] {
    return this.memory.customInstructions || [];
  }

  removeCustomInstruction(id: string): CustomReaderInstruction[] {
    this.memory.customInstructions = (this.memory.customInstructions || []).filter(i => i.id !== id);
    this.memory.knowledgeRules = (this.memory.knowledgeRules || []).filter(r => r.id !== id || r.isFoundational);
    this.save();
    return this.memory.customInstructions;
  }

  getAllKnowledgeRules(): BrainKnowledgeRule[] {
    return this.memory.knowledgeRules || [];
  }

  toggleKnowledgeRule(ruleId: string): BrainKnowledgeRule[] {
    this.memory.knowledgeRules = (this.memory.knowledgeRules || []).map(r => {
      if (r.id === ruleId) {
        const nextEnabled = !r.enabled;
        this.recordEvolutionInternal('rule_toggled', `${nextEnabled ? 'تفعيل' : 'تعطيل'} القاعدة: ${r.instructionText.slice(0, 60)}`);
        return { ...r, enabled: nextEnabled, updatedAt: new Date().toISOString() };
      }
      return r;
    });
    this.save();
    return this.memory.knowledgeRules;
  }

  deleteKnowledgeRule(ruleId: string): BrainKnowledgeRule[] {
    this.memory.knowledgeRules = (this.memory.knowledgeRules || []).filter(r => r.id !== ruleId || r.isFoundational);
    this.memory.customInstructions = (this.memory.customInstructions || []).filter(i => i.id !== ruleId);
    this.save();
    return this.memory.knowledgeRules;
  }

  getLearnedFacts(): LearnedKnowledgeFact[] {
    return this.memory.learnedFacts || [];
  }

  learnFact(params: {
    topic: string;
    content: string;
    sourceTerm?: string;
    translatedTerm?: string;
    targetCategory?: string;
    tags?: string[];
  }): LearnedKnowledgeFact {
    const nowIso = new Date().toISOString();
    const existingIdx = (this.memory.learnedFacts || []).findIndex(
      f =>
        normalizeArabic(f.topic).toLowerCase() === normalizeArabic(params.topic).toLowerCase() ||
        (params.sourceTerm && f.sourceTerm && f.sourceTerm.toLowerCase() === params.sourceTerm.toLowerCase())
    );

    if (existingIdx >= 0) {
      const existing = this.memory.learnedFacts[existingIdx];
      const updated: LearnedKnowledgeFact = {
        ...existing,
        content: cleanArabicText(params.content),
        sourceTerm: params.sourceTerm ?? existing.sourceTerm,
        translatedTerm: params.translatedTerm ?? existing.translatedTerm,
        targetCategory: params.targetCategory ?? existing.targetCategory,
        tags: Array.from(new Set([...(existing.tags || []), ...(params.tags || [])])),
        hits: existing.hits + 1,
        updatedAt: nowIso
      };
      this.memory.learnedFacts[existingIdx] = updated;
      this.recordEvolutionInternal('fact_learned', `تحديث معرفة مكتسبة: "${updated.topic}"`);
      this.save();
      return updated;
    }

    const fact: LearnedKnowledgeFact = {
      id: `fact-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      topic: cleanArabicText(params.topic),
      content: cleanArabicText(params.content),
      sourceTerm: params.sourceTerm?.trim() || undefined,
      translatedTerm: params.translatedTerm ? cleanArabicText(params.translatedTerm) : undefined,
      targetCategory: params.targetCategory,
      tags: params.tags || ['معلومة_مكتسبة'],
      hits: 1,
      createdAt: nowIso,
      updatedAt: nowIso
    };
    this.memory.learnedFacts = [fact, ...(this.memory.learnedFacts || [])].slice(0, 200);
    this.recordEvolutionInternal('fact_learned', `اكتساب حقيقة/ترجمة جديدة: "${fact.topic}"`);
    this.save();
    return fact;
  }

  deleteFact(factId: string): LearnedKnowledgeFact[] {
    this.memory.learnedFacts = (this.memory.learnedFacts || []).filter(f => f.id !== factId);
    this.save();
    return this.memory.learnedFacts;
  }

  getEvolutionLog(): BrainEvolutionEvent[] {
    return this.memory.evolutionLog || [];
  }

  getChatHistory(): BrainChatMessage[] {
    return this.memory.conversations || [];
  }

  appendChatMessage(msg: BrainChatMessage): BrainChatMessage[] {
    this.memory.conversations = [...(this.memory.conversations || []), msg].slice(-80);
    this.save({ silentEvent: true });
    return this.memory.conversations;
  }

  markChatProposalSaved(msgId: string, kind: 'rule' | 'fact'): BrainChatMessage[] {
    this.memory.conversations = (this.memory.conversations || []).map(m => {
      if (m.id !== msgId) return m;
      if (kind === 'rule' && m.learnedRuleProposal) {
        return { ...m, learnedRuleProposal: { ...m.learnedRuleProposal, saved: true } };
      }
      if (kind === 'fact' && m.learnedFactProposal) {
        return { ...m, learnedFactProposal: { ...m.learnedFactProposal, saved: true } };
      }
      return m;
    });
    this.save({ silentEvent: true });
    return this.memory.conversations;
  }

  updateBatchMessageAnalyses(msgId: string, batchAnalyses: BrainBatchFileAnalysis[]): BrainChatMessage[] {
    this.memory.conversations = (this.memory.conversations || []).map(m =>
      m.id === msgId ? { ...m, batchAnalyses } : m
    );
    this.save({ silentEvent: true });
    return this.memory.conversations;
  }

  clearChatHistory(): BrainChatMessage[] {
    this.memory.conversations = [];
    this.save({ silentEvent: true });
    return [];
  }

  getBrainStats() {
    const customColumnCount = Object.values(this.memory.mappings).filter(m => m.frequency > 1).length;
    const rules = this.memory.knowledgeRules || [];
    const foundationalRulesCount = rules.filter(r => r.isFoundational).length;
    const learnedRulesCount = rules.filter(r => !r.isFoundational).length;
    const factsCount = (this.memory.learnedFacts || []).length;
    const hwCount = Object.keys(this.memory.handwritingLexicon || {}).length;
    const sigCount = Object.keys(this.memory.fileSignatures || {}).length;
    const maturityScore = Math.min(
      100,
      45 + learnedRulesCount * 4 + customColumnCount * 2 + Math.min(25, hwCount * 2) + Math.min(15, factsCount * 2) + Math.min(15, sigCount * 3)
    );
    return {
      knowledgeVersion: this.memory.knowledgeVersion || 1,
      totalKnownColumns: Object.keys(this.memory.mappings).length,
      userLearnedColumns: customColumnCount,
      learnedFileSignatures: sigCount,
      customInstructionsCount: (this.memory.customInstructions || []).length,
      foundationalRulesCount,
      learnedRulesCount,
      totalRulesCount: rules.length,
      factsCount,
      conversationsCount: (this.memory.conversations || []).length,
      evolutionEventsCount: (this.memory.evolutionLog || []).length,
      learnedHandwritingTerms: hwCount,
      learnedFieldCues: Object.keys(this.memory.handwrittenFieldCues || {}).length,
      maturityScore
    };
  }

  getHandwritingLexicon(limit = 40): HandwritingCorrectionEntry[] {
    return Object.values(this.memory.handwritingLexicon || {})
      .sort((a, b) => b.hits - a.hits || b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, limit);
  }

  removeHandwritingLexiconEntry(normalizedKey: string): HandwritingCorrectionEntry[] {
    if (this.memory.handwritingLexicon?.[normalizedKey]) {
      delete this.memory.handwritingLexicon[normalizedKey];
      this.save();
    }
    return this.getHandwritingLexicon();
  }

  /**
   * تصدير واستيراد ومزامنة قاعدة بيانات الدماغ
   */
  exportBrainDatabaseJson(): string {
    return JSON.stringify(this.memory, null, 2);
  }

  importBrainDatabaseJson(rawJson: string): { ok: boolean; importedVersion?: number; error?: string } {
    try {
      const incoming = JSON.parse(rawJson) as Partial<BrainMemory>;
      if (!incoming || typeof incoming !== 'object') {
        return { ok: false, error: 'صيغة ملف قاعدة بيانات الدماغ غير صالحة' };
      }
      this.mergeRemoteBrainSnapshot(incoming);
      return { ok: true, importedVersion: this.memory.knowledgeVersion };
    } catch (e: any) {
      return { ok: false, error: e?.message || 'فشل قراءة ملف JSON' };
    }
  }

  getBrainSnapshotForCloud(): {
    knowledgeVersion: number;
    rules: BrainKnowledgeRule[];
    snapshotPayload: Record<string, any>;
  } {
    return {
      knowledgeVersion: this.memory.knowledgeVersion || 1,
      rules: this.memory.knowledgeRules || [],
      snapshotPayload: {
        knowledgeVersion: this.memory.knowledgeVersion || 1,
        mappings: this.memory.mappings,
        documentPatterns: this.memory.documentPatterns,
        fileSignatures: this.memory.fileSignatures,
        customInstructions: this.memory.customInstructions,
        learnedFacts: this.memory.learnedFacts,
        handwritingLexicon: this.memory.handwritingLexicon,
        handwrittenFieldCues: this.memory.handwrittenFieldCues,
        evolutionLog: (this.memory.evolutionLog || []).slice(0, 60),
        conversations: (this.memory.conversations || []).slice(-30)
      }
    };
  }

  mergeRemoteBrainSnapshot(remote: Partial<BrainMemory>, remoteRules?: BrainKnowledgeRule[]): boolean {
    let changed = false;
    if (remote.mappings) {
      for (const [k, v] of Object.entries(remote.mappings)) {
        const cur = this.memory.mappings[k];
        if (!cur || (v.frequency || 0) > cur.frequency) {
          this.memory.mappings[k] = v;
          changed = true;
        }
      }
    }
    if (remote.fileSignatures) {
      for (const [k, v] of Object.entries(remote.fileSignatures)) {
        const cur = this.memory.fileSignatures[k];
        if (!cur || (v.count || 0) > cur.count) {
          this.memory.fileSignatures[k] = v;
          changed = true;
        }
      }
    }
    if (remote.handwritingLexicon) {
      for (const [k, v] of Object.entries(remote.handwritingLexicon)) {
        const cur = this.memory.handwritingLexicon[k];
        if (!cur || (v.hits || 0) > cur.hits) {
          this.memory.handwritingLexicon[k] = v;
          changed = true;
        }
      }
    }
    if (Array.isArray(remote.learnedFacts)) {
      const byId = new Map(this.memory.learnedFacts.map(f => [f.id, f]));
      remote.learnedFacts.forEach(rf => {
        if (rf && rf.id && !byId.has(rf.id)) {
          byId.set(rf.id, rf);
          changed = true;
        }
      });
      this.memory.learnedFacts = Array.from(byId.values()).slice(0, 200);
    }
    const rulesSource = remoteRules || remote.knowledgeRules || [];
    if (Array.isArray(rulesSource) && rulesSource.length > 0) {
      const byRuleId = new Map(this.memory.knowledgeRules.map(r => [r.id, r]));
      rulesSource.forEach(rr => {
        if (rr && rr.id) {
          const existing = byRuleId.get(rr.id);
          if (!existing || (rr.updatedAt || '') > (existing.updatedAt || '')) {
            byRuleId.set(rr.id, rr);
            changed = true;
          }
        }
      });
      this.memory.knowledgeRules = Array.from(byRuleId.values());
    }
    if (typeof remote.knowledgeVersion === 'number' && remote.knowledgeVersion > this.memory.knowledgeVersion) {
      this.memory.knowledgeVersion = remote.knowledgeVersion;
      changed = true;
    }
    if (changed) {
      this.recordEvolutionInternal('cloud_sync', 'دمج وتحديث المعرفة السحابية لقاعدة بيانات الدماغ من Firebase.');
      this.save();
    }
    return changed;
  }

  buildBrainSystemContext(): string {
    const activeRules = (this.memory.knowledgeRules || [])
      .filter(r => r.enabled)
      .slice(0, 18)
      .map(r => `- [${r.ruleType} -> ${r.targetCategory}]: ${r.instructionText} (كلمات: ${r.keywords.join(', ')})`);
    const topFacts = (this.memory.learnedFacts || [])
      .slice(0, 12)
      .map(f => `- ${f.topic}: ${f.content}${f.sourceTerm ? ` [${f.sourceTerm} = ${f.translatedTerm}]` : ''}`);
    const topHw = this.getHandwritingLexicon(12).map(h => `"${h.rawPattern}"->"${h.correctedText}"`);
    return [
      `إصدار الدماغ: v${this.memory.knowledgeVersion} | إجمالي الأعمدة المتعلَّمة: ${Object.keys(this.memory.mappings).length}`,
      `القواعد الفعّالة في قاعدة بيانات الدماغ:\n${activeRules.join('\n')}`,
      topFacts.length > 0 ? `الحقائق والمصطلحات المكتسبة:\n${topFacts.join('\n')}` : '',
      topHw.length > 0 ? `تصحيحات خط اليد المكتسبة: ${topHw.join('، ')}` : ''
    ].filter(Boolean).join('\n\n');
  }

  /**
   * 2. التنبؤ بالذكاء المحلي: اقتراح الحقل بناءً على الخبرة السابقة
   */
  predictField(columnName: string): string | null {
    const key = normalizeArabic(columnName).toLowerCase().trim();
    if (!key) return null;

    if (this.memory.mappings[key] && this.memory.mappings[key].frequency > 0) {
      return this.memory.mappings[key].target;
    }

    if (key.length < 3) {
      return null;
    }

    for (const [learnedKey, mapping] of Object.entries(this.memory.mappings)) {
      if (learnedKey.length < 3) continue;
      if (key.includes(learnedKey) || learnedKey.includes(key)) {
        return mapping.target;
      }
    }

    return null;
  }

  /**
   * 3. معالجة الصور المحلية (OCR) بدون إنترنت
   */
  async extractTextFromImage(imagePath: string, onProgress?: (p: number) => void): Promise<string> {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return '';
    }
    let worker: Tesseract.Worker | null = null;
    try {
      const workerPromise = Tesseract.createWorker('ara+eng', 1, {
        logger: m => {
          if (m.status === 'recognizing text' && onProgress) {
            onProgress(Math.round(m.progress * 100));
          }
        }
      });
      worker = await Promise.race([
        workerPromise,
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('OCR_OFFLINE_TIMEOUT')), 7000))
      ]);

      const {
        data: { text }
      } = await worker.recognize(imagePath);
      await worker.terminate();
      worker = null;
      return text;
    } catch (err) {
      console.warn('Local OCR fallback active:', err);
      if (worker) {
        try {
          await (worker as any).terminate();
        } catch {
          // ignore
        }
      }
      return '';
    }
  }

  /**
   * 4. التصنيف الذكي المحلي بناءً على محتوى الملف + التعليمات المكتسبة + بصمات الأعمدة
   */
  classifyContent(
    text: string,
    fileName: string,
    columns: string[] = []
  ): { category: string; confidence: number; learnedFromMemory: boolean; matchedInstructionLabel?: string } {
    const content = normalizeArabic(`${text} ${fileName} ${columns.join(' ')}`).toLowerCase();

    // أولاً: فحص القواعد الفعّالة في قاعدة بيانات الدماغ (المخصصة + التأسيسية)
    const activeRoutingRules = (this.memory.knowledgeRules || []).filter(
      r => r.enabled && r.ruleType === 'routing' && r.targetCategory && r.targetCategory !== 'validation_gate'
    );
    // Custom user-taught rules take priority before foundational seed rules
    const orderedRules = [
      ...activeRoutingRules.filter(r => !r.isFoundational),
      ...activeRoutingRules.filter(r => r.isFoundational)
    ];

    for (const rule of orderedRules) {
      const matchedCount = rule.keywords.filter(kw => kw && content.includes(normalizeArabic(kw).toLowerCase())).length;
      const threshold = rule.isFoundational ? 2 : 1;
      if (matchedCount >= threshold) {
        rule.hits = (rule.hits || 0) + 1;
        this.save({ silentEvent: true });
        return {
          category: rule.targetCategory,
          confidence: rule.isFoundational ? Math.min(97, 88 + matchedCount * 3) : 98,
          learnedFromMemory: !rule.isFoundational,
          matchedInstructionLabel: rule.instructionText
        };
      }
    }

    for (const inst of this.memory.customInstructions || []) {
      const matched = inst.keywords.some(kw => kw && content.includes(kw));
      if (matched) {
        return {
          category: inst.targetCategory,
          confidence: 98,
          learnedFromMemory: true,
          matchedInstructionLabel: inst.instructionText
        };
      }
    }

    // ثانياً: فحص بصمة الأعمدة المتعلمة مسبقاً
    if (columns.length > 0) {
      const sigKey = this.buildColumnSignature(columns);
      const exactSig = this.memory.fileSignatures[sigKey];
      if (exactSig) {
        return {
          category: exactSig.category,
          confidence: Math.min(90 + exactSig.count * 2, 99),
          learnedFromMemory: true
        };
      }
    }

    // ثالثاً: تصنيف الأنماط المتقدمة
    const weights: Record<string, string[]> = {
      traveler: ['مسافر', 'جواز', 'اسم الجواز', 'حاله التاشيره', 'سبب الارتجاع', 'اسم الوكاله', 'ت الخروج', 'تاريخ الميلاد', 'مؤشر', 'مرتجع', 'passport'],
      visa: ['مذكره خارجيه', 'وزاره الخارجيه', 'مانيفست', 'منظمه', 'بعثه دبلوماسيه', 'اطباء بلا حدود', 'إيكو', 'msf', 'msfb', 'echo', 'manifest', 'mofa', 'unhcr', 'uno132h', 'air-tec', 'unhas', 'freight manifest', 'yemen passenger manifest', 'callsign', 'awb#'],
      foreigner: ['وافد', 'اقامه', 'رقم الاقامه', 'الكفيل', 'جهه العمل', 'صلاحيه الاقامه', 'عمال اجانب', 'foreigner', 'residency', 'employer'],
      report: ['بلاغ', 'شكوى', 'قضيه', 'تحقيق', 'تعميم', 'مطلوب امنيا', 'report', 'wanted'],
      seizure: ['مضبوطات', 'جواز مضبوط', 'محتجز', 'مصادره', 'اشتباه تزوير', 'محضر ضبط', 'يسلح', 'استلمت الجوازين', 'seizure', 'confiscated'],
      migrant: ['مهاجر', 'تسلل', 'ايواء', 'ترحيل', 'غير شرعي', 'migrant', 'infiltration'],
      refugee: ['لاجئ', 'مفوضيه', 'لجوء', 'unhcr', 'refugee'],
      permit: ['تصريح تنقل', 'تصريح مرور', 'خط السير', 'نقاط التفتيش', 'مرافقه امنيه', 'امر مهمه', 'permit', 'delegation', 'route'],
      correspondence: ['طلب تسليم جواز', 'طلب تسليم جوازات', 'مذكره رسميه', 'اقرار استلام', 'استلمت الجواز الاصل', 'نرجو التكرم بالافراج', 'correspondence', 'handover']
    };

    let bestCategory = 'traveler';
    let maxScore = 0;

    for (const [cat, keywords] of Object.entries(weights)) {
      let score = 0;
      keywords.forEach(kw => {
        if (content.includes(normalizeArabic(kw))) score += kw.length > 5 ? 2 : 1;
      });
      if (score > maxScore) {
        maxScore = score;
        bestCategory = cat;
      }
    }

    // دمج أنماط اسم الملف المتعلمة
    let learnedFromMemory = false;
    const fileTokens = normalizeArabic(fileName.replace(/\.[^.]+$/, ''))
      .toLowerCase()
      .split(/[\s\-_]+/)
      .filter(t => t.length >= 3);
    for (const tok of fileTokens) {
      const mem = this.memory.documentPatterns[`tok_${tok}`];
      if (mem && mem.count >= 2 && maxScore < 4) {
        bestCategory = mem.category;
        learnedFromMemory = true;
        break;
      }
    }

    const fileExt = fileName.split('.').pop()?.toLowerCase() || '';
    const patternKey = `${fileExt}_${bestCategory}`;
    this.memory.documentPatterns[patternKey] = {
      category: bestCategory,
      count: (this.memory.documentPatterns[patternKey]?.count || 0) + 1
    };
    this.save();

    return {
      category: bestCategory,
      confidence: Math.min(Math.max(maxScore * 12, 72), 96),
      learnedFromMemory
    };
  }

  /**
   * 5. مترجم ميداني محلي (إنجليزي <-> عربي) بدون إنترنت
   */
  translateTermOffline(rawText?: string): string {
    if (!rawText) return '';
    const trimmed = cleanArabicText(String(rawText));
    if (!trimmed) return '';

    const lower = trimmed.toLowerCase();

    // فحص الحقائق والترجمات المكتسبة من المستخدم أولاً
    for (const fact of this.memory.learnedFacts || []) {
      if (fact.sourceTerm && fact.translatedTerm && fact.sourceTerm.toLowerCase() === lower) {
        return fact.translatedTerm;
      }
    }

    if (EN_TO_AR_DICTIONARY[lower]) {
      return EN_TO_AR_DICTIONARY[lower];
    }

    // ترجمة جزئية للجمل الإنجليزية المختلطة
    let translated = trimmed;
    let hasMatch = false;

    for (const fact of this.memory.learnedFacts || []) {
      if (fact.sourceTerm && fact.translatedTerm && lower.includes(fact.sourceTerm.toLowerCase())) {
        const regex = new RegExp(`\\b${fact.sourceTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi');
        if (regex.test(translated)) {
          translated = translated.replace(regex, fact.translatedTerm);
          hasMatch = true;
        }
      }
    }

    const sortedKeys = Object.keys(EN_TO_AR_DICTIONARY).sort((a, b) => b.length - a.length);
    for (const enKey of sortedKeys) {
      if (lower.includes(enKey)) {
        const regex = new RegExp(`\\b${enKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi');
        if (regex.test(translated)) {
          translated = translated.replace(regex, EN_TO_AR_DICTIONARY[enKey]);
          hasMatch = true;
        }
      }
    }

    if (hasMatch) return translated;
    return trimmed;
  }

  /**
   * ترجمة سجل مستخرج كامل للعربية وإرجاع أهم الحقول المترجمة
   */
  translateRecordToArabic(record: Record<string, any>): { fieldLabel: string; original: string; translatedAr: string }[] {
    if (!record) return [];
    const checks: [string, any][] = [
      ['الجنسية / البلد', record.country || record.nationality],
      ['الجهة / المنظمة', record.agency || record.organization],
      ['التأشيرة / الغرض', record.visaType || record.visitReason],
      ['المهنة / الصفة', record.profession],
      ['المنفذ / الموقع', record.center || record.destination || record.workLocation],
      ['الحالة', record.status || (record.travelAllowed === 'لا' ? 'ممنوع' : '')]
    ];

    const pairs: { fieldLabel: string; original: string; translatedAr: string }[] = [];
    checks.forEach(([label, val]) => {
      if (!val) return;
      const orig = String(val).trim();
      if (!orig) return;
      const tr = this.translateTermOffline(orig);
      pairs.push({
        fieldLabel: label,
        original: orig,
        translatedAr: tr
      });
    });
    return pairs;
  }

  /**
   * 6. محلل، ملخّص، وموجّه ذكي متعدد الوجهات للكشوفات والوثائق المستوردة (محلي 100%)
   */
  analyzeAndSummarizeDocument(
    fileName: string,
    textContent: string,
    records: any[] = [],
    columns: string[] = [],
    suggestedCategoryOverride?: string
  ): DocumentInsightSummary {
    const classRes = this.classifyContent(textContent, fileName, columns);
    const primaryCategory = suggestedCategoryOverride || classRes.category || 'traveler';

    const agencyCounts = new Map<string, number>();
    const natCounts = new Map<string, number>();
    const reasonCounts = new Map<string, number>();

    let issuedCount = 0;
    let returnedCount = 0;
    let allowedCount = 0;
    let bannedCount = 0;
    let minDate = '';
    let maxDate = '';

    const sampleLimit = records.length;
    for (let i = 0; i < sampleLimit; i++) {
      const r = records[i];
      const agency = cleanArabicText(String(r.agency || r.organization || ''));
      if (agency && agency !== '-' && agency !== 'غير محدد') {
        agencyCounts.set(agency, (agencyCounts.get(agency) || 0) + 1);
      }

      const nat = cleanArabicText(String(r.country || r.nationality || ''));
      if (nat && nat !== '-') {
        const translatedNat = this.translateTermOffline(nat);
        natCounts.set(translatedNat, (natCounts.get(translatedNat) || 0) + 1);
      }

      const stat = normalizeArabic(String(r.status || ''));
      if (stat.includes('مؤشر') || stat.includes('صادر') || stat.includes('issued')) {
        issuedCount++;
      } else if (stat.includes('مرتجع') || stat.includes('returned')) {
        returnedCount++;
      }

      if (r.travelAllowed === 'لا' || stat.includes('ممنوع') || stat.includes('حظر') || stat.includes('مرفوض')) {
        bannedCount++;
      } else {
        allowedCount++;
      }

      const rr = cleanArabicText(String(r.returnReason || ''));
      if (rr && rr !== '-') {
        reasonCounts.set(rr, (reasonCounts.get(rr) || 0) + 1);
      }

      const d = String(r.exitDate || r.receiveDate || r.memoDate || '').trim();
      if (/^\d{4}-\d{2}-\d{2}/.test(d)) {
        const isoDay = d.slice(0, 10);
        if (!minDate || isoDay < minDate) minDate = isoDay;
        if (!maxDate || isoDay > maxDate) maxDate = isoDay;
      }
    }

    const topAgencies = Array.from(agencyCounts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    const topNationalities = Array.from(natCounts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    const topReturnReasons = Array.from(reasonCounts.entries())
      .map(([reason, count]) => ({ reason, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 4);

    // تحديد نوع الوثيقة (Archetype)
    const lowerAll = normalizeArabic(`${fileName} ${columns.join(' ')} ${(textContent || '').slice(0, 1500)}`).toLowerCase();
    let documentArchetype = 'كشف بيانات إدارية وحدودية';
    if (lowerAll.includes('السفاره') || (lowerAll.includes('التاشيره') && lowerAll.includes('الوكاله'))) {
      documentArchetype = 'كشف الجوازات والتأشيرات الخارجة من السفارة وربط الوكالات';
    } else if (lowerAll.includes('freight manifest') || (lowerAll.includes('cargo') && lowerAll.includes('awb#'))) {
      documentArchetype = 'مانيفست شحن جوي / طرود وبضائع إغاثية (طيران أممي/إنساني)';
    } else if (lowerAll.includes('manifest') || lowerAll.includes('flight') || lowerAll.includes('طيران') || lowerAll.includes('uno132h')) {
      documentArchetype = 'مانيفست رحلة جوية / نقل كوادر منظمات دولية وشحن جوي';
    } else if (primaryCategory === 'visa') {
      documentArchetype = 'مذكرة وزارة الخارجية وتأشيرات بعثات/منظمات';
    } else if (primaryCategory === 'seizure') {
      documentArchetype = 'محضر ضبط جوازات سفر وحرز أمني';
    } else if (primaryCategory === 'foreigner') {
      documentArchetype = 'كشف إقامات وعمال أجانب ووافدين';
    } else if (primaryCategory === 'correspondence') {
      documentArchetype = 'مذكرة رسمية / طلب تسليم جوازات أو إقرار استلام ومرفقات';
    } else if (primaryCategory === 'permit') {
      documentArchetype = 'نموذج طلب تصريح تنقل ووفود ميدانية';
    } else if (primaryCategory === 'report') {
      documentArchetype = 'بلاغ ضبط وتعميم أمني';
    } else if (records.length > 0) {
      documentArchetype = 'كشف مسافرين وحركة منافذ';
    }

    // اقتراح وجهات ثانوية ذكية بناءً على المحتوى
    const secondaryDestinations: SecondaryDestinationSuggestion[] = [];
    if (topAgencies.length > 0 && primaryCategory === 'traveler') {
      secondaryDestinations.push({
        category: 'companies',
        label: `سجل وكالات ومكاتب السفر (${agencyCounts.size} وكالة مكتشفة)`,
        reason: 'سيتم ربط كل تأشيرة وجواز تلقائياً بملف الوكالة المصدرة وإدراج الوكالات الجديدة آلياً.'
      });
    }
    if (returnedCount > 0 || bannedCount > 0) {
      secondaryDestinations.push({
        category: 'vetting',
        label: `المباينة والتحقق الأمني (${returnedCount} مرتجع / ${bannedCount} قيد حظر)`,
        reason: 'يوصى بمراجعة حالات الإرتجاع وأسبابها في شاشة المباينة وتقارير الشهر.'
      });
    }
    if (lowerAll.includes('تصريح') && primaryCategory !== 'permit') {
      secondaryDestinations.push({
        category: 'permit',
        label: 'وحدة تصاريح التنقل والأماكن',
        reason: 'رصدت كلمات دالة على تصاريح حركة ومناطق إقامة داخلية.'
      });
    }

    // صياغة الملخص التنفيذي العربي الواقعي
    const parts: string[] = [];
    parts.push(`وثيقة مصنفة كـ "${documentArchetype}" تحتوي على (${records.length.toLocaleString()}) سجل مستخرج.`);
    if (minDate && maxDate) {
      parts.push(minDate === maxDate ? `بتاريخ ${minDate}.` : `تغطي الفترة من ${minDate} إلى ${maxDate}.`);
    }
    if (issuedCount > 0 || returnedCount > 0) {
      parts.push(`ملخص التأشيرات: ${issuedCount.toLocaleString()} مؤشر، و ${returnedCount.toLocaleString()} مرتجع.`);
    }
    if (topAgencies.length > 0) {
      parts.push(`أبرز الجهات/الوكالات: ${topAgencies.slice(0, 3).map(a => `${a.name} (${a.count})`).join('، ')}.`);
    }
    if (topNationalities.length > 0) {
      parts.push(`الجنسيات الأعلى: ${topNationalities.slice(0, 3).map(n => `${n.name} (${n.count})`).join('، ')}.`);
    }
    if (topReturnReasons.length > 0) {
      parts.push(`أبرز أسباب الإرتجاع: "${topReturnReasons[0].reason}" (${topReturnReasons[0].count} حالة).`);
    }

    const keyHighlights: string[] = [];
    if (records.length >= 1000) {
      keyHighlights.push(`ملف ضخم (${records.length.toLocaleString()} سجل): مفعل للمعالجة والتوزيع المتقطع غير المجمّد للواجهة.`);
    }
    if (topAgencies.length > 0) {
      keyHighlights.push(`تم كشف ${agencyCounts.size} وكالة سفر/جهة سيتم ربطها تلقائياً عند التوزيع.`);
    }
    if (returnedCount > 0) {
      keyHighlights.push(`يحتوي الكشف على ${returnedCount} معاملة مرتجعة تستوجب أرشفة أسباب الإرتجاع.`);
    }
    if (classRes.matchedInstructionLabel) {
      keyHighlights.push(`تطابق مع قاعدة التوجيه المكتسبة: "${classRes.matchedInstructionLabel}".`);
    }
    if (keyHighlights.length === 0) {
      keyHighlights.push(`التوجيه المقترح: وحدة ${CATEGORY_TO_AR_LABEL[primaryCategory] || primaryCategory} بنسبة ثقة ${classRes.confidence}%.`);
    }

    const arTargetEn = AR_TO_EN_CATEGORY[primaryCategory] || 'Operational Border Registry';
    const translatedSummaryEn =
      `Executive Summary: Classified as [${arTargetEn}] with ${records.length} extracted records` +
      (minDate ? ` (Date span: ${minDate} to ${maxDate || minDate})` : '') +
      `. Issued/Cleared: ${issuedCount || allowedCount}, Returned/Flagged: ${returnedCount + bannedCount}.` +
      (topAgencies.length > 0 ? ` Top Entities: ${topAgencies.slice(0, 2).map(a => a.name).join(', ')}.` : '');

    const translatedSamplePairs = records.length > 0 ? this.translateRecordToArabic(records[0]) : [];

    return {
      documentArchetype,
      executiveSummary: parts.join(' '),
      translatedSummaryEn,
      primaryCategory,
      confidence: classRes.confidence,
      learnedFromMemory: classRes.learnedFromMemory,
      matchedInstructionLabel: classRes.matchedInstructionLabel,
      dateRange: { from: minDate || undefined, to: maxDate || undefined },
      topAgencies,
      topNationalities,
      topReturnReasons,
      keyHighlights,
      secondaryDestinations,
      translatedSamplePairs,
      stats: {
        totalRows: records.length,
        issuedCount,
        returnedCount,
        allowedCount,
        bannedCount
      }
    };
  }

  /**
   * 7. ترتيب المعلومات واستخراج الحقول (Local Entity Extraction)
   */
  extractEntities(text: string): Record<string, string> {
    const entities: Record<string, string> = {};
    const lines = text.split('\n');

    const patterns = {
      idNumber: /[A-Z0-9]{6,10}/i,
      phone: /(77|73|71|70|01)\d{7}/,
      date: /\d{4}[\/-]\d{1,2}[\/-]\d{1,2}/
    };

    lines.forEach(line => {
      Object.entries(patterns).forEach(([key, reg]) => {
        if (!entities[key]) {
          const match = line.match(reg);
          if (match) entities[key] = match[0];
        }
      });
    });

    return entities;
  }

  private levenshteinSimilarity(a: string, b: string): number {
    const s1 = normalizeArabic(toWesternDigits(a)).toLowerCase().trim();
    const s2 = normalizeArabic(toWesternDigits(b)).toLowerCase().trim();
    if (!s1 || !s2) return 0;
    if (s1 === s2) return 1;
    const len1 = s1.length;
    const len2 = s2.length;
    if (Math.abs(len1 - len2) > Math.max(len1, len2) * 0.65) return 0;

    const dp: number[] = Array.from({ length: len2 + 1 }, (_, j) => j);
    for (let i = 1; i <= len1; i++) {
      let prev = dp[0];
      dp[0] = i;
      for (let j = 1; j <= len2; j++) {
        const temp = dp[j];
        const cost = s1[i - 1] === s2[j - 1] ? 0 : 1;
        dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
        prev = temp;
      }
    }
    const maxLen = Math.max(len1, len2);
    return 1 - dp[len2] / maxLen;
  }

  /**
   * 8. التعلم المستمر لتصحيح نصوص خط اليد و OCR
   */
  learnHandwritingCorrection(
    rawValue: string,
    correctedValue: string,
    fieldHint?: string,
    options: { force?: boolean } = {}
  ): number {
    const rawClean = cleanArabicText(toWesternDigits(rawValue || ''));
    const corrClean = cleanArabicText(toWesternDigits(correctedValue || ''));
    if (!rawClean || !corrClean) return 0;
    if (normalizeArabic(rawClean).toLowerCase() === normalizeArabic(corrClean).toLowerCase()) {
      return 0;
    }

    let learnedCount = 0;
    const storeEntry = (fromTxt: string, toTxt: string) => {
      const normKey = normalizeArabic(fromTxt).toLowerCase().trim();
      if (!normKey || normKey.length < 2) return;
      if (normalizeArabic(toTxt).toLowerCase().trim() === normKey) return;
      // Avoid overwriting valid numeric IDs directly in token correction map
      if (/^\d+$/.test(normKey) && fieldHint === 'idNumber') return;

      const existing = this.memory.handwritingLexicon[normKey];
      this.memory.handwritingLexicon[normKey] = {
        rawPattern: fromTxt,
        normalizedPattern: normKey,
        correctedText: toTxt,
        fieldHint: fieldHint || existing?.fieldHint,
        hits: (existing?.hits || 0) + 1,
        updatedAt: new Date().toISOString()
      };
      learnedCount++;
    };

    const sim = this.levenshteinSimilarity(rawClean, corrClean);
    // Token-level alignment when word count matches (e.g. "حمزه عباله على الرضي" -> "حمزه عبدالله علي الرضي")
    const rawTokens = rawClean.split(/\s+/).filter(Boolean);
    const corrTokens = corrClean.split(/\s+/).filter(Boolean);
    if (rawTokens.length === corrTokens.length && rawTokens.length > 0 && rawTokens.length <= 6) {
      for (let i = 0; i < rawTokens.length; i++) {
        const rt = rawTokens[i];
        const ct = corrTokens[i];
        if (normalizeArabic(rt).toLowerCase() === normalizeArabic(ct).toLowerCase()) continue;
        const tokSim = this.levenshteinSimilarity(rt, ct);
        if (options.force || tokSim >= 0.42) {
          storeEntry(rt, ct);
        }
      }
    }

    // Store whole phrase when strongly similar or explicitly forced
    if ((options.force && rawTokens.length <= 6) || (sim >= 0.5 && rawTokens.length >= 2 && rawTokens.length <= 5)) {
      storeEntry(rawClean, corrClean);
    }

    // Limit memory footprint cleanly while preserving top-hit patterns
    const keys = Object.keys(this.memory.handwritingLexicon);
    if (keys.length > 600) {
      const sorted = Object.values(this.memory.handwritingLexicon).sort(
        (a, b) => b.hits - a.hits || b.updatedAt.localeCompare(a.updatedAt)
      );
      const trimmed: Record<string, HandwritingCorrectionEntry> = {};
      sorted.slice(0, 500).forEach(entry => {
        trimmed[entry.normalizedPattern] = entry;
      });
      this.memory.handwritingLexicon = trimmed;
    }

    if (learnedCount > 0) {
      this.save();
    }
    return learnedCount;
  }

  /**
   * تطبيق تصحيحات خط اليد و OCR المتعلمة تلقائياً على النصوص المستخرجة
   */
  applyLearnedHandwritingCorrections(
    rawText: string,
    fieldHint?: string
  ): { text: string; appliedCorrections: Array<{ from: string; to: string }> } {
    const clean = cleanArabicText(toWesternDigits(rawText || ''));
    if (!clean) return { text: '', appliedCorrections: [] };

    const lexicon = this.memory.handwritingLexicon || {};
    const applied: Array<{ from: string; to: string }> = [];

    // 1. Check whole-phrase exact normalized match
    const fullNorm = normalizeArabic(clean).toLowerCase().trim();
    const wholeEntry = lexicon[fullNorm];
    if (wholeEntry && (!fieldHint || !wholeEntry.fieldHint || wholeEntry.fieldHint === fieldHint)) {
      if (wholeEntry.correctedText !== clean) {
        applied.push({ from: clean, to: wholeEntry.correctedText });
      }
      return { text: wholeEntry.correctedText, appliedCorrections: applied };
    }

    // 2. Token-by-token replacement for single-word OCR quirks learned previously
    const tokens = clean.split(/\s+/).filter(Boolean);
    const updatedTokens = tokens.map(tok => {
      const tNorm = normalizeArabic(tok).toLowerCase().trim();
      const entry = lexicon[tNorm];
      if (
        entry &&
        !entry.correctedText.includes(' ') &&
        (!fieldHint || !entry.fieldHint || entry.fieldHint === fieldHint)
      ) {
        if (entry.correctedText !== tok) {
          applied.push({ from: tok, to: entry.correctedText });
        }
        return entry.correctedText;
      }
      return tok;
    });

    return {
      text: cleanArabicText(updatedTokens.join(' ')),
      appliedCorrections: applied
    };
  }

  /**
   * تعلم ربط السياق/البادئة اليدوية بالحقل الصحيح
   */
  learnHandwrittenFieldCue(cueText: string, targetField: string, weight = 1) {
    const cueNorm = normalizeArabic(cleanArabicText(toWesternDigits(cueText || '')))
      .toLowerCase()
      .replace(/[:：\-\.]+/g, '')
      .trim();
    if (!cueNorm || cueNorm.length < 2 || !targetField || targetField === 'ignore') return;

    if (!this.memory.handwrittenFieldCues[cueNorm]) {
      this.memory.handwrittenFieldCues[cueNorm] = {};
    }
    this.memory.handwrittenFieldCues[cueNorm][targetField] =
      (this.memory.handwrittenFieldCues[cueNorm][targetField] || 0) + weight;
    this.save();
  }

  /**
   * التعلم الآلي التلقائي عند مراجعة الضابط لأي سجل مستخرج وتعديله في نافذة المعاينة
   */
  learnFromRecordRevision(originalRecord: Record<string, any>, editedRecord: Record<string, any>): number {
    if (!originalRecord || !editedRecord) return 0;
    let totalLearned = 0;

    const textFields = [
      'fullName',
      'governorate',
      'center',
      'agency',
      'destination',
      'profession',
      'status',
      'returnReason',
      'visitReason',
      'placeOfIssue',
      'country'
    ];

    for (const f of textFields) {
      const oldVal = cleanArabicText(toWesternDigits(String(originalRecord[f] || '')));
      const newVal = cleanArabicText(toWesternDigits(String(editedRecord[f] || '')));
      if (oldVal && newVal && normalizeArabic(oldVal).toLowerCase() !== normalizeArabic(newVal).toLowerCase()) {
        totalLearned += this.learnHandwritingCorrection(oldVal, newVal, f);
      }
    }

    // If user rescued a value into another field (e.g. moved from destination/notes into agency or center)
    const movableFields = ['agency', 'center', 'destination', 'governorate', 'visitReason', 'returnReason'];
    for (const targetField of movableFields) {
      const newValNorm = normalizeArabic(String(editedRecord[targetField] || '')).toLowerCase().trim();
      if (!newValNorm || newValNorm.length < 3) continue;
      const oldTargetNorm = normalizeArabic(String(originalRecord[targetField] || '')).toLowerCase().trim();
      if (oldTargetNorm === newValNorm) continue;

      this.learnHandwrittenFieldCue(newValNorm, targetField, 1);
      totalLearned++;
    }

    return totalLearned;
  }

  /**
   * 9. التنبؤ الذكي بالحقل المناسب عبر فحص العنوان + طبيعة القيم الفعلية (Value-Signature Classifier)
   */
  inferFieldFromValueAndContext(
    labelOrHeader: string,
    sampleValues: any[]
  ): { field: string; confidence: number; reason: string } {
    // A. Check learned cues & explicit mapping first
    const cleanHeader = normalizeArabic(cleanArabicText(toWesternDigits(labelOrHeader || ''))).toLowerCase().replace(/[:：]/g, '').trim();
    if (cleanHeader) {
      const cueWeights = this.memory.handwrittenFieldCues?.[cleanHeader];
      if (cueWeights) {
        const bestCue = Object.entries(cueWeights).sort((a, b) => b[1] - a[1])[0];
        if (bestCue && bestCue[1] >= 1) {
          return { field: bestCue[0], confidence: 0.93, reason: 'متعلم من سياق التوجيه اليدوي' };
        }
      }
    }

    const nonEmpty = sampleValues
      .map(v => cleanArabicText(toWesternDigits(String(v ?? ''))))
      .filter(v => v && v !== '-' && v !== 'لا يوجد');
    if (nonEmpty.length === 0) {
      return { field: 'ignore', confidence: 0, reason: 'قيم فارغة' };
    }

    const headerPred = this.predictField(labelOrHeader);

    const countrySet = new Set(COUNTRIES.map(c => normalizeArabic(c).toLowerCase()));
    const govSet = new Set(YEMEN_GOVERNORATES.map(g => normalizeArabic(g).toLowerCase()));
    const portKeywords = ['الوديعة', 'شحن', 'صرفيت', 'مطار صنعاء', 'مطار عدن', 'مطار سيئون', 'يسلح', 'الراهدة', 'المخا'];

    const scores: Record<string, number> = {
      serialNumber: 0,
      fullName: 0,
      idNumber: 0,
      phone: 0,
      birthDate: 0,
      receiveDate: 0,
      country: 0,
      governorate: 0,
      center: 0,
      agency: 0,
      status: 0,
      gender: 0,
      profession: 0
    };

    for (const val of nonEmpty.slice(0, 25)) {
      const norm = normalizeArabic(val).toLowerCase();
      if (/^\d{1,4}$/.test(val) && Number(val) > 0 && Number(val) <= 9999) {
        scores.serialNumber += 1.5;
      }
      if (/^(?:\+?967)?0?7[01378]\d{7}$/.test(val.replace(/[\s\-]/g, ''))) {
        scores.phone += 3;
      } else if (/^(?:[A-Z]{1,3}\d{5,9}|\d{7,14})$/i.test(val.replace(/[\s\-]/g, '')) && !/^(19|20)\d{6}$/.test(val)) {
        scores.idNumber += 3;
      }
      if (/^\d{4}[-\/]\d{1,2}[-\/]\d{1,2}$/.test(val) || /^\d{1,2}[-\/]\d{1,2}[-\/]\d{4}$/.test(val)) {
        const yrMatch = val.match(/(19|20)\d{2}/);
        const yr = yrMatch ? parseInt(yrMatch[0], 10) : 0;
        if (yr >= 1935 && yr <= 2016) scores.birthDate += 2.8;
        else scores.receiveDate += 2.8;
      }
      if (countrySet.has(norm) || /^(?:يمني|سعودي|مصري|صومالي|اثيوبي|فلبيني|سوداني|اردني)$/.test(norm)) {
        scores.country += 3;
      }
      if (govSet.has(norm)) {
        scores.governorate += 2.5;
      }
      if (portKeywords.some(pk => norm.includes(normalizeArabic(pk)))) {
        scores.center += 2.8;
      }
      if (isAgencyOrOrganizationText(val)) {
        scores.agency += 3;
      }
      if (/^(?:ذكر|أنثى|انثى|male|female|m|f)$/i.test(val)) {
        scores.gender += 3;
      }
      if (/^(?:مؤشر|مرتجع|مسموح|ممنوع|مرفوض|معتمد|مضبوط|ساري|منتهي|جديد|صادر)$/i.test(norm)) {
        scores.status += 2.8;
      }
      if (isStandaloneProfessionOrLocation(val) && !govSet.has(norm) && !countrySet.has(norm)) {
        scores.profession += 2.2;
      }

      // Person name plausibility
      const nameCheck = extractAndValidatePersonName(val, { allowEnglish: true, requireTwoWords: true });
      if (nameCheck.isValid && nameCheck.confidence >= 0.8) {
        scores.fullName += 3.2;
      }
    }

    // Evaluate cue dictionary matches on sample values
    for (const val of nonEmpty.slice(0, 10)) {
      const valNorm = normalizeArabic(val).toLowerCase();
      const cueWeights = this.memory.handwrittenFieldCues?.[valNorm];
      if (cueWeights) {
        for (const [f, w] of Object.entries(cueWeights)) {
          scores[f] = (scores[f] || 0) + Math.min(3, w);
        }
      }
    }

    const bestEntry = Object.entries(scores).sort((a, b) => b[1] - a[1])[0];
    const minNeeded = Math.max(2, nonEmpty.slice(0, 25).length * 0.45);

    if (bestEntry && bestEntry[1] >= minNeeded) {
      const avgConf = Math.min(0.95, 0.55 + bestEntry[1] / (Math.max(1, nonEmpty.slice(0, 25).length) * 3.5));
      return {
        field: bestEntry[0],
        confidence: Number(avgConf.toFixed(2)),
        reason: `اكتشاف تلقائي لنوع المحتوى (${bestEntry[0]})`
      };
    }

    if (headerPred && headerPred !== 'ignore') {
      return { field: headerPred, confidence: 0.78, reason: 'مطابقة عنوان العمود' };
    }

    return { field: 'ignore', confidence: 0.1, reason: 'نمط غير محدد' };
  }

  /**
   * 10. استخلاص السجلات من النصوص المكتوبة بخط اليد أو القوائم غير المهيكلة محلياً
   */
  parseUnstructuredOrHandwrittenLines(rawText: string): {
    records: Record<string, any>[];
    appliedCorrections: Array<{ from: string; to: string }>;
  } {
    const corrRes = this.applyLearnedHandwritingCorrections(rawText);
    const normalizedText = cleanArabicText(toWesternDigits(rawText || ''));
    if (!normalizedText) return { records: [], appliedCorrections: [] };

    const lines = rawText
      .split(/\r?\n/)
      .map(l => this.applyLearnedHandwritingCorrections(l))
      .filter(item => item.text.length >= 3);

    const allApplied: Array<{ from: string; to: string }> = [...corrRes.appliedCorrections];
    lines.forEach(l => allApplied.push(...l.appliedCorrections));

    // Mode A: Key-Value single memo / handwritten slip ("الاسم: ... / الجواز: ... / الوجهة: ...")
    const kvFields: Record<string, string> = {};
    let kvHitCount = 0;

    for (const { text: line } of lines) {
      const kvMatch = line.match(/^([^:：\-\|]{2,28})\s*[:：\-]\s*(.+)$/);
      if (kvMatch) {
        const label = kvMatch[1].trim();
        const val = kvMatch[2].trim();
        if (!val) continue;

        const inferred = this.inferFieldFromValueAndContext(label, [val]);
        const target =
          this.predictField(label) ||
          (inferred.field !== 'ignore' ? inferred.field : '');

        if (target && target !== 'ignore') {
          if (target === 'fullName' || target === 'firstName' || target === 'passportName') {
            const nameRes = extractAndValidatePersonName(val, { allowEnglish: true });
            if (nameRes.isValid) {
              kvFields.fullName = kvFields.fullName ? `${kvFields.fullName} ${nameRes.fullName}` : nameRes.fullName;
              kvHitCount++;
            }
          } else {
            kvFields[target] = val;
            kvHitCount++;
          }
        }
      }
    }

    // Mode B: Line-by-line handwritten list (each line has a name and optional ID/date/destination)
    const listRecords: Record<string, any>[] = [];
    for (const { text: line } of lines) {
      // Skip pure labels or short lines
      if (/^[^:：]{2,22}\s*[:：]\s*$/.test(line)) continue;
      if (/^(?:بسم\s+الله|الموضوع|التاريخ|مذكرة|توقيع|الختم|ملاحظة\s*:)/i.test(line)) continue;

      const idMatch = line.match(/\b([A-Z]{0,2}\d{6,14})\b/i);
      const idNumber = idMatch && !/^(19|20)\d{6}$/.test(idMatch[1]) ? idMatch[1] : '';
      const dateMatch = line.match(/\b(\d{4}[-\/]\d{1,2}[-\/]\d{1,2}|\d{1,2}[-\/]\d{1,2}[-\/]\d{4})\b/);
      const phoneMatch = line.match(/\b((?:\+?967)?0?7[01378]\d{7})\b/);

      let remaining = line;
      if (idNumber) remaining = remaining.replace(idNumber, ' ');
      if (dateMatch) remaining = remaining.replace(dateMatch[0], ' ');
      if (phoneMatch) remaining = remaining.replace(phoneMatch[0], ' ');

      const nameRes = extractAndValidatePersonName(remaining, { allowEnglish: false, requireTwoWords: true });
      if (nameRes.isValid) {
        const leftover = cleanArabicText(
          remaining.replace(nameRes.fullName, ' ').replace(/^\d+[\s\-\.]*/, '')
        );
        listRecords.push({
          fullName: nameRes.fullName,
          firstName: nameRes.firstName,
          secondName: nameRes.secondName,
          thirdName: nameRes.thirdName,
          fourthName: nameRes.fourthName,
          lastName: nameRes.lastName,
          idNumber: idNumber || nameRes.extractedEmbeddedId || '',
          idType: 'جواز',
          phone: phoneMatch ? phoneMatch[1] : '',
          receiveDate: dateMatch ? dateMatch[0].replace(/\//g, '-') : '',
          country: 'اليمن',
          travelAllowed: /ممنوع|مرفوض|حظر|مرتجع|ضبط/.test(line) ? 'لا' : 'نعم',
          status: /مرتجع/.test(line) ? 'مرتجع' : /ممنوع|حظر/.test(line) ? 'ممنوع' : 'مقيد من خط يد',
          additionalInfo: leftover ? `مستخلص يدوي: ${leftover}` : 'مستخلص من نص/خط يد',
          isHandwrittenExtracted: true
        });
      }
    }

    if (listRecords.length >= 2 || (listRecords.length === 1 && kvHitCount < 2)) {
      return { records: listRecords, appliedCorrections: allApplied };
    }

    if (kvHitCount >= 1 && (kvFields.fullName || kvFields.idNumber)) {
      const nameRes = extractAndValidatePersonName(kvFields.fullName || '', { allowEnglish: true });
      return {
        records: [
          {
            fullName: nameRes.fullName,
            firstName: nameRes.firstName,
            secondName: nameRes.secondName,
            thirdName: nameRes.thirdName,
            fourthName: nameRes.fourthName,
            lastName: nameRes.lastName,
            idNumber: kvFields.idNumber || nameRes.extractedEmbeddedId || '',
            idType: 'جواز',
            country: kvFields.country || 'اليمن',
            governorate: kvFields.governorate || '',
            center: kvFields.center || '',
            agency: kvFields.agency || '',
            destination: kvFields.destination || '',
            visitReason: kvFields.visitReason || kvFields.visaType || '',
            profession: kvFields.profession || '',
            phone: kvFields.phone || '',
            birthDate: kvFields.birthDate || '',
            receiveDate: kvFields.receiveDate || kvFields.exitDate || '',
            exitDate: kvFields.exitDate || kvFields.receiveDate || '',
            status: kvFields.status || 'مستخلص من مذكرة يدوية',
            travelAllowed: /ممنوع|مرفوض|حظر|مرتجع/.test(kvFields.status || '') ? 'لا' : 'نعم',
            additionalInfo: kvFields.additionalInfo || '',
            isHandwrittenExtracted: true
          }
        ],
        appliedCorrections: allApplied
      };
    }

    return { records: [], appliedCorrections: allApplied };
  }

  /**
   * 11. محرك المحادثة والاستنتاج المحلي التفاعلي (يعمل محلياً أوفلاين + يدعم التعليم المباشر والتحليل والترجمة)
   */
  answerUserMessageLocally(
    userMessage: string,
    attachment?: {
      fileName?: string;
      textContent?: string;
      records?: Record<string, any>[];
      columns?: string[];
    }
  ): Omit<BrainChatMessage, 'id' | 'role' | 'timestamp'> {
    const cleanMsg = cleanArabicText(toWesternDigits(userMessage || ''));
    const normMsg = normalizeArabic(cleanMsg).toLowerCase();

    // 1) أمر استعراض إحصائيات وقدرات الدماغ
    if (/^(?:ماذا\s+تعلمت|احصائيات|إحصائيات|كم\s+قاعدة|حالة\s+الدماغ|عرض\s+القواعد)/.test(normMsg)) {
      const stats = this.getBrainStats();
      return {
        text: `حالة قاعدة بيانات الدماغ الحالية (الإصدار v${stats.knowledgeVersion}):\n• القواعد التأسيسية: ${stats.foundationalRulesCount} | القواعد المكتسبة منك: ${stats.learnedRulesCount}\n• تطابقات الأعمدة المحفوظة: ${stats.totalKnownColumns} عمود\n• مصطلحات خط اليد المتعلَّمة: ${stats.learnedHandwritingTerms}\n• الحقائق والمصطلحات الميدانية: ${stats.factsCount}\n• مؤشر النضج التراكمي: ${stats.maturityScore}%.\n\nيمكنك تعليمي قاعدة جديدة في أي لحظة بكتابة: "تعلم أن [الكلمة] توضع في قسم [اسم القسم]"، أو لصق أي نص/مذكرة أو رفع ملف لتحليله وترجمته واقتراح مكان حفظه.`,
        mode: 'local'
      };
    }

    // 2) أمر تعليم قاعدة أو ترجمة مباشرة من المحادثة
    const teachMatch = cleanMsg.match(/(?:تعلم|احفظ\s+قاعد[ةه]|اذا\s+وجدت|إذا\s+وجدت|أي\s+ملف\s+فيه)\s+(.+)/i);
    if (teachMatch && !attachment?.textContent && cleanMsg.length < 320) {
      const body = teachMatch[1].trim();
      let detectedCat = 'traveler';
      if (/مضبوط|ضبط|محضر|يسلح|مصادر/.test(normMsg)) detectedCat = 'seizure';
      else if (/خارجيه|مانيفست|msf|منظم|دبلوماس/.test(normMsg)) detectedCat = 'visa';
      else if (/مكاتب|طلب\s+تسليم|اقرار|إقرار/.test(normMsg)) detectedCat = 'correspondence';
      else if (/تصريح|تنقل|خط\s+سير/.test(normMsg)) detectedCat = 'permit';
      else if (/وافد|اقامه|إقامة|كفيل/.test(normMsg)) detectedCat = 'foreigner';
      else if (/لاجئ|unhcr/.test(normMsg)) detectedCat = 'refugee';
      else if (/مهاجر|ترحيل|تسلل/.test(normMsg)) detectedCat = 'migrant';
      else if (/بلاغ|مطلوب|تعميم/.test(normMsg)) detectedCat = 'report';

      // Check translation teaching ("ترجمة X هي Y" or "X تعني Y")
      const trTeach = body.match(/([A-Za-z0-9\-\s]{2,40})\s*(?:تعني|هي|معناها|=)\s*(.+)/i);
      if (trTeach) {
        const src = trTeach[1].trim();
        const trg = trTeach[2].trim();
        const savedFact = this.learnFact({
          topic: `مصطلح: ${src}`,
          content: `تعليم من المحادثة: المصطلح (${src}) يُترجم ويُفسر كـ "${trg}".`,
          sourceTerm: src,
          translatedTerm: trg,
          targetCategory: detectedCat,
          tags: ['ترجمة', 'تعليم_مباشر']
        });
        return {
          text: `تم حفظ هذه الترجمة في قاعدة بيانات الدماغ (الإصدار v${this.memory.knowledgeVersion}):\n"${savedFact.sourceTerm}" ← "${savedFact.translatedTerm}".\nسأستخدمها تلقائياً في الترجمة والتحليل المستقبلي.`,
          learnedFactProposal: {
            topic: savedFact.topic,
            content: savedFact.content,
            sourceTerm: savedFact.sourceTerm,
            translatedTerm: savedFact.translatedTerm,
            tags: savedFact.tags,
            saved: true
          },
          mode: 'local'
        };
      }

      const keywords = body
        .replace(/(?:ضعه|يوضع|يوجه|توجيه|في|قسم|وحدة|المسافرين|المضبوطات|المكاتبات|التصاريح|الخارجية|الوافدين|البلاغات)/gi, ' ')
        .split(/[\s،,;]+/)
        .map(w => w.trim())
        .filter(w => w.length >= 3)
        .slice(0, 6);

      const newRule = this.learnCustomInstruction(body, keywords.join('، ') || body, detectedCat, 'routing');
      return {
        text: `تم استيعاب القاعدة وحفظها في قاعدة بيانات الدماغ الخاصة (الإصدار v${this.memory.knowledgeVersion}):\n• القاعدة: ${newRule.instructionText}\n• الكلمات الدلالية: ${newRule.keywords.join('، ')}\n• القسم المستهدف: ${CATEGORY_TO_AR_LABEL[detectedCat] || detectedCat}`,
        suggestedCategory: detectedCat,
        suggestedModuleLabel: CATEGORY_TO_AR_LABEL[detectedCat] || detectedCat,
        learnedRuleProposal: {
          instructionText: newRule.instructionText,
          keywords: newRule.keywords,
          targetCategory: detectedCat,
          ruleType: 'routing',
          saved: true
        },
        mode: 'local'
      };
    }

    // 3) تحليل ملف مرفق أو نص ملصوق للترجمة والاستخراج واقتراح المكان المناسب
    const combinedText = [attachment?.textContent || '', cleanMsg].filter(Boolean).join('\n');
    const preRecords = attachment?.records && attachment.records.length > 0
      ? attachment.records
      : this.parseUnstructuredOrHandwrittenLines(combinedText).records;

    const entities = this.extractEntities(combinedText);
    const analysis = this.analyzeAndSummarizeDocument(
      attachment?.fileName || 'نص_محادثة.txt',
      combinedText,
      preRecords,
      attachment?.columns || []
    );

    const hasEnglish = /[A-Za-z]{3,}/.test(combinedText);
    const translatedPreview = hasEnglish ? this.translateTermOffline(combinedText.slice(0, 1200)) : undefined;
    const translatedDifferent = translatedPreview && translatedPreview !== cleanArabicText(combinedText.slice(0, 1200));

    const targetLabel = CATEGORY_TO_AR_LABEL[analysis.primaryCategory] || analysis.primaryCategory;
    const replyParts: string[] = [];

    if (attachment?.fileName) {
      replyParts.push(`تم فحص الملف "${attachment.fileName}" بالمحرك المحلي:`);
    } else if (preRecords.length > 0 || entities.idNumber || entities.phone) {
      replyParts.push('تم تحليل النص واستخراج المؤشرات والكيانات التالية:');
    } else {
      replyParts.push('تحليل الدماغ المحلي للرسالة:');
    }

    replyParts.push(`• التصنيف المقترح: [${targetLabel}] (نسبة الثقة: ${analysis.confidence}%).`);
    replyParts.push(`• نوع الوثيقة: ${analysis.documentArchetype}.`);

    if (preRecords.length > 0) {
      replyParts.push(`• تم استخلاص (${preRecords.length}) سجل مكتمل وجاهز للإدراج في وحدة ${targetLabel}.`);
    } else if (entities.idNumber || entities.phone || entities.date) {
      const entityBits = [
        entities.idNumber ? `رقم مرجعي/جواز: ${entities.idNumber}` : '',
        entities.phone ? `هاتف: ${entities.phone}` : '',
        entities.date ? `تاريخ: ${entities.date}` : ''
      ].filter(Boolean);
      if (entityBits.length > 0) {
        replyParts.push(`• الكيانات المرصودة: ${entityBits.join(' | ')}.`);
      }
    }

    if (analysis.secondaryDestinations.length > 0) {
      replyParts.push(`• وجهات ربط إضافية مقترحة: ${analysis.secondaryDestinations.map(d => d.label).join('، ')}.`);
    }

    return {
      text: replyParts.join('\n'),
      translatedText: translatedDifferent ? translatedPreview : undefined,
      suggestedCategory: analysis.primaryCategory,
      suggestedModuleLabel: targetLabel,
      suggestedModuleReason: analysis.executiveSummary,
      extractedRecords: preRecords.slice(0, 50),
      mode: 'local'
    };
  }
}

export const brain = new LocalLearningBrain();
export const appBrain = brain;
