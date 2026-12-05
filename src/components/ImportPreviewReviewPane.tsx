import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  BrainCircuit,
  Calendar,
  CheckCircle2,
  ClipboardEdit,
  Eye,
  Plus,
  Search,
  Sparkles,
  Trash2,
  UserCheck,
  Wand2
} from 'lucide-react';
import { Button } from './ui/button';
import { Badge } from './ui/badge';
import { InsightFileItem } from './InsightSuggestionView';
import { formatParsedDate, sanitizeExtractedArabicName, splitFullName } from '../lib/localDocumentParser';
import {
  DepartmentValidationCategory,
  extractAndValidatePersonName,
  isPlausiblePersonName,
  toWesternDigits,
  validateRecordForDepartment
} from '../lib/nameSanitizer';
import type { RejectedImportRow } from '../lib/rawSheetInspector';
import { localMatchColumn, getFieldLabelAr } from '../lib/dynamicColumnMapper';
import { getTodayIsoDate } from '../lib/unifiedRecordFields';
import { brain } from '../lib/LearningBrainService';
import { cleanArabicText } from '../lib/storage';

interface ImportPreviewReviewPaneProps {
  selectedFile: InsightFileItem | null;
  initialTab?: 'records' | 'details' | 'columns' | 'rejected';
  onUpdateRecords: (
    fileId: string,
    updatedRecords: any[],
    extraUpdates?: Partial<InsightFileItem>
  ) => void;
  onCleanCustomPhrase: (fileId: string, customPhrase?: string) => void;
  onApproveAndSaveFile: (file: InsightFileItem) => void;
  onBackToInsights: () => void;
  onOpenSmartMapping?: (file: InsightFileItem) => void;
  isSaving?: boolean;
}

const SUSPICIOUS_NOISE_REGEX =
  /(?:في\s+الجدول|في\s+الكشف|في\s+البيان|مدرج\s+في|موضح\s+أدناه|مرفق\s+طيه|بيانات\s+الجدول)/i;

function isValidIsoDate(val?: string): boolean {
  if (!val) return false;
  return /^\d{4}-\d{2}-\d{2}$/.test(val.trim());
}

function recordNeedsAttention(rec: any): { needsReview: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const name = cleanArabicText(
    rec.fullName || [rec.firstName, rec.secondName, rec.thirdName, rec.lastName].filter(Boolean).join(' ')
  );
  if (!name || name.split(/\s+/).filter(Boolean).length < 2) {
    reasons.push('الاسم غير مكتمل');
  } else if (/\d/.test(toWesternDigits(name)) || !isPlausiblePersonName(name, 2)) {
    reasons.push('أرقام أو نص غير اسمي في الاسم');
  }
  if (SUSPICIOUS_NOISE_REGEX.test(name)) {
    reasons.push('يحتوي عبارة جدولية');
  }
  const dateStr = String(rec.exitDate || rec.receiveDate || '').trim();
  if (dateStr && !isValidIsoDate(dateStr)) {
    reasons.push('تنسيق التاريخ غير قياسي');
  }
  return { needsReview: reasons.length > 0, reasons };
}

