package ye.gov.moi.borders.engine;

import android.content.Context;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

import ye.gov.moi.borders.data.AppDatabase;
import ye.gov.moi.borders.data.SovereignSeedManager;
import ye.gov.moi.borders.data.entity.BrainChatMessageEntity;
import ye.gov.moi.borders.data.entity.BrainFactEntity;
import ye.gov.moi.borders.data.entity.BrainHandwritingEntity;
import ye.gov.moi.borders.data.entity.BrainMappingEntity;
import ye.gov.moi.borders.data.entity.BrainRuleEntity;
import ye.gov.moi.borders.data.entity.TravelerEntity;

/**
 * محرك الدماغ المحلي المتعلم أوفلاين (LearningBrainEngine)
 * يحفظ القواعد والحقائق وتصحيحات خط اليد في SQLite، ويترجم ثنائياً (EN <-> AR)،
 * ويجيب على محادثات الضباط بالتحليل والتعلم المستمر بدون إنترنت.
 */
public class LearningBrainEngine {

    public static class InsightSummary {
        public String documentArchetype = "";
        public String executiveSummary = "";
        public String translatedSummaryEn = "";
        public int confidence = 85;
        public List<String> highlights = new ArrayList<>();
    }

    private static final Map<String, String> EN_TO_AR = new HashMap<>();
    static {
        EN_TO_AR.put("yemen", "اليمن");
        EN_TO_AR.put("yemeni", "يمني");
        EN_TO_AR.put("kenya", "كينيا");
        EN_TO_AR.put("kenyan", "كيني");
        EN_TO_AR.put("ethiopia", "إثيوبيا");
        EN_TO_AR.put("somalia", "الصومال");
        EN_TO_AR.put("djibouti", "جيبوتي");
        EN_TO_AR.put("philippines", "الفلبين");
        EN_TO_AR.put("egypt", "مصر");
        EN_TO_AR.put("france", "فرنسا");
        EN_TO_AR.put("italy", "إيطاليا");
        EN_TO_AR.put("norway", "النرويج");
        EN_TO_AR.put("sanaa", "صنعاء");
        EN_TO_AR.put("aden", "عدن");
        EN_TO_AR.put("taiz", "تعز");
        EN_TO_AR.put("issued", "مؤشر / صادر");
        EN_TO_AR.put("returned", "مرتجع");
        EN_TO_AR.put("visa", "تأشيرة دخول");
        EN_TO_AR.put("residency", "إقامة سارية");
        EN_TO_AR.put("doctor", "طبيب");
        EN_TO_AR.put("nurse", "ممرض");
        EN_TO_AR.put("surgeon", "جراح");
        EN_TO_AR.put("driver", "سائق");
        EN_TO_AR.put("coordinator", "منسق");
        EN_TO_AR.put("director", "مدير");
        EN_TO_AR.put("expert", "خبير");
        EN_TO_AR.put("personal clothes", "ملابس وأغراض شخصية");
        EN_TO_AR.put("cold chain", "معدات سلسلة التبريد الطبي");
        EN_TO_AR.put("freight", "شحن جوي");
        EN_TO_AR.put("cargo", "بضائع وطرود");
    }

    public static String translateOffline(Context context, String raw) {
        if (raw == null || raw.trim().isEmpty()) return "";
        String lower = raw.trim().toLowerCase(Locale.US);

        List<BrainFactEntity> facts = AppDatabase.getInstance(context).brainDao().getAllFacts();
        for (BrainFactEntity f : facts) {
            if (f.sourceTerm != null && f.translatedTerm != null && f.sourceTerm.toLowerCase(Locale.US).equals(lower)) {
                return f.translatedTerm;
            }
        }
        if (EN_TO_AR.containsKey(lower)) return EN_TO_AR.get(lower);

        String result = raw;
        for (Map.Entry<String, String> e : EN_TO_AR.entrySet()) {
            if (lower.contains(e.getKey())) {
                result = result.replaceAll("(?i)\\b" + e.getKey() + "\\b", e.getValue());
            }
        }
        return result;
    }

