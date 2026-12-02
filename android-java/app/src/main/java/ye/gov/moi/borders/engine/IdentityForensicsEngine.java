package ye.gov.moi.borders.engine;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Date;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * محرك التدقيق الجنائي الرقمي والإنذار المبكر والمطابقة الصوتية (نسخة الأندرويد الأوفلاين 100%)
 * مطابق للمحرك في تطبيق الويب (src/lib/identityForensics.ts).
 */
public class IdentityForensicsEngine {

    public static final int MANIFEST_WARN_HOURS = 8;
    public static final int MANIFEST_CRITICAL_HOURS = 6;
    public static final int HOTEL_CHECKIN_DEADLINE_HOURS = 24;
    public static final long DAILY_OVERSTAY_FINE_YER = 1500L;

    public static class IdAuditResult {
        public final boolean isValid;
        public final boolean isSuspicious000;
        public final String reason;
        public final String normalizedDigits;

        public IdAuditResult(boolean isValid, boolean isSuspicious000, String reason, String normalizedDigits) {
            this.isValid = isValid;
            this.isSuspicious000 = isSuspicious000;
            this.reason = reason;
            this.normalizedDigits = normalizedDigits;
        }
    }

    public static class SensitiveZoneMatch {
        public final boolean isSensitive;
        public final String alertText;

        public SensitiveZoneMatch(boolean isSensitive, String alertText) {
            this.isSensitive = isSensitive;
            this.alertText = alertText;
        }
    }

    public static class ExpiryEvaluation {
        public final String band; // valid | warn_30d | warn_7d | expired
        public final String label;
        public final long overstayDays;
        public final long estimatedFineYer;

        public ExpiryEvaluation(String band, String label, long overstayDays, long estimatedFineYer) {
            this.band = band;
            this.label = label;
            this.overstayDays = overstayDays;
            this.estimatedFineYer = estimatedFineYer;
        }
    }

    public static String toAsciiDigits(String val) {
        return ArabicTextUtils.toWesternDigits(val == null ? "" : val);
    }

    /**
     * فحص الرقم الوطني لكشف الأرقام الوهمية التي تبدأ بـ 000 أو التكرارات الوهمية
     */
    public static IdAuditResult inspectNationalId000(String rawId) {
        String digits = toAsciiDigits(rawId).replaceAll("[\\s\\-_]", "").trim();
        if (digits.isEmpty()) {
            return new IdAuditResult(true, false, "", "");
        }
        if (digits.matches("^0{3,}.*")) {
            return new IdAuditResult(
                false,
                true,
                "اشتباه تزوير/هوية وهمية: الرقم الوطني (" + digits + ") يبدأ بثلاثة أصفار (000) محظورة نظامياً",
                digits
            );
        }
        if (digits.matches("^(.)\\1{5,}$") || "123456".equals(digits) || "123456789".equals(digits)) {
            return new IdAuditResult(
                false,
                false,
                "رقم هوية متكرر أو تسلسلي وهمي (" + digits + ")",
                digits
            );
        }
        if (digits.length() < 5) {
            return new IdAuditResult(
                false,
                false,
                "طول الرقم الوطني غير مكتمل (" + digits.length() + " أرقام)",
                digits
            );
        }
        return new IdAuditResult(true, false, "", digits);
    }

