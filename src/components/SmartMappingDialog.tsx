import React, { useState, useEffect, useMemo } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from './ui/dialog';
import { Button } from './ui/button';
import {
  ArrowLeftRight,
  BookmarkCheck,
  CheckCircle2,
  Database,
  FileSpreadsheet,
  FileText,
  Layers,
  Save,
  Sparkles,
  Table2,
  Trash2
} from 'lucide-react';
import { toast } from 'sonner';
import { brain } from '../lib/LearningBrainService';
import { DB_FIELDS_METADATA } from '../lib/dynamicColumnMapper';
import {
  buildAutoColumnMapping,
  extractHeadersFromRow,
  extractRawSampleObjects,
  RawSheetData
} from '../lib/rawSheetInspector';
import {
  BatchImportDefaults,
  deleteImportProfile,
  getImportProfiles,
  ImportProfile,
  saveImportProfile
} from '../lib/importProfileStore';
import { CATEGORY_LABELS, mapDepartmentToUnifiedCategory, UnifiedImportCategory } from '../lib/unifiedImportHub';
import { getTodayIsoDate } from '../lib/unifiedRecordFields';

export interface SmartMappingFilePayload {
  fileId?: string;
  fileName: string;
  fileType: string;
  columns: string[];
  sampleRows: any[];
  records: any[];
  category?: UnifiedImportCategory;
  rawSheets?: RawSheetData[];
  activeSheetIndex?: number;
  headerRowIndex?: number;
  columnMappings?: Record<string, string>;
  batchDefaults?: BatchImportDefaults;
  matchedProfileName?: string;
}

export interface SmartMappingFileDecision {
  fileName: string;
  category: UnifiedImportCategory;
  activeSheetIndex: number;
  headerRowIndex: number;
  columnMappings: Record<string, string>;
  batchDefaults: BatchImportDefaults;
}

interface SmartMappingDialogProps {
  isOpen: boolean;
  onClose: () => void;
  filesData: SmartMappingFilePayload[];
  onConfirmDecisions: (decisions: Record<string, SmartMappingFileDecision>) => void;
}