    public static InsightSummary analyzeAndSummarize(
        Context context, String fileName, String rawText,
        List<TravelerEntity> travelers, List<String> headers, String dept
    ) {
        InsightSummary s = new InsightSummary();
        String lower = ArabicTextUtils.normalizeArabic(fileName + " " + rawText).toLowerCase(Locale.US);

        List<BrainRuleEntity> rules = AppDatabase.getInstance(context).brainDao().getEnabledRules();
        for (BrainRuleEntity rule : rules) {
            if (rule.keywordsCsv == null) continue;
            for (String kw : rule.keywordsCsv.split(",")) {
                String k = ArabicTextUtils.normalizeArabic(kw.trim()).toLowerCase(Locale.US);
                if (!k.isEmpty() && lower.contains(k)) {
                    rule.hits++;
                    AppDatabase.getInstance(context).brainDao().upsertRule(rule);
                    s.highlights.add("تطابق مع قاعدة: " + rule.instructionText);
                    break;
                }
            }
        }

        int issued = 0, returned = 0, banned = 0;
        for (TravelerEntity t : travelers) {
            if ("مؤشر".equals(t.status)) issued++;
            if ("مرتجع".equals(t.status)) returned++;
            if ("لا".equals(t.travelAllowed)) banned++;
        }

        s.documentArchetype = SmartFieldMatcher.departmentLabel(dept);
        s.confidence = travelers.isEmpty() ? 78 : 95;
        s.executiveSummary = "تم تصنيف الملف (" + fileName + ") كـ [" + s.documentArchetype + "] مع استخراج "
            + travelers.size() + " سجل صالح. مؤشر: " + issued + " | مرتجع: " + returned + " | محظور: " + banned + ".";
        s.translatedSummaryEn = "Classified [" + dept + "] — Valid records: " + travelers.size() + ", Issued: " + issued + ", Returned: " + returned;
        if (s.highlights.isEmpty()) {
            s.highlights.add("توجيه تلقائي أوفلاين إلى: " + s.documentArchetype);
        }
        return s;
    }

