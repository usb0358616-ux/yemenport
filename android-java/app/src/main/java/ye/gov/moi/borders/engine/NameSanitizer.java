package ye.gov.moi.borders.engine;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * محرك تنقية وفحص الأسماء البشرية وأرقام الجوازات (Zero-Fake-Data Gate)
 * مطابق تماماً لقواعد src/lib/nameSanitizer.ts لمنع إدخال كلمات الحالة أو الوكالات أو الشحنات في حقول الأسماء.
 */
public class NameSanitizer {

    private static final Set<String> NON_NAME_AR = new HashSet<>(Arrays.asList(
        "في", "من", "الي", "عن", "مع", "عند", "بين", "حتي", "منذ", "خلال", "حسب", "وفق", "بموجب",
        "ضد", "نحو", "قبل", "بعد", "فوق", "تحت", "امام", "خلف", "بدون", "غير", "سوي", "او", "ثم",
        "لكن", "بل", "لا", "نعم", "لم", "لن", "قد", "ما", "هذا", "هذه", "تلك", "ذلك", "الذي", "التي",
        "جدول", "جداول", "كشف", "كشوف", "كشوفات", "بيان", "بيانات", "مرفق", "مرفقات", "صفحه", "سطر", "عمود",
        "رقم", "ارقام", "اسم", "اسماء", "لقب", "جواز", "جوازات", "بطاقه", "هويه", "وثيقه", "اقامه", "تاشيره", "فيزا",
        "مسافر", "مسافرين", "وافد", "وافدين", "مقيم", "مقيمين", "مرحل", "مغترب", "راكب", "ركاب", "مستفيد", "مرافق",
        "جنسيه", "دوله", "وجهه", "منفذ", "منافذ", "مركز", "محافظه", "مديريه", "مكتب", "وكاله", "شركه", "كفيل",
        "تاريخ", "هاتف", "جوال", "موبايل", "تلفون", "حاله", "ملاحظه", "ملاحظات", "تفاصيل", "معلومات", "اخري",
        "قرار", "سبب", "مهنه", "وظيفه", "عمر", "سن", "نوع", "جنس", "ذكر", "انثي", "مذكره", "تقرير", "طلب",
        "مدرج", "موضح", "مذكور", "وارد", "صادر", "مسجل", "مضاف", "ادناه", "اعلاه", "التالي", "الاتي",
        "سفاره", "قنصليه", "وزاره", "اداره", "مؤسسه", "جمعيه", "منظمه", "مفوضيه", "هيئه", "بعثه", "لجنه",
        "مؤشر", "مؤشره", "مرتجع", "مرتجعه", "مدقق", "مرفوع", "مرسل", "مستلم", "مسموح", "ممنوع", "مرفوض",
        "معتمد", "مقيد", "معلق", "ملغي", "ملغى", "منتهي", "مضبوط", "محجوز", "مفقود", "مبعد", "موقوف",
        "مغادر", "قادم", "واصل", "عبور", "مرور", "خروج", "دخول", "عوده", "زياره", "عمل", "علاج", "سياحه",
        "رحله", "رحلات", "طيران", "طائره", "مطار", "اقلاع", "هبوط", "شحن", "شحنه", "بضاعه", "بضائع", "طرود",
        "وزن", "كيلو", "ملابس", "شخصيه", "ادويه", "معدات", "تبريد", "طوارئ", "اغاثه", "مانيفست", "ارساليه",
        "يمني", "يمنيه", "يمن", "جمهوريه", "سعودي", "امريكي", "بريطاني", "فرنسي", "مصري", "سوري", "سوداني",
        "اثيوبي", "صومالي", "هندي", "باكستاني", "كيني", "فلبيني", "جيبوتي", "صنعاء", "عدن", "تعز", "حديده",
        "حضرموت", "مكلا", "سيئون", "مارب", "مخا", "ذمار", "حجه", "صعده", "وديعه", "يسلح", "محضر", "ضبط",
        "استلمت", "اقرار", "تعهد", "سند", "وصل", "تسليم", "استلام", "نرجو", "يرجي", "يرجى", "بصمه", "اصل"
    ));

