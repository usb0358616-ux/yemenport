import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BookOpen,
  ShieldCheck,
  QrCode,
  Globe,
  Hotel,
  Fingerprint,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  CheckSquare,
  Layers
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

type RoleGuideKey = 'all' | 'data_entry' | 'branch_supervisor' | 'governorate_director' | 'field_officer';

const ROLE_GUIDES: Record<
  RoleGuideKey,
  {
    title: string;
    accountHint: string;
    duties: string[];
    primaryRoutes: { label: string; path: string }[];
  }
> = {
  all: {
    title: 'النظرة الشاملة لجميع فرق العمل في المنظومة',
    accountHint: 'مدير عام (admin / 123456)',
    duties: [
      'متابعة مسار الوافد من مرحلة ما قبل الدخول (OSINT + منفيست 6-8 ساعات) حتى إغلاق المغادرة بباركود QR.',
      'تطبيق سلسلة الحوكمة البشرية الثلاثية دون أي قرار حظر آلي منفرد.',
      'إدارة تسوية ملف +400 جواز محتجز وإصدار بطاقات الهوية الرقمية بضمان مسترد.',
      'ضمان العمل الميداني المستمر بدون إنترنت (SQLite/WAL على الأندرويد + IndexedDB/LocalStorage على الويب).'
    ],
    primaryRoutes: [
      { label: 'بوابة إذن الدخول وOSINT', path: '/pre-entry-osint' },
      { label: 'ماسح QR الميداني', path: '/qr-scanner' },
      { label: 'الضامن والفنادق والجوازات المحتجزة', path: '/sponsors-hotels' },
      { label: 'كاشف 000 والمطابقة الصوتية', path: '/forensics-shifts' }
    ]
  },
  data_entry: {
    title: 'المرحلة 1: موظف إدخال البيانات والاستقبال',
    accountHint: 'حساب التجربة: user / 123456',
    duties: [
      'تسجيل طلب إذن الدخول المسبق قبل وصول الرحلة واستلام بيانات الجواز والضامن المحلي.',
      'رفع كشوفات PDF / Excel / المنفيست عبر مركز الاستيراد الموحد والتحقق الأولي من خلو الهوية من أصفار 000.',
      'رفع الملف جاهزاً إلى قائمة (بانتظار تشييك مسؤول الفرع) — دون صلاحية اعتماد نهائي أو حظر.'
    ],
    primaryRoutes: [
      { label: 'إدخال إذن دخول مسبق', path: '/pre-entry-osint' },
      { label: 'تسجيل الضامن والفندق 24س', path: '/sponsors-hotels' },
      { label: 'سجل المسافرين', path: '/' }
    ]
  },
  branch_supervisor: {
    title: 'المرحلة 2: مسؤول الفرع والتحري والمباينة',
    accountHint: 'حساب التجربة: branch / 123456',
    duties: [
      'استلام الطلبات من المدخلين، ومراجعة نتائج المصادر المفتوحة (OSINT) والتطابق الصوتي للأسماء.',
      'التنسيق مع فرع استخبارات الشرطة وإدخال رقم المرجع الاستخباراتي (PI-2026-...) في المعاملة.',
      'رفع التوصية الأمنية إلى مسؤول المحافظة للاعتماد النهائي أو إعادة الطلب للتعديل.'
    ],
    primaryRoutes: [
      { label: 'طابور تشييك الفرع', path: '/pre-entry-osint' },
      { label: 'المطابقة الصوتية وكاشف 000', path: '/forensics-shifts' },
      { label: 'بلاغات الضبط والتحري', path: '/reports' }
    ]
  },
  governorate_director: {
    title: 'المرحلة 3: مسؤول المحافظة والاعتماد السيادي',
    accountHint: 'حساب التجربة: governorate / 123456',
    duties: [
      'المراجعة النهائية للتوصيات المرفوعة من مسؤولي الفروع ومراجع استخبارات الشرطة.',
      'اتخاذ القرار النهائي المسبب: (اعتماد نهائي وتوليد QR / إعادة للفرع / رفض مسبب).',
      'الإشراف على النوبات الـ 24 ساعة في منافذ المحافظة وتنبيهات المناطق الحساسة (عبس، عيدنة، حرض).'
    ],
    primaryRoutes: [
      { label: 'طابور الاعتماد النهائي', path: '/pre-entry-osint' },
      { label: 'تسوية +400 جواز محتجز', path: '/sponsors-hotels' },
      { label: 'مناوبات الضباط والإنذار المبكر', path: '/forensics-shifts' }
    ]
  },
  field_officer: {
    title: 'الضابط الميداني في المنفذ ونقاط التفتيش',
    accountHint: 'حساب التجربة: officer / 123456',
    duties: [
      'مسح باركود QR لبطاقة الهوية الرقمية أو تصريح التنقل عند الوصول وفي نقاط العبور المتوسطة (الزمان–المكان–الضابط).',
      'رصد وإيقاف المسارات المتجهة للمناطق الحساسة المقيدة عند غياب موافقة المحافظة.',
      'مسح باركود المغادرة النهائي لإقفال سجل الوافد وإصدار استرداد الضمان المالي.'
    ],
    primaryRoutes: [
      { label: 'فتح ماسح QR الميداني', path: '/qr-scanner' },
      { label: 'التحقق من الضامن والفندق 24س', path: '/sponsors-hotels' },
      { label: 'جدول المناوبة الحالية', path: '/forensics-shifts' }
    ]
  }
};