export const ImportPreviewReviewPane: React.FC<ImportPreviewReviewPaneProps> = ({
  selectedFile,
  initialTab = 'records',
  onUpdateRecords,
  onCleanCustomPhrase,
  onApproveAndSaveFile,
  onBackToInsights,
  onOpenSmartMapping,
  isSaving = false
}) => {
  const [activeTab, setActiveTab] = useState<'records' | 'rejected' | 'columns'>(
    initialTab === 'rejected' ? 'rejected' : initialTab === 'columns' ? 'columns' : 'records'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'attention' | 'edited'>('all');
  const [customNoisePhrase, setCustomNoisePhrase] = useState('');
  const [editedIndices, setEditedIndices] = useState<Set<number>>(new Set());
  const [learnedFromEditsCount, setLearnedFromEditsCount] = useState(0);
  const [showSourcePreview, setShowSourcePreview] = useState(false);
  const [rejectedDrafts, setRejectedDrafts] = useState<Record<string, Record<string, any>>>({});
  const [rejectedFeedback, setRejectedFeedback] = useState<Record<string, string>>({});
  const baselineSnapshotRef = useRef<{ fileId: string; rows: any[] }>({ fileId: '', rows: [] });

  const records = selectedFile?.records || [];
  const rejectedRows = selectedFile?.rejectedRows || [];
  const sourcePreviewUrls = selectedFile?.sourcePreviewUrls || [];

  useEffect(() => {
    setActiveTab(
      initialTab === 'rejected' ? 'rejected' : initialTab === 'columns' ? 'columns' : 'records'
    );
  }, [initialTab, selectedFile?.id]);

  useEffect(() => {
    if (!selectedFile) return;
    if (baselineSnapshotRef.current.fileId !== selectedFile.id) {
      const sourceBaseline =
        selectedFile.originalRecords && selectedFile.originalRecords.length > 0
          ? selectedFile.originalRecords
          : selectedFile.records || [];
      baselineSnapshotRef.current = {
        fileId: selectedFile.id,
        rows: sourceBaseline.map(r => ({ ...r }))
      };
      setEditedIndices(new Set());
      setLearnedFromEditsCount(0);
      setRejectedFeedback({});
    }
  }, [selectedFile]);

  useEffect(() => {
    if (!selectedFile) return;
    const nextDrafts: Record<string, Record<string, any>> = {};
    for (const row of rejectedRows) {
      nextDrafts[row.id] = { ...(row.partialRecord || {}) };
    }
    setRejectedDrafts(nextDrafts);
  }, [selectedFile?.id, rejectedRows]);

  const stats = useMemo(() => {
    let attentionCount = 0;
    for (const r of records) {
      if (recordNeedsAttention(r).needsReview) attentionCount++;
    }
    return {
      total: records.length,
      attentionCount,
      editedCount: editedIndices.size
    };
  }, [records, editedIndices]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records
      .map((rec, originalIndex) => {
        const displayName = cleanArabicText(
          rec.fullName ||
            [rec.firstName, rec.secondName, rec.thirdName, rec.fourthName, rec.lastName]
              .filter(Boolean)
              .join(' ')
        );
        const attention = recordNeedsAttention(rec);
        const isEdited = editedIndices.has(originalIndex);
        return { rec, originalIndex, displayName, attention, isEdited };
      })
      .filter(({ rec, displayName, attention, isEdited }) => {
        if (filterMode === 'attention' && !attention.needsReview) return false;
        if (filterMode === 'edited' && !isEdited) return false;
        if (!q) return true;
        const idStr = String(rec.idNumber || rec.passportNumber || '').toLowerCase();
        const destStr = String(rec.destination || rec.country || '').toLowerCase();
        return (
          displayName.toLowerCase().includes(q) ||
          idStr.includes(q) ||
          destStr.includes(q)
        );
      });
  }, [records, searchQuery, filterMode, editedIndices]);

  if (!selectedFile) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-slate-50/50 dark:bg-slate-900/50" dir="rtl">
        <ClipboardEdit className="h-12 w-12 text-slate-300 mb-3" />
        <p className="text-sm font-bold text-slate-600 dark:text-slate-300">
          اختر ملفاً من القائمة الجانبية لمعاينة ومراجعة السجلات المستخرجة وتعديلها يدوياً قبل الحفظ.
        </p>
      </div>
    );
  }

  const updateSingleRecord = (index: number, patch: Record<string, any>) => {
    const nextRecords = [...records];
    const current = { ...nextRecords[index], ...patch };

    if (patch.fullName !== undefined) {
      const cleanedFull = cleanArabicText(String(patch.fullName));
      const parts = splitFullName(cleanedFull);
      current.fullName = cleanedFull;
      current.firstName = parts.firstName || cleanedFull;
      current.secondName = parts.secondName;
      current.thirdName = parts.thirdName;
      current.fourthName = parts.fourthName;
      current.lastName = parts.lastName;
    }

    if (patch.exitDate !== undefined) {
      const val = String(patch.exitDate);
      current.exitDate = val;
      current.receiveDate = val;
    } else if (patch.receiveDate !== undefined) {
      const val = String(patch.receiveDate);
      current.receiveDate = val;
      current.exitDate = val;
    }

    nextRecords[index] = current;
    setEditedIndices(prev => {
      const next = new Set(prev);
      next.add(index);
      return next;
    });
    onUpdateRecords(selectedFile.id, nextRecords, { reviewed: true });
  };

  const handleDeleteRecord = (index: number) => {
    const nextRecords = records.filter((_, idx) => idx !== index);
    setEditedIndices(new Set());
    onUpdateRecords(selectedFile.id, nextRecords, { reviewed: true });
  };

  const handleAddBlankRecord = () => {
    const today = getTodayIsoDate();
    const newRec = {
      serialNumber: String(records.length + 1),
      fullName: '',
      firstName: '',
      secondName: '',
      thirdName: '',
      lastName: '',
      idNumber: '',
      idType: 'جواز',
      country: 'اليمن',
      destination: '',
      exitDate: today,
      receiveDate: today,
      entryDate: today,
      dataEntryDate: today,
      sponsorName: '',
      travelAllowed: 'نعم',
      status: 'مسموح',
      sourceFileName: selectedFile.name
    };
    const nextRecords = [newRec, ...records];
    setEditedIndices(new Set([0]));
    onUpdateRecords(selectedFile.id, nextRecords, { reviewed: true });
  };

  const updateRejectedDraftField = (rowId: string, field: string, value: string) => {
    setRejectedDrafts(prev => ({
      ...prev,
      [rowId]: {
        ...(prev[rowId] || {}),
        [field]: value
      }
    }));
    if (rejectedFeedback[rowId]) {
      setRejectedFeedback(prev => {
        const copy = { ...prev };
        delete copy[rowId];
        return copy;
      });
    }
  };

  const handlePromoteRejectedRow = (row: RejectedImportRow) => {
    const draft = { ...(row.partialRecord || {}), ...(rejectedDrafts[row.id] || {}) };
    const cleanedFull = cleanArabicText(String(draft.fullName || ''));
    if (cleanedFull) {
      const parts = splitFullName(cleanedFull);
      draft.fullName = cleanedFull;
      draft.firstName = parts.firstName || cleanedFull;
      draft.secondName = parts.secondName;
      draft.thirdName = parts.thirdName;
      draft.fourthName = parts.fourthName;
      draft.lastName = parts.lastName;
    }
    draft.entryDate = draft.entryDate || getTodayIsoDate();
    draft.dataEntryDate = draft.entryDate;
    draft.sourceFileName = draft.sourceFileName || selectedFile.name;

    const deptCat: DepartmentValidationCategory =
      (selectedFile.category as DepartmentValidationCategory) || 'traveler';
    const check = validateRecordForDepartment(draft, deptCat);
    if (!check.isValid) {
      setRejectedFeedback(prev => ({
        ...prev,
        [row.id]: check.reasons.join(' — ')
      }));
      return;
    }

    const promoted = {
      ...draft,
      fullName: check.fullName || draft.fullName,
      idNumber: check.idNumber || draft.idNumber || '',
      firstName: check.firstName || draft.firstName || check.fullName,
      secondName: check.secondName || draft.secondName || '',
      thirdName: check.thirdName || draft.thirdName || '',
      fourthName: check.fourthName || draft.fourthName || '',
      lastName: check.lastName || draft.lastName || ''
    };

    const nextRecords = [promoted, ...records];
    const nextRejected = rejectedRows.filter(r => r.id !== row.id);
    onUpdateRecords(selectedFile.id, nextRecords, {
      rejectedRows: nextRejected,
      rejectedInvalidCount: nextRejected.length,
      recordsCount: nextRecords.length,
      reviewed: true
    });
  };

  const handleDismissRejectedRow = (rowId: string) => {
    const nextRejected = rejectedRows.filter(r => r.id !== rowId);
    onUpdateRecords(selectedFile.id, records, {
      rejectedRows: nextRejected,
      rejectedInvalidCount: nextRejected.length,
      reviewed: true
    });
  };

  const handleAutoNormalizeDate = (index: number, rawDate: string) => {
    const normalized = formatParsedDate(rawDate);
    if (normalized) {
      updateSingleRecord(index, { exitDate: normalized, receiveDate: normalized });
    }
  };

  const handleQuickStripNameNoise = (index: number, rawName: string) => {
    const rec = records[index] || {};
    const validated = extractAndValidatePersonName(rawName, { allowEnglish: true });
    const cleaned =
      validated.fullName || sanitizeExtractedArabicName(rawName) || cleanArabicText(rawName);
    const patch: Record<string, any> = { fullName: cleaned };
    if (validated.extractedEmbeddedId && !rec.idNumber) {
      patch.idNumber = validated.extractedEmbeddedId;
    }
    updateSingleRecord(index, patch);
  };

  const learnFromSingleRowBlur = (index: number) => {
    const baseRow = baselineSnapshotRef.current.rows[index];
    const currentRow = records[index];
    if (!baseRow || !currentRow) return;
    const learned = brain.learnFromRecordRevision(baseRow, currentRow);
    if (learned > 0) {
      setLearnedFromEditsCount(prev => prev + learned);
      baselineSnapshotRef.current.rows[index] = { ...currentRow };
    }
  };

  const learnAllPendingRevisions = () => {
    let totalLearned = 0;
    const baseRows = baselineSnapshotRef.current.rows;
    records.forEach((cur, idx) => {
      const orig = baseRows[idx];
      if (!orig) return;
      const learned = brain.learnFromRecordRevision(orig, cur);
      if (learned > 0) {
        totalLearned += learned;
        baseRows[idx] = { ...cur };
      }
    });
    if (totalLearned > 0) {
      setLearnedFromEditsCount(prev => prev + totalLearned);
    }
    return totalLearned;
  };

  return (
    <div className="flex flex-col bg-white dark:bg-slate-900" dir="rtl">
      {/* Top Toolbar: Review Header & NLP Cleaner Bar */}
      <div className="p-3.5 sm:p-5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/40 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <div className="p-1.5 rounded-lg bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                <ClipboardEdit className="h-4 w-4" />
              </div>
              <h4 className="text-sm sm:text-base font-black text-slate-800 dark:text-slate-100 truncate">
                مرحلة المعاينة والمراجعة اليدوية: {selectedFile.name}
              </h4>
              <Badge variant="outline" className="text-[10px] font-bold bg-white dark:bg-slate-800">
                {stats.total} سجل
              </Badge>
              {stats.attentionCount > 0 ? (
                <Badge className="bg-amber-500 text-white border-none text-[10px] font-bold">
                  {stats.attentionCount} بحاجة لمراجعة
                </Badge>
              ) : (
                <Badge className="bg-emerald-600 text-white border-none text-[10px] font-bold">
                  السجلات نظيفة ومكتملة
                </Badge>
              )}
              {learnedFromEditsCount > 0 && (
                <Badge className="bg-indigo-600 text-white border-none text-[10px] font-bold gap-1">
                  <BrainCircuit className="h-3 w-3" />
                  تعلّم الدماغ {learnedFromEditsCount} تصحيح جديد
                </Badge>
              )}
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-300">
              عدّل أي اسم أو رقم وثيقة أو تاريخ يدوياً قبل الحفظ النهائي؛ كما يمكنك إزالة أي كلمة متكررة شائبة عبر فلتر NLP بالأسفل.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {sourcePreviewUrls.length > 0 && (
              <Button
                type="button"
                variant={showSourcePreview ? 'default' : 'outline'}
                size="sm"
                onClick={() => setShowSourcePreview(v => !v)}
                className="rounded-xl text-xs font-bold gap-1 h-8 border-slate-300"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>{showSourcePreview ? 'إخفاء المستند' : `معاينة المستند (${sourcePreviewUrls.length})`}</span>
              </Button>
            )}
            {onOpenSmartMapping && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onOpenSmartMapping(selectedFile)}
                className="rounded-xl text-xs font-bold gap-1 h-8 border-slate-300"
              >
                <ArrowLeftRight className="h-3.5 w-3.5 text-primary" />
                <span>صف العناوين والأعمدة</span>
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleAddBlankRecord}
              className="rounded-xl text-xs font-bold gap-1 h-8 border-slate-300"
            >
              <Plus className="h-3.5 w-3.5 text-primary" />
              <span>إضافة سجل</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onCleanCustomPhrase(selectedFile.id)}
              className="rounded-xl text-xs font-bold gap-1 h-8 border-indigo-300 bg-indigo-50 text-indigo-800 hover:bg-indigo-100"
            >
              <Wand2 className="h-3.5 w-3.5 text-indigo-600" />
              <span>إعادة تنقية NLP</span>
            </Button>
          </div>
        </div>

        {/* Review Tabs Switcher */}
        <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 dark:border-slate-700 pb-2">
          <button
            type="button"
            onClick={() => setActiveTab('records')}
            className={`px-3 py-1.5 rounded-lg text-xs font-black transition-colors tabular-nums ${
              activeTab === 'records'
                ? 'bg-primary text-white shadow-xs'
                : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100'
            }`}
          >
            السجلات الجاهزة ({records.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('rejected')}
            className={`px-3 py-1.5 rounded-lg text-xs font-black transition-colors tabular-nums flex items-center gap-1.5 ${
              activeTab === 'rejected'
                ? 'bg-amber-600 text-white shadow-xs'
                : rejectedRows.length > 0
                ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700 hover:bg-amber-100'
                : 'bg-white dark:bg-slate-800 text-slate-500 border border-slate-200 dark:border-slate-700'
            }`}
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            <span>المستبعدات والناقصة ({rejectedRows.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('columns')}
            className={`px-3 py-1.5 rounded-lg text-xs font-black transition-colors tabular-nums ${
              activeTab === 'columns'
                ? 'bg-slate-800 dark:bg-slate-200 text-white dark:text-slate-900 shadow-xs'
                : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100'
            }`}
          >
            تطابق الأعمدة والمصدر ({selectedFile.columns?.length || 0})
          </button>
        </div>

        {/* NLP Sanitization Summary + Custom Noise Word Remover (only in records tab) */}
        {activeTab === 'records' && (
          <>
            <div className="flex flex-col md:flex-row items-stretch md:items-center gap-2 bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700">
              <div className="relative flex-1">
                <Search className="h-3.5 w-3.5 absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="بحث في السجلات بالاسم أو رقم الجواز أو الوجهة أو الكفيل..."
                  className="w-full pl-3 pr-8 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg outline-none focus:border-primary"
                />
              </div>

              {/* Filter buttons */}
              <div className="flex items-center gap-1 text-[11px] font-bold shrink-0">
                <button
                  type="button"
                  onClick={() => setFilterMode('all')}
                  className={`px-2.5 py-1.5 rounded-lg transition-colors tabular-nums ${
                    filterMode === 'all' ? 'bg-primary text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  الكل ({stats.total})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode('attention')}
                  className={`px-2.5 py-1.5 rounded-lg transition-colors tabular-nums ${
                    filterMode === 'attention' ? 'bg-amber-500 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  مراجعة ({stats.attentionCount})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode('edited')}
                  className={`px-2.5 py-1.5 rounded-lg transition-colors tabular-nums ${
                    filterMode === 'edited' ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  معدّلة ({stats.editedCount})
                </button>
              </div>

              {/* Custom word/phrase cleaner input */}
              <div className="flex items-center gap-1.5 shrink-0">
                <input
                  type="text"
                  value={customNoisePhrase}
                  onChange={e => setCustomNoisePhrase(e.target.value)}
                  placeholder="احذف عبارة متكررة (مثلاً: في الجدول)"
                  className="w-44 sm:w-48 px-2.5 py-1.5 text-[11px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg outline-none focus:border-indigo-500"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={!customNoisePhrase.trim()}
                  onClick={() => {
                    onCleanCustomPhrase(selectedFile.id, customNoisePhrase.trim());
                    setCustomNoisePhrase('');
                  }}
                  className="h-8 px-2.5 text-[11px] font-bold rounded-lg gap-1"
                >
                  <Sparkles className="h-3 w-3 text-indigo-600" />
                  <span>حذف من الكل</span>
                </Button>
              </div>
            </div>

            {selectedFile.sanitizationSummary && selectedFile.sanitizationSummary.removedPhrases.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-indigo-800 dark:text-indigo-200 bg-indigo-50/80 dark:bg-indigo-950/30 px-3 py-1.5 rounded-xl border border-indigo-200/70">
                <Sparkles className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
                <span className="font-bold">عبارات تمت إزالتها تلقائياً قبل العرض ({selectedFile.sanitizationSummary.cleanedRecordsCount} سجل):</span>
                {selectedFile.sanitizationSummary.removedPhrases.map((phrase, idx) => (
                  <Badge key={idx} variant="outline" className="bg-white dark:bg-slate-900 border-indigo-200 text-indigo-700 text-[10px] font-bold">
                    {phrase}
                  </Badge>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {/* Collapsible Side-by-Side Source Document Preview (Images / PDF Rendered Pages) */}
      {showSourcePreview && sourcePreviewUrls.length > 0 && (
        <div className="p-3 sm:p-4 bg-slate-100/90 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between mb-2 text-xs font-bold text-slate-700 dark:text-slate-200">
            <span>صورة / صفحات المستند الأصلي للمطابقة البصرية ({sourcePreviewUrls.length})</span>
            <button
              type="button"
              onClick={() => setShowSourcePreview(false)}
              className="text-slate-500 hover:text-slate-800 dark:hover:text-white text-[11px]"
            >
              إغلاق المعاينة
            </button>
          </div>
          <div className="flex gap-3 overflow-x-auto pb-2">
            {sourcePreviewUrls.map((url, idx) => (
              <div key={idx} className="shrink-0 border border-slate-300 dark:border-slate-700 rounded-xl overflow-hidden bg-white dark:bg-slate-900 max-w-sm">
                <img
                  src={url}
                  alt={`معاينة صفحة ${idx + 1}`}
                  className="max-h-72 w-auto object-contain"
                />
                <div className="px-2 py-1 text-[10px] font-mono text-slate-500 bg-slate-50 dark:bg-slate-800 text-center">
                  صفحة / صورة #{idx + 1}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Main Content Area by Tab */}
      <div className="p-3 sm:p-5">
        {activeTab === 'rejected' ? (
          rejectedRows.length === 0 ? (
            <div className="py-14 text-center space-y-2">
              <CheckCircle2 className="h-10 w-10 text-emerald-500 mx-auto" />
              <div className="text-sm font-black text-slate-800 dark:text-slate-100">
                لا توجد أي صفوف مستبعدة أو ناقصة في هذا الملف
              </div>
              <p className="text-xs text-slate-500">
                جميع الصفوف اجتازت بوابة التحقق بنجاح وأصبحت في قائمة السجلات الجاهزة.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="p-3 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-black text-amber-900 dark:text-amber-200">
                    صفوف مستبعدة أو تحتاج استكمالاً يدوياً ({rejectedRows.length})
                  </span>
                  <span className="text-amber-800/90 dark:text-amber-300/90 mr-2">
                    — صحّح الاسم أو رقم الوثيقة ثم اضغط «تصحيح وإدراج في الجاهزة»
                  </span>
                </div>
                {onOpenSmartMapping && selectedFile.type === 'excel' && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => onOpenSmartMapping(selectedFile)}
                    className="h-8 rounded-lg text-xs font-bold border-amber-400 bg-white dark:bg-slate-900 text-amber-900"
                  >
                    إعادة اختيار صف العناوين والأعمدة
                  </Button>
                )}
              </div>

              {rejectedRows.map(row => {
                const draft = rejectedDrafts[row.id] || row.partialRecord || {};
                const rawEntries = Object.entries(row.rawCells || {}).slice(0, 6);
                const errFeedback = rejectedFeedback[row.id];
                return (
                  <div
                    key={row.id}
                    className="p-3.5 rounded-2xl border border-amber-300/80 dark:border-amber-800 bg-white dark:bg-slate-900 space-y-3 shadow-2xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono tabular-nums font-black px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                          صف #{row.rowIndex}
                        </span>
                        <span className="font-bold text-rose-700 dark:text-rose-400">
                          {row.reasons.join(' · ')}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDismissRejectedRow(row.id)}
                        className="text-xs font-bold text-slate-400 hover:text-rose-600 flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-rose-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>حذف الصف</span>
                      </button>
                    </div>

                    {rawEntries.length > 0 && (
                      <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700 text-[11px] flex flex-wrap gap-x-4 gap-y-1">
                        {rawEntries.map(([k, v]) => (
                          <div key={k} className="truncate max-w-[260px]">
                            <span className="text-slate-400 font-semibold">{k}:</span>{' '}
                            <span className="text-slate-800 dark:text-slate-200 font-bold">{v}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs">
                      <div className="lg:col-span-2 space-y-1">
                        <label className="text-[10px] font-bold text-slate-500">الاسم الكامل / الجهة</label>
                        <input
                          type="text"
                          value={String(draft.fullName || '')}
                          onChange={e => updateRejectedDraftField(row.id, 'fullName', e.target.value)}
                          placeholder="أدخل الاسم الصحيح..."
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-bold outline-none focus:border-primary"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-slate-500">رقم الجواز / الوثيقة</label>
                        <input
                          type="text"
                          value={String(draft.idNumber || '')}
                          onChange={e => updateRejectedDraftField(row.id, 'idNumber', e.target.value)}
                          placeholder="مثال: 09876543"
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono font-bold outline-none focus:border-primary"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-slate-500">الجنسية</label>
                        <input
                          type="text"
                          value={String(draft.country || draft.nationality || '')}
                          onChange={e => updateRejectedDraftField(row.id, 'country', e.target.value)}
                          placeholder="اليمن"
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 outline-none focus:border-primary"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-slate-500">الوجهة / المنفذ</label>
                        <input
                          type="text"
                          value={String(draft.destination || draft.center || '')}
                          onChange={e => updateRejectedDraftField(row.id, 'destination', e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 outline-none focus:border-primary"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-slate-500">اسم الكفيل / الضامن</label>
                        <input
                          type="text"
                          value={String(draft.sponsorName || '')}
                          onChange={e => updateRejectedDraftField(row.id, 'sponsorName', e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 outline-none focus:border-primary"
                        />
                      </div>
                    </div>

                    {errFeedback && (
                      <div className="text-[11px] font-bold text-rose-700 dark:text-rose-400">
                        تعذر الإدراج: {errFeedback}
                      </div>
                    )}

                    <div className="flex justify-end">
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => handlePromoteRejectedRow(row)}
                        className="h-8 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black gap-1.5 px-4"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>تصحيح وإدراج في السجلات الجاهزة</span>
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : activeTab === 'columns' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-black text-slate-800 dark:text-slate-100">
                الأعمدة المكتشفة من الملف الأصلي وتوجيهها إلى قاعدة البيانات
                {selectedFile.headerRowIndex !== undefined && (
                  <span className="text-slate-500 font-bold mr-2 tabular-nums">
                    (صف العناوين #{selectedFile.headerRowIndex + 1})
                  </span>
                )}
              </div>
              {onOpenSmartMapping && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => onOpenSmartMapping(selectedFile)}
                  className="h-8 rounded-xl text-xs font-bold gap-1.5"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                  <span>تعديل مطابقة الأعمدة وصف العناوين</span>
                </Button>
              )}
            </div>

            <div className="border border-slate-200 dark:border-slate-700 rounded-2xl overflow-hidden bg-white dark:bg-slate-900">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-black border-b border-slate-200 dark:border-slate-700">
                  <tr>
                    <th className="p-2.5 w-12 text-center">#</th>
                    <th className="p-2.5">اسم العمود في الملف</th>
                    <th className="p-2.5">الحقل المستهدف في المنظومة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(selectedFile.columns || []).map((col, idx) => {
                    const mappedTarget =
                      selectedFile.columnMappings?.[col] || localMatchColumn(col).target;
                    return (
                      <tr key={col + idx}>
                        <td className="p-2.5 text-center font-mono text-slate-400 tabular-nums">{idx + 1}</td>
                        <td className="p-2.5 font-bold text-slate-800 dark:text-slate-100">{col}</td>
                        <td className="p-2.5 font-semibold text-primary">
                          {mappedTarget && mappedTarget !== 'ignore'
                            ? getFieldLabelAr(mappedTarget)
                            : 'يدرج في معلومات إضافية تلقائياً'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ) : filteredEntries.length === 0 ? (
          <div className="py-16 text-center text-slate-400 text-xs font-bold">
            لا توجد سجلات مطابقة لمعايير البحث أو التصفية الحالية.
          </div>
        ) : (
          <>
            {/* Mobile Cards View */}
            <div className="md:hidden space-y-3">
              {filteredEntries.map(({ rec, originalIndex, displayName, attention, isEdited }) => {
                const dateVal = String(rec.exitDate || rec.receiveDate || '');
                return (
                  <div
                    key={originalIndex}
                    className={`p-3.5 rounded-2xl border space-y-2.5 ${
                      attention.needsReview
                        ? 'bg-amber-50/60 border-amber-300 dark:bg-amber-950/20'
                        : isEdited
                        ? 'bg-emerald-50/40 border-emerald-300 dark:bg-emerald-950/20'
                        : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-700 font-bold">
                          #{originalIndex + 1}
                        </span>
                        {attention.needsReview && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded">
                            <AlertTriangle className="h-3 w-3" />
                            {attention.reasons[0]}
                          </span>
                        )}
                        {isEdited && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded">
                            <UserCheck className="h-3 w-3" />
                            معدّل
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteRecord(originalIndex)}
                        className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                        title="حذف هذا السجل"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-slate-500">الاسم الكامل</label>
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          value={displayName}
                          onChange={e => updateSingleRecord(originalIndex, { fullName: e.target.value })}
                          onBlur={() => learnFromSingleRowBlur(originalIndex)}
                          placeholder="أدخل الاسم الكامل..."
                          className="flex-1 px-2.5 py-1.5 text-xs font-bold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 outline-none focus:border-primary"
                        />
                        <button
                          type="button"
                          onClick={() => handleQuickStripNameNoise(originalIndex, displayName)}
                          className="px-2 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 text-[10px] font-bold"
                          title="تنقية الاسم لغوياً"
                        >
                          <Wand2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-slate-500">رقم الجواز / الهوية</label>
                        <input
                          type="text"
                          value={String(rec.idNumber || '')}
                          onChange={e => updateSingleRecord(originalIndex, { idNumber: e.target.value })}
                          className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 outline-none focus:border-primary"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-slate-500">التاريخ (YYYY-MM-DD)</label>
                        <div className="flex items-center gap-1">
                          <input
                            type="text"
                            dir="ltr"
                            value={dateVal}
                            placeholder="YYYY-MM-DD"
                            onChange={e => updateSingleRecord(originalIndex, { exitDate: e.target.value })}
                            className="w-full px-2 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 outline-none focus:border-primary"
                          />
                          <input
                            type="date"
                            value={isValidIsoDate(dateVal) ? dateVal : ''}
                            onChange={e => updateSingleRecord(originalIndex, { exitDate: e.target.value })}
                            className="w-8 px-1 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 shrink-0"
                            title="اختيار من التقويم"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-slate-500">الجنسية</label>
                        <input
                          type="text"
                          value={String(rec.country || rec.nationality || '')}
                          onChange={e => updateSingleRecord(originalIndex, { country: e.target.value, nationality: e.target.value })}
                          className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 outline-none focus:border-primary"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-slate-500">الوجهة / الملاحظة</label>
                        <input
                          type="text"
                          value={String(rec.destination || '')}
                          onChange={e => updateSingleRecord(originalIndex, { destination: e.target.value })}
                          onBlur={() => learnFromSingleRowBlur(originalIndex)}
                          className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 outline-none focus:border-primary"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-slate-500">اسم الكفيل / الضامن</label>
                        <input
                          type="text"
                          value={String(rec.sponsorName || '')}
                          onChange={e => updateSingleRecord(originalIndex, { sponsorName: e.target.value })}
                          className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 outline-none focus:border-primary"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-slate-500">تاريخ الإدخال</label>
                        <input
                          type="text"
                          dir="ltr"
                          value={String(rec.entryDate || getTodayIsoDate())}
                          onChange={e => updateSingleRecord(originalIndex, { entryDate: e.target.value, dataEntryDate: e.target.value })}
                          className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 outline-none focus:border-primary"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Editable Table (No sticky thead) */}
            <div className="hidden md:block border border-slate-200 dark:border-slate-700 rounded-2xl bg-white dark:bg-slate-900 shadow-xs">
              <div className="overflow-x-auto adaptive-scroll-region">
                <table className="w-full text-right text-xs border-collapse">
                  <thead className="bg-slate-100/90 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-black border-b border-slate-200 dark:border-slate-700">
                    <tr>
                      <th className="p-2.5 w-12 text-center">#</th>
                      <th className="p-2.5 min-w-[210px]">الاسم الكامل (قابل للتعديل)</th>
                      <th className="p-2.5 w-32">رقم الوثيقة</th>
                      <th className="p-2.5 w-40">تاريخ الخروج / الاستلام</th>
                      <th className="p-2.5 w-32">تاريخ الميلاد</th>
                      <th className="p-2.5 w-24">الجنسية</th>
                      <th className="p-2.5 w-32">الوجهة</th>
                      <th className="p-2.5 w-32">الكفيل / الضامن</th>
                      <th className="p-2.5 w-28">تاريخ الإدخال</th>
                      <th className="p-2.5 w-16 text-center">إجراء</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredEntries.map(({ rec, originalIndex, displayName, attention, isEdited }) => {
                      const dateVal = String(rec.exitDate || rec.receiveDate || '');
                      const birthVal = String(rec.birthDate || '');
                      const entryVal = String(rec.entryDate || getTodayIsoDate());
                      return (
                        <tr
                          key={originalIndex}
                          className={`transition-colors ${
                            attention.needsReview
                              ? 'bg-amber-50/50 dark:bg-amber-950/15'
                              : isEdited
                              ? 'bg-emerald-50/40 dark:bg-emerald-950/15'
                              : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <td className="p-2 text-center font-mono text-[11px] text-slate-500">
                            <div className="flex flex-col items-center gap-0.5">
                              <span>{rec.serialNumber || originalIndex + 1}</span>
                              {attention.needsReview && (
                                <span title={attention.reasons.join(' • ')}>
                                  <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
                                </span>
                              )}
                              {isEdited && !attention.needsReview && (
                                <span title="تم تعديل السجل يدوياً">
                                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="p-2">
                            <div className="flex items-center gap-1">
                              <input
                                type="text"
                                value={displayName}
                                onChange={e => updateSingleRecord(originalIndex, { fullName: e.target.value })}
                                onBlur={() => learnFromSingleRowBlur(originalIndex)}
                                placeholder="أدخل الاسم الكامل..."
                                className={`w-full px-2.5 py-1.5 text-xs font-bold rounded-lg border outline-none transition-colors ${
                                  attention.needsReview
                                    ? 'border-amber-300 bg-white focus:border-amber-500'
                                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 focus:border-primary'
                                }`}
                              />
                              <button
                                type="button"
                                onClick={() => handleQuickStripNameNoise(originalIndex, displayName)}
                                className="p-1.5 rounded-lg border border-slate-200 hover:border-indigo-300 hover:bg-indigo-50 text-indigo-600 shrink-0"
                                title="تنظيف تلقائي للاسم (NLP)"
                              >
                                <Wand2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              value={String(rec.idNumber || '')}
                              onChange={e => updateSingleRecord(originalIndex, { idNumber: e.target.value })}
                              className="w-full px-2 py-1.5 text-xs font-mono font-bold text-emerald-700 dark:text-emerald-400 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 outline-none focus:border-primary"
                            />
                          </td>
                          <td className="p-2">
                            <div className="flex items-center gap-1">
                              <input
                                type="text"
                                dir="ltr"
                                value={dateVal}
                                placeholder="YYYY-MM-DD"
                                onChange={e => updateSingleRecord(originalIndex, { exitDate: e.target.value })}
                                className={`w-full px-2 py-1.5 text-[11px] font-mono rounded-lg border outline-none ${
                                  dateVal && !isValidIsoDate(dateVal)
                                    ? 'border-amber-300 bg-amber-50/40 focus:border-amber-500'
                                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 focus:border-primary'
                                }`}
                              />
                              <input
                                type="date"
                                value={isValidIsoDate(dateVal) ? dateVal : ''}
                                onChange={e => updateSingleRecord(originalIndex, { exitDate: e.target.value })}
                                className="w-7 px-0.5 py-1 text-[11px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 shrink-0"
                                title="اختيار التاريخ من التقويم"
                              />
                              {dateVal && !isValidIsoDate(dateVal) && (
                                <button
                                  type="button"
                                  onClick={() => handleAutoNormalizeDate(originalIndex, dateVal)}
                                  className="px-1.5 py-1 rounded bg-amber-100 text-amber-800 text-[10px] font-bold shrink-0"
                                  title={`تنسيق تلقائي للتاريخ: ${dateVal}`}
                                >
                                  <Calendar className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="p-2">
                            <div className="flex items-center gap-1">
                              <input
                                type="text"
                                dir="ltr"
                                value={birthVal}
                                placeholder="YYYY-MM-DD"
                                onChange={e => updateSingleRecord(originalIndex, { birthDate: e.target.value })}
                                className="w-full px-2 py-1.5 text-[11px] font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 outline-none focus:border-primary"
                              />
                              <input
                                type="date"
                                value={isValidIsoDate(birthVal) ? birthVal : ''}
                                onChange={e => updateSingleRecord(originalIndex, { birthDate: e.target.value })}
                                className="w-7 px-0.5 py-1 text-[11px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 shrink-0"
                                title="اختيار تاريخ الميلاد"
                              />
                            </div>
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              value={String(rec.country || rec.nationality || '')}
                              onChange={e => updateSingleRecord(originalIndex, { country: e.target.value, nationality: e.target.value })}
                              className="w-full px-2 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 outline-none focus:border-primary"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              value={String(rec.destination || '')}
                              onChange={e => updateSingleRecord(originalIndex, { destination: e.target.value })}
                              onBlur={() => learnFromSingleRowBlur(originalIndex)}
                              className="w-full px-2 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 outline-none focus:border-primary"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              value={String(rec.sponsorName || '')}
                              onChange={e => updateSingleRecord(originalIndex, { sponsorName: e.target.value })}
                              placeholder="الكفيل..."
                              className="w-full px-2 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 outline-none focus:border-primary"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              dir="ltr"
                              value={entryVal}
                              onChange={e => updateSingleRecord(originalIndex, { entryDate: e.target.value, dataEntryDate: e.target.value })}
                              className="w-full px-2 py-1.5 text-[11px] font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 outline-none focus:border-primary"
                            />
                          </td>
                          <td className="p-2 text-center">
                            <button
                              type="button"
                              onClick={() => handleDeleteRecord(originalIndex)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                              title="حذف السجل من الاستيراد"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Review Stage Footer (scrolls with container) */}
      <div className="p-3.5 sm:p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 min-w-0">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
          <span className="truncate">
            تُحفظ التعديلات الفردية مباشرة في الذاكرة المؤقتة ولن يتم ترحيل البيانات إلا بعد الاعتماد.
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onBackToInsights}
            className="rounded-xl font-bold text-xs h-9"
          >
            العودة للملخص
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={isSaving || records.length === 0}
            onClick={() => {
              learnAllPendingRevisions();
              onApproveAndSaveFile(selectedFile);
            }}
            className="rounded-xl font-black text-xs h-9 px-4 bg-emerald-600 hover:bg-emerald-700 text-white shadow-md gap-1.5"
          >
            <span>اعتماد وحفظ ({records.length} سجل)</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    </div>
  );
};