    public static BrainChatMessageEntity processUserChatMessage(Context context, String userText) {
        AppDatabase db = AppDatabase.getInstance(context);
        String now = SovereignSeedManager.nowIso();

        BrainChatMessageEntity userMsg = new BrainChatMessageEntity();
        userMsg.id = "msg-" + UUID.randomUUID().toString().substring(0, 8);
        userMsg.role = "user";
        userMsg.text = userText;
        userMsg.timestamp = now;
        db.brainDao().insertChatMessage(userMsg);

        String norm = ArabicTextUtils.normalizeArabic(userText).toLowerCase(Locale.US);
        String reply;
        String suggestedDept = SmartFieldMatcher.detectSuggestedDepartment("chat.txt", userText, null);

        if (norm.contains("علمني") || norm.contains("احفظ قاعده") || norm.contains("اضف قاعده") || norm.startsWith("قاعده:")) {
            String cleanRule = userText.replaceFirst("(?i)^(احفظ قاعدة|أضف قاعدة|قاعدة:)\\s*", "").trim();
            BrainRuleEntity rule = new BrainRuleEntity();
            rule.id = "rule-" + UUID.randomUUID().toString().substring(0, 8);
            rule.instructionText = cleanRule;
            rule.keywordsCsv = extractKeywordsCsv(cleanRule);
            rule.targetCategory = suggestedDept;
            rule.ruleType = "routing";
            rule.enabled = true;
            rule.hits = 1;
            rule.confidence = 94;
            rule.createdAt = now;
            rule.updatedAt = now;
            db.brainDao().upsertRule(rule);
            reply = "تم حفظ القاعدة الجديدة في قاعدة بيانات الدماغ الدائمة بنجاح!\n• التصنيف المرتبط: "
                + SmartFieldMatcher.departmentLabel(suggestedDept)
                + "\n• الكلمات المفتاحية: " + rule.keywordsCsv;
        } else if (norm.contains("ترجم") || norm.contains("معني")) {
            String tr = translateOffline(context, userText.replaceAll("ترجم|معنى", "").trim());
            reply = "الترجمة الميدانية الفورية (أوفلاين):\n" + tr;
        } else if (norm.contains("احصائيات") || norm.contains("كم عدد") || norm.contains("الوضع")) {
            int trv = db.travelerDao().countTotal();
            int banned = db.travelerDao().countBanned();
            int mofa = db.mofaDao().countRequests();
            int seizures = db.modulesDao().countSeizures();
            int rulesCount = db.brainDao().countRules();
            reply = "ملخص قاعدة البيانات المحلية (SQLite WAL):\n"
                + "• المسافرون المسجلون: " + trv + " (ممنوعون: " + banned + ")\n"
                + "• مذكرات الخارجية والرحلات: " + mofa + "\n"
                + "• محاضر المضبوطات: " + seizures + "\n"
                + "• قواعد الدماغ النشطة: " + rulesCount;
        } else {
            String translated = translateOffline(context, userText);
            NameSanitizer.NameValidationResult nameRes = NameSanitizer.extractAndValidatePersonName(userText, true);
            StringBuilder sb = new StringBuilder();
            sb.append("تم التحليل محلياً أوفلاين:\n");
            sb.append("• الوحدة المقترحة: ").append(SmartFieldMatcher.departmentLabel(suggestedDept)).append("\n");
            if (nameRes.isValid) {
                sb.append("• اسم إنسان مكتشف: ").append(nameRes.fullName).append("\n");
            }
            if (!nameRes.extractedEmbeddedId.isEmpty()) {
                sb.append("• رقم وثيقة/جواز مستخرج: ").append(nameRes.extractedEmbeddedId).append("\n");
            }
            if (!translated.equals(userText)) {
                sb.append("• الترجمة للعربية: ").append(translated).append("\n");
            }
            sb.append("\nلتعليمي قاعدة دائمة، ابدأ رسالتك بـ (قاعدة: ...)، أو اسألني عن (إحصائيات) أو (ترجم ...).");
            reply = sb.toString();
        }

        BrainChatMessageEntity botMsg = new BrainChatMessageEntity();
        botMsg.id = "msg-" + UUID.randomUUID().toString().substring(0, 8);
        botMsg.role = "assistant";
        botMsg.text = reply;
        botMsg.suggestedCategory = suggestedDept;
        botMsg.suggestedModuleLabel = SmartFieldMatcher.departmentLabel(suggestedDept);
        botMsg.timestamp = SovereignSeedManager.nowIso();
        db.brainDao().insertChatMessage(botMsg);
        return botMsg;
    }

    public static void learnHandwritingCorrection(Context context, String rawOcr, String corrected, String fieldHint) {
        String norm = ArabicTextUtils.normalizeArabic(rawOcr).toLowerCase(Locale.US);
        if (norm.isEmpty() || corrected == null || corrected.trim().isEmpty()) return;
        BrainHandwritingEntity entry = new BrainHandwritingEntity();
        entry.normalizedPattern = norm;
        entry.rawPattern = rawOcr;
        entry.correctedText = corrected.trim();
        entry.fieldHint = fieldHint == null ? "fullName" : fieldHint;
        entry.hits = 1;
        entry.updatedAt = SovereignSeedManager.nowIso();
        AppDatabase.getInstance(context).brainDao().upsertHandwriting(entry);
    }

    public static void learnColumnMapping(Context context, String rawHeader, String targetField) {
        String norm = ArabicTextUtils.normalizeArabic(rawHeader).toLowerCase(Locale.US);
        if (norm.isEmpty() || targetField == null) return;
        BrainMappingEntity m = new BrainMappingEntity();
        m.sourceKey = norm;
        m.targetField = targetField;
        m.frequency = 1;
        m.lastUsed = SovereignSeedManager.nowIso();
        AppDatabase.getInstance(context).brainDao().upsertMapping(m);
    }

    private static String extractKeywordsCsv(String text) {
        String[] words = ArabicTextUtils.normalizeArabic(text).split("\\s+");
        List<String> kws = new ArrayList<>();
        for (String w : words) {
            if (w.length() >= 3 && kws.size() < 6) kws.add(w);
        }
        return String.join(",", kws);
    }
}
