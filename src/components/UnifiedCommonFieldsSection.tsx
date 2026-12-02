import React, { useMemo } from 'react';
import { ShieldAlert, Fingerprint } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { SearchableCombobox } from '@/components/SmartFormControls';
import { VoiceDictationButton } from '@/components/VoiceDictationButton';
import { COUNTRIES, SOVEREIGN_PORTS, YEMEN_GOVERNORATES } from '@/lib/constants';
import { inspectNationalIdPattern } from '@/lib/identityForensics';
import { getCustomPorts, getPortOfficers } from '@/lib/storage';
import { UnifiedCommonRecordFields } from '@/lib/types';

export interface UnifiedCommonFieldsSectionProps {
  values: UnifiedCommonRecordFields;
  onChange: (patch: Partial<UnifiedCommonRecordFields>) => void;
  title?: string;
  showFullName?: boolean;
  fullNameLabel?: string;
  showPassportOrId?: boolean;
  passportOrIdLabel?: string;
  showNationality?: boolean;
  showNationalId?: boolean;
  showPhone?: boolean;
  showGovernorate?: boolean;
  showPortName?: boolean;
  showOfficer?: boolean;
  showNotes?: boolean;
  notesContextHint?: string;
}

export const UnifiedCommonFieldsSection: React.FC<UnifiedCommonFieldsSectionProps> = ({
  values,
  onChange,
  title = 'الحقول العامة الموحدة (مشتركة في جميع وحدات المنظومة)',
  showFullName = false,
  fullNameLabel = 'الاسم الكامل / المعني',
  showPassportOrId = false,
  passportOrIdLabel = 'رقم الجواز / الوثيقة',
  showNationality = false,
  showNationalId = true,
  showPhone = true,
  showGovernorate = true,
  showPortName = true,
  showOfficer = true,
  showNotes = true,
  notesContextHint = 'ملاحظات ميدانية وأمنية موحدة'
}) => {
  const idAudit = useMemo(() => inspectNationalIdPattern(values.nationalId), [values.nationalId]);

  const portOptions = useMemo(() => {
    const custom = getCustomPorts();
    const source = custom.length > 0 ? custom : SOVEREIGN_PORTS;
    return Array.from(new Set(source.map((p) => p.name)));
  }, []);

  const officers = useMemo(() => getPortOfficers(), []);

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5 text-xs" dir="rtl">
      <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 pb-2">
        <span className="font-bold text-slate-800 flex items-center gap-1.5">
          <Fingerprint className="h-3.5 w-3.5 text-primary shrink-0" />
          <span>{title}</span>
        </span>
        <span className="text-[10px] text-slate-500">مرتبطة آلياً بالسجل الموحد</span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
        {showFullName && (
          <div>
            <label className="text-muted-foreground block mb-1">{fullNameLabel}</label>
            <Input
              value={values.fullName || ''}
              onChange={(e) => onChange({ fullName: e.target.value })}
              placeholder="الاسم الرباعي أو الكامل..."
              className="bg-white text-right"
            />
          </div>
        )}

        {showPassportOrId && (
          <div>
            <label className="text-muted-foreground block mb-1">{passportOrIdLabel}</label>
            <Input
              value={values.passportOrIdNumber || ''}
              onChange={(e) => onChange({ passportOrIdNumber: e.target.value })}
              placeholder="رقم الجواز / البطاقة..."
              className="bg-white font-mono tabular-nums text-right"
            />
          </div>
        )}

        {showNationality && (
          <div>
            <label className="text-muted-foreground block mb-1">الجنسية</label>
            <SearchableCombobox
              value={values.nationality || ''}
              onChange={(v) => onChange({ nationality: v })}
              options={COUNTRIES}
              placeholder="اختر أو اكتب الجنسية..."
            />
          </div>
        )}

        {showNationalId && (
          <div>
            <label className="text-muted-foreground block mb-1">الرقم الوطني / الهوية (كاشف 000)</label>
            <Input
              value={values.nationalId || ''}
              onChange={(e) => onChange({ nationalId: e.target.value })}
              placeholder="مثال: 1004582910"
              dir="ltr"
              className={`bg-white font-mono tabular-nums text-left ${
                idAudit.isSuspicious000 ? 'border-rose-500 ring-1 ring-rose-300' : ''
              }`}
            />
          </div>
        )}

        {showPhone && (
          <div>
            <label className="text-muted-foreground block mb-1">رقم الهاتف / التواصل</label>
            <Input
              value={values.phone || ''}
              onChange={(e) => onChange({ phone: e.target.value })}
              placeholder="77xxxxxxx"
              dir="ltr"
              className="bg-white font-mono tabular-nums text-left"
            />
          </div>
        )}

        {showGovernorate && (
          <div>
            <label className="text-muted-foreground block mb-1">المحافظة</label>
            <SearchableCombobox
              value={values.governorate || ''}
              onChange={(v) => onChange({ governorate: v })}
              options={YEMEN_GOVERNORATES}
              placeholder="اختر أو ابحث عن المحافظة..."
            />
          </div>
        )}

        {showPortName && (
          <div>
            <label className="text-muted-foreground block mb-1">المنفذ / المركز المعني</label>
            <SearchableCombobox
              value={values.portName || ''}
              onChange={(v) => onChange({ portName: v })}
              options={portOptions}
              placeholder="اختر أو أدخل المنفذ / المركز..."
            />
          </div>
        )}

        {showOfficer && (
          <div className="sm:col-span-2 lg:col-span-2">
            <label className="text-muted-foreground block mb-1">الضابط المسؤول / محرر المحضر</label>
            <div className="flex flex-col sm:flex-row gap-2">
              <Input
                value={values.investigatingOfficer || ''}
                onChange={(e) => onChange({ investigatingOfficer: e.target.value })}
                placeholder="اسم ورتبة الضابط المسؤول..."
                className="bg-white text-right"
              />
              {officers.length > 0 && (
                <Select onValueChange={(v) => onChange({ investigatingOfficer: v })}>
                  <SelectTrigger className="w-full sm:w-40 bg-white text-xs shrink-0">
                    <SelectValue placeholder="اختيار ضابط" />
                  </SelectTrigger>
                  <SelectContent dir="rtl">
                    {officers.map((o) => (
                      <SelectItem key={o.id} value={`${o.rank ? o.rank + '/ ' : ''}${o.name}`}>
                        {o.rank} {o.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          </div>
        )}
      </div>

      {idAudit.isSuspicious000 && (
        <div className="flex items-start gap-2 rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-2 text-[11px] font-bold text-rose-900">
          <ShieldAlert className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
          <span>{idAudit.reason}</span>
        </div>
      )}

      {showNotes && (
        <div>
          <div className="flex items-center justify-between gap-2 mb-1">
            <label className="text-muted-foreground block">ملاحظات عامة موحدة</label>
            <VoiceDictationButton
              label="إملاء"
              contextHint={notesContextHint}
              onTranscript={(t) =>
                onChange({ notes: values.notes ? `${values.notes} ${t}` : t })
              }
            />
          </div>
          <Textarea
            value={values.notes || ''}
            onChange={(e) => onChange({ notes: e.target.value })}
            rows={2}
            placeholder="أي ملاحظات ميدانية أو استكمالات أمنية إضافية..."
            className="bg-white text-right text-xs"
          />
        </div>
      )}
    </div>
  );
};