    private static final Map<Character, String> AR_TO_LATIN = new HashMap<>();
    static {
        AR_TO_LATIN.put('ا', ""); AR_TO_LATIN.put('أ', ""); AR_TO_LATIN.put('إ', ""); AR_TO_LATIN.put('آ', "");
        AR_TO_LATIN.put('ء', ""); AR_TO_LATIN.put('ئ', "y"); AR_TO_LATIN.put('ؤ', "w");
        AR_TO_LATIN.put('ب', "b"); AR_TO_LATIN.put('ت', "t"); AR_TO_LATIN.put('ث', "s"); AR_TO_LATIN.put('ج', "j");
        AR_TO_LATIN.put('ح', "h"); AR_TO_LATIN.put('خ', "kh"); AR_TO_LATIN.put('د', "d"); AR_TO_LATIN.put('ذ', "z");
        AR_TO_LATIN.put('ر', "r"); AR_TO_LATIN.put('ز', "z"); AR_TO_LATIN.put('س', "s"); AR_TO_LATIN.put('ش', "sh");
        AR_TO_LATIN.put('ص', "s"); AR_TO_LATIN.put('ض', "d"); AR_TO_LATIN.put('ط', "t"); AR_TO_LATIN.put('ظ', "z");
        AR_TO_LATIN.put('ع', ""); AR_TO_LATIN.put('غ', "gh"); AR_TO_LATIN.put('ف', "f"); AR_TO_LATIN.put('ق', "k");
        AR_TO_LATIN.put('ك', "k"); AR_TO_LATIN.put('ل', "l"); AR_TO_LATIN.put('م', "m"); AR_TO_LATIN.put('ن', "n");
        AR_TO_LATIN.put('ه', "h"); AR_TO_LATIN.put('ة', "h"); AR_TO_LATIN.put('و', "w"); AR_TO_LATIN.put('ي', "y");
        AR_TO_LATIN.put('ى', "y");
    }

    private static final Set<String> STOP_TOKENS = new HashSet<>(Arrays.asList(
        "al", "el", "bin", "ibn", "ben", "abu", "mr", "mrs", "ms", "dr"
    ));

    /**
     * توليد بصمة صوتية ثنائية اللغة (عربي / إنجليزي) لمنع التلاعب بالتهجئة
     */
    public static String computeBilingualPhoneticKey(String rawName) {
        String cleaned = ArabicTextUtils.cleanArabicText(toAsciiDigits(rawName));
        if (cleaned.isEmpty()) return "";
        String arNorm = ArabicTextUtils.normalizeArabic(cleaned)
            .replaceAll("\\bعبد\\s+", "عبد")
            .replaceAll("\\b(ال|بن|بنت|ابو|با)\\b", " ");

        StringBuilder latinized = new StringBuilder();
        for (int i = 0; i < arNorm.length(); i++) {
            char ch = arNorm.charAt(i);
            String mapped = AR_TO_LATIN.get(ch);
            if (mapped != null) {
                latinized.append(mapped);
            } else {
                latinized.append(ch);
            }
        }

        String[] rawTokens = latinized.toString()
            .toLowerCase(Locale.US)
            .replaceAll("[^a-z\\s]", " ")
            .trim()
            .split("\\s+");

        List<String> out = new ArrayList<>();
        for (String tok : rawTokens) {
            if (tok.isEmpty() || STOP_TOKENS.contains(tok)) continue;
            String s = tok
                .replace("ph", "f")
                .replace("kh", "h")
                .replace("gh", "g")
                .replace("sh", "s")
                .replace("th", "s")
                .replace("dh", "z")
                .replaceAll("ou|oo|uu", "u")
                .replaceAll("ee|ei|ie|ey|ay", "i")
                .replaceAll("aa|ae|ea", "a")
                .replace("q", "k")
                .replace("c", "k")
                .replace("x", "ks")
                .replaceAll("([a-z])\\1+", "$1");
            if (s.length() > 2) {
                s = s.charAt(0) + s.substring(1).replaceAll("[aeiouyh]", "");
            }
            if (!s.isEmpty()) out.add(s);
        }
        return String.join(" ", out);
    }

    public static int phoneticScore(String a, String b) {
        String keyA = computeBilingualPhoneticKey(a);
        String keyB = computeBilingualPhoneticKey(b);
        if (keyA.isEmpty() || keyB.isEmpty()) return 0;
        if (keyA.equals(keyB)) return 100;

        Set<String> setA = new HashSet<>();
        for (String t : keyA.split(" ")) if (t.length() >= 2) setA.add(t);
        Set<String> setB = new HashSet<>();
        for (String t : keyB.split(" ")) if (t.length() >= 2) setB.add(t);
        if (setA.isEmpty() || setB.isEmpty()) return 0;

        int matches = 0;
        for (String t : setA) {
            if (setB.contains(t)) matches++;
        }
        int denom = Math.max(setA.size(), setB.size());
        return (int) Math.round((matches * 100.0) / denom);
    }