    private static final Set<String> NON_NAME_EN = new HashSet<>(Arrays.asList(
        "MR", "MS", "MRS", "MISS", "DR", "CAPT", "CPT", "FO", "CREW", "PROF", "ENG",
        "REPUBLIC", "UNITED", "KINGDOM", "OF", "YEMEN", "YEMENI", "KENYA", "KENYAN",
        "PHILIPPINES", "FILIPINO", "ETHIOPIA", "ETHIOPIAN", "SOMALIA", "SOMALI", "DJIBOUTI",
        "TANZANIA", "TANZANIAN", "EGYPT", "FRANCE", "ITALY", "NORWAY", "SPAIN", "BELGIUM",
        "SANAA", "ADEN", "TAIZ", "NAIROBI", "AMBOULI", "JIB", "SAH", "ADE", "HDAM", "AIRPORT",
        "PASSPORT", "TYPE", "COUNTRY", "CODE", "SURNAME", "GIVEN", "NAMES", "NAME", "FULL",
        "NATIONALITY", "DESTINATION", "PORT", "CENTER", "AGENCY", "ORGANIZATION", "ORG",
        "FLIGHT", "FREIGHT", "CARGO", "MANIFEST", "AIRCRAFT", "BEECH", "AIRTEC", "OPERATED",
        "CALLSIGN", "SECTOR", "ROUTE", "ROUTING", "PAX", "PASSENGER", "PASSENGERS",
        "USED", "PERSONAL", "CLOTHES", "CLOTHING", "EFFECTS", "COLD", "CHAIN", "AWB",
        "UNLP", "LP", "NP", "EU", "UN", "MSF", "MSFCH", "MSFB", "MSFE", "MSFF", "MSFH",
        "ECHO", "WFP", "WHO", "IOM", "UNDP", "UNFPA", "UNDSS", "UNICEF", "UNHCR", "OCHA",
        "NRC", "DRC", "ACF", "ICRC", "SSTF", "DHOM", "VISA", "RES", "RESIDENCY", "EXPERT",
        "DOCTOR", "NURSE", "DRIVER", "DIRECTOR", "COORDINATOR", "MANAGER", "OFFICER", "NONE", "NULL", "NA"
    ));

    private static final Set<String> AR_CONNECTORS = new HashSet<>(Arrays.asList(
        "بن", "بنت", "ابو", "ابي", "أبو", "أبي", "آل", "ال", "عبد", "با"
    ));

