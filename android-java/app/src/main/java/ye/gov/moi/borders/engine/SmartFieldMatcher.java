package ye.gov.moi.borders.engine;

import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

public class SmartFieldMatcher {

    private static final Map<String, String> EXACT_SYNONYMS = new HashMap<>();
    static {
        String[][] groups = {
            {"serialNumber", "م", "مسلسل", "رقم تسلسلي", "sn", "no", "no.", "serial"},
            {"fullName", "الاسم", "الإسم", "اسم المسافر", "الاسم الكامل", "الاسم الرباعي", "الاسم الثلاثي", "full name", "fullname", "name", "passenger name", "pax name", "traveler name"},
            {"idNumber", "رقم الجواز", "رقم جواز السفر", "رقم الوثيقة", "رقم الهوية", "رقم البطاقة", "passport no", "passport number", "passport", "passport #", "id number", "id no", "unhcr number"},
            {"country", "الجنسية", "الدولة", "البلد", "nationality", "country", "citizenship"},
            {"governorate", "المحافظة", "المدينة", "العنوان", "governorate", "city", "address"},
            {"phone", "رقم الهاتف", "الجوال", "الهاتف", "الموبايل", "phone", "mobile", "tel"},
            {"destination", "الوجهة", "جهة السفر", "خط السير", "destination", "route", "dest"},
            {"visitReason", "سبب الزيارة", "الغرض", "purpose", "reason"},
            {"visaType", "نوع التأشيرة", "التأشيرة", "الفيزا", "visa type", "visa"},
            {"center", "المركز", "المنفذ", "منفذ الدخول", "منفذ الخروج", "port", "center"},
            {"agency", "الوكالة", "اسم الوكالة", "المكتب", "الشركة", "agency", "company", "organization"},
            {"sponsorName", "الكفيل", "اسم الكفيل", "الضامن", "اسم الضامن", "الضامن المحلي", "المستضيف", "الجهة الكافلة", "sponsor", "sponsor name", "local sponsor", "host"},
            {"sponsorPhone", "هاتف الكفيل", "جوال الكفيل", "رقم الكفيل", "هاتف الضامن", "sponsor phone", "sponsor tel"},
            {"sponsorNationalId", "رقم هوية الكفيل", "الرقم الوطني للكفيل", "بطاقة الكفيل", "هوية الضامن", "sponsor id", "sponsor national id"},
            {"sponsorAddress", "عنوان الكفيل", "سكن الكفيل", "عنوان الضامن", "sponsor address"},
            {"entryDate", "تاريخ الادخال", "تاريخ التسجيل", "تاريخ التقييد", "entry date", "registration date", "data entry date"},
            {"nationalId", "الرقم الوطني", "هوية وطنية", "national id"},
            {"additionalInfo", "معلومات اضافية", "ملاحظات", "ملاحظة", "notes", "additional info", "extra info"},
            {"status", "الحالة", "حالة التأشيرة", "status"},
            {"returnReason", "سبب الارتجاع", "سبب الإرتجاع", "return reason", "remark", "comment"},
            {"receiveDate", "تاريخ الاستلام", "ت الاستلام", "receive date"},
            {"exitDate", "تاريخ الخروج", "ت الخروج", "exit date", "date"},
            {"profession", "المهنة", "الوظيفة", "profession", "occupation"},
            {"travelAllowed", "السماح بالسفر", "مسموح", "allowed"}
        };
        for (String[] g : groups) {
            String target = g[0];
            for (int i = 1; i < g.length; i++) {
                EXACT_SYNONYMS.put(ArabicTextUtils.normalizeArabic(g[i]).toLowerCase(Locale.US), target);
            }
        }
    }

    public static String matchColumnField(String rawHeader, Map<String, String> learnedMappings) {
        if (rawHeader == null) return null;
        String norm = ArabicTextUtils.normalizeArabic(ArabicTextUtils.toWesternDigits(rawHeader)).toLowerCase(Locale.US);
        if (norm.isEmpty()) return null;
        if (learnedMappings != null && learnedMappings.containsKey(norm)) {
            return learnedMappings.get(norm);
        }
        if (EXACT_SYNONYMS.containsKey(norm)) {
            return EXACT_SYNONYMS.get(norm);
        }
        for (Map.Entry<String, String> entry : EXACT_SYNONYMS.entrySet()) {
            if (entry.getKey().length() >= 4 && norm.contains(entry.getKey())) {
                return entry.getValue();
            }
        }
        return null;
    }

    public static String detectSuggestedDepartment(String fileName, String rawText, List<String> headers) {
        String joined = ArabicTextUtils.normalizeArabic(
            (fileName == null ? "" : fileName) + " " +
            (headers == null ? "" : String.join(" ", headers)) + " " +
            (rawText == null ? "" : rawText.substring(0, Math.min(rawText.length(), 2500)))
        ).toLowerCase(Locale.US);

        // أولاً: كشوفات الطيران والمانيفست والأمم المتحدة
        if (joined.contains("freight manifest") || joined.contains("yemen freight manifest") || joined.contains("awb#")
            || joined.contains("passenger manifest") || joined.contains("uno132h") || joined.contains("air-tec")
            || joined.contains("msf flight manifest") || joined.contains("4.1.01") || joined.contains("وزاره الخارجيه")) {
            return "mofa_visas";
        }
        if (joined.contains("محضر ضبط") || joined.contains("مضبوط") || joined.contains("محتجز") || joined.contains("يسلح")) {
            return "seizures";
        }
        if (joined.contains("اقرار استلام") || joined.contains("طلب تسليم جواز") || joined.contains("نرجو التكرم") || joined.contains("برقيه")) {
            return "correspondence";
        }
        if (joined.contains("تصريح تنقل") || joined.contains("خط السير") || joined.contains("نقاط التفتيش")) {
            return "permits";
        }
        if (joined.contains("unhcr") || joined.contains("لاجئ") || joined.contains("لجوء")) {
            return "refugees";
        }
        if (joined.contains("تسلل") || joined.contains("ايواء") || joined.contains("ترحيل")) {
            return "migrants";
        }
        if (joined.contains("اقامه") && joined.contains("كفيل")) {
            return "foreigners";
        }
        if (joined.contains("بلاغ") || joined.contains("تعميم") || joined.contains("مطلوب")) {
            return "reports";
        }
        return "travelers";
    }

    public static String departmentLabel(String deptKey) {
        if (deptKey == null) return "سجل المسافرين";
        switch (deptKey) {
            case "mofa_visas": return "مذكرات الخارجية والرحلات والشحن";
            case "seizures": return "المضبوطات والجوازات المحتجزة";
            case "correspondence": return "المكاتبات والطلبات الرسمية";
            case "permits": return "تصاريح التنقل الداخلي";
            case "refugees": return "اللاجئون (UNHCR)";
            case "migrants": return "المهاجرون غير الشرعيين";
            case "foreigners": return "الوافدون الأجانب والإقامات";
            case "reports": return "بلاغات الضبط والتحريات";
            default: return "سجل المسافرين وحركة المنافذ";
        }
    }
}