    /**
     * رصد المناطق الجغرافية الحساسة والمقيدة (عبس، عيدنة، حرض، ميدي، البقع، باب المندب)
     */
    public static SensitiveZoneMatch detectSensitiveZone(String locationText) {
        String norm = ArabicTextUtils.normalizeArabic(locationText).toLowerCase(Locale.ROOT);
        if (norm.isEmpty()) return new SensitiveZoneMatch(false, "");

        String[][] zones = {
            {"عبس", "حجة — نطاق حدودي وعسكري مقيد يتطلب موافقة خاصة"},
            {"عيدنه", "الحديدة — منطقة مراقبة مشددة تتطلب موافقة محافظة وخط سير معتمد"},
            {"حرض", "حجة — شريط حدودي مغلق ومقيد الحركة"},
            {"ميدي", "حجة — ساحل وحدود بحرية مقيدة"},
            {"البقع", "صعدة — منطقة حدودية عالية الحساسية"},
            {"باب المندب", "تعز — نقطة ساحلية لمراقبة التسلل"}
        };

        List<String> matched = new ArrayList<>();
        for (String[] z : zones) {
            if (norm.contains(z[0])) {
                matched.add(z[0] + " (" + z[1] + ")");
            }
        }
        if (matched.isEmpty()) return new SensitiveZoneMatch(false, "");
        return new SensitiveZoneMatch(true, "إنذار منطقة حساسة: " + String.join(" | ", matched));
    }

    public static String evaluateManifestHoursStatus(long expectedArrivalMs, String manifestReceivedAt) {
        if (manifestReceivedAt != null && !manifestReceivedAt.trim().isEmpty()) {
            return "مكتمل (تم رفع المنفيست)";
        }
        if (expectedArrivalMs <= 0) return "ضمن المهلة";
        double hoursRemaining = (expectedArrivalMs - System.currentTimeMillis()) / 3600000.0;
        if (hoursRemaining <= 0) return "متأخر عن الموعد — حرج";
        if (hoursRemaining <= MANIFEST_CRITICAL_HOURS) {
            return String.format(Locale.US, "حرج < 6 ساعات (متبقي %.1f س)", hoursRemaining);
        }
        if (hoursRemaining <= MANIFEST_WARN_HOURS) {
            return String.format(Locale.US, "تحذير 8 ساعات (متبقي %.1f س)", hoursRemaining);
        }
        return String.format(Locale.US, "ضمن المهلة (%.1f س)", hoursRemaining);
    }

    public static boolean isHotel24hOverdue(long entryTimestampMs, String hotelNotifiedAt) {
        if (hotelNotifiedAt != null && !hotelNotifiedAt.trim().isEmpty()) return false;
        double elapsedHours = (System.currentTimeMillis() - entryTimestampMs) / 3600000.0;
        return elapsedHours > HOTEL_CHECKIN_DEADLINE_HOURS;
    }

    public static ExpiryEvaluation evaluateOverstayFine(String expiryDateStr) {
        if (expiryDateStr == null || expiryDateStr.trim().isEmpty()) {
            return new ExpiryEvaluation("valid", "غير محدد", 0, 0);
        }
        try {
            SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
            Date exp = sdf.parse(expiryDateStr.trim());
            if (exp == null) return new ExpiryEvaluation("valid", "تاريخ غير قياسي", 0, 0);
            long diffDays = (long) Math.ceil((exp.getTime() - System.currentTimeMillis()) / 86400000.0);
            if (diffDays < 0) {
                long over = Math.abs(diffDays);
                return new ExpiryEvaluation(
                    "expired",
                    "منتهي منذ " + over + " يوم",
                    over,
                    over * DAILY_OVERSTAY_FINE_YER
                );
            }
            if (diffDays <= 7) {
                return new ExpiryEvaluation("warn_7d", "حرج: متبقي " + diffDays + " أيام", 0, 0);
            }
            if (diffDays <= 30) {
                return new ExpiryEvaluation("warn_30d", "إنذار مبكر: متبقي " + diffDays + " يوماً", 0, 0);
            }
            return new ExpiryEvaluation("valid", "ساري (" + diffDays + " يوماً)", 0, 0);
        } catch (Exception e) {
            return new ExpiryEvaluation("valid", "تاريخ غير قياسي", 0, 0);
        }
    }
}
