package ye.gov.moi.borders.engine;

public class ArabicTextUtils {

    public static String toWesternDigits(String val) {
        if (val == null || val.isEmpty()) return "";
        StringBuilder sb = new StringBuilder(val.length());
        for (int i = 0; i < val.length(); i++) {
            char c = val.charAt(i);
            if (c >= '٠' && c <= '٩') {
                sb.append((char) ('0' + (c - '٠')));
            } else if (c >= '۰' && c <= '۹') {
                sb.append((char) ('0' + (c - '۰')));
            } else {
                sb.append(c);
            }
        }
        return sb.toString();
    }

    public static String cleanArabicText(String text) {
        if (text == null || text.isEmpty()) return "";
        String cleaned = text
            .replaceAll("[\\u0640\\u200B-\\u200F\\uFEFF]", "")
            .replaceAll("[\\u064B-\\u065F\\u0670]", "")
            .replaceAll("\\s+", " ")
            .trim();
        return cleaned;
    }

    public static String normalizeArabic(String text) {
        if (text == null || text.isEmpty()) return "";
        return cleanArabicText(text)
            .replace('أ', 'ا')
            .replace('إ', 'ا')
            .replace('آ', 'ا')
            .replace('ة', 'ه')
            .replace('ى', 'ي')
            .trim();
    }
}
