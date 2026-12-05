/**
 * Sovereign Local Intelligence Service (100% Key-Free / Offline-First)
 * Runs all AI classification, OCR, field mapping, conversation, and border geo lookup
 * using the built-in local Sovereign Brain & browser/client engines with ZERO API keys required.
 */

import { brain } from '../lib/LearningBrainService';
import { detectSuggestedDepartment } from '../lib/smartFieldMatcher';
import { mapDepartmentToUnifiedCategory, CATEGORY_LABELS } from '../lib/unifiedImportHub';
import { queryYemenGeoLocally } from '../lib/yemenGeoEngine';
import { runTesseractOcr } from './tesseractOcrService';

export interface ExtractedDocumentData {
  firstName?: string;
  secondName?: string;
  thirdName?: string;
  fourthName?: string;
  lastName?: string;
  fullName?: string;
  passportName?: string;
  passportNumber?: string;
  idNumber?: string;
  nationality?: string;
  gender?: string;
  dateOfBirth?: string;
  governorate?: string;
  profession?: string;
  placeOfIssue?: string;
  issueDate?: string;
  expiryDate?: string;
  visaType?: string;
  additionalInfo?: string;
}

export interface DocumentClassificationResult {
  category: 'traveler' | 'visa' | 'report' | 'seizure' | 'migrant' | 'permit' | 'correspondence';
  confidence: number;
  suggestedModule: string;
  summary: string;
  extractedRecordsCount: number;
  extractedData: {
    fullName?: string;
    idNumber?: string;
    nationality?: string;
    requestNumber?: string;
    notes?: string;
  };
}

export interface SmartMappingItem {
  sourceColumn: string;
  targetField: string;
  confidence: number;
  reason: string;
}

export async function extractDocumentImageWithGemini(
  imageBase64: string,
  _mimeType: string = 'image/jpeg'
): Promise<ExtractedDocumentData> {
  try {
    const res = await runTesseractOcr(imageBase64, undefined, { skipSyntheticFallback: true });
    const t = res.traveler || {};
    return {
      firstName: t.firstName,
      secondName: t.secondName,
      thirdName: t.thirdName,
      fourthName: t.fourthName,
      lastName: t.lastName,
      fullName: [t.firstName, t.secondName, t.thirdName, t.fourthName, t.lastName].filter(Boolean).join(' '),
      passportName: t.passportName,
      passportNumber: t.idNumber,
      idNumber: t.idNumber,
      nationality: t.country,
      gender: t.gender,
      dateOfBirth: t.birthDate,
      governorate: t.governorate,
      profession: t.profession,
      placeOfIssue: t.placeOfIssue,
      issueDate: t.issueDate,
      expiryDate: t.expiryDate,
      visaType: t.visaType,
      additionalInfo: t.additionalInfo,
    };
  } catch {
    return {};
  }
}

export async function scanPassport(imageBase64: string, mimeType: string = 'image/jpeg'): Promise<ExtractedDocumentData> {
  return extractDocumentImageWithGemini(imageBase64, mimeType);
}

export async function classifyDocumentWithGemini(
  textContent: string,
  fileName: string
): Promise<DocumentClassificationResult> {
  const parsedRes = brain.parseUnstructuredOrHandwrittenLines(textContent || '');
  const insight = brain.analyzeAndSummarizeDocument(fileName, textContent || '', parsedRes.records, []);
  const localDept = detectSuggestedDepartment(parsedRes.records as any[], textContent || fileName, []);

  const unifiedCat =
    localDept.suggestedDepartment !== 'travelers'
      ? mapDepartmentToUnifiedCategory(localDept.suggestedDepartment)
      : mapDepartmentToUnifiedCategory(insight.primaryCategory);

  const mappedCat: DocumentClassificationResult['category'] =
    unifiedCat === 'visa' ||
    unifiedCat === 'report' ||
    unifiedCat === 'seizure' ||
    unifiedCat === 'migrant' ||
    unifiedCat === 'permit' ||
    unifiedCat === 'correspondence'
      ? unifiedCat
      : 'traveler';

  const firstRec = parsedRes.records[0] || {};
  return {
    category: mappedCat,
    confidence: Math.min(0.99, Math.max(0.65, (insight.confidence || 75) / 100)),
    suggestedModule: CATEGORY_LABELS[unifiedCat] || 'المسافرين وحركة المنافذ',
    summary: insight.executiveSummary || localDept.reason,
    extractedRecordsCount: parsedRes.records.length,
    extractedData: {
      fullName: firstRec.fullName || '',
      idNumber: firstRec.idNumber || '',
      nationality: firstRec.country || '',
      notes: firstRec.additionalInfo || '',
    },
  };
}