export const SmartMappingDialog: React.FC<SmartMappingDialogProps> = ({
  isOpen,
  onClose,
  filesData,
  onConfirmDecisions
}) => {
  const [activeFileIndex, setActiveFileIndex] = useState(0);
  const [decisions, setDecisions] = useState<Record<string, SmartMappingFileDecision>>({});
  const [profiles, setProfiles] = useState<ImportProfile[]>(() => getImportProfiles());
  const [newProfileName, setNewProfileName] = useState('');
  const [showRawGrid, setShowRawGrid] = useState(true);
  const [isLoading, setIsLoading] = useState(false);

  const currentFile: SmartMappingFilePayload = filesData[activeFileIndex] || {
    fileName: '',
    fileType: 'excel',
    columns: [],
    sampleRows: [],
    records: []
  };

  useEffect(() => {
    if (!isOpen || filesData.length === 0) return;
    setActiveFileIndex(0);
    setProfiles(getImportProfiles());
    void initializeDecisions();
  }, [isOpen, filesData]);

  const initializeDecisions = async () => {
    setIsLoading(true);
    try {
      const next: Record<string, SmartMappingFileDecision> = {};
      const today = getTodayIsoDate();

      for (const file of filesData) {
        const sheets = file.rawSheets || [];
        const sheetIdx = file.activeSheetIndex ?? 0;
        const activeSheet = sheets[sheetIdx];

        const headerRowIdx =
          file.headerRowIndex !== undefined
            ? file.headerRowIndex
            : activeSheet?.detectedHeaderRowIndex ?? 0;

        let mappings: Record<string, string> = { ...(file.columnMappings || {}) };
        let matchedProf: ImportProfile | null = null;

        if (activeSheet) {
          const headers = extractHeadersFromRow(activeSheet.rawRows, headerRowIdx);
          if (Object.keys(mappings).length === 0) {
            const autoRes = buildAutoColumnMapping(headers, activeSheet.rawRows, headerRowIdx);
            mappings = autoRes.columnMappings;
            matchedProf = autoRes.matchedProfile;
          }

          // Infer remaining unresolved columns locally via Sovereign Brain value-signature classifier (no API key)
          const unresolvedCols = headers.filter(h => mappings[h] === 'additionalInfo_auto');
          if (unresolvedCols.length > 0) {
            const sampleObjs = extractRawSampleObjects(activeSheet.rawRows, headerRowIdx, headers, 12);
            for (const col of unresolvedCols) {
              const colVals = sampleObjs.map(row => row[col]);
              const inferred = brain.inferFieldFromValueAndContext(col, colVals);
              if (inferred.field && inferred.field !== 'ignore' && inferred.confidence >= 0.72) {
                mappings[col] = inferred.field;
              }
            }
          }
        } else if (Object.keys(mappings).length === 0 && file.columns.length > 0) {
          file.columns.forEach(col => {
            mappings[col] = col === 'additionalInfo' ? 'additionalInfo' : col;
          });
        }

        next[file.fileName] = {
          fileName: file.fileName,
          category: file.category || matchedProf?.category || 'traveler',
          activeSheetIndex: sheetIdx,
          headerRowIndex: headerRowIdx,
          columnMappings: mappings,
          batchDefaults: {
            defaultPort: file.batchDefaults?.defaultPort || matchedProf?.batchDefaults?.defaultPort || '',
            defaultAgency: file.batchDefaults?.defaultAgency || matchedProf?.batchDefaults?.defaultAgency || '',
            defaultCountry: file.batchDefaults?.defaultCountry || matchedProf?.batchDefaults?.defaultCountry || '',
            defaultEntryDate: file.batchDefaults?.defaultEntryDate || today,
            defaultOfficer: file.batchDefaults?.defaultOfficer || '',
            defaultSponsorName: file.batchDefaults?.defaultSponsorName || ''
          }
        };
      }

      setDecisions(next);
    } finally {
      setIsLoading(false);
    }
  };

  const currentDecision = decisions[currentFile.fileName];
  const rawSheets = currentFile.rawSheets || [];
  const activeSheet: RawSheetData | undefined =
    rawSheets[currentDecision?.activeSheetIndex ?? 0];

  const activeHeaders = useMemo(() => {
    if (activeSheet && currentDecision) {
      return extractHeadersFromRow(activeSheet.rawRows, currentDecision.headerRowIndex);
    }
    return currentFile.columns || [];
  }, [activeSheet, currentDecision?.headerRowIndex, currentFile.columns]);

  const activeSamples = useMemo(() => {
    if (activeSheet && currentDecision) {
      return extractRawSampleObjects(activeSheet.rawRows, currentDecision.headerRowIndex, activeHeaders, 8);
    }
    return currentFile.sampleRows || [];
  }, [activeSheet, currentDecision?.headerRowIndex, activeHeaders, currentFile.sampleRows]);

  const updateCurrentDecision = (updater: (prev: SmartMappingFileDecision) => SmartMappingFileDecision) => {
    if (!currentFile.fileName) return;
    setDecisions(prev => {
      const existing = prev[currentFile.fileName];
      if (!existing) return prev;
      return { ...prev, [currentFile.fileName]: updater(existing) };
    });
  };

  const handleSelectHeaderRow = (rowIdx: number) => {
    if (!activeSheet) return;
    const newHeaders = extractHeadersFromRow(activeSheet.rawRows, rowIdx);
    const { columnMappings, matchedProfile } = buildAutoColumnMapping(newHeaders, activeSheet.rawRows, rowIdx);
    updateCurrentDecision(prev => ({
      ...prev,
      headerRowIndex: rowIdx,
      category: matchedProfile?.category || prev.category,
      columnMappings
    }));
    toast.success(`تم تعيين الصف (${rowIdx + 1}) كصف العناوين واستخراج ${newHeaders.length} عموداً فعلياً.`);
  };

  const handleSwitchSheet = (sheetIdx: number) => {
    const targetSheet = rawSheets[sheetIdx];
    if (!targetSheet) return;
    const rowIdx = targetSheet.detectedHeaderRowIndex;
    const newHeaders = extractHeadersFromRow(targetSheet.rawRows, rowIdx);
    const { columnMappings, matchedProfile } = buildAutoColumnMapping(newHeaders, targetSheet.rawRows, rowIdx);
    updateCurrentDecision(prev => ({
      ...prev,
      activeSheetIndex: sheetIdx,
      headerRowIndex: rowIdx,
      category: matchedProfile?.category || prev.category,
      columnMappings
    }));
  };

  const handleApplyProfile = (profileId: string) => {
    const profile = profiles.find(p => p.id === profileId);
    if (!profile) return;
    if (activeSheet) {
      const safeRow = Math.min(profile.headerRowIndex, Math.max(0, activeSheet.rawRows.length - 1));
      const newHeaders = extractHeadersFromRow(activeSheet.rawRows, safeRow);
      const { columnMappings } = buildAutoColumnMapping(newHeaders, activeSheet.rawRows, safeRow, profile);
      updateCurrentDecision(prev => ({
        ...prev,
        headerRowIndex: safeRow,
        category: profile.category,
        columnMappings,
        batchDefaults: {
          ...prev.batchDefaults,
          ...(profile.batchDefaults || {})
        }
      }));
    } else {
      updateCurrentDecision(prev => ({
        ...prev,
        category: profile.category,
        columnMappings: { ...prev.columnMappings, ...profile.columnMappings }
      }));
    }
    toast.success(`تم تطبيق قالب "${profile.name}" بنجاح.`);
  };

  const handleSaveAsProfile = () => {
    if (!currentDecision) return;
    const suggestedName =
      newProfileName.trim() ||
      `قالب ${CATEGORY_LABELS[currentDecision.category]} (${currentFile.fileName.replace(/\.[^.]+$/, '').slice(0, 24)})`;
    saveImportProfile({
      name: suggestedName,
      category: currentDecision.category,
      headerRowIndex: currentDecision.headerRowIndex,
      headers: activeHeaders,
      columnMappings: currentDecision.columnMappings,
      batchDefaults: currentDecision.batchDefaults
    });
    setProfiles(getImportProfiles());
    setNewProfileName('');
    toast.success(`تم حفظ القالب "${suggestedName}" لاستخدامه تلقائياً مع الكشوفات المشابهة مستقبلاً.`);
  };

  const handleFinalConfirm = () => {
    Object.values(decisions).forEach(dec => {
      Object.entries(dec.columnMappings).forEach(([col, field]) => {
        if (field && field !== 'ignore' && field !== 'additionalInfo_auto') {
          brain.learnMapping(col, field);
        }
      });
    });
    onConfirmDecisions(decisions);
    onClose();
  };

  const mappedCount = activeHeaders.filter(h => {
    const t = currentDecision?.columnMappings[h];
    return t && t !== 'ignore' && t !== 'additionalInfo_auto';
  }).length;

  const autoInfoCount = activeHeaders.filter(h => currentDecision?.columnMappings[h] === 'additionalInfo_auto').length;

  return (
    <Dialog open={isOpen} onOpenChange={open => !open && onClose()}>
      <DialogContent className="max-w-5xl w-[96vw] max-h-[92dvh] p-0 overflow-y-auto overflow-x-auto adaptive-scroll-region" dir="rtl">
        <DialogHeader className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="bg-primary/10 p-2.5 rounded-xl text-primary shrink-0">
                <ArrowLeftRight className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <DialogTitle className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 truncate">
                  مطابقة الأعمدة الحقيقية وتحديد صف العناوين
                </DialogTitle>
                <DialogDescription className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  اختر صف العناوين الفعلي من الجدول الخام، اربط الأعمدة الأصلية بحقول القاعدة، واحفظ القالب للجهات المتكررة.
                </DialogDescription>
              </div>
            </div>
          </div>
        </DialogHeader>

        <div className="p-4 sm:p-5 space-y-5">
          {isLoading ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3">
              <div className="h-10 w-10 rounded-full border-4 border-primary border-t-transparent animate-spin" />
              <p className="text-xs font-bold text-slate-600 dark:text-slate-300">جاري تجهيز الجدول الخام وقراءة الأعمدة الأصلية...</p>
            </div>
          ) : (
            <>
              {/* File Tabs Switcher */}
              {filesData.length > 1 && (
                <div className="flex items-center gap-2 overflow-x-auto pb-2 border-b border-slate-200 dark:border-slate-800">
                  {filesData.map((file, idx) => (
                    <button
                      key={file.fileName}
                      type="button"
                      onClick={() => setActiveFileIndex(idx)}
                      className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
                        activeFileIndex === idx
                          ? 'bg-slate-900 text-white dark:bg-primary'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {file.fileType === 'excel' ? <FileSpreadsheet className="h-3.5 w-3.5" /> : <FileText className="h-3.5 w-3.5" />}
                      <span className="max-w-[180px] truncate">{file.fileName}</span>
                    </button>
                  ))}
                </div>
              )}

              {/* 1. Target Category, Multi-Sheet Selector & Saved Profiles */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
                <div className="lg:col-span-4 space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block">
                    القسم المستهدف لحفظ هذا الكشف
                  </label>
                  <select
                    value={currentDecision?.category || 'traveler'}
                    onChange={e =>
                      updateCurrentDecision(prev => ({
                        ...prev,
                        category: e.target.value as UnifiedImportCategory
                      }))
                    }
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-800 dark:text-slate-100 outline-none focus:border-primary"
                  >
                    {(Object.entries(CATEGORY_LABELS) as [UnifiedImportCategory, string][]).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>

                {rawSheets.length > 1 && (
                  <div className="lg:col-span-3 space-y-1">
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1">
                      <Layers className="h-3 w-3" />
                      <span>ورقة العمل (Sheet)</span>
                    </label>
                    <select
                      value={currentDecision?.activeSheetIndex ?? 0}
                      onChange={e => handleSwitchSheet(Number(e.target.value))}
                      className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-800 dark:text-slate-100 outline-none focus:border-primary"
                    >
                      {rawSheets.map((s, idx) => (
                        <option key={s.sheetName} value={idx}>
                          {s.sheetName} ({s.totalRowsCount} صف)
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className={`${rawSheets.length > 1 ? 'lg:col-span-5' : 'lg:col-span-8'} space-y-1`}>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1">
                    <BookmarkCheck className="h-3.5 w-3.5 text-emerald-600" />
                    <span>تطبيق أو حفظ قالب جهة محفوظ</span>
                  </label>
                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5">
                    <select
                      defaultValue=""
                      onChange={e => {
                        if (e.target.value) handleApplyProfile(e.target.value);
                      }}
                      className="flex-1 min-w-[150px] h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-800 dark:text-slate-100 outline-none"
                    >
                      <option value="">-- اختر قالباً محفوظاً ({profiles.length}) --</option>
                      {profiles.map(p => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({CATEGORY_LABELS[p.category]})
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={newProfileName}
                      onChange={e => setNewProfileName(e.target.value)}
                      placeholder="اسم القالب للحفظ (مثلاً: كشف قوافل)"
                      className="w-40 sm:w-48 h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs outline-none focus:border-primary"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleSaveAsProfile}
                      className="h-9 px-3 rounded-lg text-xs font-bold gap-1 whitespace-nowrap shrink-0"
                    >
                      <Save className="h-3.5 w-3.5 text-primary" />
                      <span>حفظ كقالب</span>
                    </Button>
                  </div>
                </div>
              </div>

              {/* 2. Raw Excel Grid Preview for Header Row Selection */}
              {activeSheet && (
                <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-white dark:bg-slate-900">
                  <div className="px-3.5 py-2.5 bg-slate-100/80 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
                      <Table2 className="h-4 w-4 text-primary shrink-0" />
                      <span>معاينة الجدول الخام (أول {Math.min(12, activeSheet.previewRows.length)} صفوف)</span>
                      <span className="text-slate-400" aria-hidden="true">·</span>
                      <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 tabular-nums">
                        صف العناوين المحدد حالياً: الصف {(currentDecision?.headerRowIndex ?? 0) + 1}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowRawGrid(v => !v)}
                      className="text-xs font-bold text-primary hover:underline whitespace-nowrap shrink-0"
                    >
                      {showRawGrid ? 'إخفاء المعاينة الخام' : 'عرض المعاينة الخام'}
                    </button>
                  </div>

                  {showRawGrid && (
                    <div className="overflow-x-auto max-h-60 overflow-y-auto adaptive-scroll-region">
                      <table className="w-full text-right text-[11px] border-collapse">
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {activeSheet.previewRows.slice(0, 12).map((rowCells, rIdx) => {
                            const isHeader = rIdx === (currentDecision?.headerRowIndex ?? 0);
                            return (
                              <tr
                                key={rIdx}
                                className={
                                  isHeader
                                    ? 'bg-emerald-50 dark:bg-emerald-950/40 font-bold text-emerald-950 dark:text-emerald-100'
                                    : rIdx < (currentDecision?.headerRowIndex ?? 0)
                                    ? 'bg-slate-50/70 dark:bg-slate-900/60 text-slate-400'
                                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                                }
                              >
                                <td className="p-2 border-l border-slate-200 dark:border-slate-700 whitespace-nowrap w-32 bg-slate-50/80 dark:bg-slate-800/60">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-mono tabular-nums text-[10px] text-slate-500">صف {rIdx + 1}</span>
                                    <button
                                      type="button"
                                      onClick={() => handleSelectHeaderRow(rIdx)}
                                      className={`px-2 py-0.5 rounded text-[10px] font-bold whitespace-nowrap transition-colors ${
                                        isHeader
                                          ? 'bg-emerald-600 text-white'
                                          : 'bg-white dark:bg-slate-700 border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 hover:border-primary hover:text-primary'
                                      }`}
                                    >
                                      {isHeader ? 'صف العناوين ✓' : 'تعيين كعناوين'}
                                    </button>
                                  </div>
                                </td>
                                {rowCells.slice(0, 10).map((cell, cIdx) => (
                                  <td
                                    key={cIdx}
                                    className="p-2 border-l border-slate-100 dark:border-slate-800 max-w-[160px] truncate"
                                    title={String(cell || '')}
                                  >
                                    {String(cell || '') || '—'}
                                  </td>
                                ))}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* 3. Batch-Level Default Values */}
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                    قيم افتراضية موحدة للكشف (تُطبّق على الصفوف الفارغة فقط)
                  </span>
                  <span className="text-[11px] text-slate-500">اختياري</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 block mb-1">المنفذ / المركز الافتراضي</label>
                    <input
                      type="text"
                      value={currentDecision?.batchDefaults.defaultPort || ''}
                      onChange={e =>
                        updateCurrentDecision(prev => ({
                          ...prev,
                          batchDefaults: { ...prev.batchDefaults, defaultPort: e.target.value }
                        }))
                      }
                      placeholder="مثال: مطار صنعاء الدولي"
                      className="w-full h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 block mb-1">الوكالة / الجهة المرسلة</label>
                    <input
                      type="text"
                      value={currentDecision?.batchDefaults.defaultAgency || ''}
                      onChange={e =>
                        updateCurrentDecision(prev => ({
                          ...prev,
                          batchDefaults: { ...prev.batchDefaults, defaultAgency: e.target.value }
                        }))
                      }
                      placeholder="مثال: شركة قوافل / سفارة"
                      className="w-full h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 block mb-1">الجنسية الافتراضية</label>
                    <input
                      type="text"
                      value={currentDecision?.batchDefaults.defaultCountry || ''}
                      onChange={e =>
                        updateCurrentDecision(prev => ({
                          ...prev,
                          batchDefaults: { ...prev.batchDefaults, defaultCountry: e.target.value }
                        }))
                      }
                      placeholder="اليمن (إذا لم يُذكر عمود)"
                      className="w-full h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 block mb-1">تاريخ الإدخال للبيانات</label>
                    <input
                      type="date"
                      value={currentDecision?.batchDefaults.defaultEntryDate || getTodayIsoDate()}
                      onChange={e =>
                        updateCurrentDecision(prev => ({
                          ...prev,
                          batchDefaults: { ...prev.batchDefaults, defaultEntryDate: e.target.value }
                        }))
                      }
                      className="w-full h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono outline-none focus:border-primary"
                    />
                  </div>
                </div>
              </div>

              {/* 4. Original File Headers -> DB Fields Mapping Table */}
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-100/80 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="font-bold text-slate-800 dark:text-slate-100">
                    ربط أعمدة الملف الأصلية بحقول قاعدة البيانات
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                    <span>أعمدة مربوطة: {mappedCount}</span>
                    <span aria-hidden="true">·</span>
                    <span>تُحفظ في معلومات إضافية: {autoInfoCount}</span>
                    <span aria-hidden="true">·</span>
                    <span>الإجمالي: {activeHeaders.length}</span>
                  </div>
                </div>

                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {activeHeaders.map(col => {
                    const sampleVals = activeSamples
                      .map(r => (r ? String(r[col] ?? '').trim() : ''))
                      .filter(Boolean)
                      .slice(0, 2);
                    const targetVal = currentDecision?.columnMappings[col] || 'additionalInfo_auto';
                    const isDirectMapped = targetVal !== 'ignore' && targetVal !== 'additionalInfo_auto';

                    return (
                      <div
                        key={col}
                        className="p-3 md:px-4 md:py-2.5 grid grid-cols-1 md:grid-cols-12 items-center gap-2.5 hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                      >
                        <div className="md:col-span-4 font-bold text-xs text-slate-800 dark:text-slate-100 truncate" title={col}>
                          {col}
                        </div>
                        <div
                          className="md:col-span-3 text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 rounded-lg border border-slate-100 dark:border-slate-700"
                          title={sampleVals.join(' | ')}
                        >
                          {sampleVals.length > 0 ? sampleVals.join(' · ') : '—'}
                        </div>
                        <div className="md:col-span-5 flex items-center gap-2">
                          <select
                            value={targetVal}
                            onChange={e =>
                              updateCurrentDecision(prev => ({
                                ...prev,
                                columnMappings: {
                                  ...prev.columnMappings,
                                  [col]: e.target.value
                                }
                              }))
                            }
                            className={`w-full h-9 rounded-lg border px-2.5 text-xs font-bold outline-none transition-colors ${
                              targetVal === 'ignore'
                                ? 'bg-slate-100 dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-slate-700'
                                : targetVal === 'additionalInfo_auto'
                                ? 'bg-amber-50/70 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 border-amber-300 dark:border-amber-800'
                                : 'bg-emerald-50/80 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200 border-emerald-300 dark:border-emerald-800'
                            }`}
                          >
                            {DB_FIELDS_METADATA.map(f => (
                              <option key={f.key} value={f.key}>
                                {f.label}
                              </option>
                            ))}
                          </select>
                          {isDirectMapped && <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Saved Profiles Management Mini Strip */}
              {profiles.length > 0 && (
                <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2">
                  <Sparkles className="h-3.5 w-3.5 text-primary shrink-0" />
                  <span className="font-bold">القوالب المحفوظة:</span>
                  {profiles.map(p => (
                    <span key={p.id} className="inline-flex items-center gap-1.5 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-0.5 bg-slate-50 dark:bg-slate-800">
                      <button
                        type="button"
                        onClick={() => handleApplyProfile(p.id)}
                        className="font-bold text-slate-700 dark:text-slate-200 hover:text-primary"
                      >
                        {p.name}
                      </button>
                      <button
                        type="button"
                        onClick={() => setProfiles(deleteImportProfile(p.id))}
                        className="text-slate-400 hover:text-rose-600"
                        title="حذف القالب"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        <DialogFooter className="p-3.5 sm:p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} className="rounded-lg w-full sm:w-auto">
            إلغاء
          </Button>
          <Button
            type="button"
            onClick={handleFinalConfirm}
            disabled={isLoading || filesData.length === 0}
            className="rounded-lg bg-primary text-primary-foreground font-bold px-5 gap-2 w-full sm:w-auto"
          >
            <Database className="h-4 w-4" />
            <span>تطبيق المطابقة وتحديث المعاينة ({filesData.length})</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