const JOURNEY_STEPS = [
  { num: '01', title: 'الإدخال والفحص المسبق (OSINT)', desc: 'رفع طلب الدخول + كشف الناقل قبل الهبوط بـ 6–8 ساعات وتشغيل المؤشر الإرشادي.' },
  { num: '02', title: 'تشييك مسؤول الفرع + استخبارات الشرطة', desc: 'مطابقة الاسم صوتياً وفحص الرقم الوطني (منع 000) وإثبات مرجع فرع استخبارات الشرطة.' },
  { num: '03', title: 'اعتماد مسؤول المحافظة وتوليد QR', desc: 'التوقيع البشري النهائي أو الرفض المسبب، وإصدار رمز تحقق QR فوري.' },
  { num: '04', title: 'الوصول والضامن وبطاقة QR بديل حجز الجواز', desc: 'توثيق الضامن المحلي وإصدار بطاقة الهوية الرقمية + ضمان مالي مسترد مع إبقاء الجواز بيد الضيف.' },
  { num: '05', title: 'مهلة الـ 24 ساعة لإخطار الفنادق', desc: 'متابعة تبليغ الفندق أو المؤجر خلال 24 ساعة ورصد أي تأخير تلقائياً.' },
  { num: '06', title: 'التتبع الميداني والمناطق الحساسة', desc: 'مسح QR في نقاط التفتيش ورصد العبور نحو عبس وعيدنة وحرض وميدي بالزمان والمكان.' },
  { num: '07', title: 'باركود المغادرة وإقفال السجل', desc: 'المسح النهائي عند منفذ الخروج لإقفال الإقامة وإرجاع مبلغ التأمين المالي تلقائياً.' }
];

const EMERGENCY_PLAYBOOKS = [
  {
    id: 'pb-000',
    title: 'رصد رقم وطني يبدأ بـ (000) أو أرقام متكررة',
    action: 'يتوقف قبول الضامن أو الإذن مؤقتاً، ويظهر تنبيه أحمر فوري. يُرفع السجل لمسؤول الفرع للمباينة وإثبات الهوية الحقيقية قبل السماح بأي إجراء.'
  },
  {
    id: 'pb-manifest',
    title: 'تأخر كشف المنفيست للناقل عن مهلة 6–8 ساعات قبل الوصول',
    action: 'يتحول مؤشر الرحلة في رادار المنفيست إلى أصفر (<= 8س) ثم أحمر (<= 6س). يتم إبلاغ عمليات المنفذ ومطالبة الوكيل برفع الكشف فوراً وتوثيقه.'
  },
  {
    id: 'pb-zone',
    title: 'دخول وافد أو مركبة لنطاق حساس (عبس / عيدنة / حرض / ميدي)',
    action: 'يرسل ماسح QR تنبيهاً فورياً في شريط التنبيهات، ويُلزم الضابط بالتحقق من وجود موافقة صريحة من مسؤول المحافظة ضمن خط السير المعتمد.'
  },
  {
    id: 'pb-phonetic',
    title: 'اشتباه تغير تهجئة الاسم بين العربي والإنجليزي (تطابق صوتي)',
    action: 'افتح وحدة المطابقة الصوتية للتحقق من الجذر الصوتي الموحد عبر المسافرين والأجانب ومحاضر الضبط، وأرفق رقم المرجع الاستخباراتي بالنتيجة.'
  },
  {
    id: 'pb-held',
    title: 'معالجة الجوازات المحتجزة القديمة (+400 جواز)',
    action: 'من شاشة الضامن وتسوية الجوازات المحتجزة، يُخَيَّر الضابط بين تحويل الجواز لبطاقة QR بضمان مسترد (وإعادة الجواز) أو إحالته لفرع استخبارات الشرطة.'
  }
];