export async function analyzeReport(textContent: string, fileName: string): Promise<DocumentClassificationResult> {
  return classifyDocumentWithGemini(textContent, fileName);
}

export async function generateSmartMappingWithGemini(columns: string[], sampleRows: any[]): Promise<SmartMappingItem[]> {
  return columns.map(col => {
    const sampleValues = (sampleRows || []).map(row => (row && typeof row === 'object' ? row[col] : ''));
    const inferred = brain.inferFieldFromValueAndContext(col, sampleValues);
    return {
      sourceColumn: col,
      targetField: inferred.field,
      confidence: inferred.confidence,
      reason: inferred.reason,
    };
  });
}

export interface AudioTranscriptionResult {
  success: boolean;
  text: string;
  error?: string;
}

export async function transcribeAudioWithGemini(
  _audioBase64: string,
  _mimeType: string = 'audio/webm',
  _contextHint?: string
): Promise<AudioTranscriptionResult> {
  return {
    success: false,
    text: '',
    error: 'يعتمد الإملاء الصوتي مباشرة على محرك المتصفح المدمج دون الحاجة لأي مفتاح خارجي.',
  };
}

export interface MapsGroundingReviewSnippet {
  uri?: string;
  title?: string;
  snippet?: string;
}

export interface MapsGroundingSource {
  title: string;
  uri: string;
  placeId?: string;
  reviewSnippets?: MapsGroundingReviewSnippet[];
}

export interface MapsGroundingResult {
  success: boolean;
  text: string;
  sources: MapsGroundingSource[];
  error?: string;
}

export async function queryMapsGroundingWithGemini(
  query: string,
  coords?: { latitude: number; longitude: number }
): Promise<MapsGroundingResult> {
  return queryYemenGeoLocally(query, coords);
}

export interface BrainChatRequest {
  message: string;
  history?: { role: 'user' | 'assistant'; text: string }[];
  attachmentText?: string;
  attachmentFileName?: string;
  attachmentImageBase64?: string;
  attachmentMimeType?: string;
  attachmentRecords?: Record<string, any>[];
  attachmentColumns?: string[];
  brainContext?: string;
}

export interface BrainChatResponse {
  success: boolean;
  mode: 'gemini' | 'local';
  replyAr: string;
  translatedText?: string;
  suggestedCategory?: string;
  suggestedModuleLabel?: string;
  suggestedModuleReason?: string;
  extractedRecords?: Record<string, any>[];
  learnedRuleProposal?: {
    instructionText: string;
    keywords: string[];
    targetCategory: string;
    ruleType: 'routing' | 'extraction' | 'validation' | 'translation' | 'handwriting';
  };
  learnedFactProposal?: {
    topic: string;
    content: string;
    sourceTerm?: string;
    translatedTerm?: string;
    tags?: string[];
  };
}

export async function chatWithEvolvingBrain(req: BrainChatRequest): Promise<BrainChatResponse> {
  const localReply = brain.answerUserMessageLocally(req.message, {
    fileName: req.attachmentFileName,
    textContent: req.attachmentText,
    records: req.attachmentRecords,
    columns: req.attachmentColumns,
  });

  return {
    success: true,
    mode: 'local',
    replyAr: localReply.text,
    translatedText: localReply.translatedText,
    suggestedCategory: localReply.suggestedCategory,
    suggestedModuleLabel: localReply.suggestedModuleLabel,
    suggestedModuleReason: localReply.suggestedModuleReason,
    extractedRecords: localReply.extractedRecords,
    learnedRuleProposal: localReply.learnedRuleProposal,
    learnedFactProposal: localReply.learnedFactProposal,
  };
}
