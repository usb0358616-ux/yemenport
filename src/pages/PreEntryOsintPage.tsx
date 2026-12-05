import React, { useMemo, useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import {
  ShieldCheck,
  Clock,
  AlertTriangle,
  Globe,
  Plus,
  CheckCircle2,
  XCircle,
  RotateCcw,
  Plane,
  FileSearch,
  Lock
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import {
  addAuditLog,
  getCurrentUser,
  getPreEntryPermits,
  getReports,
  getTravelers,
  savePreEntryPermits,
  submitPreEntryBranchCheck,
  submitPreEntryGovernorateDecision
} from '@/lib/storage';
import { getGovernanceTierLabel, hasPermission } from '@/lib/rbac';
import { COUNTRIES, SOVEREIGN_PORTS, YEMEN_GOVERNORATES } from '@/lib/constants';
import {
  detectSensitiveZoneRisk,
  evaluateManifestDeadline,
  inspectNationalIdPattern,
  phoneticTokenOverlapScore
} from '@/lib/identityForensics';
import { GovernanceApprovalStage, PreEntryPermitAndOsint } from '@/lib/types';
import { syncUnifiedCommonFields, getTodayIsoDate } from '@/lib/unifiedRecordFields';
import { UnifiedCommonFieldsSection } from '@/components/UnifiedCommonFieldsSection';

export default function PreEntryOsintPage() {
  const user = getCurrentUser();
  const canBranchCheck = hasPermission(user, 'branch_verify_osint');
  const canGovernorateApprove = hasPermission(user, 'governorate_approve_permit');

  const [permits, setPermits] = useState<PreEntryPermitAndOsint[]>(() => getPreEntryPermits());
  const [stageFilter, setStageFilter] = useState<'ALL' | GovernanceApprovalStage>('ALL');
  const [showNewForm, setShowNewForm] = useState(false);

  // Branch & Governorate action inputs per permitId
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [policeRefById, setPoliceRefById] = useState<Record<string, string>>({});

  // New Pre-Entry Form State
  const [travelerName, setTravelerName] = useState('');
  const [travelerNameEn, setTravelerNameEn] = useState('');
  const [passportNumber, setPassportNumber] = useState('');
  const [nationalId, setNationalId] = useState('');
  const [nationality, setNationality] = useState('الأردن');
  const [entryPort, setEntryPort] = useState(SOVEREIGN_PORTS[0].name);
  const [destinationGovernorate, setDestinationGovernorate] = useState('صنعاء');
  const [carrierName, setCarrierName] = useState('الخطوط الجوية اليمنية');
  const [flightOrTripNumber, setFlightOrTripNumber] = useState('IY604');
  const [hoursUntilArrival, setHoursUntilArrival] = useState('7');
  const [visitPurpose, setVisitPurpose] = useState('');
  const [localSponsorName, setLocalSponsorName] = useState('');
  const [localSponsorPhone, setLocalSponsorPhone] = useState('');
  const [localSponsorNationalId, setLocalSponsorNationalId] = useState('');
  const [localSponsorAddress, setLocalSponsorAddress] = useState('');
  const [entryDate, setEntryDate] = useState(() => getTodayIsoDate());
  const [osintSummary, setOsintSummary] = useState('');
  const [travelerPhone, setTravelerPhone] = useState('');
  const [investigatingOfficer, setInvestigatingOfficer] = useState(user?.name || '');
  const [unifiedNotes, setUnifiedNotes] = useState('');

  const liveFormDiagnostics = useMemo(() => {
    const idCheck = inspectNationalIdPattern(nationalId);
    const zoneCheck = detectSensitiveZoneRisk(`${destinationGovernorate} ${visitPurpose} ${entryPort}`);
    const travelers = getTravelers();
    const reports = getReports();

    const phoneticHits = travelers
      .map(t => {
        const tName = [t.firstName, t.secondName, t.thirdName, t.fourthName, t.lastName].filter(Boolean).join(' ').trim() || t.passportName || t.idNumber;
        return {
          name: tName,
          allowed: t.travelAllowed,
          score: Math.max(
            phoneticTokenOverlapScore(travelerName, tName),
            phoneticTokenOverlapScore(travelerNameEn, tName)
          )
        };
      })
      .filter(h => h.score >= 60)
      .slice(0, 3);

    const reportHits = reports
      .filter(r =>
        (travelerName && r.description.includes(travelerName)) ||
        (passportNumber && r.description.includes(passportNumber))
      )
      .slice(0, 2);

    const hrs = Number(hoursUntilArrival) || 12;
    let risk = 10;
    const flags: string[] = [];
    if (idCheck.isSuspicious000) {
      risk += 45;
      flags.push(idCheck.reason);
    }
    if (zoneCheck.isSensitive) {
      risk += 30;
      flags.push(`منطقة جغرافية حساسة: ${zoneCheck.matchedZones.map(z => z.name).join('، ')}`);
    }
    if (phoneticHits.length > 0) {
      risk += 20;
      flags.push(`تطابق صوتي محتمل مع: ${phoneticHits.map(p => `${p.name} (${p.score}%)`).join('، ')}`);
    }
    if (hrs <= 6) {
      risk += 15;
      flags.push('مهلة المنفيست أقل من 6 ساعات (حرج)');
    } else if (hrs <= 8) {
      risk += 10;
      flags.push('مهلة المنفيست أقل من 8 ساعات (تحذير)');
    }
    return {
      idCheck,
      zoneCheck,
      phoneticHits,
      reportHits,
      riskScore: Math.min(100, risk),
      flags
    };
  }, [travelerName, travelerNameEn, passportNumber, nationalId, destinationGovernorate, visitPurpose, entryPort, hoursUntilArrival]);

  const handleCreatePreEntry = (e: React.FormEvent) => {
    e.preventDefault();
    if (!travelerName.trim() || !passportNumber.trim() || !localSponsorName.trim()) {
      toast.error('يرجى تعبئة اسم الوافد، رقم الجواز، واسم الضامن المحلي.');
      return;
    }
    const now = new Date();
    const nowIso = now.toISOString();
    const arrivalIso = new Date(now.getTime() + (Number(hoursUntilArrival) || 12) * 3_600_000).toISOString();
    const seq = String(permits.length + 1).padStart(4, '0');
    const permitNumber = `PEP-2026-${seq}`;

    const newPermit: PreEntryPermitAndOsint = syncUnifiedCommonFields(
      {
        id: `pre-${Date.now()}`,
        permitNumber,
        travelerName: travelerName.trim(),
        travelerNameEn: travelerNameEn.trim() || undefined,
        passportNumber: passportNumber.trim().toUpperCase(),
        nationalId: nationalId.trim() || undefined,
        nationality,
        destinationGovernorate,
        entryPort,
        carrierName,
        flightOrTripNumber,
        expectedArrivalAt: arrivalIso,
        visitPurpose: visitPurpose.trim() || 'زيارة عمل / مهمة',
        localSponsorName: localSponsorName.trim(),
        localSponsorPhone: localSponsorPhone.trim() || '770000000',
        localSponsorNationalId: localSponsorNationalId.trim() || undefined,
        localSponsorAddress: localSponsorAddress.trim() || undefined,
        entryDate: entryDate || getTodayIsoDate(),
        phone: travelerPhone.trim() || localSponsorPhone.trim() || undefined,
        investigatingOfficer: investigatingOfficer.trim() || user?.name || 'موظف إدخال البيانات',
        notes: unifiedNotes.trim() || undefined,
        osintFindingsSummary:
          osintSummary.trim() ||
          'فحص أولي عبر المصادر المفتوحة والسجل المحلي — جاهز لتشييك مسؤول الفرع واستخبارات الشرطة.',
        osintSourcesChecked: ['السجل المحلي', 'كاشف 000', 'المطابقة الصوتية ثنائية اللغة'],
        osintRiskScore: liveFormDiagnostics.riskScore,
        osintAdvisoryFlags: liveFormDiagnostics.flags,
        approvalStage: 'بانتظار_تشييك_الفرع',
        enteredBy: user?.name || 'موظف إدخال البيانات',
        enteredAt: nowIso,
        qrVerificationCode: `YEM-${permitNumber}`,
        createdAt: nowIso,
        updatedAt: nowIso
      },
      {
        nameKey: 'travelerName',
        docNumberKey: 'passportNumber',
        nationalityKey: 'nationality',
        portKey: 'entryPort',
        governorateKey: 'destinationGovernorate',
        officerKey: 'enteredBy'
      },
      { enrichAdditionalInfo: true }
    );

    const next = [newPermit, ...permits];
    savePreEntryPermits(next);
    setPermits(next);
    addAuditLog(
      'إنشاء',
      'إذن الدخول وOSINT',
      `إدخال طلب إذن مسبق ${permitNumber} للوافد ${newPermit.travelerName} (مؤشر إرشادي: ${newPermit.osintRiskScore}%)`,
      newPermit.id
    );
    toast.success(`تم تسجيل طلب الإذن ${permitNumber} وإحالته إلى المرحلة 2 (تشييك مسؤول الفرع).`);
    setShowNewForm(false);
    setTravelerName('');
    setTravelerNameEn('');
    setPassportNumber('');
    setNationalId('');
    setVisitPurpose('');
    setLocalSponsorNationalId('');
    setLocalSponsorAddress('');
    setEntryDate(getTodayIsoDate());
    setOsintSummary('');
    setTravelerPhone('');
    setUnifiedNotes('');
  };

  const handleMarkManifestReceived = (permitId: string) => {
    const nowIso = new Date().toISOString();
    const updated = permits.map(p =>
      p.id === permitId ? { ...p, manifestReceivedAt: nowIso, updatedAt: nowIso } : p
    );
    savePreEntryPermits(updated);
    setPermits(updated);
    addAuditLog('تعديل', 'إذن الدخول وOSINT', `توثيق استلام المنفيست الرقمي للطلب ${permitId}`, permitId);
    toast.success('تم توثيق استلام المنفيست الرقمي وإغلاق عداد التحذير.');
  };

  const manifestAlerts = useMemo(() => {
    return permits
      .map(p => ({ permit: p, manifest: evaluateManifestDeadline(p.expectedArrivalAt, p.manifestReceivedAt) }))
      .filter(x => x.manifest.severity === 'warning' || x.manifest.severity === 'critical');
  }, [permits]);

  const counts = useMemo(() => ({
    total: permits.length,
    stage2: permits.filter(p => p.approvalStage === 'بانتظار_تشييك_الفرع' || p.approvalStage === 'معاد_للتعديل').length,
    stage3: permits.filter(p => p.approvalStage === 'بانتظار_اعتماد_المحافظة').length,
    approved: permits.filter(p => p.approvalStage === 'معتمد_نهائياً').length,
    criticalManifest: manifestAlerts.filter(m => m.manifest.severity === 'critical').length
  }), [permits, manifestAlerts]);

  const filteredPermits = useMemo(() => {
    if (stageFilter === 'ALL') return permits;
    return permits.filter(p => p.approvalStage === stageFilter);
  }, [permits, stageFilter]);

  return (
    <div className="space-y-6" dir="rtl">
      {/* Header Banner */}
      <div className="rounded-3xl bg-gradient-to-l from-slate-900 via-indigo-950 to-slate-900 p-6 sm:p-8 text-white shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-bold text-amber-300 border border-white/15">
              <Globe className="h-4 w-4" />
              <span>الحوكمة البشرية الثلاثية: مدخل ← فرع ← محافظة</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black">
              بوابة إذن الدخول المسبق وفحص OSINT وتنبيه المنفيست المبكر
            </h1>
            <p className="text-xs sm:text-sm text-slate-200 max-w-3xl leading-relaxed">
              لا تُصدر المنظومة أي حظر أو اعتماد آلي منفرد؛ المؤشرات الجنائية وفحص المصادر المفتوحة إرشادية فقط، ويمر كل إذن بتدقيق <strong>مسؤول الفرع + مرجع استخبارات الشرطة</strong> ثم <strong>اعتماد مسؤول المحافظة</strong> قبل وصول الرحلة بـ 6 إلى 8 ساعات.
            </p>
          </div>
          <div className="flex flex-col sm:items-end gap-2 shrink-0">
            <Badge className="bg-amber-400 text-slate-950 font-black px-3 py-1.5 text-xs">
              دورك الحالي: {getGovernanceTierLabel(user?.role)}
            </Badge>
            <Button
              type="button"
              onClick={() => setShowNewForm(v => !v)}
              className="bg-white text-slate-900 hover:bg-slate-100 font-black gap-2"
            >
              <Plus className="h-4 w-4" />
              {showNewForm ? 'إغلاق نموذج الإدخال' : 'تسجيل طلب إذن دخول مسبق (المرحلة 1)'}
            </Button>
          </div>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="border-slate-200">
          <CardContent className="p-4">
            <p className="text-xs text-slate-500 font-bold">بانتظار تشييك الفرع (مرحلة 2)</p>
            <p className="text-2xl font-black font-mono tabular-nums text-amber-700 mt-1">{counts.stage2}</p>
          </CardContent>
        </Card>
        <Card className="border-slate-200">
          <CardContent className="p-4">
            <p className="text-xs text-slate-500 font-bold">بانتظار اعتماد المحافظة (مرحلة 3)</p>
            <p className="text-2xl font-black font-mono tabular-nums text-indigo-700 mt-1">{counts.stage3}</p>
          </CardContent>
        </Card>
        <Card className="border-slate-200">
          <CardContent className="p-4">
            <p className="text-xs text-slate-500 font-bold">منفيست حرج (&lt; 6 ساعات)</p>
            <p className="text-2xl font-black font-mono tabular-nums text-rose-700 mt-1">{counts.criticalManifest}</p>
          </CardContent>
        </Card>
        <Card className="border-slate-200">
          <CardContent className="p-4">
            <p className="text-xs text-slate-500 font-bold">أذونات معتمدة نهائياً</p>
            <p className="text-2xl font-black font-mono tabular-nums text-emerald-700 mt-1">{counts.approved}</p>
          </CardContent>
        </Card>
      </div>

      {/* Carrier 6-8h Manifest Countdown Radar */}
      {manifestAlerts.length > 0 && (
        <Card className="border-amber-300 bg-amber-50/70">
          <CardHeader className="pb-3">
            <CardTitle className="text-base font-black text-amber-950 flex items-center gap-2">
              <Plane className="h-5 w-5 text-rose-600" />
              رادار مهلة المنفيست الرقمي للناقلين (إنذار 8 ساعات / حرج أقل من 6 ساعات)
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {manifestAlerts.map(({ permit, manifest }) => (
              <div
                key={permit.id}
                className={`rounded-2xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white ${
                  manifest.severity === 'critical' ? 'border-rose-300' : 'border-amber-300'
                }`}
              >
                <div className="space-y-1 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={manifest.severity === 'critical' ? 'destructive' : 'secondary'}>
                      {manifest.status} {manifest.hoursRemaining !== null ? `(${manifest.hoursRemaining} س)` : ''}
                    </Badge>
                    <strong className="text-sm text-slate-900">{permit.carrierName} · رحلة {permit.flightOrTripNumber}</strong>
                    <span className="font-mono text-slate-600">{permit.permitNumber}</span>
                  </div>
                  <p className="text-slate-600">
                    الوافد: <strong>{permit.travelerName}</strong> · منفذ الوصول: {permit.entryPort} · لم يرفع الناقل كشف المنفيست حتى الآن.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleMarkManifestReceived(permit.id)}
                  className="font-bold shrink-0 border-emerald-300 text-emerald-800 hover:bg-emerald-50"
                >
                  توثيق استلام المنفيست الآن
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Stage 1 Data Entry & Live OSINT Form */}
      {showNewForm && (
        <Card className="border-primary/30 shadow-sm">
          <CardHeader>
            <CardTitle className="text-base font-bold flex items-center gap-2">
              <FileSearch className="h-5 w-5 text-primary" />
              نموذج المرحلة 1: إدخال طلب إذن الدخول المسبق والفحص الإرشادي الاستباقي
            </CardTitle>
            <CardDescription className="text-xs">
              يفحص تلقائياً: الرقم الوطني 000، المطابقة الصوتية العربية/الإنجليزية، المناطق الحساسة، ومهلة 6–8 ساعات قبل الوصول.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreatePreEntry} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="space-y-1">
                  <label className="text-xs font-bold">الاسم الكامل (عربي) *</label>
                  <Input value={travelerName} onChange={e => setTravelerName(e.target.value)} placeholder="محمد علي صالح..." />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold">الاسم بالإنجليزية (للمطابقة الصوتية)</label>
                  <Input value={travelerNameEn} onChange={e => setTravelerNameEn(e.target.value)} placeholder="Mohamed Ali Saleh" dir="ltr" />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold">رقم الجواز *</label>
                  <Input value={passportNumber} onChange={e => setPassportNumber(e.target.value)} placeholder="A1234567" dir="ltr" />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold">الرقم الوطني (إن وجد)</label>
                  <Input value={nationalId} onChange={e => setNationalId(e.target.value)} placeholder="مثال لاختبار 000: 00045198" dir="ltr" />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold">الجنسية</label>
                  <select value={nationality} onChange={e => setNationality(e.target.value)} className="w-full h-10 rounded-md border border-input bg-background px-3 text-sm">
                    {COUNTRIES.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold">منفذ الوصول</label>
                  <select value={entryPort} onChange={e => setEntryPort(e.target.value)} className="w-full h-10 rounded-md border border-input bg-background px-3 text-sm">
                    {SOVEREIGN_PORTS.map(p => <option key={p.id} value={p.name}>{p.name}</option>)}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold">المحافظة المقصودة</label>
                  <select value={destinationGovernorate} onChange={e => setDestinationGovernorate(e.target.value)} className="w-full h-10 rounded-md border border-input bg-background px-3 text-sm">
                    {YEMEN_GOVERNORATES.map(g => <option key={g} value={g}>{g}</option>)}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold">الناقل ورقم الرحلة</label>
                  <div className="flex gap-2">
                    <Input value={carrierName} onChange={e => setCarrierName(e.target.value)} placeholder="الناقل" />
                    <Input value={flightOrTripNumber} onChange={e => setFlightOrTripNumber(e.target.value)} placeholder="رقم الرحلة" className="w-28" dir="ltr" />
                  </div>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold">الساعات المتبقية للوصول</label>
                  <Input type="number" value={hoursUntilArrival} onChange={e => setHoursUntilArrival(e.target.value)} dir="ltr" />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold">اسم الضامن المحلي *</label>
                  <Input value={localSponsorName} onChange={e => setLocalSponsorName(e.target.value)} placeholder="الجهة المستضيفة / الكفيل المحلي" />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold">هاتف الضامن المحلي</label>
                  <Input value={localSponsorPhone} onChange={e => setLocalSponsorPhone(e.target.value)} placeholder="77xxxxxxx" dir="ltr" />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold">هوية الكفيل / الضامن المحلي</label>
                  <Input value={localSponsorNationalId} onChange={e => setLocalSponsorNationalId(e.target.value)} placeholder="الرقم الوطني للضامن" dir="ltr" />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold">عنوان الكفيل / الضامن المحلي</label>
                  <Input value={localSponsorAddress} onChange={e => setLocalSponsorAddress(e.target.value)} placeholder="المحافظة / الحي" />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold">الغرض وخط السير</label>
                  <Input value={visitPurpose} onChange={e => setVisitPurpose(e.target.value)} placeholder="اذكر المناطق المقصودة..." />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold">ملخص فحص المصادر المفتوحة (OSINT)</label>
                <Input value={osintSummary} onChange={e => setOsintSummary(e.target.value)} placeholder="توثيق نشاط الوافد في المصادر المفتوحة والسجلات الرسمية..." />
              </div>

              <UnifiedCommonFieldsSection
                values={{
                  entryDate,
                  phone: travelerPhone,
                  investigatingOfficer,
                  notes: unifiedNotes
                }}
                onChange={(patch) => {
                  if (patch.entryDate !== undefined) setEntryDate(patch.entryDate);
                  if (patch.phone !== undefined) setTravelerPhone(patch.phone);
                  if (patch.investigatingOfficer !== undefined) setInvestigatingOfficer(patch.investigatingOfficer);
                  if (patch.notes !== undefined) setUnifiedNotes(patch.notes);
                }}
                showNationalId={false}
                showGovernorate={false}
                showPortName={false}
                showSponsorFields={false}
                showEntryDate={true}
                showPhone={true}
                showOfficer={true}
                showNotes={true}
                notesContextHint="ملاحظات إذن الدخول المسبق وفحص المصادر المفتوحة"
              />

              {/* Live Advisory Output */}
              <div className={`rounded-2xl border p-4 space-y-2 ${liveFormDiagnostics.riskScore >= 50 ? 'border-rose-300 bg-rose-50' : 'border-slate-200 bg-slate-50'}`}>
                <div className="flex items-center justify-between text-xs font-black">
                  <span>المؤشر الإرشادي الآلي قبل الرفع للفرع (للمساعدة فقط — لا قرار تلقائي)</span>
                  <span className="font-mono tabular-nums">{liveFormDiagnostics.riskScore}%</span>
                </div>
                {liveFormDiagnostics.flags.length > 0 ? (
                  <ul className="space-y-1 text-xs text-rose-800">
                    {liveFormDiagnostics.flags.map((f, idx) => (
                      <li key={idx}>• {f}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-emerald-700">لا توجد مؤشرات اشتباه مبدئية — جاهز للتشييك البشري.</p>
                )}
              </div>

              <Button type="submit" className="font-black gap-2">
                <Plus className="h-4 w-4" />
                إرسال الطلب للمرحلة 2 (تشييك مسؤول الفرع)
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Stage Filter Tabs (In-Flow, Scrollable) */}
      <div className="flex flex-wrap gap-2">
        {[
          { key: 'ALL', label: `الكل (${counts.total})` },
          { key: 'بانتظار_تشييك_الفرع', label: `تشييك مسؤول الفرع (${permits.filter(p => p.approvalStage === 'بانتظار_تشييك_الفرع').length})` },
          { key: 'بانتظار_اعتماد_المحافظة', label: `اعتماد مسؤول المحافظة (${counts.stage3})` },
          { key: 'معتمد_نهائياً', label: `معتمد نهائياً (${counts.approved})` },
          { key: 'معاد_للتعديل', label: 'معاد للتعديل' },
          { key: 'مرفوض', label: 'مرفوض' }
        ].map(tab => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setStageFilter(tab.key as any)}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors ${
              stageFilter === tab.key
                ? 'bg-primary text-white border-primary'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Permits Queue */}
      <div className="space-y-4">
        {filteredPermits.map(permit => {
          const manifest = evaluateManifestDeadline(permit.expectedArrivalAt, permit.manifestReceivedAt);
          const idAudit = inspectNationalIdPattern(permit.nationalId);
          return (
            <Card key={permit.id} className="border-slate-200 shadow-xs">
              <CardContent className="p-5 space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div className="space-y-2 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-black px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800">
                        {permit.permitNumber}
                      </span>
                      <Badge
                        variant={
                          permit.approvalStage === 'معتمد_نهائياً'
                            ? 'default'
                            : permit.approvalStage === 'مرفوض'
                              ? 'destructive'
                              : 'secondary'
                        }
                      >
                        {permit.approvalStage.replace(/_/g, ' ')}
                      </Badge>
                      <Badge
                        variant={manifest.severity === 'critical' ? 'destructive' : 'outline'}
                        className="font-mono text-[11px]"
                      >
                        المنفيست: {manifest.status}
                      </Badge>
                      <span className={`text-xs font-black font-mono tabular-nums px-2 py-0.5 rounded-md ${
                        permit.osintRiskScore >= 60 ? 'bg-rose-100 text-rose-800' : 'bg-slate-100 text-slate-700'
                      }`}>
                        مؤشر OSINT الإرشادي: {permit.osintRiskScore}%
                      </span>
                    </div>

                    <h3 className="text-lg font-black text-slate-900">
                      {permit.travelerName}
                      {permit.travelerNameEn && (
                        <span className="text-xs font-mono text-slate-500 mr-2" dir="ltr">({permit.travelerNameEn})</span>
                      )}
                    </h3>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs text-slate-600">
                      <div>الجواز: <strong className="font-mono text-slate-900">{permit.passportNumber}</strong></div>
                      <div>الجنسية: <strong className="text-slate-900">{permit.nationality}</strong></div>
                      <div>المنفذ / الوجهة: <strong className="text-slate-900">{permit.entryPort} ← {permit.destinationGovernorate}</strong></div>
                      <div>الضامن / الكفيل: <strong className="text-slate-900">{permit.sponsorName || permit.localSponsorName}</strong> ({permit.sponsorPhone || permit.localSponsorPhone || '-'})</div>
                      <div>تاريخ الإدخال: <strong className="font-mono text-slate-900">{permit.entryDate || permit.enteredAt?.slice(0, 10) || '-'}</strong></div>
                      {permit.sourceFileName && (
                        <div>الملف المستورد: <strong className="text-indigo-800">{permit.sourceFileName}</strong></div>
                      )}
                    </div>

                    {idAudit.isSuspicious000 && (
                      <div className="rounded-xl bg-rose-50 border border-rose-300 px-3 py-2 text-xs font-bold text-rose-900 flex items-center gap-2">
                        <AlertTriangle className="h-4 w-4 text-rose-700 shrink-0" />
                        <span>{idAudit.reason}</span>
                      </div>
                    )}

                    <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs space-y-1">
                      <p className="font-bold text-slate-800">خلاصة فحص المصادر المفتوحة (OSINT):</p>
                      <p className="text-slate-600 leading-relaxed">{permit.osintFindingsSummary}</p>
                      {(permit.additionalInfo || permit.notes) && (
                        <p className="text-slate-700 leading-relaxed whitespace-pre-line pt-1 border-t border-slate-200/80">
                          {permit.additionalInfo || permit.notes}
                        </p>
                      )}
                      {permit.osintAdvisoryFlags.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {permit.osintAdvisoryFlags.map((flag, idx) => (
                            <span key={idx} className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 text-[11px] font-bold">
                              {flag}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* 3-Tier Audit Trail Inside Card */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-[11px]">
                      <div className="rounded-xl border border-slate-200 p-2.5 bg-white">
                        <p className="font-black text-slate-700">1. الإدخال والتجهيز</p>
                        <p className="text-slate-600 mt-0.5">{permit.enteredBy}</p>
                      </div>
                      <div className="rounded-xl border border-slate-200 p-2.5 bg-white">
                        <p className="font-black text-slate-700">2. تشييك مسؤول الفرع + الاستخبارات</p>
                        <p className="text-slate-600 mt-0.5">
                          {permit.branchCheckedBy
                            ? `${permit.branchCheckedBy} (مرجع: ${permit.policeIntelRefNumber || '-'})`
                            : 'بانتظار مراجعة الفرع'}
                        </p>
                      </div>
                      <div className="rounded-xl border border-slate-200 p-2.5 bg-white">
                        <p className="font-black text-slate-700">3. اعتماد مسؤول المحافظة</p>
                        <p className="text-slate-600 mt-0.5">
                          {permit.governorateApprovedBy
                            ? `${permit.governorateApprovedBy}: ${permit.decisionReason || ''}`
                            : 'بانتظار التوقيع النهائي'}
                        </p>
                      </div>
                    </div>
                  </div>

                  {permit.approvalStage === 'معتمد_نهائياً' && permit.qrVerificationCode && (
                    <div className="p-2.5 bg-white rounded-xl border border-emerald-300 text-center shrink-0">
                      <QRCodeCanvas value={permit.qrVerificationCode} size={92} />
                      <p className="text-[10px] font-mono font-bold text-emerald-800 mt-1">{permit.qrVerificationCode}</p>
                    </div>
                  )}
                </div>

                {/* Role-Based Tier Actions */}
                {(permit.approvalStage === 'بانتظار_تشييك_الفرع' || permit.approvalStage === 'معاد_للتعديل') && (
                  <div className="pt-3 border-t border-slate-200 flex flex-col md:flex-row gap-3 items-stretch md:items-center">
                    {canBranchCheck ? (
                      <>
                        <Input
                          value={policeRefById[permit.id] ?? permit.policeIntelRefNumber ?? ''}
                          onChange={e => setPoliceRefById({ ...policeRefById, [permit.id]: e.target.value })}
                          placeholder="رقم مرجع استخبارات الشرطة (PI-2026-...)"
                          className="md:w-64 font-mono"
                        />
                        <Input
                          value={notesById[permit.id] ?? ''}
                          onChange={e => setNotesById({ ...notesById, [permit.id]: e.target.value })}
                          placeholder="توصية مسؤول الفرع للمحافظة..."
                          className="flex-1"
                        />
                        <div className="flex gap-2 shrink-0">
                          <Button
                            size="sm"
                            onClick={() => {
                              const updated = submitPreEntryBranchCheck(permit.id, {
                                reviewerName: user?.name || 'مسؤول الفرع',
                                recommendation: notesById[permit.id] || 'تم التدقيق والمطابقة عبر الفرع',
                                policeIntelRefNumber: policeRefById[permit.id] || 'PI-VERIFIED',
                                nextStage: 'بانتظار_اعتماد_المحافظة'
                              });
                              setPermits(updated);
                              toast.success('تم التشييك ورفع الطلب إلى مسؤول المحافظة (المرحلة 3).');
                            }}
                            className="gap-1.5 font-bold"
                          >
                            <ShieldCheck className="h-4 w-4" />
                            تشييك ورفع للمحافظة (مرحلة 3)
                          </Button>
                        </div>
                      </>
                    ) : (
                      <div className="text-xs text-slate-500 flex items-center gap-2">
                        <Lock className="h-4 w-4" />
                        <span>بانتظار صلاحية <strong>مسؤول الفرع</strong> لإجراء التشييك ومطابقة استخبارات الشرطة.</span>
                      </div>
                    )}
                  </div>
                )}

                {permit.approvalStage === 'بانتظار_اعتماد_المحافظة' && (
                  <div className="pt-3 border-t border-indigo-200 bg-indigo-50/50 rounded-xl p-3 flex flex-col md:flex-row gap-3 items-stretch md:items-center">
                    {canGovernorateApprove ? (
                      <>
                        <Input
                          value={notesById[permit.id] ?? ''}
                          onChange={e => setNotesById({ ...notesById, [permit.id]: e.target.value })}
                          placeholder="قرار وسبب مسؤول المحافظة..."
                          className="flex-1 bg-white"
                        />
                        <div className="flex flex-wrap gap-2 shrink-0">
                          <Button
                            size="sm"
                            onClick={() => {
                              const updated = submitPreEntryGovernorateDecision(permit.id, {
                                approverName: user?.name || 'مسؤول المحافظة',
                                decision: 'معتمد_نهائياً',
                                decisionReason: notesById[permit.id] || 'اعتماد سيادي نهائي لدخول الوافد'
                              });
                              setPermits(updated);
                              toast.success('تم الاعتماد النهائي من مسؤول المحافظة وتوليد باركود الدخول.');
                            }}
                            className="gap-1.5 font-bold bg-emerald-700 hover:bg-emerald-800"
                          >
                            <CheckCircle2 className="h-4 w-4" />
                            اعتماد نهائي (محافظة)
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              const updated = submitPreEntryGovernorateDecision(permit.id, {
                                approverName: user?.name || 'مسؤول المحافظة',
                                decision: 'معاد_للتعديل',
                                decisionReason: notesById[permit.id] || 'إعادة للفرع لاستكمال التحري'
                              });
                              setPermits(updated);
                              toast.info('أُعيد الطلب لمسؤول الفرع لاستكمال البيانات.');
                            }}
                            className="gap-1.5 font-bold"
                          >
                            <RotateCcw className="h-4 w-4" />
                            إعادة للفرع
                          </Button>
                          <Button
                            size="sm"
                            variant="destructive"
                            onClick={() => {
                              const updated = submitPreEntryGovernorateDecision(permit.id, {
                                approverName: user?.name || 'مسؤول المحافظة',
                                decision: 'مرفوض',
                                decisionReason: notesById[permit.id] || 'رفض مسبب من مسؤول المحافظة'
                              });
                              setPermits(updated);
                              toast.error('تم تسجيل الرفض المسبب في السجل السيادي.');
                            }}
                            className="gap-1.5 font-bold"
                          >
                            <XCircle className="h-4 w-4" />
                            رفض مسبب
                          </Button>
                        </div>
                      </>
                    ) : (
                      <div className="text-xs text-indigo-900 flex items-center gap-2 font-semibold">
                        <Lock className="h-4 w-4" />
                        <span>مرفوع للاعتماد النهائي — يتطلب صلاحية <strong>مسؤول محافظة / مدير عام</strong> (سجّل بحساب <code className="font-mono">governorate</code> للتجربة).</span>
                      </div>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