export default function SystemGuidePage() {
  const navigate = useNavigate();
  const [selectedRole, setSelectedRole] = useState<RoleGuideKey>('all');
  const [openPlaybook, setOpenPlaybook] = useState<string>('pb-000');
  const [checkedSteps, setCheckedSteps] = useState<Record<string, boolean>>({});

  const activeGuide = ROLE_GUIDES[selectedRole];

  return (
    <div className="space-y-6" dir="rtl">
      {/* Header */}
      <div className="rounded-3xl bg-gradient-to-l from-slate-900 via-primary to-slate-900 p-6 sm:p-8 text-white shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-bold text-amber-300 border border-white/15">
              <BookOpen className="h-4 w-4" />
              <span>دليل التشغيل والخطة الاستراتيجية التفاعلية</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black">
              الدليل التفاعلي لاستخدام منظومة المنافذ وتتبع الوافدين
            </h1>
            <p className="text-xs sm:text-sm text-slate-200 max-w-3xl leading-relaxed">
              شرح عملي خطوة بخطوة لكل دور وظيفي، وسلسلة الإجراءات من ما قبل الدخول حتى المغادرة، وخطط الطوارئ الميدانية (متوفر بنفس المزايا على الويب وتطبيق الأندرويد بدون إنترنت).
            </p>
          </div>
          <Badge className="bg-amber-400 text-slate-950 font-black px-3 py-1.5 text-xs w-fit">
            نسخة موحدة: الويب + أندرويد جافا (Offline-First)
          </Badge>
        </div>
      </div>

      {/* Interactive Role Selector */}
      <Card className="border-slate-200 shadow-xs">
        <CardHeader>
          <CardTitle className="text-base font-bold flex items-center gap-2">
            <Layers className="h-5 w-5 text-primary" />
            اختر دورك الوظيفي لعرض مهامك وروابطك المباشرة
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {[
              { key: 'all', label: 'دليل شامل' },
              { key: 'data_entry', label: '1. مدخل البيانات' },
              { key: 'branch_supervisor', label: '2. مسؤول الفرع' },
              { key: 'governorate_director', label: '3. مسؤول المحافظة' },
              { key: 'field_officer', label: '4. الضابط الميداني' }
            ].map(r => (
              <button
                key={r.key}
                type="button"
                onClick={() => setSelectedRole(r.key as RoleGuideKey)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors ${
                  selectedRole === r.key
                    ? 'bg-primary text-white border-primary'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h3 className="text-lg font-black text-slate-900">{activeGuide.title}</h3>
              <span className="font-mono text-xs font-bold bg-white border border-slate-200 px-3 py-1 rounded-lg text-slate-700">
                {activeGuide.accountHint}
              </span>
            </div>
            <ul className="space-y-2 text-xs sm:text-sm text-slate-700">
              {activeGuide.duties.map((d, i) => (
                <li key={i} className="flex items-start gap-2">
                  <ShieldCheck className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
                  <span>{d}</span>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2 pt-2">
              {activeGuide.primaryRoutes.map(rt => (
                <Button key={rt.path + rt.label} size="sm" onClick={() => navigate(rt.path)} className="gap-1.5 font-bold">
                  <span>{rt.label}</span>
                  <ArrowLeft className="h-3.5 w-3.5" />
                </Button>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 7-Step Journey */}
      <Card className="border-slate-200 shadow-xs">
        <CardHeader>
          <CardTitle className="text-base font-bold flex items-center gap-2">
            <Globe className="h-5 w-5 text-primary" />
            رحلة الوافد والمعاملة داخل المنظومة (7 مراحل متكاملة)
          </CardTitle>
          <CardDescription className="text-xs">
            إغلاق الثغرات الأمنية من مرحلة الاستعداد المسبق حتى إثبات المغادرة واسترداد الضمان.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            {JOURNEY_STEPS.map(step => (
              <div key={step.num} className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2">
                <span className="inline-block font-mono text-xs font-black px-2.5 py-1 rounded-lg bg-primary/10 text-primary">
                  خطوة {step.num}
                </span>
                <h4 className="text-sm font-black text-slate-900">{step.title}</h4>
                <p className="text-xs text-slate-600 leading-relaxed">{step.desc}</p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Emergency Playbooks & Interactive Readiness Checklist */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Card className="lg:col-span-7 border-slate-200 shadow-xs">
          <CardHeader>
            <CardTitle className="text-base font-bold flex items-center gap-2">
              <Fingerprint className="h-5 w-5 text-rose-600" />
              بروتوكولات الطوارئ والاستجابة الميدانية الفورية
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {EMERGENCY_PLAYBOOKS.map(pb => {
              const isOpen = openPlaybook === pb.id;
              return (
                <div key={pb.id} className="rounded-2xl border border-slate-200 overflow-hidden bg-white">
                  <button
                    type="button"
                    onClick={() => setOpenPlaybook(isOpen ? '' : pb.id)}
                    className="w-full p-4 flex items-center justify-between text-right font-bold text-sm text-slate-900 hover:bg-slate-50"
                  >
                    <span>{pb.title}</span>
                    {isOpen ? <ChevronUp className="h-4 w-4 shrink-0" /> : <ChevronDown className="h-4 w-4 shrink-0" />}
                  </button>
                  {isOpen && (
                    <div className="px-4 pb-4 pt-1 text-xs text-slate-700 leading-relaxed border-t border-slate-100 bg-slate-50/70">
                      {pb.action}
                    </div>
                  )}
                </div>
              );
            })}
          </CardContent>
        </Card>

        <Card className="lg:col-span-5 border-slate-200 shadow-xs">
          <CardHeader>
            <CardTitle className="text-base font-bold flex items-center gap-2">
              <CheckSquare className="h-5 w-5 text-emerald-700" />
              قائمة التحقق السريعة لضابط المنفذ قبل بدء المناوبة
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {[
              { id: 'chk-1', text: 'تأكيد استلام النوبة الحالية وتدوين الملاحظات في جدول 24 ساعة.' },
              { id: 'chk-2', text: 'فحص رادار المنفيست للتأكد من رفع كشوفات الرحلات القادمة خلال 6-8 ساعات.' },
              { id: 'chk-3', text: 'تصفية أي تنبيهات متبقية لهويات 000 أو تطابق صوتي في فرع التحري.' },
              { id: 'chk-4', text: 'مراجعة تنبيهات إخطار الفنادق المتجاوزة لمهلة 24 ساعة.' },
              { id: 'chk-5', text: 'تجهيز ماسح QR الميداني للتحقق وإغلاق سجلات المغادرين عند البوابة.' }
            ].map(item => (
              <label
                key={item.id}
                className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer text-xs transition-colors ${
                  checkedSteps[item.id]
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-950 font-bold'
                    : 'border-slate-200 bg-white text-slate-700'
                }`}
              >
                <input
                  type="checkbox"
                  checked={Boolean(checkedSteps[item.id])}
                  onChange={e => setCheckedSteps({ ...checkedSteps, [item.id]: e.target.checked })}
                  className="mt-0.5 h-4 w-4 accent-emerald-700"
                />
                <span>{item.text}</span>
              </label>
            ))}

            <div className="pt-2 flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => navigate('/qr-scanner')} className="gap-1.5 font-bold">
                <QrCode className="h-4 w-4" />
                الماسح الميداني
              </Button>
              <Button size="sm" variant="outline" onClick={() => navigate('/sponsors-hotels')} className="gap-1.5 font-bold">
                <Hotel className="h-4 w-4" />
                الفنادق والضمان
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
