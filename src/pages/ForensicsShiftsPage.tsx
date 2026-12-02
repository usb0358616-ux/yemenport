import React, { useMemo, useState } from 'react';
import {
  Fingerprint,
  Languages,
  AlertTriangle,
  CalendarClock,
  ShieldAlert,
  Search,
  CheckCircle2,
  Plus,
  BadgeAlert
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import {
  addAuditLog,
  confirmShiftHandover,
  getCurrentUser,
  getForeigners,
  getMovementPermits,
  getOfficerShifts,
  getPreEntryPermits,
  getRefugees,
  getSeizures,
  getSponsorStayControls,
  getTravelers,
  saveOfficerShifts
} from '@/lib/storage';
import { hasPermission } from '@/lib/rbac';
import { SOVEREIGN_PORTS } from '@/lib/constants';
import {
  computeBilingualPhoneticKey,
  evaluateExpiryAndFines,
  inspectNationalIdPattern,
  phoneticTokenOverlapScore
} from '@/lib/identityForensics';
import { OfficerShiftRoster } from '@/lib/types';

export default function ForensicsShiftsPage() {
  const user = getCurrentUser();
  const canManageShifts = hasPermission(user, 'manage_shifts');

  const [activeTab, setActiveTab] = useState<'phonetic' | 'id_000' | 'expiry_fines' | 'shifts'>('phonetic');

  // 1. Bilingual Phonetic Search State
  const [phoneticQuery, setPhoneticQuery] = useState('Mohamed Ali Saleh');

  // 2. Single 000 ID Tester
  const [testIdInput, setTestIdInput] = useState('0004519823');

  // 4. 24h Shifts State
  const [shifts, setShifts] = useState<OfficerShiftRoster[]>(() => getOfficerShifts());
  const [handoverNotesById, setHandoverNotesById] = useState<Record<string, string>>({});
  const [showNewShiftForm, setShowNewShiftForm] = useState(false);
  const [newShiftPortId, setNewShiftPortId] = useState(SOVEREIGN_PORTS[0].id);
  const [newShiftSlot, setNewShiftSlot] = useState<OfficerShiftRoster['shiftSlot']>('صباحية (08:00-16:00)');
  const [newOfficerName, setNewOfficerName] = useState('');
  const [newOfficerRank, setNewOfficerRank] = useState('نقيب');

  // Phonetic Corpus Search
  const phoneticResults = useMemo(() => {
    const q = phoneticQuery.trim();
    if (!q) return [];
    const targetKey = computeBilingualPhoneticKey(q);

    const corpus: {
      source: string;
      name: string;
      passportOrId: string;
      status: string;
      score: number;
      phoneticKey: string;
    }[] = [];

    for (const t of getTravelers()) {
      const tName = [t.firstName, t.secondName, t.thirdName, t.fourthName, t.lastName].filter(Boolean).join(' ').trim() || t.passportName || t.idNumber;
      const score = Math.max(
        phoneticTokenOverlapScore(q, tName),
        phoneticTokenOverlapScore(q, t.passportName || '')
      );
      if (score >= 45) {
        corpus.push({
          source: 'سجل المسافرين',
          name: tName,
          passportOrId: t.idNumber || '-',
          status: t.travelAllowed === 'لا' ? 'ممنوع من السفر' : 'مسموح',
          score,
          phoneticKey: computeBilingualPhoneticKey(tName)
        });
      }
    }

    for (const p of getPreEntryPermits()) {
      const score = Math.max(
        phoneticTokenOverlapScore(q, p.travelerName),
        phoneticTokenOverlapScore(q, p.travelerNameEn || '')
      );
      if (score >= 45) {
        corpus.push({
          source: 'إذن الدخول المسبق',
          name: `${p.travelerName}${p.travelerNameEn ? ` (${p.travelerNameEn})` : ''}`,
          passportOrId: p.passportNumber,
          status: p.approvalStage.replace(/_/g, ' '),
          score,
          phoneticKey: computeBilingualPhoneticKey(p.travelerName)
        });
      }
    }

    for (const f of getForeigners()) {
      const score = phoneticTokenOverlapScore(q, f.fullName);
      if (score >= 45) {
        corpus.push({
          source: 'إقامات الأجانب',
          name: f.fullName,
          passportOrId: f.passportNumber || f.residenceNumber,
          status: f.securityClearanceStatus,
          score,
          phoneticKey: computeBilingualPhoneticKey(f.fullName)
        });
      }
    }

    for (const s of getSeizures()) {
      const score = phoneticTokenOverlapScore(q, s.travelerName);
      if (score >= 45) {
        corpus.push({
          source: 'محاضر الضبط',
          name: s.travelerName,
          passportOrId: s.passportNumber || s.recordNumber,
          status: s.status,
          score,
          phoneticKey: computeBilingualPhoneticKey(s.travelerName)
        });
      }
    }

    return {
      queryKey: targetKey,
      matches: corpus.sort((a, b) => b.score - a.score).slice(0, 40)
    };
  }, [phoneticQuery]);

  // 000 ID & Fake ID Sweep across all modules
  const idAnomalies = useMemo(() => {
    const anomalies: {
      module: string;
      personName: string;
      rawId: string;
      severity: 'critical' | 'medium';
      reason: string;
    }[] = [];

    for (const t of getTravelers()) {
      const tName = [t.firstName, t.secondName, t.thirdName, t.fourthName, t.lastName].filter(Boolean).join(' ').trim() || t.passportName || t.idNumber;
      const res = inspectNationalIdPattern(t.idNumber);
      if (!res.isValid) {
        anomalies.push({
          module: 'المسافرين',
          personName: tName,
          rawId: t.idNumber,
          severity: res.severity === 'critical' ? 'critical' : 'medium',
          reason: res.reason
        });
      }
    }

    for (const p of getPreEntryPermits()) {
      if (p.nationalId) {
        const res = inspectNationalIdPattern(p.nationalId);
        if (!res.isValid) {
          anomalies.push({
            module: 'أذونات الدخول المسبق',
            personName: p.travelerName,
            rawId: p.nationalId,
            severity: res.severity === 'critical' ? 'critical' : 'medium',
            reason: res.reason
          });
        }
      }
    }

    for (const sp of getSponsorStayControls()) {
      const res = inspectNationalIdPattern(sp.localSponsorNationalId);
      if (!res.isValid) {
        anomalies.push({
          module: 'الضامن المحلي',
          personName: `${sp.localSponsorName} (للضيف ${sp.travelerName})`,
          rawId: sp.localSponsorNationalId,
          severity: res.severity === 'critical' ? 'critical' : 'medium',
          reason: res.reason
        });
      }
    }

    return anomalies;
  }, []);

  const singleIdTestResult = useMemo(() => inspectNationalIdPattern(testIdInput), [testIdInput]);

  // Expiry & Overstay Fines across Travelers, Foreigners, Refugees, Permits
  const expiryItems = useMemo(() => {
    const items: {
      source: string;
      name: string;
      docNumber: string;
      expiryDate: string;
      band: 'warn_30d' | 'warn_7d' | 'expired';
      label: string;
      estimatedFineYer: number;
    }[] = [];

    const checkAndPush = (source: string, name: string, docNumber: string, expiryDate?: string) => {
      if (!expiryDate) return;
      const ev = evaluateExpiryAndFines(expiryDate);
      if (ev.band !== 'valid') {
        items.push({
          source,
          name,
          docNumber,
          expiryDate,
          band: ev.band,
          label: ev.label,
          estimatedFineYer: ev.estimatedFineYer
        });
      }
    };

    getTravelers().forEach(t => {
      const tName = [t.firstName, t.secondName, t.thirdName, t.fourthName, t.lastName].filter(Boolean).join(' ').trim() || t.passportName || t.idNumber;
      checkAndPush('جواز مسافر', tName, t.idNumber, t.expiryDate);
    });
    getForeigners().forEach(f => checkAndPush('إقامة أجنبي', f.fullName, f.residenceNumber, f.residenceExpiryDate));
    getRefugees().forEach(r => checkAndPush('تصريح لجوء', r.fullName, r.temporaryPermitNumber, r.permitExpiryDate));
    getMovementPermits().forEach(m => checkAndPush('تصريح تنقل', m.delegationName, m.permitCode, m.validTo));

    return items.sort((a, b) => b.estimatedFineYer - a.estimatedFineYer);
  }, []);

  const totalEstimatedFines = useMemo(
    () => expiryItems.reduce((acc, item) => acc + item.estimatedFineYer, 0),
    [expiryItems]
  );

  const handleCreateShift = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageShifts) {
      toast.error('لا تملك صلاحية إدارة مناوبات الضباط.');
      return;
    }
    if (!newOfficerName.trim()) {
      toast.error('يرجى إدخال اسم الضابط المناوب.');
      return;
    }
    const port = SOVEREIGN_PORTS.find(p => p.id === newShiftPortId) || SOVEREIGN_PORTS[0];
    const nowIso = new Date().toISOString();
    const newShift: OfficerShiftRoster = {
      id: `shf-${Date.now()}`,
      portId: port.id,
      portName: port.name,
      governorate: port.governorate,
      shiftDate: nowIso.split('T')[0],
      shiftSlot: newShiftSlot,
      primaryOfficerName: `${newOfficerRank} / ${newOfficerName.trim()}`,
      primaryOfficerRank: newOfficerRank,
      investigatingOfficer: `${newOfficerRank} / ${newOfficerName.trim()}`,
      openAlertsCount: idAnomalies.length,
      handoverNotes: 'مناوبة مجدولة حديثاً — استلام العهدة الإلكترونية والباركود',
      notes: 'مناوبة مجدولة حديثاً — استلام العهدة الإلكترونية والباركود',
      status: 'نشطة_الآن',
      createdAt: nowIso,
      updatedAt: nowIso
    };
    const next = [newShift, ...shifts];
    saveOfficerShifts(next);
    setShifts(next);
    addAuditLog('توثيق مناوبة', 'مناوبات المنافذ', `إدراج مناوبة (${newShiftSlot}) للضابط ${newShift.primaryOfficerName} في ${port.name}`, newShift.id);
    toast.success('تمت جدولة المناوبة وتوثيقها في السجل.');
    setShowNewShiftForm(false);
    setNewOfficerName('');
  };

  return (
    <div className="space-y-6" dir="rtl">
      {/* Header Banner */}
      <div className="rounded-3xl bg-gradient-to-l from-slate-900 via-rose-950 to-slate-900 p-6 sm:p-8 text-white shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-bold text-amber-300 border border-white/15">
              <Fingerprint className="h-4 w-4" />
              <span>التدقيق الجنائي الرقمي + الإنذار المبكر + مناوبات 24 ساعة</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black">
              كاشف هوية 000 والمطابقة الصوتية والإنذار المبكر والمناوبات
            </h1>
            <p className="text-xs sm:text-sm text-slate-200 max-w-3xl leading-relaxed">
              منع التلاعب بتهجئة الأسماء العربية والإنجليزية، وكشف أرقام الهويات الوهمية التي تبدأ بـ <code className="font-mono text-amber-300">000</code>، واحتساب غرامات التأخير وإنذارات انتهاء الإقامات (30/7 أيام)، وتوثيق تسليم العهدة الأمنية لمناوبات المنافذ 24 ساعة.
            </p>
          </div>
          <div className="grid grid-cols-3 gap-2 sm:gap-3 shrink-0">
            <div className="rounded-2xl bg-rose-500/20 border border-rose-300/30 px-3 py-3 text-center">
              <p className="text-[11px] text-rose-100">شذوذ هوية 000</p>
              <p className="text-xl font-black font-mono tabular-nums mt-0.5">{idAnomalies.length}</p>
            </div>
            <div className="rounded-2xl bg-amber-500/20 border border-amber-300/30 px-3 py-3 text-center">
              <p className="text-[11px] text-amber-100">وثائق منتهية/حرجة</p>
              <p className="text-xl font-black font-mono tabular-nums mt-0.5">{expiryItems.length}</p>
            </div>
            <div className="rounded-2xl bg-white/10 border border-white/15 px-3 py-3 text-center">
              <p className="text-[11px] text-slate-200">مناوبات مسجلة</p>
              <p className="text-xl font-black font-mono tabular-nums mt-0.5">{shifts.length}</p>
            </div>
          </div>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { key: 'phonetic', label: 'المطابقة الصوتية للأسماء (عربي/إنجليزي)', icon: Languages },
          { key: 'id_000', label: `كاشف الأصفار 000 والتزوير (${idAnomalies.length})`, icon: BadgeAlert },
          { key: 'expiry_fines', label: `الإنذار المبكر والغرامات (${expiryItems.length})`, icon: AlertTriangle },
          { key: 'shifts', label: `مناوبات الضباط 24 ساعة (${shifts.length})`, icon: CalendarClock }
        ].map(tab => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key as any)}
              className={`px-3.5 py-2.5 rounded-xl text-xs font-bold border flex items-center gap-2 transition-colors ${
                activeTab === tab.key
                  ? 'bg-primary text-white border-primary'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Icon className="h-4 w-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Panel 1: Bilingual Phonetic Cross-Matching */}
      {activeTab === 'phonetic' && (
        <Card className="border-slate-200 shadow-xs">
          <CardHeader>
            <CardTitle className="text-base font-bold flex items-center gap-2">
              <Languages className="h-5 w-5 text-primary" />
              محرك المطابقة الصوتية ثنائي اللغة (لمنع تبديل التهجئة مثل Mohamed / Mohammed / محمد)
            </CardTitle>
            <CardDescription className="text-xs">
              أدخل أي اسم بالعربية أو الإنجليزية لحساب البصمة الصوتية (Phonetic Skeleton) ومطابقتها عبر جميع السجلات.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="h-4 w-4 text-slate-400 absolute right-3 top-3" />
                <Input
                  value={phoneticQuery}
                  onChange={e => setPhoneticQuery(e.target.value)}
                  placeholder="مثال: Mohamed Ali Saleh أو محمد علي صالح أو Carlos"
                  className="pr-9"
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {['Mohamed Ali Saleh', 'محمد علي صالح', 'Carlos Fernandez'].map(sample => (
                  <Button
                    key={sample}
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setPhoneticQuery(sample)}
                    className="text-xs"
                  >
                    {sample}
                  </Button>
                ))}
              </div>
            </div>

            {!Array.isArray(phoneticResults) && (
              <div className="space-y-3">
                <div className="rounded-xl bg-slate-50 border border-slate-200 px-4 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
                  <span>المفتاح الصوتي الموحد للاستعلام:</span>
                  <code className="font-mono font-black text-primary bg-white px-2.5 py-1 rounded border">
                    {phoneticResults.queryKey || '-'}
                  </code>
                </div>

                {phoneticResults.matches.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">
                    لا توجد تطابقات صوتية بنسبة أعلى من 45% في السجلات الحالية.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {phoneticResults.matches.map((m, idx) => (
                      <div key={idx} className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant="outline">{m.source}</Badge>
                            <span className="font-black text-sm text-slate-900">{m.name}</span>
                          </div>
                          <p className="text-xs text-slate-600">
                            رقم الوثيقة: <span className="font-mono font-bold">{m.passportOrId}</span> · الحالة: <strong>{m.status}</strong> · المفتاح: <code className="font-mono text-[11px]">{m.phoneticKey}</code>
                          </p>
                        </div>
                        <Badge variant={m.score >= 80 ? 'destructive' : 'secondary'} className="font-mono tabular-nums text-xs shrink-0">
                          تطابق صوتي {m.score}%
                        </Badge>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Panel 2: 000 Forged ID Detector */}
      {activeTab === 'id_000' && (
        <div className="space-y-4">
          <Card className="border-slate-200 shadow-xs">
            <CardHeader>
              <CardTitle className="text-base font-bold">فحص فوري لرقم وطني أو هوية (كشف نمط 000 أو التكرار الوهمي)</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <Input
                value={testIdInput}
                onChange={e => setTestIdInput(e.target.value)}
                placeholder="أدخل رقماً وطنياً للفحص الفوري (مثال: 0004519823 أو 1111111)"
                className="font-mono max-w-md"
                dir="ltr"
              />
              <div className={`rounded-xl border p-3 text-xs font-bold ${
                singleIdTestResult.isValid
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                  : 'border-rose-300 bg-rose-50 text-rose-900'
              }`}>
                {singleIdTestResult.isValid
                  ? `الرقم (${singleIdTestResult.normalizedDigits || '-'}) سليم بنيوياً ولا يحمل نمط 000 الوهمي.`
                  : singleIdTestResult.reason}
              </div>
            </CardContent>
          </Card>

          <Card className="border-slate-200 shadow-xs">
            <CardHeader>
              <CardTitle className="text-base font-bold flex items-center gap-2">
                <ShieldAlert className="h-5 w-5 text-rose-600" />
                نتائج المسح الشامل على قاعدة البيانات (أرقام 000 أو الهويات غير النظامية)
              </CardTitle>
            </CardHeader>
            <CardContent>
              {idAnomalies.length === 0 ? (
                <div className="p-6 text-center text-sm text-emerald-700 font-bold">
                  لم يتم رصد أي هوية تبدأ بـ 000 أو أرقام متكررة في السجلات الحالية.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {idAnomalies.map((a, idx) => (
                    <div key={idx} className="rounded-2xl border border-rose-300 bg-rose-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="destructive">{a.module}</Badge>
                          <span className="font-black text-sm text-slate-900">{a.personName}</span>
                          <span className="font-mono text-xs font-bold text-rose-900">{a.rawId}</span>
                        </div>
                        <p className="text-xs text-rose-800 font-semibold">{a.reason}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Panel 3: Early-Warning Expiry & Fines */}
      {activeTab === 'expiry_fines' && (
        <Card className="border-slate-200 shadow-xs">
          <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base font-bold">رادار انتهاء الجوازات والإقامات والتصاريح وحساب غرامات التأخير</CardTitle>
              <CardDescription className="text-xs">
                يفرز الحالات الحرجة (&lt;= 7 أيام)، والإنذار المبكر (&lt;= 30 يوماً)، والمنتهية مع احتساب الغرامة التقديرية بالريال اليمني.
              </CardDescription>
            </div>
            <div className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-2 text-center shrink-0">
              <p className="text-[11px] font-bold text-rose-800">إجمالي الغرامات التقديرية المستحقة</p>
              <p className="text-lg font-black font-mono tabular-nums text-rose-900">{totalEstimatedFines.toLocaleString()} ر.ي</p>
            </div>
          </CardHeader>
          <CardContent>
            {expiryItems.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                جميع الوثائق المسجلة بتاريخ انتهاء سارية لأكثر من 30 يوماً حالياً.
              </div>
            ) : (
              <div className="space-y-2.5">
                {expiryItems.slice(0, 60).map((item, idx) => (
                  <div
                    key={idx}
                    className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      item.band === 'expired'
                        ? 'border-rose-300 bg-rose-50/70'
                        : item.band === 'warn_7d'
                          ? 'border-amber-300 bg-amber-50/70'
                          : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={item.band === 'expired' ? 'destructive' : 'secondary'}>{item.source}</Badge>
                        <span className="font-black text-sm text-slate-900">{item.name}</span>
                        <span className="font-mono text-xs text-slate-600">{item.docNumber}</span>
                      </div>
                      <p className="text-xs text-slate-700">
                        تاريخ الانتهاء: <span className="font-mono font-bold">{item.expiryDate}</span> · الحالة: <strong>{item.label}</strong>
                      </p>
                    </div>
                    <div className="text-left shrink-0">
                      <span className="font-mono tabular-nums font-black text-sm text-rose-800">
                        {item.estimatedFineYer > 0 ? `${item.estimatedFineYer.toLocaleString()} ر.ي` : 'تنبيه وقائي (0 ر.ي)'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Panel 4: 24-Hour Officer Shift Roster */}
      {activeTab === 'shifts' && (
        <div className="space-y-4">
          <div className="flex justify-between items-center">
            <h2 className="text-base font-black text-slate-900">جدول النوبات الثلاثية للمنافذ (تغطية 24 ساعة متواصلة)</h2>
            {canManageShifts && (
              <Button onClick={() => setShowNewShiftForm(v => !v)} className="gap-2 font-bold">
                <Plus className="h-4 w-4" />
                {showNewShiftForm ? 'إخفاء' : 'إدراج مناوبة ضابط جديدة'}
              </Button>
            )}
          </div>

          {showNewShiftForm && (
            <Card className="border-primary/30">
              <CardContent className="p-4">
                <form onSubmit={handleCreateShift} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                  <div className="space-y-1">
                    <label className="text-xs font-bold">المنفذ السيادي</label>
                    <select value={newShiftPortId} onChange={e => setNewShiftPortId(e.target.value)} className="w-full h-10 rounded-md border border-input bg-background px-3 text-xs">
                      {SOVEREIGN_PORTS.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold">الفترة الزمنية (24 ساعة)</label>
                    <select value={newShiftSlot} onChange={e => setNewShiftSlot(e.target.value as any)} className="w-full h-10 rounded-md border border-input bg-background px-3 text-xs">
                      <option value="صباحية (08:00-16:00)">صباحية (08:00-16:00)</option>
                      <option value="مسائية (16:00-00:00)">مسائية (16:00-00:00)</option>
                      <option value="ليلية (00:00-08:00)">ليلية (00:00-08:00)</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold">الرتبة والاسم</label>
                    <div className="flex gap-2">
                      <Input value={newOfficerRank} onChange={e => setNewOfficerRank(e.target.value)} className="w-24" />
                      <Input value={newOfficerName} onChange={e => setNewOfficerName(e.target.value)} placeholder="اسم الضابط" />
                    </div>
                  </div>
                  <Button type="submit" className="font-bold">تثبيت النوبة</Button>
                </form>
              </CardContent>
            </Card>
          )}

          <div className="space-y-3">
            {shifts.map(shift => (
              <Card key={shift.id} className="border-slate-200 shadow-xs">
                <CardContent className="p-4 space-y-3">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={shift.status === 'نشطة_الآن' ? 'default' : 'secondary'}>
                          {shift.status.replace(/_/g, ' ')}
                        </Badge>
                        <span className="font-black text-sm text-slate-900">{shift.portName}</span>
                        <span className="font-mono text-xs text-primary font-bold">{shift.shiftSlot}</span>
                      </div>
                      <p className="text-xs text-slate-700">
                        الضابط المناوب: <strong>{shift.primaryOfficerName}</strong>
                        {shift.backupOfficerName && ` · البديل: ${shift.backupOfficerName}`} · التنبيهات المفتوحة: <strong className="font-mono">{shift.openAlertsCount}</strong>
                      </p>
                      <p className="text-xs text-slate-600">ملاحظات التسليم: {shift.handoverNotes}</p>
                      {shift.handoverConfirmedAt && (
                        <p className="text-[11px] font-mono text-emerald-700">
                          تم التسليم بتاريخ: {new Date(shift.handoverConfirmedAt).toLocaleString('ar-YE')}
                        </p>
                      )}
                    </div>

                    {shift.status !== 'مكتملة_التسليم' && canManageShifts && (
                      <div className="flex flex-col sm:flex-row gap-2 shrink-0">
                        <Input
                          value={handoverNotesById[shift.id] || ''}
                          onChange={e => setHandoverNotesById({ ...handoverNotesById, [shift.id]: e.target.value })}
                          placeholder="تقرير تسليم العهدة الأمنية..."
                          className="sm:w-64 text-xs"
                        />
                        <Button
                          size="sm"
                          onClick={() => {
                            setShifts(confirmShiftHandover(shift.id, handoverNotesById[shift.id] || shift.handoverNotes));
                            toast.success('تم توثيق استلام وتسليم المناوبة بنجاح.');
                          }}
                          className="gap-1.5 font-bold"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          توثيق تسليم النوبة
                        </Button>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
