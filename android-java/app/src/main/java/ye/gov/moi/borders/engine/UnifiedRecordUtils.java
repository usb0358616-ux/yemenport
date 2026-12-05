package ye.gov.moi.borders.engine;

import android.text.TextUtils;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * أدوات التوحيد وإثراء حقل المعلومات الإضافية وتاريخ الإدخال وبيانات الكفيل عبر جميع وحدات الأندرويد.
 */
public class UnifiedRecordUtils {

    public static String todayIsoDate() {
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
    }

    public static String resolveEntryDate(String raw) {
        if (raw == null || raw.trim().isEmpty()) {
            return todayIsoDate();
        }
        return raw.trim();
    }

    /**
     * يبني نص "معلومات إضافية" مثرى بدون تكرار للأسطر الموجودة مسبقاً:
     * - يبقي الملاحظات الحالية
     * - يضيف اسم الملف المستورد
     * - يضيف تاريخ الإدخال
     * - يضيف جميع الحقول الإضافية غير المصنفة من الملف المستورد
     */
    public static String composeEnrichedAdditionalInfo(
        String existingNotes,
        String sourceFileName,
        String entryDate,
        Map<String, String> unmappedFields
    ) {
        List<String> lines = new ArrayList<>();
        String base = existingNotes == null ? "" : existingNotes.trim();
        if (!base.isEmpty()) {
            lines.add(base);
        }

        String joinedLower = base.toLowerCase(Locale.ROOT);

        String cleanFile = sourceFileName == null ? "" : sourceFileName.trim();
        if (!cleanFile.isEmpty()
            && !joinedLower.contains("اسم الملف المستورد:")
            && !joinedLower.contains("مستورد من:")
            && !base.contains(cleanFile)) {
            lines.add("اسم الملف المستورد: " + cleanFile);
        }

        String resolvedDate = resolveEntryDate(entryDate);
        if (!resolvedDate.isEmpty() && !joinedLower.contains("تاريخ الإدخال:")) {
            lines.add("تاريخ الإدخال: " + resolvedDate);
        }

        if (unmappedFields != null && !unmappedFields.isEmpty()) {
            List<String> extraLines = new ArrayList<>();
            for (Map.Entry<String, String> e : unmappedFields.entrySet()) {
                String k = e.getKey() == null ? "" : e.getKey().trim();
                String v = e.getValue() == null ? "" : e.getValue().trim();
                if (k.isEmpty() || v.isEmpty()) continue;
                String item = "- " + k + ": " + v;
                if (!base.contains(k + ": " + v)) {
                    extraLines.add(item);
                }
            }
            if (!extraLines.isEmpty()) {
                if (!base.contains("[حقول إضافية غير مصنفة من الملف]")) {
                    lines.add("[حقول إضافية غير مصنفة من الملف]");
                }
                lines.addAll(extraLines);
            }
        }

        return TextUtils.join("\n", lines);
    }

    public static String formatSponsorSummary(String name, String phone, String natId, String address) {
        String n = name == null ? "" : name.trim();
        String p = phone == null ? "" : phone.trim();
        String id = natId == null ? "" : natId.trim();
        String addr = address == null ? "" : address.trim();
        if (n.isEmpty() && p.isEmpty() && id.isEmpty() && addr.isEmpty()) return "";
        StringBuilder sb = new StringBuilder();
        if (!n.isEmpty()) sb.append(n);
        if (!p.isEmpty()) sb.append(sb.length() > 0 ? " | هاتف: " : "هاتف: ").append(p);
        if (!id.isEmpty()) sb.append(sb.length() > 0 ? " | هوية: " : "هوية: ").append(id);
        if (!addr.isEmpty()) sb.append(sb.length() > 0 ? " | عنوان: " : "عنوان: ").append(addr);
        return sb.toString();
    }
}
