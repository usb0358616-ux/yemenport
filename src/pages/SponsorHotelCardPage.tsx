import React, { useMemo, useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import {
  Hotel,
  UserCheck,
  CreditCard,
  ShieldAlert,
  Clock,
  CheckCircle2,
  Plus,
  Archive,
  Printer,
  ArrowLeftRight
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import {
  addAuditLog,
  confirmHotel24hNotification,
  getCurrentUser,
  getHeldPassportSettlements,
  getSponsorStayControls,
  saveSponsorStayControls,
  settleHeldPassport
} from '@/lib/storage';
import { hasPermission } from '@/lib/rbac';
import { COUNTRIES, SOVEREIGN_PORTS } from '@/lib/constants';
import {
  detectSensitiveZoneRisk,
  evaluateHotel24hStatus,
  inspectNationalIdPattern
} from '@/lib/identityForensics';
import { HeldPassportSettlement, SponsorAndStayControl } from '@/lib/types';
import { syncUnifiedCommonFields, getTodayIsoDate } from '@/lib/unifiedRecordFields';
import { UnifiedCommonFieldsSection } from '@/components/UnifiedCommonFieldsSection';

export default function SponsorHotelCardPage() {
  const user = getCurrentUser();
  const canManage = hasPermission(user, 'manage_sponsors_deposits');

  const [activeTab, setActiveTab] = useState<'controls' | 'held_passports'>('controls');
  const [controls, setControls] = useState<SponsorAndStayControl[]>(() => getSponsorStayControls());
  const [heldList, setHeldList] = useState<HeldPassportSettlement[]>(() => getHeldPassportSettlements());
  const [showNewSponsorForm, setShowNewSponsorForm] = useState(false);

  // New Sponsor / QR ID Card Form State
  const [travelerName, setTravelerName] = useState('');
  const [passportNumber, setPassportNumber] = useState('');
  const [nationality, setNationality] = useState('الأردن');
  const [entryPort, setEntryPort] = useState(SOVEREIGN_PORTS[0].name);
  const [localSponsorName, setLocalSponsorName] = useState('');
  const [localSponsorNationalId, setLocalSponsorNationalId] = useState('');
  const [localSponsorPhone, setLocalSponsorPhone] = useState('');
  const [localSponsorAddress, setLocalSponsorAddress] = useState('');
  const [hotelOrLandlordName, setHotelOrLandlordName] = useState('');
  const [hotelPhone, setHotelPhone] = useState('');
  const [depositAmountYer, setDepositAmountYer] = useState('50000');
  const [entryDate, setEntryDate] = useState(() => getTodayIsoDate());
  const [guestNationalId, setGuestNationalId] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [governorate, setGovernorate] = useState('صنعاء');
  const [investigatingOfficer, setInvestigatingOfficer] = useState(user?.name || '');
  const [unifiedNotes, setUnifiedNotes] = useState('');

  // Held Passport Settlement state
  const [intelRefById, setIntelRefById] = useState<Record<string, string>>({});
  const [heldFilter, setHeldFilter] = useState<'ALL' | HeldPassportSettlement['settlementStatus']>('ALL');

  const sponsorIdAudit = useMemo(() => inspectNationalIdPattern(localSponsorNationalId), [localSponsorNationalId]);
  const zoneAudit = useMemo(
    () => detectSensitiveZoneRisk(`${localSponsorAddress} ${hotelOrLandlordName} ${entryPort}`),
    [localSponsorAddress, hotelOrLandlordName, entryPort]
  );

  const handleCreateSponsorControl = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) {
      toast.error('لا تملك صلاحية إصدار بطاقات الهوية والضمان.');
      return;
    }
    if (!travelerName.trim() || !passportNumber.trim() || !localSponsorName.trim() || !localSponsorNationalId.trim()) {
      toast.error('يرجى إكمال بيانات الضيف والضامن المحلي والرقم الوطني للضامن.');
      return;
    }
    if (sponsorIdAudit.isSuspicious000) {
      toast.error(`تم رفض الرقم الوطني للضامن: ${sponsorIdAudit.reason}`);
      return;
    }

    const nowIso = new Date().toISOString();
    const seq = String(controls.length + 1).padStart(4, '0');
    const qrCardSerial = `QRC-2026-${seq}`;
    const newItem: SponsorAndStayControl = syncUnifiedCommonFields(
      {
        id: `sp-${Date.now()}`,
        travelerName: travelerName.trim(),
        passportNumber: passportNumber.trim().toUpperCase(),
        nationality,
        entryPort,
        entryTimestamp: nowIso,
        localSponsorName: localSponsorName.trim(),
        localSponsorNationalId: sponsorIdAudit.normalizedDigits || localSponsorNationalId.trim(),
        localSponsorPhone: localSponsorPhone.trim() || '770000000',
        localSponsorAddress: localSponsorAddress.trim() || governorate || 'صنعاء',
        hotelOrLandlordName: hotelOrLandlordName.trim() || 'بانتظار تسجيل الفندق خلال 24 ساعة',
        hotelPhone: hotelPhone.trim() || undefined,
        nationalId: guestNationalId.trim() || undefined,
        phone: guestPhone.trim() || localSponsorPhone.trim() || undefined,
        governorate,
        entryDate: entryDate || getTodayIsoDate(),
        investigatingOfficer: investigatingOfficer.trim() || user?.name || undefined,
        qrCardSerial,
        qrCardCode: `YEM-IDQR-2026-${seq}`,
        depositAmountYer: Math.max(0, Number(depositAmountYer) || 50000),
        depositReceiptNumber: `DEP-${Date.now().toString().slice(-6)}`,
        depositStatus: 'محجوز_تأمين',
        sensitiveZoneAlert: zoneAudit.isSensitive
          ? `نطاق حساس: ${zoneAudit.matchedZones.map(z => z.name).join('، ')}`
          : undefined,
        notes: unifiedNotes.trim() || 'تطبيق بديل حجز الجواز: الجواز بحوزة الوافد والبطاقة الرقمية مفعلة مع مهلة 24 ساعة لإخطار السكن',
        createdAt: nowIso,
        updatedAt: nowIso
      },
      {
        nameKey: 'travelerName',
        docNumberKey: 'passportNumber',
        nationalityKey: 'nationality',
        portKey: 'entryPort',
        notesKey: 'notes'
      },
      { enrichAdditionalInfo: true }
    );

    const next = [newItem, ...controls];
    saveSponsorStayControls(next);
    setControls(next);
    addAuditLog(
      'إنشاء',
      'الضامن والفنادق والضمان',
      `إصدار بطاقة هوية رقمية (${qrCardSerial}) للوافد ${newItem.travelerName} بضمان مالي ${newItem.depositAmountYer} ر.ي وضامن محلي ${newItem.localSponsorName}`,
      newItem.id
    );
    toast.success(`تم إصدار البطاقة الرقمية ${qrCardSerial} وتسليم الوافد جوازه الأصلي بنجاح.`);
    setShowNewSponsorForm(false);
    setTravelerName('');
    setPassportNumber('');
    setLocalSponsorName('');
    setLocalSponsorNationalId('');
    setHotelOrLandlordName('');
    setEntryDate(getTodayIsoDate());
    setGuestNationalId('');
    setGuestPhone('');
    setUnifiedNotes('');
  };

  const overdue24hCount = useMemo(
    () => controls.filter(c => evaluateHotel24hStatus(c.entryTimestamp, c.hotelNotifiedAt).isOverdue).length,
    [controls]
  );
  const pendingHeldCount = useMemo(
    () => heldList.filter(h => h.settlementStatus === 'محتجز_قديم').length,
    [heldList]
  );
  const convertedQrCount = useMemo(
    () => heldList.filter(h => h.settlementStatus === 'محول_لبطاقة_QR_وضمان').length,
    [heldList]
  );

  const filteredHeld = useMemo(() => {
    if (heldFilter === 'ALL') return heldList;
    return heldList.filter(h => h.settlementStatus === heldFilter);
  }, [heldList, heldFilter]);

  return (
    <div className="space-y-6" dir="rtl">
      {/* Header Banner */}
      <div className="rounded-3xl bg-gradient-to-l from-slate-900 via-emerald-950 to-slate-900 p-6 sm:p-8 text-white shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-bold text-amber-300 border border-white/15">
              <CreditCard className="h-4 w-4" />
              <span>إنهاء حجز الجوازات التقليدي · رقابة الفنادق 24 ساعة</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black">
              الضامن المحلي، إخطار الفنادق (24 ساعة)، وبطاقة QR بديل حجز الجواز
            </h1>
            <p className="text-xs sm:text-sm text-slate-200 max-w-3xl leading-relaxed">
              توثيق إلزامي للضامن المحلي بالرقم الوطني غير الوهمي، ومراقبة التزام الفنادق والمؤجرين بالإبلاغ خلال 24 ساعة، وإصدار بطاقة هوية QR مرتبطة بضمان مالي مسترد عند المغادرة لحل تراكم <strong>+400 جواز محتجز</strong>.
            </p>
          </div>
          <div className="grid grid-cols-3 gap-2 sm:gap-3 shrink-0">
            <div className="rounded-2xl bg-white/10 border border-white/15 px-3 py-3 text-center">
              <p className="text-[11px] text-slate-200">بطاقات QR نشطة</p>
              <p className="text-xl font-black font-mono tabular-nums mt-0.5">{controls.length}</p>
            </div>
            <div className="rounded-2xl bg-rose-500/20 border border-rose-300/30 px-3 py-3 text-center">
              <p className="text-[11px] text-rose-100">تأخر إخطار &gt;24س</p>
              <p className="text-xl font-black font-mono tabular-nums mt-0.5">{overdue24hCount}</p>
            </div>
            <div className="rounded-2xl bg-amber-500/20 border border-amber-300/30 px-3 py-3 text-center">
              <p className="text-[11px] text-amber-100">ملف محتجز قديم</p>
              <p className="text-xl font-black font-mono tabular-nums mt-0.5">{pendingHeldCount}</p>
            </div>
          </div>
        </div>
      </div>

      {/* Tab Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('controls')}
            className={`px-4 py-2.5 rounded-xl text-xs font-black border flex items-center gap-2 ${
              activeTab === 'controls'
                ? 'bg-primary text-white border-primary'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <Hotel className="h-4 w-4" />
            الضامن المحلي + الفنادق 24 ساعة + بطاقة QR ({controls.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('held_passports')}
            className={`px-4 py-2.5 rounded-xl text-xs font-black border flex items-center gap-2 ${
              activeTab === 'held_passports'
                ? 'bg-primary text-white border-primary'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <Archive className="h-4 w-4" />
            ملف تسوية +400 جواز محتجز ومنسي ({heldList.length})
          </button>
        </div>

        {activeTab === 'controls' && canManage && (
          <Button onClick={() => setShowNewSponsorForm(v => !v)} className="gap-2 font-bold">
            <Plus className="h-4 w-4" />
            {showNewSponsorForm ? 'إخفاء النموذج' : 'إصدار بطاقة هوية QR بضامن وضمان مسترد'}
          </Button>
        )}
      </div>

      {activeTab === 'controls' && (
        <div className="space-y-6">
          {showNewSponsorForm && (
            <Card className="border-primary/30 shadow-sm">
              <CardHeader>
                <CardTitle className="text-base font-bold">إصدار بطاقة هوية رقمية QR بديلة عن حجز الجواز</CardTitle>
                <CardDescription className="text-xs">
                  يُفحص الرقم الوطني للضامن تلقائياً لمنع الأرقام الوهمية (000...).
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleCreateSponsorControl} className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="space-y-1">
                      <label className="text-xs font-bold">اسم الضيف / الوافد *</label>
                      <Input value={travelerName} onChange={e => setTravelerName(e.target.value)} />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold">رقم الجواز *</label>
                      <Input value={passportNumber} onChange={e => setPassportNumber(e.target.value)} dir="ltr" />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold">الجنسية</label>
                      <select value={nationality} onChange={e => setNationality(e.target.value)} className="w-full h-10 rounded-md border border-input bg-background px-3 text-sm">
                        {COUNTRIES.map(c => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold">اسم الضامن المحلي *</label>
                      <Input value={localSponsorName} onChange={e => setLocalSponsorName(e.target.value)} />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold">الرقم الوطني للضامن *</label>
                      <Input value={localSponsorNationalId} onChange={e => setLocalSponsorNationalId(e.target.value)} dir="ltr" />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold">هاتف الضامن</label>
                      <Input value={localSponsorPhone} onChange={e => setLocalSponsorPhone(e.target.value)} dir="ltr" />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold">اسم الفندق / المؤجر (مهلة 24 ساعة)</label>
                      <Input value={hotelOrLandlordName} onChange={e => setHotelOrLandlordName(e.target.value)} />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold">هاتف الفندق والعنوان</label>
                      <div className="flex gap-2">
                        <Input value={hotelPhone} onChange={e => setHotelPhone(e.target.value)} placeholder="الهاتف" className="w-28" dir="ltr" />
                        <Input value={localSponsorAddress} onChange={e => setLocalSponsorAddress(e.target.value)} placeholder="العنوان التفصيلي" />
                      </div>
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold">الضمان المالي المسترد (ر.ي) والمنفذ</label>
                      <div className="flex gap-2">
                        <Input type="number" value={depositAmountYer} onChange={e => setDepositAmountYer(e.target.value)} className="w-28 font-mono" dir="ltr" />
                        <select value={entryPort} onChange={e => setEntryPort(e.target.value)} className="flex-1 h-10 rounded-md border border-input bg-background px-2 text-xs">
                          {SOVEREIGN_PORTS.map(p => <option key={p.id} value={p.name}>{p.name}</option>)}
                        </select>
                      </div>
                    </div>
                  </div>

                  {sponsorIdAudit.isSuspicious000 && (
                    <div className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs font-bold text-rose-900">
                      {sponsorIdAudit.reason} — لا يمكن قبول ضامن محلي برقم وطني يبدأ بـ 000.
                    </div>
                  )}

                  {zoneAudit.isSensitive && (
                    <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-bold text-amber-950">
                      تحذير موقع حساس: {zoneAudit.matchedZones.map(z => `${z.name} (${z.note})`).join(' · ')}
                    </div>
                  )}

                  <UnifiedCommonFieldsSection
                    values={{
                      entryDate,
                      nationalId: guestNationalId,
                      phone: guestPhone,
                      governorate,
                      investigatingOfficer,
                      notes: unifiedNotes
                    }}
                    onChange={(patch) => {
                      if (patch.entryDate !== undefined) setEntryDate(patch.entryDate);
                      if (patch.nationalId !== undefined) setGuestNationalId(patch.nationalId);
                      if (patch.phone !== undefined) setGuestPhone(patch.phone);
                      if (patch.governorate !== undefined) setGovernorate(patch.governorate);
                      if (patch.investigatingOfficer !== undefined) setInvestigatingOfficer(patch.investigatingOfficer);
                      if (patch.notes !== undefined) setUnifiedNotes(patch.notes);
                    }}
                    showPortName={false}
                    showSponsorFields={false}
                    showEntryDate={true}
                    notesContextHint="ملاحظات بطاقة الهوية الرقمية والضمان المالي"
                  />

                  <Button type="submit" disabled={sponsorIdAudit.isSuspicious000} className="font-bold">
                    اعتماد الضامن وإصدار البطاقة الرقمية
                  </Button>
                </form>
              </CardContent>
            </Card>
          )}

          <div className="grid grid-cols-1 gap-4">
            {controls.map(item => {
              const hotelStatus = evaluateHotel24hStatus(item.entryTimestamp, item.hotelNotifiedAt);
              const sponsorAudit = inspectNationalIdPattern(item.localSponsorNationalId);
              return (
                <Card
                  key={item.id}
                  className={`border ${
                    hotelStatus.isOverdue || sponsorAudit.isSuspicious000
                      ? 'border-rose-300 bg-rose-50/30'
                      : item.depositStatus === 'مسترد_عند_المغادرة'
                        ? 'border-emerald-300 bg-emerald-50/30'
                        : 'border-slate-200'
                  }`}
                >
                  <CardContent className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="space-y-2 flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-black px-2.5 py-1 rounded-lg bg-slate-900 text-white">
                          {item.qrCardSerial}
                        </span>
                        <Badge variant={hotelStatus.isOverdue ? 'destructive' : item.hotelNotifiedAt ? 'default' : 'secondary'}>
                          <Clock className="h-3 w-3 ml-1" />
                          {hotelStatus.status} ({hotelStatus.elapsedHours} س)
                        </Badge>
                        <Badge variant="outline" className="font-mono">
                          الضمان: {item.depositAmountYer.toLocaleString()} ر.ي ({item.depositStatus.replace(/_/g, ' ')})
                        </Badge>
                      </div>

                      <h3 className="text-lg font-black text-slate-900">
                        {item.travelerName}
                        <span className="text-xs font-mono text-slate-500 mr-2">جواز: {item.passportNumber} ({item.nationality})</span>
                      </h3>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs text-slate-600">
                        <div className="flex items-center gap-1.5">
                          <UserCheck className="h-4 w-4 text-primary shrink-0" />
                          <span>الضامن: <strong>{item.sponsorName || item.localSponsorName}</strong> (<span className="font-mono">{item.sponsorNationalId || item.localSponsorNationalId}</span>)</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Hotel className="h-4 w-4 text-primary shrink-0" />
                          <span>الفندق/السكن: <strong>{item.hotelOrLandlordName}</strong></span>
                        </div>
                        <div>
                          <span>منفذ الدخول: <strong>{item.entryPort}</strong> · تاريخ الإدخال: <strong className="font-mono">{item.entryDate || item.createdAt?.slice(0, 10) || '-'}</strong></span>
                        </div>
                        {(item.sponsorPhone || item.localSponsorPhone || item.sponsorAddress || item.localSponsorAddress) && (
                          <div className="sm:col-span-2 lg:col-span-3 text-[11px] text-slate-500">
                            هاتف الضامن: <span className="font-mono">{item.sponsorPhone || item.localSponsorPhone || '-'}</span> · العنوان: {item.sponsorAddress || item.localSponsorAddress || '-'}
                          </div>
                        )}
                      </div>

                      {(item.additionalInfo || item.notes) && (
                        <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-[11px] text-slate-700 whitespace-pre-line">
                          {item.additionalInfo || item.notes}
                        </div>
                      )}

                      {(sponsorAudit.isSuspicious000 || item.sensitiveZoneAlert) && (
                        <div className="rounded-xl bg-rose-100/80 border border-rose-300 px-3 py-2 text-xs font-bold text-rose-900 flex items-center gap-2">
                          <ShieldAlert className="h-4 w-4 shrink-0" />
                          <span>{sponsorAudit.isSuspicious000 ? sponsorAudit.reason : item.sensitiveZoneAlert}</span>
                        </div>
                      )}

                      <div className="flex flex-wrap gap-2 pt-1">
                        {!item.hotelNotifiedAt && canManage && (
                          <Button
                            size="sm"
                            onClick={() => {
                              setControls(confirmHotel24hNotification(item.id));
                              toast.success('تم تأكيد إخطار السكن/الفندق خلال المهلة المقررة.');
                            }}
                            className="gap-1.5 font-bold"
                          >
                            <CheckCircle2 className="h-4 w-4" />
                            تأكيد استلام إخطار الفندق (24 ساعة)
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => window.print()}
                          className="gap-1.5 font-bold"
                        >
                          <Printer className="h-4 w-4" />
                          طباعة بطاقة الهوية الرقمية
                        </Button>
                      </div>
                    </div>

                    <div className="p-3 bg-white rounded-2xl border border-slate-200 text-center shrink-0">
                      <QRCodeCanvas value={item.qrCardCode} size={102} />
                      <p className="text-[10px] font-mono text-slate-600 mt-1">{item.qrCardCode}</p>
                      <p className="text-[10px] font-bold text-emerald-700">الجواز مع الضيف</p>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>
      )}

      {activeTab === 'held_passports' && (
        <div className="space-y-4">
          <Card className="border-amber-300 bg-amber-50/70">
            <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <h3 className="text-sm font-black text-amber-950">
                  معالجة وتصفية أرشيف الجوازات المحتجزة (+400 جواز متراكم في المنافذ)
                </h3>
                <p className="text-xs text-amber-900">
                  يُستبدل الاحتجاز الورقي بحلَين نظاميين: (1) تسوية ببطاقة QR + ضمان مالي مسترد وتسليم الجواز لصاحبه، أو (2) إحالة الملفات المشتبه بها لفرع استخبارات الشرطة.
                </p>
              </div>
              <div className="flex gap-2 shrink-0 text-xs font-mono">
                <Badge variant="secondary">محتجز قديم: {pendingHeldCount}</Badge>
                <Badge variant="default">محول لـ QR: {convertedQrCount}</Badge>
              </div>
            </CardContent>
          </Card>

          <div className="flex flex-wrap gap-2">
            {[
              { key: 'ALL', label: `الكل (${heldList.length})` },
              { key: 'محتجز_قديم', label: `محتجز قديم (${pendingHeldCount})` },
              { key: 'محول_لبطاقة_QR_وضمان', label: `محول لبطاقة QR وضمان (${convertedQrCount})` },
              { key: 'محال_لاستخبارات_الشرطة', label: 'محال لاستخبارات الشرطة' }
            ].map(tab => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setHeldFilter(tab.key as any)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${
                  heldFilter === tab.key
                    ? 'bg-primary text-white border-primary'
                    : 'bg-white text-slate-700 border-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="space-y-3">
            {filteredHeld.map(item => (
              <Card key={item.id} className="border-slate-200 shadow-xs">
                <CardContent className="p-4 space-y-3">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-black px-2 py-0.5 rounded bg-slate-100">{item.archiveNumber}</span>
                        <Badge
                          variant={
                            item.settlementStatus === 'محتجز_قديم'
                              ? 'destructive'
                              : item.settlementStatus === 'محول_لبطاقة_QR_وضمان'
                                ? 'default'
                                : 'secondary'
                          }
                        >
                          {item.settlementStatus.replace(/_/g, ' ')}
                        </Badge>
                        {item.qrCardSerial && (
                          <span className="font-mono text-xs text-emerald-700 font-bold">بطاقة: {item.qrCardSerial}</span>
                        )}
                      </div>
                      <h4 className="text-base font-black text-slate-900">
                        {item.holderName} · جواز <span className="font-mono">{item.passportNumber}</span> ({item.nationality})
                      </h4>
                      <p className="text-xs text-slate-600">
                        محتجز في: <strong>{item.heldAtPort}</strong> منذ <span className="font-mono">{item.heldSinceDate}</span> — السبب: {item.reasonHeld}
                      </p>
                      {item.policeIntelRef && (
                        <p className="text-xs font-bold text-indigo-800">مرجع استخبارات الشرطة: <span className="font-mono">{item.policeIntelRef}</span></p>
                      )}
                    </div>

                    {item.settlementStatus === 'محتجز_قديم' && canManage && (
                      <div className="flex flex-col sm:flex-row gap-2 shrink-0">
                        <Button
                          size="sm"
                          onClick={() => {
                            const res = settleHeldPassport(item.id, {
                              targetStatus: 'محول_لبطاقة_QR_وضمان',
                              depositAmountYer: 50000
                            });
                            setHeldList(res.settlements);
                            setControls(getSponsorStayControls());
                            toast.success(`تمت تسوية الجواز ${item.passportNumber} وإصدار بطاقة QR (${res.createdQrCard?.qrCardSerial}).`);
                          }}
                          className="gap-1.5 font-bold bg-emerald-700 hover:bg-emerald-800"
                        >
                          <ArrowLeftRight className="h-4 w-4" />
                          تحويل لبطاقة QR + ضمان وإرجاع الجواز
                        </Button>
                        <div className="flex gap-1.5">
                          <Input
                            value={intelRefById[item.id] || ''}
                            onChange={e => setIntelRefById({ ...intelRefById, [item.id]: e.target.value })}
                            placeholder="مرجع PI-2026"
                            className="w-28 h-9 text-xs font-mono"
                            dir="ltr"
                          />
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              const ref = intelRefById[item.id] || `PI-2026-${Math.floor(1000 + Math.random() * 8999)}`;
                              const res = settleHeldPassport(item.id, {
                                targetStatus: 'محال_لاستخبارات_الشرطة',
                                policeIntelRef: ref
                              });
                              setHeldList(res.settlements);
                              toast.info(`أُحيل الملف لفرع استخبارات الشرطة برقم ${ref}.`);
                            }}
                            className="font-bold border-rose-300 text-rose-800 hover:bg-rose-50"
                          >
                            إحالة للاستخبارات
                          </Button>
                        </div>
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