    private static final Pattern EMBEDDED_ID_PATTERN = Pattern.compile("\\b([A-Z]{0,2}\\d{6,14})\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern AGENCY_AR_PATTERN = Pattern.compile("^(?:شركه|وكاله|مكتب|منظمه|مؤسسه|وزاره|سفاره|جمعيه|مفوضيه|مشروع|بعثه|شحنه|ارساليه)\\s+");
    private static final Pattern AGENCY_EN_PATTERN = Pattern.compile("^(?:ECHO|NRC|DRC|ACF|OCHA|UNFPA|UNDSS|UNICEF|WFP|WHO|UNHCR|IOM|MSF[A-Z]*|ZOA)\\b|\\b(?:Foundation|Microfinance|Air-Tec|Personal Clothes|Cold Chain|Operated By|War Child)\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern SYNTHETIC_ID = Pattern.compile("^(?:AUTO|PDF|SCAN|SEIZ|FR|PASS|TMP|RPT|BULK|UNKNOWN)-", Pattern.CASE_INSENSITIVE);

    public static class NameValidationResult {
        public boolean isValid;
        public String fullName = "";
        public String firstName = "";
        public String secondName = "";
        public String thirdName = "";
        public String fourthName = "";
        public String lastName = "";
        public String extractedEmbeddedId = "";
        public String rejectionReason = "";
    }

    public static boolean isNonNameToken(String token) {
        String w = ArabicTextUtils.toWesternDigits(token).trim();
        if (w.isEmpty() || w.matches(".*\\d.*")) return true;
        String cleanAr = ArabicTextUtils.cleanArabicText(w).replaceAll("[^\\u0600-\\u06FF]", "");
        if (cleanAr.isEmpty()) {
            String lat = w.replaceAll("[^A-Za-z]", "").toUpperCase(Locale.US);
            return lat.length() < 2 || NON_NAME_EN.contains(lat);
        }
        if (cleanAr.length() < 2) return true;
        if ("على".equals(cleanAr)) return true;
        if ("علي".equals(cleanAr)) return false;
        if (AR_CONNECTORS.contains(cleanAr)) return false;
        String norm = ArabicTextUtils.normalizeArabic(cleanAr);
        if (NON_NAME_AR.contains(norm)) return true;
        if (norm.startsWith("ال") && norm.length() >= 4 && NON_NAME_AR.contains(norm.substring(2))) return true;
        return false;
    }

    public static boolean isAgencyOrCargo(String text) {
        String cleaned = ArabicTextUtils.cleanArabicText(ArabicTextUtils.toWesternDigits(text));
        String norm = ArabicTextUtils.normalizeArabic(cleaned).toLowerCase(Locale.US);
        if (norm.isEmpty()) return false;
        if (AGENCY_AR_PATTERN.matcher(norm).find() || norm.contains("للسفريات") || norm.contains("للسياحه") || norm.contains("بلا حدود")) {
            return true;
        }
        return AGENCY_EN_PATTERN.matcher(cleaned).find();
    }

    public static NameValidationResult extractAndValidatePersonName(String rawInput, boolean requireTwoWords) {
        NameValidationResult res = new NameValidationResult();
        String raw = ArabicTextUtils.toWesternDigits(rawInput).trim();
        if (raw.isEmpty()) {
            res.rejectionReason = "حقل فارغ";
            return res;
        }

        Matcher idM = EMBEDDED_ID_PATTERN.matcher(raw);
        if (idM.find()) {
            String candId = idM.group(1);
            if (!candId.matches("^(19|20)\\d{6}$")) {
                res.extractedEmbeddedId = candId.toUpperCase(Locale.US);
            }
        }

        if (raw.matches("^[\\d\\s\\-/.:]+$")) {
            res.rejectionReason = "قيمة رقمية أو تاريخ وليست اسماً";
            return res;
        }
        if (isAgencyOrCargo(raw)) {
            res.rejectionReason = "اسم جهة أو شحنة وليس اسم إنسان";
            return res;
        }

        boolean hasArabic = raw.matches(".*[\\u0600-\\u06FF].*");
        String candidate = hasArabic ? sanitizeArabic(raw, requireTwoWords) : sanitizeEnglish(raw, requireTwoWords);
        if (candidate.isEmpty()) {
            res.rejectionReason = "لا يحتوي اسماً بشرياً صالحاً";
            return res;
        }

        String[] parts = candidate.split("\\s+");
        if (requireTwoWords && parts.length < 2) {
            res.rejectionReason = "اسم أحادي غير مكتمل";
            return res;
        }

        res.isValid = true;
        res.fullName = candidate;
        res.firstName = parts[0];
        res.lastName = parts.length > 1 ? parts[parts.length - 1] : "";
        if (parts.length > 2) res.secondName = parts[1];
        if (parts.length > 3) res.thirdName = parts[2];
        if (parts.length > 4) res.fourthName = parts[3];
        return res;
    }

    private static String sanitizeArabic(String raw, boolean requireTwoWords) {
        String text = ArabicTextUtils.cleanArabicText(raw)
            .replaceAll("\\b(?:UNLP|EU\\s*LP|LP|NP|AWB)#\\s*[A-Z0-9\\-]*", " ")
            .replaceAll("[0-9A-Za-z_\\-/\\\\|•·:：()\\[\\]{}«»\"'.,،؛!؟*#@%+=~<>]+", " ")
            .replaceAll("\\s+", " ").trim();
        if (text.isEmpty()) return "";

        String[] tokens = text.split("\\s+");
        List<List<String>> runs = new ArrayList<>();
        List<String> cur = new ArrayList<>();
        for (String tok : tokens) {
            if (!isNonNameToken(tok)) {
                cur.add(tok);
            } else if (!cur.isEmpty()) {
                runs.add(cur);
                cur = new ArrayList<>();
            }
        }
        if (!cur.isEmpty()) runs.add(cur);

        List<String> best = null;
        for (List<String> run : runs) {
            while (!run.isEmpty() && AR_CONNECTORS.contains(run.get(run.size() - 1)) && !"آل".equals(run.get(run.size() - 1))) {
                run.remove(run.size() - 1);
            }
            while (!run.isEmpty() && ("بن".equals(run.get(0)) || "بنت".equals(run.get(0)))) {
                run.remove(0);
            }
            if (run.isEmpty()) continue;
            if (requireTwoWords && run.size() < 2) continue;
            if (best == null || run.size() > best.size()) best = run;
        }
        if (best == null) return "";
        int max = Math.min(best.size(), 6);
        return String.join(" ", best.subList(0, max));
    }

    private static String sanitizeEnglish(String raw, boolean requireTwoWords) {
        String pre = raw.replaceAll("\\b(?:Mr|Ms|Mrs|Miss|Dr|Prof|Capt)\\.?\\b", " ")
            .replaceAll("\\b(?:UNLP|EU\\s*LP|LP|NP|AWB)#\\s*[A-Z0-9\\-]*", " ")
            .trim();
        if (pre.matches("^[A-Za-z\\s\\-']+\\s*/\\s*[A-Za-z\\s\\-']+$")) {
            String[] lr = pre.split("/");
            pre = lr[1].trim() + " " + lr[0].trim();
        }
        String text = pre.replaceAll("[<>\\[\\]{}()0-9_:：;.,،/\\\\|•·*#@%+=~\"&]+", " ")
            .replaceAll("\\s+", " ").trim();
        if (text.isEmpty()) return "";
        String[] rawTokens = text.split("\\s+");
        List<String> valid = new ArrayList<>();
        for (String t : rawTokens) {
            String clean = t.replaceAll("[^A-Za-z\\-']", "");
            if (clean.length() < 2) continue;
            String up = clean.toUpperCase(Locale.US);
            if (NON_NAME_EN.contains(up)) continue;
            valid.add(clean);
        }
        if (valid.isEmpty() || (requireTwoWords && valid.size() < 2)) return "";
        if (valid.size() == 1 && valid.get(0).length() < 3) return "";
        return String.join(" ", valid.subList(0, Math.min(valid.size(), 6)));
    }

    public static boolean isValidPassportOrDocNumber(String raw) {
        if (raw == null) return false;
        String w = ArabicTextUtils.toWesternDigits(raw).trim();
        if (w.isEmpty()) return false;
        String lower = w.toLowerCase(Locale.US);
        if (lower.equals("غير محدد") || lower.equals("لا يوجد") || lower.equals("na") || lower.equals("none") || lower.equals("-")) {
            return false;
        }
        if (SYNTHETIC_ID.matcher(w).find()) return false;
        String compact = w.replaceAll("\\s+", "").toUpperCase(Locale.US);
        if (compact.length() < 5 || compact.length() > 20) return false;
        if (!compact.matches("^[A-Z0-9\\-/]+$")) return false;
        int digits = compact.replaceAll("\\D", "").length();
        if (digits < 4) return false;
        if (compact.matches("^(?:19|20)\\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\\d|3[01])$")) return false;
        if (compact.matches("^(?:0[1-9]|[12]\\d|3[01])(?:0[1-9]|1[0-2])(?:19|20)\\d{2}$")) return false;
        if (compact.matches("^(?:\\+?967)?0?7[01378]\\d{7}$")) return false;
        return true;
    }

    public static boolean isRepeatedHeaderRow(List<String> cells) {
        if (cells == null || cells.isEmpty()) return false;
        int hits = 0;
        for (String c : cells) {
            String n = ArabicTextUtils.normalizeArabic(ArabicTextUtils.toWesternDigits(c)).toLowerCase(Locale.US);
            if (n.matches("^(م|مسلسل|الاسم|الاسم الكامل|رقم الجواز|رقم الوثيقه|الجنسيه|التاشيره|الحاله|ملاحظات|full name|passport no|nationality)$")) {
                hits++;
            }
        }
        return hits >= 2;
    }

    public static class DepartmentValidationResult {
        public boolean isValid;
        public boolean requiresReview;
        public String fullName = "";
        public String idNumber = "";
        public List<String> reasons = new ArrayList<>();
        public NameValidationResult nameRes = new NameValidationResult();
    }

    public static DepartmentValidationResult validateRecordForDepartment(
        String rawName,
        String rawId,
        String fallbackAgency,
        String fallbackDest,
        String deptKey
    ) {
        DepartmentValidationResult out = new DepartmentValidationResult();
        String dept = (deptKey == null || deptKey.isEmpty()) ? "travelers" : deptKey;
        String cleanNameInput = rawName == null ? "" : rawName.trim();
        String cleanIdInput = rawId == null ? "" : ArabicTextUtils.toWesternDigits(rawId).replaceAll("\\.0+$", "").trim();

        NameValidationResult nRes = extractAndValidatePersonName(cleanNameInput, !"permits".equals(dept) && !"correspondence".equals(dept) && !"reports".equals(dept));
        out.nameRes = nRes;

        String resolvedId = isValidPassportOrDocNumber(cleanIdInput)
            ? cleanIdInput.toUpperCase(Locale.US)
            : (isValidPassportOrDocNumber(nRes.extractedEmbeddedId) ? nRes.extractedEmbeddedId.toUpperCase(Locale.US) : "");

        if ("permits".equals(dept) || "correspondence".equals(dept) || "reports".equals(dept)) {
            if (nRes.isValid) {
                out.isValid = true;
                out.fullName = nRes.fullName;
                out.idNumber = resolvedId;
                return out;
            }
            String entityLabel = !cleanNameInput.isEmpty() ? cleanNameInput
                : (fallbackAgency != null && !fallbackAgency.trim().isEmpty() ? fallbackAgency.trim()
                : (fallbackDest != null ? fallbackDest.trim() : ""));
            if (entityLabel.length() >= 3) {
                out.isValid = true;
                out.fullName = entityLabel;
                out.idNumber = resolvedId;
                out.requiresReview = true;
                return out;
            }
            out.reasons.add("الاسم أو اسم الجهة / الموضوع مفقود");
            return out;
        }

        if ("migrants".equals(dept) || "refugees".equals(dept)) {
            if (!nRes.isValid) {
                out.reasons.add(nRes.rejectionReason.isEmpty() ? "الاسم البشري غير مكتمل" : nRes.rejectionReason);
                return out;
            }
            out.isValid = true;
            out.fullName = nRes.fullName;
            out.idNumber = resolvedId;
            if (resolvedId.isEmpty()) {
                out.requiresReview = true;
                out.reasons.add("رقم الوثيقة مفقود (اختياري لهذا القسم)");
            }
            return out;
        }

        // Strict departments: travelers, seizures, foreigners, mofa_visas
        if (!nRes.isValid) {
            out.reasons.add(nRes.rejectionReason.isEmpty() ? "الاسم البشري غير مكتمل أو يحتوي على عبارات غير اسمية" : nRes.rejectionReason);
        }
        if (resolvedId.isEmpty()) {
            out.reasons.add(cleanIdInput.isEmpty()
                ? "رقم الجواز / الوثيقة مفقود"
                : "رقم الوثيقة غير صالح (" + cleanIdInput + ")");
        }
        if (out.reasons.isEmpty()) {
            out.isValid = true;
            out.fullName = nRes.fullName;
            out.idNumber = resolvedId;
        }
        return out;
    }
}
