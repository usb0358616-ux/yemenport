import React, { useEffect, useMemo, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { QRCodeCanvas } from 'qrcode.react';
import {
  QrCode,
  Camera,
  CameraOff,
  Upload,
  MapPin,
  ShieldAlert,
  CheckCircle2,
  LogOut,
  Search,
  Clock,
  AlertTriangle,
  ScanLine,
  FileCheck2
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import {
  getCurrentUser,
  getMovementPermits,
  getPreEntryPermits,
  getQrCheckpointEvents,
  getRefugees,
  getSponsorStayControls,
  recordQrCheckpointScan
} from '@/lib/storage';
import { hasPermission } from '@/lib/rbac';
import { YEMEN_GOVERNORATES, SENSITIVE_GEO_ZONES } from '@/lib/constants';
import { detectSensitiveZoneRisk, evaluateExpiryAndFines } from '@/lib/identityForensics';
import { QrCheckpointEvent } from '@/lib/types';

interface ResolvedSubject {
  qrCode: string;
  subjectType: QrCheckpointEvent['subjectType'];
  subjectName: string;
  passportOrDocNumber: string;
  nationality?: string;
  statusLabel: string;
  expiryDate?: string;
  governorateHint?: string;
  sponsorOrIssuer?: string;
  depositStatus?: string;
  depositAmountYer?: number;
}

const CHECKPOINT_PRESETS = [
  { name: 'مطار صنعاء الدولي - بوابة الصالة 1', gov: 'صنعاء' },
  { name: 'منفذ الوديعة البري - صالة المغادرة', gov: 'حضرموت' },
  { name: 'منفذ شحن البري', gov: 'المهرة' },
  { name: 'نقطة عبس الأمنية (منطقة حساسة)', gov: 'حجة' },
  { name: 'نقطة مدخل عيدنة الأمنية (منطقة حساسة)', gov: 'الحديدة' },
  { name: 'ميناء عدن البحري', gov: 'عدن' },
  { name: 'نقطة حرض الحدودية (منطقة حساسة)', gov: 'حجة' }
];

const QUICK_SAMPLE_CODES = [
  'YEM-IDQR-2026-0001',
  'YEM-IDQR-2026-0002',
  'YEM-PEP-2026-0001',
  'YEM-PEP-2026-0002',
  'YEM-PEP-2026-0003'
];

export default function FieldQrScannerPage() {
  const user = getCurrentUser();
  const canScan = hasPermission(user, 'scan_field_qr');

  const [qrInput, setQrInput] = useState('YEM-IDQR-2026-0001');
  const [checkpointName, setCheckpointName] = useState('مطار صنعاء الدولي - بوابة الصالة 1');
  const [governorate, setGovernorate] = useState('صنعاء');
  const [eventType, setEventType] = useState<QrCheckpointEvent['eventType']>('مرور_نقطة');
  const [notes, setNotes] = useState('');
  const [events, setEvents] = useState<QrCheckpointEvent[]>(() => getQrCheckpointEvents());
  const [logSearch, setLogSearch] = useState('');

  // Live Camera Scanner State
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  const stopCamera = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
    setIsCameraActive(false);
  };

  useEffect(() => {
    return () => stopCamera();
  }, []);

  const startCamera = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('المتصفح لا يدعم تشغيل الكاميرا المباشرة — استخدم رفع صورة الباركود أو الإدخال المباشر.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' }
      });
      streamRef.current = stream;
      setIsCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
          scanVideoLoop();
        }
      });
    } catch {
      setCameraError('تعذر الوصول للكاميرا أو تم رفض الإذن. يمكنك رفع صورة باركود أو استخدام البحث الفوري.');
      setIsCameraActive(false);
    }
  };

  const scanVideoLoop = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !streamRef.current) return;

    if (video.readyState === video.HAVE_ENOUGH_DATA) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imageData.data, imageData.width, imageData.height, {
          inversionAttempts: 'dontInvert'
        });
        if (code?.data) {
          setQrInput(code.data.trim());
          toast.success(`تمت قراءة رمز QR بنجاح: ${code.data.trim()}`);
          stopCamera();
          return;
        }
      }
    }
    rafRef.current = requestAnimationFrame(scanVideoLoop);
  };

  const handleImageQrUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(bitmap, 0, 0);
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const decoded = jsQR(imgData.data, imgData.width, imgData.height);
      if (decoded?.data) {
        setQrInput(decoded.data.trim());
        toast.success(`تم استخراج الرمز من الصورة: ${decoded.data.trim()}`);
      } else {
        toast.error('لم يتم العثور على رمز QR واضح داخل الصورة المرفوعة.');
      }
    } catch {
      toast.error('تعذر قراءة ملف الصورة.');
    } finally {
      e.target.value = '';
    }
  };

  const resolvedSubject = useMemo<ResolvedSubject | null>(() => {
    const code = qrInput.trim();
    if (!code) return null;
    const upper = code.toUpperCase();

    const sponsorCards = getSponsorStayControls();
    const matchedCard = sponsorCards.find(
      c =>
        c.qrCardCode.toUpperCase() === upper ||
        c.qrCardSerial.toUpperCase() === upper ||
        c.passportNumber.toUpperCase() === upper
    );
    if (matchedCard) {
      return {
        qrCode: matchedCard.qrCardCode,
        subjectType: 'بطاقة_هوية_QR',
        subjectName: matchedCard.travelerName,
        passportOrDocNumber: matchedCard.passportNumber,
        nationality: matchedCard.nationality,
        statusLabel:
          matchedCard.depositStatus === 'مسترد_عند_المغادرة'
            ? 'مغلق المغادرة — مسترد الضمان'
            : 'بطاقة QR نشطة (الجواز بحوزة الضيف)',
        governorateHint: matchedCard.localSponsorAddress,
        sponsorOrIssuer: `${matchedCard.localSponsorName} · ${matchedCard.hotelOrLandlordName}`,
        depositStatus: matchedCard.depositStatus,
        depositAmountYer: matchedCard.depositAmountYer
      };
    }

    const prePermits = getPreEntryPermits();
    const matchedPre = prePermits.find(
      p =>
        (p.qrVerificationCode || '').toUpperCase() === upper ||
        p.permitNumber.toUpperCase() === upper ||
        p.passportNumber.toUpperCase() === upper
    );
    if (matchedPre) {
      return {
        qrCode: matchedPre.qrVerificationCode || matchedPre.permitNumber,
        subjectType: 'إذن_دخول_مسبق',
        subjectName: matchedPre.travelerName,
        passportOrDocNumber: matchedPre.passportNumber,
        nationality: matchedPre.nationality,
        statusLabel: `مرحلة الإذن: ${matchedPre.approvalStage.replace(/_/g, ' ')}`,
        governorateHint: matchedPre.destinationGovernorate,
        sponsorOrIssuer: matchedPre.localSponsorName
      };
    }

    const movePermits = getMovementPermits();
    const matchedMove = movePermits.find(
      m =>
        (m.qrVerificationCode || '').toUpperCase() === upper ||
        m.permitCode.toUpperCase() === upper
    );
    if (matchedMove) {
      return {
        qrCode: matchedMove.qrVerificationCode || matchedMove.permitCode,
        subjectType: 'تصريح_تنقل',
        subjectName: matchedMove.delegationName,
        passportOrDocNumber: matchedMove.permitCode,
        statusLabel: `حالة التصريح: ${matchedMove.approvalStatus}`,
        expiryDate: matchedMove.validTo,
        governorateHint: matchedMove.allowedCheckpoints?.join('، ') || matchedMove.authorizedRoute,
        sponsorOrIssuer: matchedMove.organizationType
      };
    }

    const refugees = getRefugees();
    const matchedRef = refugees.find(
      r =>
        (r.qrVerificationCode || '').toUpperCase() === upper ||
        r.temporaryPermitNumber.toUpperCase() === upper ||
        (r.unhcrNumber || '').toUpperCase() === upper
    );
    if (matchedRef) {
      return {
        qrCode: matchedRef.qrVerificationCode || matchedRef.temporaryPermitNumber,
        subjectType: 'تصريح_لاجئ',
        subjectName: matchedRef.fullName,
        passportOrDocNumber: matchedRef.unhcrNumber || matchedRef.temporaryPermitNumber,
        nationality: matchedRef.nationality,
        statusLabel: `تصريح لجوء (${matchedRef.permitStatus})`,
        expiryDate: matchedRef.permitExpiryDate,
        governorateHint: matchedRef.residentialAddress,
        sponsorOrIssuer: 'إدارة شؤون اللاجئين'
      };
    }

    return {
      qrCode: code,
      subjectType: 'غير_معروف',
      subjectName: 'وثيقة / رمز خارج السجل المحلي',
      passportOrDocNumber: code,
      statusLabel: 'غير مسجل مسبقاً — يتطلب تحري الضابط'
    };
  }, [qrInput, events]);

  const zoneRisk = useMemo(
    () => detectSensitiveZoneRisk(`${checkpointName} ${governorate} ${notes} ${resolvedSubject?.governorateHint || ''}`),
    [checkpointName, governorate, notes, resolvedSubject]
  );

  const expiryStatus = useMemo(
    () => evaluateExpiryAndFines(resolvedSubject?.expiryDate),
    [resolvedSubject]
  );

  const handleLogScan = (overrideType?: QrCheckpointEvent['eventType']) => {
    if (!canScan) {
      toast.error('لا تملك صلاحية تسجيل المسح الميداني.');
      return;
    }
    if (!resolvedSubject || !qrInput.trim()) {
      toast.error('يرجى إدخال أو مسح رمز QR أولاً.');
      return;
    }
    const targetType = overrideType || eventType;
    const res = recordQrCheckpointScan({
      qrCode: resolvedSubject.qrCode,
      subjectType: resolvedSubject.subjectType,
      subjectName: resolvedSubject.subjectName,
      passportOrDocNumber: resolvedSubject.passportOrDocNumber,
      eventType: targetType,
      checkpointName,
      governorate,
      notes
    });
    setEvents(res.events);
    if (res.zoneAlert) {
      toast.error(res.zoneAlert, { duration: 7000 });
    } else if (res.depositRefunded) {
      toast.success('تم تسجيل إغلاق المغادرة بالباركود وإصدار استرداد الضمان المالي بنجاح.');
    } else {
      toast.success(`تم توثيق نقطة العبور (${targetType.replace(/_/g, ' ')}) في السجل الزمني والمكاني.`);
    }
    setNotes('');
  };

  const filteredEvents = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    if (!q) return events;
    return events.filter(
      e =>
        e.qrCode.toLowerCase().includes(q) ||
        e.subjectName.toLowerCase().includes(q) ||
        e.checkpointName.toLowerCase().includes(q) ||
        e.governorate.toLowerCase().includes(q)
    );
  }, [events, logSearch]);

  const sensitiveCount = events.filter(e => Boolean(e.sensitiveZoneAlert) || e.eventType === 'تنبيه_منطقة_حساسة').length;
  const closedDeparturesCount = events.filter(e => e.eventType === 'مغادرة_إغلاق').length;

  return (
    <div className="space-y-6" dir="rtl">
      {/* In-Flow Header Banner (Never Fixed/Sticky) */}
      <div className="rounded-3xl bg-gradient-to-l from-slate-900 via-primary to-slate-900 p-6 sm:p-8 text-white shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-bold text-amber-300 border border-white/15">
              <QrCode className="h-4 w-4" />
              <span>التتبع الميداني الزماني–المكاني + إقفال المغادرة</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight">
              ماسح باركود QR الميداني ونقاط التتبع والمغادرة
            </h1>
            <p className="text-xs sm:text-sm text-slate-200 max-w-3xl leading-relaxed">
              مسح فوري بالكاميرا أو الصورة لبطاقات الهوية الرقمية وتصاريح التنقل وأذونات الدخول المسبق — يوثق الزمان والمكان والضابط، ويرصد المناطق الحساسة ({SENSITIVE_GEO_ZONES.map(z => z.name).join('، ')})، ويغلق سجل المغادرة مع استرداد الضمان المالي تلقائياً.
            </p>
          </div>
          <div className="grid grid-cols-3 gap-2 sm:gap-3 shrink-0">
            <div className="rounded-2xl bg-white/10 border border-white/15 px-4 py-3 text-center">
              <p className="text-[11px] text-slate-200">إجمالي المسوحات</p>
              <p className="text-xl font-black font-mono tabular-nums mt-0.5">{events.length}</p>
            </div>
            <div className="rounded-2xl bg-rose-500/20 border border-rose-300/30 px-4 py-3 text-center">
              <p className="text-[11px] text-rose-100">تنبيهات مناطق حساسة</p>
              <p className="text-xl font-black font-mono tabular-nums mt-0.5">{sensitiveCount}</p>
            </div>
            <div className="rounded-2xl bg-emerald-500/20 border border-emerald-300/30 px-4 py-3 text-center">
              <p className="text-[11px] text-emerald-100">مغادرات مغلقة</p>
              <p className="text-xl font-black font-mono tabular-nums mt-0.5">{closedDeparturesCount}</p>
            </div>
          </div>
        </div>
      </div>

      {/* Scanner + Verification Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Camera / Upload / Code Input */}
        <Card className="lg:col-span-5 border-slate-200 shadow-xs">
          <CardHeader>
            <CardTitle className="text-base font-bold flex items-center gap-2">
              <ScanLine className="h-5 w-5 text-primary" />
              قراءة باركود الهوية أو التصريح (بدون إنترنت)
            </CardTitle>
            <CardDescription className="text-xs">
              شغّل كاميرا الجهاز، أو ارفع صورة الباركود، أو أدخل رقم التسلسل/الجواز مباشرة.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant={isCameraActive ? 'destructive' : 'default'}
                onClick={isCameraActive ? stopCamera : startCamera}
                className="gap-2 font-bold"
              >
                {isCameraActive ? <CameraOff className="h-4 w-4" /> : <Camera className="h-4 w-4" />}
                {isCameraActive ? 'إيقاف الكاميرا' : 'تشغيل كاميرا المسح'}
              </Button>

              <input
                ref={imageInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleImageQrUpload}
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => imageInputRef.current?.click()}
                className="gap-2 font-bold"
              >
                <Upload className="h-4 w-4" />
                قراءة QR من صورة
              </Button>
            </div>

            {cameraError && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
                {cameraError}
              </div>
            )}

            {isCameraActive && (
              <div className="relative overflow-hidden rounded-2xl border-2 border-primary bg-black">
                <video ref={videoRef} className="w-full max-h-64 object-cover" muted playsInline />
                <canvas ref={canvasRef} className="hidden" />
                <div className="p-2 text-center text-[11px] font-bold text-white bg-black/70">
                  وجّه الكاميرا نحو رمز QR لتثبيته تلقائياً...
                </div>
              </div>
            )}

            <div className="space-y-2">
              <label className="text-xs font-bold text-slate-700">الرمز المقروء أو رقم البطاقة / الإذن</label>
              <Input
                value={qrInput}
                onChange={(e) => setQrInput(e.target.value)}
                placeholder="مثال: YEM-IDQR-2026-0001"
                className="font-mono text-left dir-ltr"
                dir="ltr"
              />
            </div>

            <div className="space-y-1.5">
              <p className="text-[11px] font-bold text-slate-500">رموز تجريبية جاهزة للمعاينة الفورية:</p>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_SAMPLE_CODES.map(code => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setQrInput(code)}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-mono transition-colors ${
                      qrInput.trim() === code
                        ? 'bg-primary text-white border-primary font-bold'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {code}
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 space-y-3">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">اختيار نقطة المراقبة أو المنفذ السريع</label>
                <div className="flex flex-wrap gap-1.5">
                  {CHECKPOINT_PRESETS.map(p => (
                    <button
                      key={p.name}
                      type="button"
                      onClick={() => {
                        setCheckpointName(p.name);
                        setGovernorate(p.gov);
                      }}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors ${
                        checkpointName === p.name
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {p.name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">اسم النقطة / المنفذ</label>
                  <Input
                    value={checkpointName}
                    onChange={(e) => setCheckpointName(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">المحافظة</label>
                  <select
                    value={governorate}
                    onChange={(e) => setGovernorate(e.target.value)}
                    className="w-full h-10 rounded-md border border-input bg-background px-3 text-sm"
                  >
                    {YEMEN_GOVERNORATES.map(g => (
                      <option key={g} value={g}>{g}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">نوع الإجراء الميداني</label>
                  <select
                    value={eventType}
                    onChange={(e) => setEventType(e.target.value as QrCheckpointEvent['eventType'])}
                    className="w-full h-10 rounded-md border border-input bg-background px-3 text-sm"
                  >
                    <option value="دخول_منفذ">دخول منفذ سيادي</option>
                    <option value="مرور_نقطة">مرور نقطة تفتيش وسطية</option>
                    <option value="تسكين">إثبات تسكين / فندق</option>
                    <option value="تنبيه_منطقة_حساسة">إبلاغ مرور منطقة حساسة</option>
                    <option value="مغادرة_إغلاق">مغادرة نهائية وإغلاق السجل</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">ملاحظات الضابط</label>
                  <Input
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="تطابق الجواز، خط السير، مركبة..."
                  />
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Right: Resolved Subject + Zone Risk + Actions */}
        <Card className="lg:col-span-7 border-slate-200 shadow-xs">
          <CardHeader>
            <CardTitle className="text-base font-bold flex items-center justify-between gap-2">
              <span className="flex items-center gap-2">
                <FileCheck2 className="h-5 w-5 text-emerald-700" />
                نتيجة التحقق الميداني للباركود
              </span>
              {resolvedSubject && (
                <Badge
                  variant={resolvedSubject.subjectType === 'غير_معروف' ? 'destructive' : 'default'}
                  className="text-xs"
                >
                  {resolvedSubject.subjectType.replace(/_/g, ' ')}
                </Badge>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {zoneRisk.isSensitive && (
              <div className="rounded-2xl border-2 border-rose-400 bg-rose-50 p-4 text-rose-950 space-y-1.5">
                <div className="flex items-center gap-2 font-black text-sm text-rose-800">
                  <ShieldAlert className="h-5 w-5 shrink-0" />
                  <span>تنبيه أمني فوري: النقطة أو خط السير يمر بمنطقة حساسة مقيدة</span>
                </div>
                {zoneRisk.matchedZones.map(z => (
                  <p key={z.id} className="text-xs text-rose-900">
                    • <strong>{z.name} ({z.governorate})</strong>: {z.note}
                  </p>
                ))}
              </div>
            )}

            {resolvedSubject ? (
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5 space-y-4">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                  <div className="space-y-1.5 flex-1 min-w-0">
                    <h3 className="text-lg font-black text-slate-900">{resolvedSubject.subjectName}</h3>
                    <div className="flex flex-wrap gap-3 text-xs text-slate-600">
                      <span>الوثيقة / الجواز: <strong className="font-mono tabular-nums text-slate-900">{resolvedSubject.passportOrDocNumber}</strong></span>
                      {resolvedSubject.nationality && (
                        <span>الجنسية: <strong className="text-slate-900">{resolvedSubject.nationality}</strong></span>
                      )}
                      {resolvedSubject.governorateHint && (
                        <span>النطاق: <strong className="text-slate-900">{resolvedSubject.governorateHint}</strong></span>
                      )}
                    </div>
                    <p className="text-xs font-bold text-primary">{resolvedSubject.statusLabel}</p>
                    {resolvedSubject.sponsorOrIssuer && (
                      <p className="text-xs text-slate-600">الضامن / الجهة: <strong>{resolvedSubject.sponsorOrIssuer}</strong></p>
                    )}
                    {resolvedSubject.depositAmountYer !== undefined && (
                      <div className="inline-flex items-center gap-2 rounded-lg bg-white border border-slate-200 px-3 py-1 text-xs mt-1">
                        <span>الضمان المالي المسترد:</span>
                        <strong className="font-mono tabular-nums text-emerald-700">
                          {resolvedSubject.depositAmountYer.toLocaleString()} ر.ي
                        </strong>
                        <Badge variant="outline" className="text-[10px]">
                          {resolvedSubject.depositStatus?.replace(/_/g, ' ')}
                        </Badge>
                      </div>
                    )}
                    {resolvedSubject.expiryDate && (
                      <div className="text-xs font-bold text-amber-800">
                        صلاحية التصريح: {expiryStatus.label}
                        {expiryStatus.estimatedFineYer > 0 && (
                          <span className="text-rose-700 mr-2 font-mono tabular-nums">
                            (غرامة تأخير مقدرة: {expiryStatus.estimatedFineYer.toLocaleString()} ر.ي)
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="p-2.5 bg-white rounded-xl border border-slate-200 shrink-0 text-center">
                    <QRCodeCanvas value={resolvedSubject.qrCode} size={108} />
                    <p className="text-[10px] font-mono text-slate-500 mt-1">{resolvedSubject.qrCode}</p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-3 pt-2 border-t border-slate-200">
                  <Button
                    type="button"
                    onClick={() => handleLogScan()}
                    disabled={!canScan}
                    className="gap-2 font-bold flex-1 min-w-[200px]"
                  >
                    <MapPin className="h-4 w-4" />
                    توثيق مرور / حركة في النقطة الآن
                  </Button>

                  <Button
                    type="button"
                    variant="destructive"
                    onClick={() => handleLogScan('مغادرة_إغلاق')}
                    disabled={!canScan}
                    className="gap-2 font-bold flex-1 min-w-[200px] bg-emerald-700 hover:bg-emerald-800 text-white"
                  >
                    <LogOut className="h-4 w-4" />
                    مسح باركود المغادرة وإقفال السجل واسترداد الضمان
                  </Button>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">
                امسح رمز QR أو أدخل الرقم لعرض حالة الوافد والتصريح.
              </div>
            )}

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600 flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                كل عملية مسح يتم توثيقها محلياً بختم زمني (الزمان – المكان – اسم الضابط) في السجل السيادي وتتم مزامنتها تلقائياً مع السحابة عند توفر الاتصال.
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Time-Space Events Audit Log */}
      <Card className="border-slate-200 shadow-xs">
        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <CardTitle className="text-base font-bold flex items-center gap-2">
              <Clock className="h-5 w-5 text-primary" />
              سجل خط السير المكاني والزماني (Time-Space Checkpoints)
            </CardTitle>
            <CardDescription className="text-xs">
              التسلسل الكامل لكل نقطة عبور ومغادرة تم مسحها ميدانياً.
            </CardDescription>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="h-4 w-4 text-slate-400 absolute right-3 top-3" />
            <Input
              value={logSearch}
              onChange={(e) => setLogSearch(e.target.value)}
              placeholder="بحث بالرمز، الاسم، النقطة، المحافظة..."
              className="pr-9"
            />
          </div>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            {filteredEvents.map(evt => (
              <div
                key={evt.id}
                className={`rounded-2xl border p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 ${
                  evt.sensitiveZoneAlert
                    ? 'border-rose-300 bg-rose-50/70'
                    : evt.eventType === 'مغادرة_إغلاق'
                      ? 'border-emerald-300 bg-emerald-50/60'
                      : 'border-slate-200 bg-white'
                }`}
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      variant={
                        evt.sensitiveZoneAlert
                          ? 'destructive'
                          : evt.eventType === 'مغادرة_إغلاق'
                            ? 'default'
                            : 'secondary'
                      }
                    >
                      {evt.eventType.replace(/_/g, ' ')}
                    </Badge>
                    <span className="font-black text-sm text-slate-900">{evt.subjectName}</span>
                    <span className="font-mono text-xs text-slate-600 tabular-nums">{evt.qrCode}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                    <span className="flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5 text-primary" />
                      {evt.checkpointName} ({evt.governorate})
                    </span>
                    <span>الضابط: <strong>{evt.officerName}</strong> ({evt.officerRole})</span>
                  </div>
                  {evt.sensitiveZoneAlert && (
                    <p className="text-xs font-bold text-rose-800">{evt.sensitiveZoneAlert}</p>
                  )}
                  {evt.notes && <p className="text-xs text-slate-600">{evt.notes}</p>}
                </div>

                <div className="text-left shrink-0 flex items-center gap-2 text-xs font-mono tabular-nums text-slate-500">
                  {evt.eventType === 'مغادرة_إغلاق' && (
                    <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                  )}
                  <span>{new Date(evt.timestamp).toLocaleString('ar-YE')}</span>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
