import React, { useEffect, useRef, useState } from 'react';
import {
  BrainCircuit,
  Send,
  Paperclip,
  Sparkles,
  Database,
  History,
  CheckCircle2,
  Plus,
  Trash2,
  Languages,
  FolderOutput,
  Download,
  Upload,
  Cloud,
  RefreshCw,
  Search,
  ShieldCheck,
  PenTool,
  FlaskConical,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  X,
  ToggleLeft,
  ToggleRight,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../components/ui/button';
import {
  brain,
  BrainChatMessage,
  BrainKnowledgeRule,
  BrainRuleType,
  LearnedKnowledgeFact,
  SOVEREIGN_BRAIN_UPDATED_EVENT,
} from '../lib/LearningBrainService';
import { chatWithEvolvingBrain } from '../services/geminiService';
import { parseExcelLocally } from '../lib/localDocumentParser';
import { extractPdfTextAndLines, parseMofaDocument } from '../lib/mofaDocumentParser';
import { parseImageDocument } from '../lib/imageDocumentParser';
import {
  CATEGORY_LABELS,
  distributeRecordsToModuleAsync,
  openUnifiedImport,
  UnifiedImportCategory,
} from '../lib/unifiedImportHub';
import { useFirebaseSync } from '../components/FirebaseProvider';

const ALL_CATEGORIES: { value: string; label: string }[] = [
  { value: 'traveler', label: 'المسافرين وحركة المنافذ' },
  { value: 'visa', label: 'مذكرات وتأشيرات الخارجية' },
  { value: 'seizure', label: 'المضبوطات والجوازات المحتجزة' },
  { value: 'correspondence', label: 'المكاتبات والطلبات وإقرارات التسليم' },
  { value: 'permit', label: 'تصاريح التنقل الداخلي' },
  { value: 'foreigner', label: 'الوافدون الأجانب والإقامات' },
  { value: 'refugee', label: 'شؤون اللاجئين (UNHCR)' },
  { value: 'migrant', label: 'المهاجرون غير النظاميين' },
  { value: 'report', label: 'بلاغات الضبط والتحري' },
  { value: 'officer', label: 'ضباط المنافذ' },
  { value: 'movement', label: 'حركة الأطقم والدوريات' },
];

const RULE_TYPE_LABELS: Record<BrainRuleType, string> = {
  routing: 'توجيه وتصنيف القسم',
  extraction: 'استخراج الحقول والبيانات',
  validation: 'التحقق ومنع البيانات الوهمية',
  translation: 'الترجمة الثنائية والمصطلحات',
  handwriting: 'تفسير خط اليد والاختصارات',
};

function mapCategoryToUnified(cat?: string): UnifiedImportCategory {
  const valid: UnifiedImportCategory[] = [
    'traveler',
    'visa',
    'report',
    'seizure',
    'foreigner',
    'migrant',
    'refugee',
    'permit',
    'correspondence',
  ];
  if (cat && valid.includes(cat as UnifiedImportCategory)) {
    return cat as UnifiedImportCategory;
  }
  return 'traveler';
}

interface PreparedAttachment {
  fileName: string;
  fileType: string;
  textContent: string;
  records: Record<string, any>[];
  columns: string[];
  imageBase64?: string;
  mimeType?: string;
}

export default function SmartBrainHub() {
  const { firebaseUser, syncState, syncNow, signInWithGoogle } = useFirebaseSync();

  const [activeTab, setActiveTab] = useState<'chat' | 'database' | 'evolution'>('chat');
  const [refreshTick, setRefreshTick] = useState(0);

  // Chat state
  const [messages, setMessages] = useState<BrainChatMessage[]>(() => brain.getChatHistory());
  const [inputText, setInputText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [pendingAttachment, setPendingAttachment] = useState<PreparedAttachment | null>(null);
  const [isParsingAttachment, setIsParsingAttachment] = useState(false);
  const [savingMsgId, setSavingMsgId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const brainImportInputRef = useRef<HTMLInputElement>(null);

  // Rules & Facts management state
  const [ruleSearch, setRuleSearch] = useState('');
  const [newRuleText, setNewRuleText] = useState('');
  const [newRuleKeywords, setNewRuleKeywords] = useState('');
  const [newRuleCategory, setNewRuleCategory] = useState<string>('correspondence');
  const [newRuleType, setNewRuleType] = useState<BrainRuleType>('routing');

  const [newFactTopic, setNewFactTopic] = useState('');
  const [newFactSource, setNewFactSource] = useState('');
  const [newFactTranslated, setNewFactTranslated] = useState('');
  const [newFactContent, setNewFactContent] = useState('');

  // Sandbox test state
  const [sandboxText, setSandboxText] = useState('');
  const [sandboxResult, setSandboxResult] = useState<any>(null);

  useEffect(() => {
    const onBrainUpdate = () => {
      setRefreshTick(t => t + 1);
      setMessages(brain.getChatHistory());
    };
    window.addEventListener(SOVEREIGN_BRAIN_UPDATED_EVENT, onBrainUpdate);
    return () => window.removeEventListener(SOVEREIGN_BRAIN_UPDATED_EVENT, onBrainUpdate);
  }, []);

  const stats = brain.getBrainStats();
  const rules: BrainKnowledgeRule[] = brain.getAllKnowledgeRules();
  const facts: LearnedKnowledgeFact[] = brain.getLearnedFacts();
  const handwritingLexicon = brain.getHandwritingLexicon(60);
  const evolutionLog = brain.getEvolutionLog();

  const filteredRules = rules.filter(r => {
    if (!ruleSearch.trim()) return true;
    const q = ruleSearch.trim().toLowerCase();
    return (
      r.instructionText.toLowerCase().includes(q) ||
      r.keywords.some(k => k.toLowerCase().includes(q)) ||
      r.targetCategory.toLowerCase().includes(q)
    );
  });

  const handleAttachFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    setIsParsingAttachment(true);
    try {
      const lower = file.name.toLowerCase();

      if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.csv')) {
        const rows = await parseExcelLocally(file);
        const cols = rows.length > 0 ? Object.keys(rows[0]).filter(k => !k.startsWith('_')) : [];
        const sampleLines = rows
          .slice(0, 60)
          .map((r, i) => `${i + 1}. ${r.fullName || ''} | جواز:${r.idNumber || '-'} | جنسية:${r.country || '-'} | حالة:${r.status || '-'}`)
          .join('\n');

        setPendingAttachment({
          fileName: file.name,
          fileType: 'excel',
          textContent: `كشف إكسل (${file.name}) يحتوي على ${rows.length} صف.\nالأعمدة: ${cols.join('، ')}\nعينة السجلات:\n${sampleLines}`,
          records: rows,
          columns: cols,
        });
        toast.success(`تم قراءة ملف الإكسل (${rows.length} سجل) وتجهيزه للتحليل في المحادثة`);
      } else if (lower.endsWith('.pdf')) {
        const buf = await file.arrayBuffer();
        let text = '';
        let parsedRecords: Record<string, any>[] = [];
        try {
          const pdfText = await extractPdfTextAndLines(buf);
          text = pdfText.fullText || '';
        } catch {
          text = '';
        }
        try {
          const mofaParsed = await parseMofaDocument(buf, file.name);
          if (mofaParsed?.request && Array.isArray(mofaParsed.request.beneficiaries) && mofaParsed.request.beneficiaries.length > 0) {
            parsedRecords = mofaParsed.request.beneficiaries.map((b) => ({
              fullName: b.fullName || b.fullNameEn || '',
              passportNumber: b.passportNumber || '',
              nationality: b.nationality || '',
              visaType: mofaParsed.request.requestType || '',
              organization: mofaParsed.request.organization || '',
              additionalInfo: b.profession || '',
            }));
          }
          if (!text && mofaParsed?.extractedTextSample) {
            text = mofaParsed.extractedTextSample;
          }
        } catch {
          // ignore
        }

        setPendingAttachment({
          fileName: file.name,
          fileType: 'pdf',
          textContent: text || `ملف PDF: ${file.name}`,
          records: parsedRecords,
          columns: parsedRecords.length > 0 ? Object.keys(parsedRecords[0]) : [],
        });
        toast.success(`تم استخراج محتوى ملف PDF "${file.name}" وتجهيزه للتحليل`);
      } else if (file.type.startsWith('image/') || /\.(jpg|jpeg|png|webp|bmp)$/i.test(lower)) {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('فشل قراءة الصورة'));
          reader.readAsDataURL(file);
        });

        let ocrRecords: Record<string, any>[] = [];
        let ocrText = '';
        try {
          const imgRes = await parseImageDocument(file);
          ocrText = imgRes.rawTextSample || '';
          ocrRecords = imgRes.records || [];
        } catch {
          ocrText = '';
        }

        setPendingAttachment({
          fileName: file.name,
          fileType: 'image',
          textContent: ocrText || `صورة مرفقة: ${file.name}`,
          records: ocrRecords,
          columns: ocrRecords.length > 0 ? Object.keys(ocrRecords[0]) : [],
          imageBase64: dataUrl,
          mimeType: file.type || 'image/jpeg',
        });
        toast.success(`تم إرفاق الصورة "${file.name}" وقراءة نصوصها`);
      } else {
        const txt = await file.text();
        setPendingAttachment({
          fileName: file.name,
          fileType: 'text',
          textContent: txt.slice(0, 35000),
          records: [],
          columns: [],
        });
        toast.success(`تم إرفاق الملف النصي "${file.name}"`);
      }
    } catch (err: any) {
      toast.error(err?.message || 'تعذر قراءة الملف المرفق');
    } finally {
      setIsParsingAttachment(false);
    }
  };

  const handleSendMessage = async (overrideText?: string) => {
    const rawText = (overrideText ?? inputText).trim();
    if (!rawText && !pendingAttachment) return;

    const effectiveText =
      rawText || `قم بقراءة وتحليل وترجمة المرفق "${pendingAttachment?.fileName}" واستخراج البيانات واقتراح القسم المناسب لحفظه.`;

    const userMsg: BrainChatMessage = {
      id: `msg-u-${Date.now()}`,
      role: 'user',
      text: effectiveText,
      timestamp: new Date().toISOString(),
      attachment: pendingAttachment
        ? {
            fileName: pendingAttachment.fileName,
            fileType: pendingAttachment.fileType,
            recordsCount: pendingAttachment.records.length,
          }
        : undefined,
    };

    const nextHistory = brain.appendChatMessage(userMsg);
    setMessages([...nextHistory]);
    if (!overrideText) setInputText('');

    const attachedToSend = pendingAttachment;
    setPendingAttachment(null);
    setIsSending(true);

    try {
      const response = await chatWithEvolvingBrain({
        message: effectiveText,
        history: nextHistory.slice(-10).map(m => ({ role: m.role, text: m.text })),
        attachmentText: attachedToSend?.textContent,
        attachmentFileName: attachedToSend?.fileName,
        attachmentImageBase64: attachedToSend?.imageBase64,
        attachmentMimeType: attachedToSend?.mimeType,
        attachmentRecords: attachedToSend?.records,
        attachmentColumns: attachedToSend?.columns,
        brainContext: brain.buildBrainSystemContext(),
      });

      const mergedRecords =
        response.extractedRecords && response.extractedRecords.length > 0
          ? response.extractedRecords
          : attachedToSend?.records && attachedToSend.records.length > 0
            ? attachedToSend.records.slice(0, 50)
            : undefined;

      const assistantMsg: BrainChatMessage = {
        id: `msg-a-${Date.now() + 1}`,
        role: 'assistant',
        text: response.replyAr,
        timestamp: new Date().toISOString(),
        translatedText: response.translatedText,
        suggestedCategory: response.suggestedCategory,
        suggestedModuleLabel:
          response.suggestedModuleLabel ||
          (response.suggestedCategory ? CATEGORY_LABELS[mapCategoryToUnified(response.suggestedCategory)] : undefined),
        suggestedModuleReason: response.suggestedModuleReason,
        extractedRecords: mergedRecords,
        learnedRuleProposal: response.learnedRuleProposal,
        learnedFactProposal: response.learnedFactProposal
          ? {
              ...response.learnedFactProposal,
              tags: response.learnedFactProposal.tags || [],
            }
          : undefined,
        mode: response.mode,
      };

      const afterReply = brain.appendChatMessage(assistantMsg);
      setMessages([...afterReply]);
    } catch (err: any) {
      toast.error(err?.message || 'حدث خطأ أثناء معالجة الرسالة');
    } finally {
      setIsSending(false);
    }
  };

  const handleSaveProposedRule = (msg: BrainChatMessage) => {
    if (!msg.learnedRuleProposal) return;
    const p = msg.learnedRuleProposal;
    brain.learnCustomInstruction(
      p.instructionText,
      (p.keywords || []).join('، '),
      p.targetCategory || 'traveler',
      p.ruleType || 'routing'
    );
    const updated = brain.markChatProposalSaved(msg.id, 'rule');
    setMessages([...updated]);
    setRefreshTick(t => t + 1);
    toast.success('تم تثبيت القاعدة الجديدة في قاعدة بيانات الدماغ الدائمة!');
  };

  const handleSaveProposedFact = (msg: BrainChatMessage) => {
    if (!msg.learnedFactProposal) return;
    const f = msg.learnedFactProposal;
    brain.learnFact({
      topic: f.topic,
      content: f.content,
      sourceTerm: f.sourceTerm,
      translatedTerm: f.translatedTerm,
      targetCategory: msg.suggestedCategory,
      tags: f.tags,
    });
    const updated = brain.markChatProposalSaved(msg.id, 'fact');
    setMessages([...updated]);
    setRefreshTick(t => t + 1);
    toast.success('تم حفظ المعرفة والترجمة في قاعدة بيانات الدماغ الدائمة!');
  };

  const handleDepositExtractedRecords = async (msg: BrainChatMessage) => {
    if (!msg.extractedRecords || msg.extractedRecords.length === 0) return;
    const targetCat = mapCategoryToUnified(msg.suggestedCategory);
    setSavingMsgId(msg.id);
    try {
      const res = await distributeRecordsToModuleAsync(
        targetCat,
        msg.extractedRecords,
        `محادثة_الدماغ_${new Date().toISOString().slice(0, 10)}`
      );
      toast.success(
        `تم إيداع (${res.added}) سجل جديد وتحديث (${res.updated}) سجل في [${res.moduleLabel}]` +
          (res.skippedInvalid ? ` (تم استبعاد ${res.skippedInvalid} سجل غير صالح)` : '')
      );
    } catch (err: any) {
      toast.error(err?.message || 'تعذر حفظ السجلات المستخرجة');
    } finally {
      setSavingMsgId(null);
    }
  };

  const handleAddRuleManual = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRuleText.trim()) {
      toast.error('يرجى كتابة نص القاعدة التوجيهية');
      return;
    }
    brain.learnCustomInstruction(newRuleText.trim(), newRuleKeywords.trim(), newRuleCategory, newRuleType);
    setNewRuleText('');
    setNewRuleKeywords('');
    setRefreshTick(t => t + 1);
    toast.success('تمت إضافة القاعدة إلى قاعدة بيانات الدماغ ورفع رقم الإصدار!');
  };

  const handleAddFactManual = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFactTopic.trim() && !newFactSource.trim()) {
      toast.error('يرجى إدخال عنوان الحقيقة أو المصطلح المراد تعليمه');
      return;
    }
    brain.learnFact({
      topic: newFactTopic.trim() || `مصطلح: ${newFactSource.trim()}`,
      content: newFactContent.trim() || `ترجمة وتفسير المصطلح: ${newFactSource.trim()} = ${newFactTranslated.trim()}`,
      sourceTerm: newFactSource.trim() || undefined,
      translatedTerm: newFactTranslated.trim() || undefined,
      tags: ['يدوي', newFactSource.trim() ? 'ترجمة' : 'معرفة'],
    });
    setNewFactTopic('');
    setNewFactSource('');
    setNewFactTranslated('');
    setNewFactContent('');
    setRefreshTick(t => t + 1);
    toast.success('تم حفظ المعرفة/المصطلح في قاعدة بيانات الدماغ!');
  };

  const handleExportBrainDb = () => {
    const json = brain.exportBrainDatabaseJson();
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sovereign_brain_db_v${stats.knowledgeVersion}_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('تم تصدير نسخة احتياطية كاملة من قاعدة بيانات الدماغ');
  };

  const handleImportBrainDb = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    try {
      const text = await file.text();
      const res = brain.importBrainDatabaseJson(text);
      if (res.ok) {
        setRefreshTick(t => t + 1);
        toast.success(`تم دمج قاعدة بيانات الدماغ بنجاح (الإصدار الحالي v${res.importedVersion})`);
      } else {
        toast.error(res.error || 'ملف قاعدة بيانات غير صالح');
      }
    } catch {
      toast.error('فشل استيراد ملف JSON');
    }
  };

  const handleRunSandbox = () => {
    if (!sandboxText.trim()) return;
    const classification = brain.classifyContent(sandboxText, 'sandbox_input.txt', []);
    const entities = brain.extractEntities(sandboxText);
    const parsed = brain.parseUnstructuredOrHandwrittenLines(sandboxText);
    const translated = brain.translateTermOffline(sandboxText);
    setSandboxResult({ classification, entities, parsed, translated });
  };

  return (
    <div className="space-y-6 pb-8" dir="rtl" data-refresh={refreshTick}>
      {/* Header Summary Card (Scrolls naturally with page - zero sticky/fixed) */}
      <div className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 shadow-xs space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="h-14 w-14 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-md">
              <BrainCircuit className="h-7 w-7" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-black text-slate-900">
                  الدماغ السيادي المتطور والمحادثة الذكية
                </h1>
                <span className="bg-indigo-100 text-indigo-800 border border-indigo-200 px-2.5 py-0.5 rounded-lg text-xs font-mono font-bold">
                  DB v{stats.knowledgeVersion}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-600 mt-1 leading-relaxed">
                ذكاء اصطناعي قابل للتعلم والتطور بقاعدة بياناته الخاصة (محلياً + متزامن سحابياً)، يحلل الوثائق ويترجمها ويستخرج سجلاتها ويقترح مكان إيداعها ويتعلم من توجيهاتك مباشرة.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                if (!firebaseUser) {
                  void signInWithGoogle();
                } else {
                  void syncNow().then(r => {
                    if (r) toast.success('تمت مزامنة قاعدة بيانات الدماغ مع Firebase');
                  });
                }
              }}
              disabled={syncState === 'syncing'}
              className="rounded-xl gap-2 font-bold"
            >
              {syncState === 'syncing' ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Cloud className="h-4 w-4 text-indigo-600" />}
              <span>{firebaseUser ? 'مزامنة قاعدة الدماغ سحابياً' : 'ربط سحابة Firebase للدماغ'}</span>
            </Button>
          </div>
        </div>

        {/* Brain Metrics Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3">
            <p className="text-[11px] font-bold text-slate-500">نضج الدماغ التراكمي</p>
            <p className="text-xl font-black text-indigo-700 font-mono tabular-nums mt-0.5">{stats.maturityScore}%</p>
            <div className="h-1.5 w-full bg-slate-200 rounded-full overflow-hidden mt-1.5">
              <div className="h-full bg-indigo-600 rounded-full" style={{ width: `${stats.maturityScore}%` }} />
            </div>
          </div>
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3">
            <p className="text-[11px] font-bold text-slate-500">القواعد التأسيسية</p>
            <p className="text-xl font-black text-slate-900 font-mono tabular-nums mt-0.5">{stats.foundationalRulesCount}</p>
            <p className="text-[10px] text-emerald-700 font-medium mt-0.5">فعّالة منذ البداية</p>
          </div>
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3">
            <p className="text-[11px] font-bold text-slate-500">القواعد المكتسبة منك</p>
            <p className="text-xl font-black text-amber-700 font-mono tabular-nums mt-0.5">{stats.learnedRulesCount}</p>
            <p className="text-[10px] text-slate-500 mt-0.5">من المحادثة والإدخال</p>
          </div>
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3">
            <p className="text-[11px] font-bold text-slate-500">الحقائق والمصطلحات</p>
            <p className="text-xl font-black text-blue-700 font-mono tabular-nums mt-0.5">{stats.factsCount}</p>
            <p className="text-[10px] text-slate-500 mt-0.5">ترجمات وقواعد ميدانية</p>
          </div>
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3">
            <p className="text-[11px] font-bold text-slate-500">تصحيحات خط اليد</p>
            <p className="text-xl font-black text-purple-700 font-mono tabular-nums mt-0.5">{stats.learnedHandwritingTerms}</p>
            <p className="text-[10px] text-slate-500 mt-0.5">معجم التعلم المستمر</p>
          </div>
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3">
            <p className="text-[11px] font-bold text-slate-500">الأعمدة المتعلمة</p>
            <p className="text-xl font-black text-emerald-700 font-mono tabular-nums mt-0.5">{stats.totalKnownColumns}</p>
            <p className="text-[10px] text-slate-500 mt-0.5">بصمات ملفات: {stats.learnedFileSignatures}</p>
          </div>
        </div>

        {/* In-flow Tab Switcher (scrolls naturally with content) */}
        <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={() => setActiveTab('chat')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all ${
              activeTab === 'chat'
                ? 'bg-primary text-white shadow-sm'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Sparkles className="h-4 w-4" />
            <span>المحادثة الذكية وتحليل الوثائق ({messages.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('database')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all ${
              activeTab === 'database'
                ? 'bg-primary text-white shadow-sm'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Database className="h-4 w-4" />
            <span>قاعدة بيانات الدماغ والقواعد ({stats.totalRulesCount})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('evolution')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all ${
              activeTab === 'evolution'
                ? 'bg-primary text-white shadow-sm'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <History className="h-4 w-4" />
            <span>سجل التطور والاختبار التفاعلي ({stats.evolutionEventsCount})</span>
          </button>
        </div>
      </div>

      {/* TAB 1: CONVERSATIONAL BRAIN CHAT */}
      {activeTab === 'chat' && (
        <div className="bg-white border border-slate-200 rounded-3xl p-4 sm:p-6 shadow-xs space-y-5">
          {/* Quick Action Prompts */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-slate-500">أوامر سريعة:</span>
              <button
                type="button"
                onClick={() => void handleSendMessage('ماذا تعلمت حتى الآن؟ اعرض حالة قاعدة بياناتك.')}
                className="text-xs bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 px-3 py-1.5 rounded-xl font-bold"
              >
                ماذا تعلمت؟
              </button>
              <button
                type="button"
                onClick={() =>
                  setInputText('تعلم أن أي مذكرة فيها عبارة "بدون تصريح" أو "يسلح" توضع في قسم المضبوطات')
                }
                className="text-xs bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 px-3 py-1.5 rounded-xl font-bold"
              >
                تعليم قاعدة جديدة
              </button>
              <button
                type="button"
                onClick={() =>
                  setInputText('ترجمة مصطلح Boarding Pass هي بطاقة صعود الطائرة')
                }
                className="text-xs bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 px-3 py-1.5 rounded-xl font-bold"
              >
                تعليم ترجمة مصطلح
              </button>
            </div>
            {messages.length > 0 && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  brain.clearChatHistory();
                  setMessages([]);
                  toast.info('تم تفريغ سجل المحادثة مع الاحتفاظ بكل ما تعلّمه الدماغ في قاعدة بياناته');
                }}
                className="text-xs text-rose-600 hover:bg-rose-50 rounded-xl"
              >
                مسح سجل المحادثة
              </Button>
            )}
          </div>

          {/* Chat Timeline */}
          <div className="space-y-4">
            {messages.length === 0 ? (
              <div className="bg-slate-50 border border-dashed border-slate-300 rounded-2xl p-8 text-center space-y-3">
                <BrainCircuit className="h-12 w-12 text-indigo-500 mx-auto" />
                <h3 className="text-base font-black text-slate-800">ابدأ الحوار أو أرفق أي وثيقة (Excel / PDF / صورة جواز أو مذكرة)</h3>
                <p className="text-xs text-slate-600 max-w-2xl mx-auto leading-relaxed">
                  يمكنك سؤالي عن أي نص، لصق محتوى باللغة الإنجليزية لترجمته واستخراج الأسماء منه، إرسال ملف أو صورة وثيقة لأقترح عليك القسم الصحيح لإضافتها، أو كتابة <span className="font-bold text-indigo-700">"تعلم أن ..."</span> لأحفظ القاعدة في قاعدة بياناتي الدائمة.
                </p>
              </div>
            ) : (
              messages.map(msg => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${msg.role === 'user' ? 'items-start' : 'items-end'}`}
                >
                  <div
                    className={`max-w-4xl w-full sm:w-[90%] rounded-2xl p-4 sm:p-5 border space-y-3 ${
                      msg.role === 'user'
                        ? 'bg-slate-50 border-slate-200 text-slate-900'
                        : 'bg-indigo-50/40 border-indigo-200 text-slate-900'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="font-black flex items-center gap-1.5 text-slate-700">
                        {msg.role === 'user' ? (
                          <span>أنت (الضابط)</span>
                        ) : (
                          <>
                            <BrainCircuit className="h-4 w-4 text-indigo-600" />
                            <span>الدماغ السيادي المتطور</span>
                            <span className="bg-white border border-indigo-200 text-indigo-700 px-2 py-0.5 rounded-md font-bold">
                              {msg.mode === 'gemini' ? 'محرك سحابي + ذاكرة محلية' : 'محرك محلي أوفلاين'}
                            </span>
                          </>
                        )}
                      </span>
                      <span className="text-slate-400 font-mono">
                        {new Date(msg.timestamp).toLocaleString('ar-YE', {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>

                    {msg.attachment && (
                      <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-700">
                        {msg.attachment.fileType === 'excel' ? (
                          <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                        ) : msg.attachment.fileType === 'image' ? (
                          <ImageIcon className="h-4 w-4 text-purple-600" />
                        ) : (
                          <FileText className="h-4 w-4 text-blue-600" />
                        )}
                        <span>مرفق: {msg.attachment.fileName}</span>
                        {msg.attachment.recordsCount > 0 && (
                          <span className="text-emerald-700 font-mono">
                            ({msg.attachment.recordsCount} سجل)
                          </span>
                        )}
                      </div>
                    )}

                    <p className="text-xs sm:text-sm whitespace-pre-wrap leading-relaxed font-medium text-slate-800">
                      {msg.text}
                    </p>

                    {/* Translation Result Card */}
                    {msg.translatedText && (
                      <div className="bg-white border border-blue-200 rounded-xl p-3.5 space-y-1.5">
                        <div className="flex items-center gap-1.5 text-xs font-black text-blue-800">
                          <Languages className="h-4 w-4" />
                          <span>الترجمة المستخلصة:</span>
                        </div>
                        <p className="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed">
                          {msg.translatedText}
                        </p>
                      </div>
                    )}

                    {/* Module Routing Recommendation + Instant Save */}
                    {msg.suggestedCategory && (
                      <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3.5 space-y-2.5">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-xs font-black text-emerald-900">
                            <FolderOutput className="h-4 w-4 text-emerald-700 shrink-0" />
                            <span>
                              المكان المقترح لإيداع البيانات: {msg.suggestedModuleLabel || CATEGORY_LABELS[mapCategoryToUnified(msg.suggestedCategory)]}
                            </span>
                          </div>
                        </div>
                        {msg.suggestedModuleReason && (
                          <p className="text-xs text-emerald-900/80 leading-relaxed">{msg.suggestedModuleReason}</p>
                        )}
                        <div className="flex flex-wrap gap-2 pt-1">
                          {msg.extractedRecords && msg.extractedRecords.length > 0 && (
                            <Button
                              size="sm"
                              onClick={() => void handleDepositExtractedRecords(msg)}
                              disabled={savingMsgId === msg.id}
                              className="rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold gap-1.5"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>
                                {savingMsgId === msg.id
                                  ? 'جاري الإيداع...'
                                  : `حفظ وإيداع (${msg.extractedRecords.length}) سجل في هذا القسم الآن`}
                              </span>
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              openUnifiedImport({
                                category: mapCategoryToUnified(msg.suggestedCategory),
                                sourceTitle: 'محادثة الدماغ الذكي',
                              })
                            }
                            className="rounded-xl text-xs font-bold border-emerald-300 text-emerald-900 bg-white"
                          >
                            فتح نافذة الاستيراد على هذا القسم
                          </Button>
                        </div>
                      </div>
                    )}

                    {/* Extracted Records Table Preview (No sticky thead!) */}
                    {msg.extractedRecords && msg.extractedRecords.length > 0 && (
                      <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2">
                        <p className="text-xs font-black text-slate-700">
                          البيانات والسجلات المستخلصة ({msg.extractedRecords.length}):
                        </p>
                        <div className="overflow-x-auto adaptive-scroll-region">
                          <table className="w-full text-right text-xs border-collapse">
                            <thead>
                              <tr className="bg-slate-100 text-slate-700 border-b border-slate-200">
                                <th className="p-2 font-bold whitespace-nowrap">#</th>
                                <th className="p-2 font-bold whitespace-nowrap">الاسم الكامل</th>
                                <th className="p-2 font-bold whitespace-nowrap">رقم الجواز / المرجع</th>
                                <th className="p-2 font-bold whitespace-nowrap">الجنسية</th>
                                <th className="p-2 font-bold whitespace-nowrap">التأشيرة / الحالة</th>
                                <th className="p-2 font-bold whitespace-nowrap">الجهة / الملاحظات</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {msg.extractedRecords.slice(0, 12).map((rec, idx) => (
                                <tr key={idx} className="hover:bg-slate-50">
                                  <td className="p-2 font-mono text-slate-500">{idx + 1}</td>
                                  <td className="p-2 font-bold text-slate-900 whitespace-nowrap">{rec.fullName || '-'}</td>
                                  <td className="p-2 font-mono text-slate-700 whitespace-nowrap">{rec.idNumber || rec.passportNumber || '-'}</td>
                                  <td className="p-2 whitespace-nowrap">{rec.nationality || rec.country || '-'}</td>
                                  <td className="p-2 whitespace-nowrap">{rec.visaType || rec.status || '-'}</td>
                                  <td className="p-2 text-slate-600 max-w-xs truncate">{rec.organization || rec.agency || rec.additionalInfo || '-'}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {/* Proposed Learned Rule */}
                    {msg.learnedRuleProposal && (
                      <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-1 text-xs">
                          <p className="font-black text-amber-900">قاعدة مقترحة للتعلم الدائم:</p>
                          <p className="text-amber-950 font-medium">{msg.learnedRuleProposal.instructionText}</p>
                          <p className="text-[11px] text-amber-800">
                            القسم: {CATEGORY_LABELS[mapCategoryToUnified(msg.learnedRuleProposal.targetCategory)] || msg.learnedRuleProposal.targetCategory}
                            {msg.learnedRuleProposal.keywords?.length > 0 && ` | الكلمات: ${msg.learnedRuleProposal.keywords.join('، ')}`}
                          </p>
                        </div>
                        {msg.learnedRuleProposal.saved ? (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 bg-white px-3 py-1.5 rounded-xl border border-emerald-200 shrink-0">
                            <CheckCircle2 className="h-4 w-4" />
                            محفوظة في القاعدة
                          </span>
                        ) : (
                          <Button
                            size="sm"
                            onClick={() => handleSaveProposedRule(msg)}
                            className="rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shrink-0"
                          >
                            حفظ القاعدة في الدماغ
                          </Button>
                        )}
                      </div>
                    )}

                    {/* Proposed Learned Fact */}
                    {msg.learnedFactProposal && (
                      <div className="bg-purple-50 border border-purple-200 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-1 text-xs">
                          <p className="font-black text-purple-900">معرفة / ترجمة مقترحة للحفظ: {msg.learnedFactProposal.topic}</p>
                          <p className="text-purple-950">{msg.learnedFactProposal.content}</p>
                        </div>
                        {msg.learnedFactProposal.saved ? (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 bg-white px-3 py-1.5 rounded-xl border border-emerald-200 shrink-0">
                            <CheckCircle2 className="h-4 w-4" />
                            محفوظة في الذاكرة
                          </span>
                        ) : (
                          <Button
                            size="sm"
                            onClick={() => handleSaveProposedFact(msg)}
                            className="rounded-xl bg-purple-700 hover:bg-purple-800 text-white text-xs font-bold shrink-0"
                          >
                            حفظ المعرفة في الدماغ
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Pending Attachment Chip */}
          {pendingAttachment && (
            <div className="bg-indigo-50 border border-indigo-200 rounded-2xl p-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs font-bold text-indigo-950 min-w-0">
                <Paperclip className="h-4 w-4 text-indigo-600 shrink-0" />
                <span className="truncate">{pendingAttachment.fileName}</span>
                {pendingAttachment.records.length > 0 && (
                  <span className="bg-white px-2 py-0.5 rounded-md text-emerald-700 border border-emerald-200">
                    {pendingAttachment.records.length} سجل
                  </span>
                )}
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setPendingAttachment(null)}
                className="h-7 w-7 text-slate-500 hover:text-rose-600"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          )}

          {/* Message Composer (Flows inline at bottom of card — NOT fixed/sticky) */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3 space-y-3">
            <textarea
              rows={3}
              value={inputText}
              onChange={e => setInputText(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSendMessage();
                }
              }}
              placeholder="اكتب سؤالك، أو الصق نصاً إنجليزياً/عربياً للتحليل والترجمة، أو اكتب: تعلم أن [القاعدة]..."
              className="w-full bg-white border border-slate-200 rounded-xl p-3 text-xs sm:text-sm outline-none focus:ring-2 focus:ring-primary/20 resize-y"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv,.pdf,.txt,.jpg,.jpeg,.png,.webp"
                  onChange={handleAttachFile}
                  className="hidden"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isParsingAttachment || isSending}
                  onClick={() => fileInputRef.current?.click()}
                  className="rounded-xl gap-2 text-xs font-bold bg-white"
                >
                  <Paperclip className="h-4 w-4 text-indigo-600" />
                  <span>{isParsingAttachment ? 'جاري قراءة الملف...' : 'إرفاق ملف (Excel / PDF / صورة)'}</span>
                </Button>
              </div>
              <Button
                type="button"
                disabled={isSending || (!inputText.trim() && !pendingAttachment)}
                onClick={() => void handleSendMessage()}
                className="rounded-xl gap-2 text-xs sm:text-sm font-bold px-5"
              >
                {isSending ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                <span>{isSending ? 'جاري التحليل والرد...' : 'إرسال للدماغ الذكي'}</span>
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: BRAIN DATABASE & RULES */}
      {activeTab === 'database' && (
        <div className="space-y-6">
          {/* Backup, Restore & Cloud Sync Bar */}
          <div className="bg-white border border-slate-200 rounded-3xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
            <div>
              <h2 className="text-base font-black text-slate-900">إدارة قاعدة بيانات الدماغ الخاصة والنسخ الاحتياطي</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                تُحفظ كل القواعد والمصطلحات وخبرات خط اليد في IndexedDB محلياً وتُزامن تلقائياً مع Firebase Firestore.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                ref={brainImportInputRef}
                type="file"
                accept=".json"
                onChange={handleImportBrainDb}
                className="hidden"
              />
              <Button variant="outline" size="sm" onClick={handleExportBrainDb} className="rounded-xl gap-1.5 text-xs font-bold">
                <Download className="h-4 w-4" />
                <span>تصدير قاعدة الدماغ (JSON)</span>
              </Button>
              <Button variant="outline" size="sm" onClick={() => brainImportInputRef.current?.click()} className="rounded-xl gap-1.5 text-xs font-bold">
                <Upload className="h-4 w-4" />
                <span>استيراد ودمج نسخة</span>
              </Button>
            </div>
          </div>

          {/* Forms Grid: Add New Rule + Add Learned Fact/Translation */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <form onSubmit={handleAddRuleManual} className="bg-white border border-slate-200 rounded-3xl p-5 shadow-xs space-y-4">
              <div className="flex items-center gap-2 text-slate-900">
                <ShieldCheck className="h-5 w-5 text-indigo-600" />
                <h3 className="text-base font-black">إضافة قاعدة ذكية جديدة للدماغ</h3>
              </div>
              <div className="space-y-3">
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">نص القاعدة التوجيهية</label>
                  <textarea
                    rows={2}
                    value={newRuleText}
                    onChange={e => setNewRuleText(e.target.value)}
                    placeholder="مثال: أي خطاب رسمي يتضمن إقرار استلام موقع من شخص أو جهة يُوجه مباشرة للمكاتبات"
                    className="w-full border border-slate-300 rounded-xl p-2.5 text-xs outline-none focus:ring-2 focus:ring-primary/20"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">الكلمات الدلالية (مفصولة بفاصلة)</label>
                  <input
                    type="text"
                    value={newRuleKeywords}
                    onChange={e => setNewRuleKeywords(e.target.value)}
                    placeholder="مثال: إقرار استلام، أقر أنا، مذكرة تسليم، خطاب"
                    className="w-full border border-slate-300 rounded-xl p-2.5 text-xs outline-none focus:ring-2 focus:ring-primary/20"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">القسم المستهدف</label>
                    <select
                      value={newRuleCategory}
                      onChange={e => setNewRuleCategory(e.target.value)}
                      className="w-full border border-slate-300 rounded-xl p-2 text-xs font-bold bg-white"
                    >
                      {ALL_CATEGORIES.map(c => (
                        <option key={c.value} value={c.value}>{c.label}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">نوع القاعدة</label>
                    <select
                      value={newRuleType}
                      onChange={e => setNewRuleType(e.target.value as BrainRuleType)}
                      className="w-full border border-slate-300 rounded-xl p-2 text-xs font-bold bg-white"
                    >
                      {Object.entries(RULE_TYPE_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>{v}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <Button type="submit" className="w-full rounded-xl gap-2 text-xs font-bold">
                  <Plus className="h-4 w-4" />
                  <span>حفظ القاعدة في قاعدة بيانات الدماغ</span>
                </Button>
              </div>
            </form>

            <form onSubmit={handleAddFactManual} className="bg-white border border-slate-200 rounded-3xl p-5 shadow-xs space-y-4">
              <div className="flex items-center gap-2 text-slate-900">
                <Languages className="h-5 w-5 text-emerald-600" />
                <h3 className="text-base font-black">تعليم ترجمة مصطلح أو حقيقة ميدانية</h3>
              </div>
              <div className="space-y-3">
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">العنوان / الموضوع</label>
                  <input
                    type="text"
                    value={newFactTopic}
                    onChange={e => setNewFactTopic(e.target.value)}
                    placeholder="مثال: تصنيف رحلات الإخلاء الطبي"
                    className="w-full border border-slate-300 rounded-xl p-2.5 text-xs outline-none focus:ring-2 focus:ring-primary/20"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">المصطلح الأجنبي / المختصر</label>
                    <input
                      type="text"
                      value={newFactSource}
                      onChange={e => setNewFactSource(e.target.value)}
                      placeholder="مثال: MEDEVAC"
                      className="w-full border border-slate-300 rounded-xl p-2.5 text-xs font-mono outline-none focus:ring-2 focus:ring-primary/20"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">الترجمة / المعنى المعتمد</label>
                    <input
                      type="text"
                      value={newFactTranslated}
                      onChange={e => setNewFactTranslated(e.target.value)}
                      placeholder="مثال: إخلاء طبي"
                      className="w-full border border-slate-300 rounded-xl p-2.5 text-xs outline-none focus:ring-2 focus:ring-primary/20"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">التفاصيل والسياق الميداني</label>
                  <input
                    type="text"
                    value={newFactContent}
                    onChange={e => setNewFactContent(e.target.value)}
                    placeholder="شرح إضافي يعتمد عليه الدماغ عند قراءة الكشوفات"
                    className="w-full border border-slate-300 rounded-xl p-2.5 text-xs outline-none focus:ring-2 focus:ring-primary/20"
                  />
                </div>
                <Button type="submit" variant="secondary" className="w-full rounded-xl gap-2 text-xs font-bold">
                  <Plus className="h-4 w-4" />
                  <span>حفظ المعلومة والترجمة في الدماغ</span>
                </Button>
              </div>
            </form>
          </div>

          {/* Rules List */}
          <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h3 className="text-base font-black text-slate-900">
                سجل القواعد التأسيسية والمكتسبة ({filteredRules.length})
              </h3>
              <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 w-full sm:w-72">
                <Search className="h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={ruleSearch}
                  onChange={e => setRuleSearch(e.target.value)}
                  placeholder="بحث في القواعد والكلمات..."
                  className="bg-transparent text-xs outline-none w-full"
                />
              </div>
            </div>

            <div className="space-y-2.5">
              {filteredRules.map(rule => (
                <div
                  key={rule.id}
                  className={`border rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 ${
                    rule.enabled ? 'bg-slate-50/70 border-slate-200' : 'bg-slate-100/60 border-slate-200 opacity-60'
                  }`}
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span
                        className={`px-2 py-0.5 rounded-md font-bold ${
                          rule.isFoundational
                            ? 'bg-indigo-100 text-indigo-800 border border-indigo-200'
                            : 'bg-amber-100 text-amber-800 border border-amber-200'
                        }`}
                      >
                        {rule.isFoundational ? 'قاعدة تأسيسية' : 'مكتسبة ذاتياً'}
                      </span>
                      <span className="bg-white border border-slate-200 text-slate-700 px-2 py-0.5 rounded-md font-bold">
                        {RULE_TYPE_LABELS[rule.ruleType] || rule.ruleType}
                      </span>
                      <span className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-2 py-0.5 rounded-md font-bold">
                        {CATEGORY_LABELS[mapCategoryToUnified(rule.targetCategory)] || rule.targetCategory}
                      </span>
                      <span className="text-slate-500 font-mono">تطبيقات: {rule.hits}</span>
                    </div>
                    <p className="text-xs sm:text-sm font-bold text-slate-900">{rule.instructionText}</p>
                    {rule.keywords.length > 0 && (
                      <p className="text-[11px] text-slate-500">
                        الكلمات المفتاحية: {rule.keywords.join(' · ')}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        brain.toggleKnowledgeRule(rule.id);
                        setRefreshTick(t => t + 1);
                      }}
                      className="rounded-xl gap-1.5 text-xs font-bold"
                    >
                      {rule.enabled ? (
                        <>
                          <ToggleRight className="h-4 w-4 text-emerald-600" />
                          <span>مفعّلة</span>
                        </>
                      ) : (
                        <>
                          <ToggleLeft className="h-4 w-4 text-slate-400" />
                          <span>معطلة</span>
                        </>
                      )}
                    </Button>
                    {!rule.isFoundational && (
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => {
                          brain.deleteKnowledgeRule(rule.id);
                          setRefreshTick(t => t + 1);
                          toast.info('تم حذف القاعدة');
                        }}
                        className="text-rose-600 hover:bg-rose-50 rounded-xl"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Learned Facts & Handwriting Lexicon */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-xs space-y-3">
              <h3 className="text-base font-black text-slate-900">
                الحقائق والمصطلحات المترجمة المحفوظة ({facts.length})
              </h3>
              <div className="space-y-2">
                {facts.map(f => (
                  <div key={f.id} className="bg-slate-50 border border-slate-200 rounded-2xl p-3 flex items-start justify-between gap-2">
                    <div className="space-y-1 text-xs">
                      <p className="font-black text-slate-900">{f.topic}</p>
                      {f.sourceTerm && f.translatedTerm && (
                        <p className="font-mono text-indigo-700 font-bold">
                          {f.sourceTerm} ⇐ {f.translatedTerm}
                        </p>
                      )}
                      <p className="text-slate-600">{f.content}</p>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => {
                        brain.deleteFact(f.id);
                        setRefreshTick(t => t + 1);
                      }}
                      className="text-rose-500 hover:bg-rose-50 h-8 w-8 shrink-0"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-xs space-y-3">
              <div className="flex items-center gap-2">
                <PenTool className="h-4 w-4 text-purple-600" />
                <h3 className="text-base font-black text-slate-900">
                  معجم تصحيحات خط اليد المكتسب ({handwritingLexicon.length})
                </h3>
              </div>
              {handwritingLexicon.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">
                  سيبدأ المعجم بالامتلاء تلقائياً كلما عدّلت نصوصاً مقروءة بخط اليد أثناء المراجعة.
                </p>
              ) : (
                <div className="space-y-2">
                  {handwritingLexicon.map(hw => (
                    <div key={hw.normalizedPattern} className="bg-slate-50 border border-slate-200 rounded-2xl p-3 flex items-center justify-between gap-2 text-xs">
                      <div>
                        <span className="text-rose-700 line-through ml-2">{hw.rawPattern}</span>
                        <span className="font-black text-emerald-800">← {hw.correctedText}</span>
                        <span className="text-[11px] text-slate-400 mr-2 font-mono">({hw.hits}×)</span>
                      </div>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => {
                          brain.removeHandwritingLexiconEntry(hw.normalizedPattern);
                          setRefreshTick(t => t + 1);
                        }}
                        className="text-rose-500 hover:bg-rose-50 h-7 w-7"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: EVOLUTION LOG & SANDBOX */}
      {activeTab === 'evolution' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-xs space-y-4">
            <div className="flex items-center gap-2">
              <FlaskConical className="h-5 w-5 text-indigo-600" />
              <h3 className="text-base font-black text-slate-900">مختبر اختبار ذكاء التصنيف والاستخلاص</h3>
            </div>
            <textarea
              rows={3}
              value={sandboxText}
              onChange={e => setSandboxText(e.target.value)}
              placeholder="ألصق أي سطر من مذكرة أو جواز أو كشف هنا لاختبار تصنيف الدماغ واستخراجه وترجمته فوراً..."
              className="w-full border border-slate-300 rounded-2xl p-3 text-xs sm:text-sm outline-none focus:ring-2 focus:ring-primary/20"
            />
            <Button onClick={handleRunSandbox} className="rounded-xl gap-2 text-xs font-bold">
              <Sparkles className="h-4 w-4" />
              <span>اختبار تحليل الدماغ الآن</span>
            </Button>

            {sandboxResult && (
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-2 text-xs">
                <p className="font-black text-indigo-900">
                  التصنيف: {CATEGORY_LABELS[mapCategoryToUnified(sandboxResult.classification.category)] || sandboxResult.classification.category} (الثقة: {sandboxResult.classification.confidence}%)
                </p>
                <p className="text-slate-700">السبب: {sandboxResult.classification.reason}</p>
                {sandboxResult.translated && (
                  <p className="text-blue-800">الترجمة: {sandboxResult.translated}</p>
                )}
                <p className="text-emerald-800 font-bold">
                  السجلات المكتشفة: {sandboxResult.parsed?.records?.length || 0}
                </p>
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-xs space-y-3">
            <h3 className="text-base font-black text-slate-900">سجل تطور قاعدة بيانات الدماغ ({evolutionLog.length})</h3>
            <div className="space-y-2">
              {evolutionLog.map(ev => (
                <div key={ev.id} className="bg-slate-50 border border-slate-200 rounded-2xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2.5">
                    <span className="bg-indigo-100 text-indigo-800 px-2 py-0.5 rounded-md font-mono font-bold">
                      v{ev.version}
                    </span>
                    <span className="font-bold text-slate-800">{ev.summary}</span>
                  </div>
                  <span className="text-slate-400 font-mono text-[11px]">
                    {new Date(ev.timestamp).toLocaleString('ar-YE')}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
