package ye.gov.moi.borders.engine;

import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.provider.OpenableColumns;

import org.json.JSONArray;
import org.json.JSONObject;

import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;
import com.tom_roush.pdfbox.pdmodel.PDDocument;
import com.tom_roush.pdfbox.text.PDFTextStripper;

import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.DataFormatter;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.usermodel.Workbook;
import org.apache.poi.ss.usermodel.WorkbookFactory;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import ye.gov.moi.borders.data.AppDatabase;
import ye.gov.moi.borders.data.SovereignSeedManager;
import ye.gov.moi.borders.data.entity.BrainMappingEntity;
import ye.gov.moi.borders.data.entity.ForeignerResidentEntity;
import ye.gov.moi.borders.data.entity.MovementPermitEntity;
import ye.gov.moi.borders.data.entity.OfficialCorrespondenceEntity;
import ye.gov.moi.borders.data.entity.PassportSeizureEntity;
import ye.gov.moi.borders.data.entity.RefugeeEntity;
import ye.gov.moi.borders.data.entity.ReportEntity;
import ye.gov.moi.borders.data.entity.TravelerEntity;
import ye.gov.moi.borders.data.entity.UndocumentedMigrantEntity;

/**
 * مستورد الوثائق الشامل أوفلاين (Excel .xlsx/.xls, CSV, PDFBox, ML Kit OCR)
 * يطبق بوابة التحقق الصارمة Zero-Fake-Data ويحفظ في قاعدة البيانات بدفعات متقطعة (Chunked Batch 500)
 * لمنع استهلاك الذاكرة أو انهيار التطبيق مع الملفات الضخمة.
 */
public class UniversalDocumentImporter {

    public static class ImportOptions {
        public int forcedHeaderRowIndex = -1; // -1 = كشف تلقائي لأفضل صف عناوين
        public String forcedDepartment = "";
        public String defaultPort = "";
        public String defaultAgency = "";
        public String defaultCountry = "";
        public String defaultSponsorName = "";
        public String defaultEntryDate = "";
        public Map<String, String> customColumnOverrides = new HashMap<>();
    }

    public static class RejectedRowItem {
        public int rowIndex;
        public List<String> reasons = new ArrayList<>();
        public Map<String, String> rawCells = new LinkedHashMap<>();
        public TravelerEntity partialTraveler;
    }

    public static class SavedImportProfile {
        public String name = "";
        public int headerRowIndex = 0;
        public String defaultDepartment = "travelers";
        public List<String> headerSignature = new ArrayList<>();
        public Map<String, String> columnMappings = new LinkedHashMap<>();
    }

    public static class ImportAnalysisResult {
        public String fileName = "";
        public String fileType = "";
        public String detectedDepartment = "travelers";
        public String rawTextSample = "";
        public int totalRowsScanned = 0;
        public int rejectedRows = 0;
        public int detectedHeaderRowIndex = 0;
        public String matchedProfileName = "";
        public List<String> headers = new ArrayList<>();
        public List<List<String>> rawPreviewRows = new ArrayList<>();
        public Map<Integer, String> columnMappings = new LinkedHashMap<>();
        public List<TravelerEntity> extractedTravelers = new ArrayList<>();
        public List<RejectedRowItem> rejectedRowItems = new ArrayList<>();
        public MofaAndManifestParser.ParsedMofaBundle mofaBundle;
        public LearningBrainEngine.InsightSummary insightSummary;
    }

    private static final String PREF_PROFILES = "sovereign_import_profiles_v1";

    public static void saveImportProfile(Context context, String profileName, int headerRowIdx, String deptKey, List<String> headers) {
        saveImportProfile(context, profileName, headerRowIdx, deptKey, headers, null);
    }

    public static void saveImportProfile(Context context, String profileName, int headerRowIdx, String deptKey,
                                         List<String> headers, Map<String, String> columnMappings) {
        if (context == null || profileName == null || profileName.trim().isEmpty()) return;
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREF_PROFILES, Context.MODE_PRIVATE);
            JSONArray arr = new JSONArray(prefs.getString("profiles", "[]"));
            JSONObject obj = new JSONObject();
            obj.put("name", profileName.trim());
            obj.put("headerRowIndex", headerRowIdx);
            obj.put("defaultDepartment", deptKey == null ? "travelers" : deptKey);
            JSONArray hdrArr = new JSONArray();
            if (headers != null) {
                for (String h : headers) {
                    if (h != null && !h.trim().isEmpty()) hdrArr.put(ArabicTextUtils.normalizeArabic(h).toLowerCase(Locale.US));
                }
            }
            obj.put("headers", hdrArr);

            JSONObject mapObj = new JSONObject();
            if (columnMappings != null) {
                for (Map.Entry<String, String> entry : columnMappings.entrySet()) {
                    if (entry.getKey() != null && !entry.getKey().trim().isEmpty() && entry.getValue() != null) {
                        mapObj.put(ArabicTextUtils.normalizeArabic(entry.getKey()).toLowerCase(Locale.US), entry.getValue());
                    }
                }
            }
            obj.put("columnMappings", mapObj);

            JSONArray nextArr = new JSONArray();
            nextArr.put(obj);
            for (int i = 0; i < Math.min(arr.length(), 19); i++) {
                JSONObject item = arr.optJSONObject(i);
                if (item != null && !profileName.trim().equals(item.optString("name"))) {
                    nextArr.put(item);
                }
            }
            prefs.edit().putString("profiles", nextArr.toString()).apply();
        } catch (Exception ignored) {}
    }

    public static SavedImportProfile findMatchingProfile(Context context, List<String> currentHeaders) {
        if (context == null || currentHeaders == null || currentHeaders.isEmpty()) return null;
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREF_PROFILES, Context.MODE_PRIVATE);
            JSONArray arr = new JSONArray(prefs.getString("profiles", "[]"));
            List<String> normCurrent = new ArrayList<>();
            for (String h : currentHeaders) {
                String n = ArabicTextUtils.normalizeArabic(h == null ? "" : h).toLowerCase(Locale.US);
                if (!n.isEmpty()) normCurrent.add(n);
            }
            if (normCurrent.isEmpty()) return null;

            for (int i = 0; i < arr.length(); i++) {
                JSONObject item = arr.optJSONObject(i);
                if (item == null) continue;
                JSONArray hdrArr = item.optJSONArray("headers");
                if (hdrArr == null || hdrArr.length() == 0) continue;
                int matches = 0;
                for (int j = 0; j < hdrArr.length(); j++) {
                    if (normCurrent.contains(hdrArr.optString(j))) matches++;
                }
                double overlap = (double) matches / Math.max(1, Math.min(normCurrent.size(), hdrArr.length()));
                if (overlap >= 0.6) {
                    SavedImportProfile profile = new SavedImportProfile();
                    profile.name = item.optString("name");
                    profile.headerRowIndex = item.optInt("headerRowIndex", 0);
                    profile.defaultDepartment = item.optString("defaultDepartment", "travelers");
                    JSONObject mapObj = item.optJSONObject("columnMappings");
                    if (mapObj != null) {
                        java.util.Iterator<String> keys = mapObj.keys();
                        while (keys.hasNext()) {
                            String k = keys.next();
                            String v = mapObj.optString(k, "");
                            if (!v.isEmpty()) profile.columnMappings.put(k, v);
                        }
                    }
                    return profile;
                }
            }
        } catch (Exception ignored) {}
        return null;
    }

    private static Map<Integer, String> resolveColumnPlan(
        List<String> headers,
        Map<String, String> learnedMappings,
        Map<String, String> profileMappings,
        Map<String, String> customOverrides
    ) {
        Map<Integer, String> colPlan = new LinkedHashMap<>();
        if (headers == null) return colPlan;
        for (int c = 0; c < headers.size(); c++) {
            String hdr = headers.get(c);
            String normHdr = ArabicTextUtils.normalizeArabic(hdr == null ? "" : hdr).toLowerCase(Locale.US);
            String matched = null;
            if (customOverrides != null) {
                if (customOverrides.containsKey(hdr)) matched = customOverrides.get(hdr);
                else if (customOverrides.containsKey(normHdr)) matched = customOverrides.get(normHdr);
            }
            if (matched == null && profileMappings != null) {
                if (profileMappings.containsKey(hdr)) matched = profileMappings.get(hdr);
                else if (profileMappings.containsKey(normHdr)) matched = profileMappings.get(normHdr);
            }
            if (matched == null) {
                matched = SmartFieldMatcher.matchColumnField(hdr, learnedMappings);
            }
            if (matched != null && !matched.isEmpty()) {
                colPlan.put(c, matched);
            }
        }
        return colPlan;
    }

    public static String getDisplayName(Context context, Uri uri) {
        String result = "document";
        try (Cursor cursor = context.getContentResolver().query(uri, null, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) result = cursor.getString(idx);
            }
        } catch (Exception ignored) {}
        return result;
    }

    public static ImportAnalysisResult analyzeUri(Context context, Uri uri) throws Exception {
        return analyzeUri(context, uri, new ImportOptions());
    }

    public static ImportAnalysisResult analyzeUri(Context context, Uri uri, ImportOptions options) throws Exception {
        if (options == null) options = new ImportOptions();
        String fileName = getDisplayName(context, uri);
        String lower = fileName.toLowerCase(Locale.US);
        String mime = context.getContentResolver().getType(uri);

        if (lower.endsWith(".pdf") || (mime != null && mime.contains("pdf"))) {
            return analyzePdf(context, uri, fileName, options);
        } else if (lower.endsWith(".csv") || lower.endsWith(".tsv") || (mime != null && mime.contains("csv"))) {
            return analyzeCsv(context, uri, fileName, options);
        } else if (lower.endsWith(".xlsx") || lower.endsWith(".xls") || (mime != null && (mime.contains("spreadsheet") || mime.contains("excel")))) {
            return analyzeExcel(context, uri, fileName, options);
        } else if (lower.endsWith(".png") || lower.endsWith(".jpg") || lower.endsWith(".jpeg") || (mime != null && mime.startsWith("image/"))) {
            return analyzeImageOcr(context, uri, fileName, options);
        }
        return analyzeCsv(context, uri, fileName, options);
    }

    private static Map<String, String> loadLearnedMappings(Context context) {
        Map<String, String> map = new HashMap<>();
        List<BrainMappingEntity> list = AppDatabase.getInstance(context).brainDao().getAllMappings();
        for (BrainMappingEntity m : list) {
            map.put(m.sourceKey, m.targetField);
        }
        return map;
    }

    private static int detectBestHeaderRowIndex(List<List<String>> rawRows, Map<String, String> learnedMappings) {
        int limit = Math.min(rawRows.size(), 15);
        int bestIdx = 0;
        int bestScore = -1;
        for (int r = 0; r < limit; r++) {
            List<String> cells = rawRows.get(r);
            int nonEmpty = 0;
            int matchedCols = 0;
            for (String c : cells) {
                if (c != null && !c.trim().isEmpty()) {
                    nonEmpty++;
                    if (SmartFieldMatcher.matchColumnField(c, learnedMappings) != null) matchedCols++;
                }
            }
            if (nonEmpty < 2) continue;
            int score = matchedCols * 10 + nonEmpty;
            if (score > bestScore) {
                bestScore = score;
                bestIdx = r;
            }
        }
        return bestIdx;
    }

    private static ImportAnalysisResult analyzeExcel(Context context, Uri uri, String fileName, ImportOptions options) throws Exception {
        ImportAnalysisResult res = new ImportAnalysisResult();
        res.fileName = fileName;
        res.fileType = "Excel";

        Map<String, String> learnedMappings = loadLearnedMappings(context);
        DataFormatter formatter = new DataFormatter();
        StringBuilder sampleBuilder = new StringBuilder();
        boolean capturedRawPreview = false;
        String profileSuggestedDept = "";

        try (InputStream is = context.getContentResolver().openInputStream(uri);
             Workbook wb = WorkbookFactory.create(is)) {
            for (int s = 0; s < wb.getNumberOfSheets(); s++) {
                Sheet sheet = wb.getSheetAt(s);
                if (sheet == null) continue;

                List<List<String>> sheetRawRows = new ArrayList<>();
                for (Row row : sheet) {
                    if (row == null) continue;
                    List<String> cells = new ArrayList<>();
                    int lastCell = Math.min(Math.max(row.getLastCellNum(), 0), 35);
                    for (int c = 0; c < lastCell; c++) {
                        Cell cell = row.getCell(c);
                        String val = cell == null ? "" : formatter.formatCellValue(cell).trim();
                        cells.add(val);
                    }
                    sheetRawRows.add(cells);
                }
                if (sheetRawRows.isEmpty()) continue;

                if (!capturedRawPreview) {
                    int previewLimit = Math.min(sheetRawRows.size(), 12);
                    for (int r = 0; r < previewLimit; r++) {
                        res.rawPreviewRows.add(new ArrayList<>(sheetRawRows.get(r)));
                    }
                    capturedRawPreview = true;
                }

                int headerRowIdx = (options.forcedHeaderRowIndex >= 0 && options.forcedHeaderRowIndex < sheetRawRows.size())
                    ? options.forcedHeaderRowIndex
                    : detectBestHeaderRowIndex(sheetRawRows, learnedMappings);

                List<String> sheetHeaders = sheetRawRows.get(headerRowIdx);
                if (s == 0) {
                    res.detectedHeaderRowIndex = headerRowIdx;
                    res.headers.addAll(sheetHeaders);
                }

                SavedImportProfile matchedProfile = (options.forcedHeaderRowIndex < 0)
                    ? findMatchingProfile(context, sheetHeaders)
                    : null;
                if (matchedProfile != null && s == 0) {
                    res.matchedProfileName = matchedProfile.name;
                    profileSuggestedDept = matchedProfile.defaultDepartment != null ? matchedProfile.defaultDepartment : "";
                    if (matchedProfile.headerRowIndex >= 0 && matchedProfile.headerRowIndex < sheetRawRows.size()) {
                        headerRowIdx = matchedProfile.headerRowIndex;
                        res.detectedHeaderRowIndex = headerRowIdx;
                        sheetHeaders = sheetRawRows.get(headerRowIdx);
                        res.headers.clear();
                        res.headers.addAll(sheetHeaders);
                    }
                }

                Map<Integer, String> colPlan = resolveColumnPlan(
                    sheetHeaders,
                    learnedMappings,
                    matchedProfile != null ? matchedProfile.columnMappings : null,
                    options.customColumnOverrides
                );
                if (s == 0) res.columnMappings.putAll(colPlan);

                sampleBuilder.append(String.join(" | ", sheetHeaders)).append("\n");
                String effectiveDept = (options.forcedDepartment != null && !options.forcedDepartment.isEmpty())
                    ? options.forcedDepartment
                    : (matchedProfile != null ? matchedProfile.defaultDepartment
                        : SmartFieldMatcher.detectSuggestedDepartment(fileName, sampleBuilder.toString(), sheetHeaders));

                for (int r = headerRowIdx + 1; r < sheetRawRows.size(); r++) {
                    List<String> cells = sheetRawRows.get(r);
                    boolean allEmpty = true;
                    for (String cVal : cells) {
                        if (cVal != null && !cVal.trim().isEmpty()) { allEmpty = false; break; }
                    }
                    if (allEmpty || NameSanitizer.isRepeatedHeaderRow(cells)) continue;

                    res.totalRowsScanned++;
                    RejectedRowItem rejectedHolder = new RejectedRowItem();
                    rejectedHolder.rowIndex = r + 1;
                    TravelerEntity t = buildTravelerFromRow(cells, sheetHeaders, colPlan, fileName, effectiveDept, options, rejectedHolder);
                    if (t != null) {
                        res.extractedTravelers.add(t);
                        if (sampleBuilder.length() < 2000) {
                            sampleBuilder.append(t.fullName).append(" ").append(t.idNumber).append("\n");
                        }
                    } else {
                        res.rejectedRowItems.add(rejectedHolder);
                    }
                }
            }
        }

        res.rejectedRows = res.rejectedRowItems.size();
        res.rawTextSample = sampleBuilder.toString();
        res.detectedDepartment = (options.forcedDepartment != null && !options.forcedDepartment.isEmpty())
            ? options.forcedDepartment
            : (!profileSuggestedDept.isEmpty()
                ? profileSuggestedDept
                : SmartFieldMatcher.detectSuggestedDepartment(fileName, res.rawTextSample, res.headers));
        res.insightSummary = LearningBrainEngine.analyzeAndSummarize(context, fileName, res.rawTextSample, res.extractedTravelers, res.headers, res.detectedDepartment);
        return res;
    }

    private static ImportAnalysisResult analyzeCsv(Context context, Uri uri, String fileName, ImportOptions options) throws Exception {
        ImportAnalysisResult res = new ImportAnalysisResult();
        res.fileName = fileName;
        res.fileType = "CSV";

        Map<String, String> learnedMappings = loadLearnedMappings(context);
        List<List<String>> allRows = new ArrayList<>();
        try (InputStream is = context.getContentResolver().openInputStream(uri);
             BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
            String line;
            while ((line = br.readLine()) != null) {
                if (line.trim().isEmpty()) continue;
                allRows.add(parseCsvLine(line));
            }
        }

        String profileSuggestedDept = "";
        if (!allRows.isEmpty()) {
            int previewLimit = Math.min(allRows.size(), 12);
            for (int r = 0; r < previewLimit; r++) res.rawPreviewRows.add(new ArrayList<>(allRows.get(r)));

            int headerRowIdx = (options.forcedHeaderRowIndex >= 0 && options.forcedHeaderRowIndex < allRows.size())
                ? options.forcedHeaderRowIndex
                : detectBestHeaderRowIndex(allRows, learnedMappings);
            res.detectedHeaderRowIndex = headerRowIdx;

            List<String> headers = allRows.get(headerRowIdx);
            SavedImportProfile matchedProfile = (options.forcedHeaderRowIndex < 0)
                ? findMatchingProfile(context, headers)
                : null;
            if (matchedProfile != null) {
                res.matchedProfileName = matchedProfile.name;
                profileSuggestedDept = matchedProfile.defaultDepartment != null ? matchedProfile.defaultDepartment : "";
                if (matchedProfile.headerRowIndex >= 0 && matchedProfile.headerRowIndex < allRows.size()) {
                    headerRowIdx = matchedProfile.headerRowIndex;
                    res.detectedHeaderRowIndex = headerRowIdx;
                    headers = allRows.get(headerRowIdx);
                }
            }

            res.headers.addAll(headers);
            StringBuilder sampleBuilder = new StringBuilder();
            sampleBuilder.append(String.join(" | ", headers)).append("\n");

            Map<Integer, String> colPlan = resolveColumnPlan(
                headers,
                learnedMappings,
                matchedProfile != null ? matchedProfile.columnMappings : null,
                options.customColumnOverrides
            );
            res.columnMappings.putAll(colPlan);

            String effectiveDept = (options.forcedDepartment != null && !options.forcedDepartment.isEmpty())
                ? options.forcedDepartment
                : (!profileSuggestedDept.isEmpty()
                    ? profileSuggestedDept
                    : SmartFieldMatcher.detectSuggestedDepartment(fileName, sampleBuilder.toString(), headers));

            for (int r = headerRowIdx + 1; r < allRows.size(); r++) {
                List<String> cells = allRows.get(r);
                if (NameSanitizer.isRepeatedHeaderRow(cells)) continue;
                res.totalRowsScanned++;
                RejectedRowItem rejectedHolder = new RejectedRowItem();
                rejectedHolder.rowIndex = r + 1;
                TravelerEntity t = buildTravelerFromRow(cells, headers, colPlan, fileName, effectiveDept, options, rejectedHolder);
                if (t != null) {
                    res.extractedTravelers.add(t);
                    if (sampleBuilder.length() < 2000) sampleBuilder.append(t.fullName).append(" ").append(t.idNumber).append("\n");
                } else {
                    res.rejectedRowItems.add(rejectedHolder);
                }
            }
            res.rawTextSample = sampleBuilder.toString();
        }

        res.rejectedRows = res.rejectedRowItems.size();
        res.detectedDepartment = (options.forcedDepartment != null && !options.forcedDepartment.isEmpty())
            ? options.forcedDepartment
            : (!profileSuggestedDept.isEmpty()
                ? profileSuggestedDept
                : SmartFieldMatcher.detectSuggestedDepartment(fileName, res.rawTextSample, res.headers));
        res.insightSummary = LearningBrainEngine.analyzeAndSummarize(context, fileName, res.rawTextSample, res.extractedTravelers, res.headers, res.detectedDepartment);
        return res;
    }

    private static ImportAnalysisResult analyzePdf(Context context, Uri uri, String fileName, ImportOptions options) throws Exception {
        ImportAnalysisResult res = new ImportAnalysisResult();
        res.fileName = fileName;
        res.fileType = "PDF";

        String extractedText;
        try (InputStream is = context.getContentResolver().openInputStream(uri);
             PDDocument doc = PDDocument.load(is)) {
            PDFTextStripper stripper = new PDFTextStripper();
            extractedText = stripper.getText(doc);
        }

        res.rawTextSample = extractedText == null ? "" : extractedText.substring(0, Math.min(extractedText.length(), 2500));

        // محاولة التحليل كـ مانيفست رحلة / شحن جوي / مذكرة خارجية أولاً
        MofaAndManifestParser.ParsedMofaBundle mofa = MofaAndManifestParser.tryParse(extractedText, fileName);
        if (mofa != null && (!mofa.beneficiaries.isEmpty() || !mofa.cargoItems.isEmpty())) {
            res.mofaBundle = mofa;
            res.detectedDepartment = (options.forcedDepartment != null && !options.forcedDepartment.isEmpty())
                ? options.forcedDepartment : "mofa_visas";
            res.totalRowsScanned = mofa.beneficiaries.size() + mofa.cargoItems.size();
            res.insightSummary = LearningBrainEngine.analyzeAndSummarize(context, fileName, res.rawTextSample, res.extractedTravelers, res.headers, res.detectedDepartment);
            return res;
        }

        res.detectedDepartment = (options.forcedDepartment != null && !options.forcedDepartment.isEmpty())
            ? options.forcedDepartment
            : SmartFieldMatcher.detectSuggestedDepartment(fileName, extractedText, res.headers);
        extractPersonsFromFreeText(extractedText, fileName, res, options);
        res.insightSummary = LearningBrainEngine.analyzeAndSummarize(context, fileName, res.rawTextSample, res.extractedTravelers, res.headers, res.detectedDepartment);
        return res;
    }

    private static ImportAnalysisResult analyzeImageOcr(Context context, Uri uri, String fileName, ImportOptions options) throws Exception {
        ImportAnalysisResult res = new ImportAnalysisResult();
        res.fileName = fileName;
        res.fileType = "OCR Image";

        Bitmap bitmap;
        try (InputStream is = context.getContentResolver().openInputStream(uri)) {
            bitmap = BitmapFactory.decodeStream(is);
        }
        if (bitmap == null) throw new IllegalStateException("تعذر قراءة الصورة المختارة");

        InputImage image = InputImage.fromBitmap(bitmap, 0);
        TextRecognizer recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
        Text visionText = Tasks.await(recognizer.process(image));
        String ocrText = visionText.getText();
        bitmap.recycle();

        res.rawTextSample = ocrText == null ? "" : ocrText;
        res.detectedDepartment = (options.forcedDepartment != null && !options.forcedDepartment.isEmpty())
            ? options.forcedDepartment
            : SmartFieldMatcher.detectSuggestedDepartment(fileName, ocrText, res.headers);
        extractPersonsFromFreeText(ocrText, fileName, res, options);
        res.insightSummary = LearningBrainEngine.analyzeAndSummarize(context, fileName, res.rawTextSample, res.extractedTravelers, res.headers, res.detectedDepartment);
        return res;
    }

    private static void extractPersonsFromFreeText(String text, String fileName, ImportAnalysisResult res, ImportOptions options) {
        if (text == null || text.trim().isEmpty()) return;
        String[] lines = ArabicTextUtils.toWesternDigits(text).split("\\r?\\n");
        Pattern passPattern = Pattern.compile("\\b([A-Z]{0,3}\\d{6,12})\\b");

        for (int i = 0; i < lines.length; i++) {
            String line = lines[i].trim();
            if (line.length() < 6) continue;
            res.totalRowsScanned++;
            Matcher m = passPattern.matcher(line);
            String rawPass = m.find() ? m.group(1).toUpperCase(Locale.US) : "";
            String nameCandidate = rawPass.isEmpty() ? line : line.replace(rawPass, " ").trim();

            NameSanitizer.DepartmentValidationResult depRes = NameSanitizer.validateRecordForDepartment(
                nameCandidate, rawPass, options.defaultAgency, "", res.detectedDepartment
            );
            if (!depRes.isValid) {
                if (line.matches(".*[\\u0600-\\u06FF]{3,}.*") || !rawPass.isEmpty()) {
                    RejectedRowItem rej = new RejectedRowItem();
                    rej.rowIndex = i + 1;
                    rej.reasons.addAll(depRes.reasons);
                    rej.rawCells.put("السطر النصي", line);
                    TravelerEntity partial = new TravelerEntity();
                    partial.fullName = nameCandidate;
                    partial.idNumber = rawPass;
                    partial.country = (options.defaultCountry != null && !options.defaultCountry.isEmpty()) ? options.defaultCountry : "اليمن";
                    partial.center = options.defaultPort != null ? options.defaultPort : "";
                    partial.agency = options.defaultAgency != null ? options.defaultAgency : "";
                    partial.sponsorName = options.defaultSponsorName != null ? options.defaultSponsorName : "";
                    partial.entryDate = UnifiedRecordUtils.resolveEntryDate(options.defaultEntryDate);
                    partial.sourceFileName = fileName;
                    rej.partialTraveler = partial;
                    res.rejectedRowItems.add(rej);
                }
                continue;
            }
            TravelerEntity t = buildBaseTraveler(depRes.nameRes, depRes.idNumber, fileName, options);
            t.fullName = depRes.fullName;
            res.extractedTravelers.add(t);
        }
        res.rejectedRows = res.rejectedRowItems.size();
    }

    private static TravelerEntity buildTravelerFromRow(
        List<String> cells,
        List<String> headers,
        Map<Integer, String> colPlan,
        String fileName,
        String deptKey,
        ImportOptions options,
        RejectedRowItem outRejected
    ) {
        String rawName = "";
        String rawPass = "";
        String country = (options != null && options.defaultCountry != null && !options.defaultCountry.isEmpty())
            ? options.defaultCountry : "اليمن";
        String gov = "";
        String phone = "";
        String dest = "";
        String visit = "";
        String visa = "";
        String center = options != null && options.defaultPort != null ? options.defaultPort : "";
        String agency = options != null && options.defaultAgency != null ? options.defaultAgency : "";
        String status = "مؤشر";
        String returnReason = "";
        String receiveDate = "";
        String exitDate = "";
        String profession = "";
        String serial = "";
        String entryDate = options != null && options.defaultEntryDate != null ? options.defaultEntryDate : "";
        String nationalId = "";
        String sponsorName = options != null && options.defaultSponsorName != null ? options.defaultSponsorName : "";
        String sponsorPhone = "";
        String sponsorNationalId = "";
        String sponsorAddress = "";
        String extraNotes = "";
        Map<String, String> unmappedFields = new LinkedHashMap<>();

        for (int idx = 0; idx < cells.size(); idx++) {
            String val = cells.get(idx).trim();
            String hdr = (headers != null && idx < headers.size() && !headers.get(idx).trim().isEmpty())
                ? headers.get(idx).trim()
                : ("عمود_" + (idx + 1));
            if (val.isEmpty()) continue;
            if (outRejected != null) outRejected.rawCells.put(hdr, val);

            String mapped = colPlan.get(idx);
            if (mapped == null || "ignore".equals(mapped) || "additionalInfo_auto".equals(mapped)) {
                unmappedFields.put(hdr, val);
                continue;
            }
            switch (mapped) {
                case "fullName": rawName = val; break;
                case "idNumber": rawPass = ArabicTextUtils.toWesternDigits(val).replaceAll("\\.0+$", "").trim(); break;
                case "country": country = val; break;
                case "governorate": gov = val; break;
                case "phone": phone = ArabicTextUtils.toWesternDigits(val); break;
                case "destination": dest = val; break;
                case "visitReason": visit = val; break;
                case "visaType": visa = val; break;
                case "center": center = val; break;
                case "agency": agency = val; break;
                case "status": status = val; break;
                case "returnReason": returnReason = val; break;
                case "receiveDate": receiveDate = val; break;
                case "exitDate": exitDate = val; break;
                case "profession": profession = val; break;
                case "serialNumber": serial = val; break;
                case "entryDate": entryDate = ArabicTextUtils.toWesternDigits(val).trim(); break;
                case "nationalId": nationalId = ArabicTextUtils.toWesternDigits(val).replaceAll("\\.0+$", "").trim(); break;
                case "sponsorName": sponsorName = val; break;
                case "sponsorPhone": sponsorPhone = ArabicTextUtils.toWesternDigits(val); break;
                case "sponsorNationalId": sponsorNationalId = ArabicTextUtils.toWesternDigits(val).replaceAll("\\.0+$", "").trim(); break;
                case "sponsorAddress": sponsorAddress = val; break;
                case "additionalInfo":
                    extraNotes = extraNotes.isEmpty() ? val : (extraNotes + "\n" + val);
                    break;
            }
        }

        NameSanitizer.DepartmentValidationResult depRes = NameSanitizer.validateRecordForDepartment(
            rawName, rawPass, agency, dest, deptKey
        );

        String resolvedEntryDate = UnifiedRecordUtils.resolveEntryDate(entryDate);
        if (!depRes.isValid) {
            if (outRejected != null) {
                outRejected.reasons.addAll(depRes.reasons);
                TravelerEntity partial = new TravelerEntity();
                partial.id = "tmp-" + UUID.randomUUID().toString().substring(0, 8);
                partial.fullName = rawName;
                partial.idNumber = rawPass;
                partial.country = country;
                partial.destination = dest;
                partial.center = center;
                partial.agency = agency;
                partial.sponsorName = sponsorName;
                partial.entryDate = resolvedEntryDate;
                partial.sourceFileName = fileName;
                partial.additionalInfo = UnifiedRecordUtils.composeEnrichedAdditionalInfo(extraNotes, fileName, resolvedEntryDate, unmappedFields);
                outRejected.partialTraveler = partial;
            }
            return null;
        }

        TravelerEntity t = buildBaseTraveler(depRes.nameRes, depRes.idNumber, fileName, options);
        t.fullName = depRes.fullName;
        if (t.firstName.isEmpty()) t.firstName = depRes.fullName;
        t.country = country;
        t.governorate = gov;
        t.phone = phone;
        t.destination = dest;
        t.visitReason = visit;
        t.visaType = visa;
        t.center = center;
        t.agency = agency;
        t.status = status;
        t.returnReason = returnReason;
        t.receiveDate = receiveDate;
        t.exitDate = exitDate;
        t.profession = profession;
        t.serialNumber = serial;
        t.nationalId = nationalId;
        t.entryDate = resolvedEntryDate;
        t.sourceFileName = fileName;
        t.sponsorName = sponsorName;
        t.sponsorPhone = sponsorPhone;
        t.sponsorNationalId = sponsorNationalId;
        t.sponsorAddress = sponsorAddress;
        t.additionalInfo = UnifiedRecordUtils.composeEnrichedAdditionalInfo(
            extraNotes, fileName, resolvedEntryDate, unmappedFields
        );
        if (ArabicTextUtils.normalizeArabic(status).contains("ممنوع")) {
            t.travelAllowed = "لا";
        }
        return t;
    }

    private static TravelerEntity buildBaseTraveler(
        NameSanitizer.NameValidationResult nameRes,
        String idNumber,
        String fileName,
        ImportOptions options
    ) {
        String now = SovereignSeedManager.nowIso();
        String today = (options != null && options.defaultEntryDate != null && !options.defaultEntryDate.isEmpty())
            ? UnifiedRecordUtils.resolveEntryDate(options.defaultEntryDate)
            : UnifiedRecordUtils.todayIsoDate();
        TravelerEntity t = new TravelerEntity();
        t.id = "trv-" + UUID.randomUUID().toString().substring(0, 12);
        t.fullName = nameRes.fullName;
        t.firstName = nameRes.firstName;
        t.secondName = nameRes.secondName;
        t.thirdName = nameRes.thirdName;
        t.fourthName = nameRes.fourthName;
        t.lastName = nameRes.lastName;
        t.idNumber = idNumber == null ? "" : idNumber.toUpperCase(Locale.US);
        t.idType = "جواز سفر";
        t.country = (options != null && options.defaultCountry != null && !options.defaultCountry.isEmpty()) ? options.defaultCountry : "اليمن";
        t.center = options != null && options.defaultPort != null ? options.defaultPort : "";
        t.agency = options != null && options.defaultAgency != null ? options.defaultAgency : "";
        t.sponsorName = options != null && options.defaultSponsorName != null ? options.defaultSponsorName : "";
        t.travelAllowed = "نعم";
        t.status = "مؤشر";
        t.entryDate = today;
        t.sourceFileName = fileName;
        t.additionalInfo = UnifiedRecordUtils.composeEnrichedAdditionalInfo("", fileName, today, null);
        t.createdAt = now;
        t.updatedAt = now;
        return t;
    }

    public static int commitAnalysisToDatabase(Context context, ImportAnalysisResult res, String targetDepartment) {
        AppDatabase db = AppDatabase.getInstance(context);
        String now = SovereignSeedManager.nowIso();

        if ("mofa_visas".equals(targetDepartment) && res.mofaBundle != null && res.mofaBundle.request != null) {
            db.mofaDao().insertFullRequest(
                res.mofaBundle.request,
                res.mofaBundle.beneficiaries,
                res.mofaBundle.legs,
                res.mofaBundle.cargoItems
            );
            return res.mofaBundle.beneficiaries.size() + res.mofaBundle.cargoItems.size();
        }

        if ("seizures".equals(targetDepartment) && !res.extractedTravelers.isEmpty()) {
            List<PassportSeizureEntity> seizures = new ArrayList<>();
            for (TravelerEntity t : res.extractedTravelers) {
                PassportSeizureEntity s = new PassportSeizureEntity();
                s.id = "seiz-" + UUID.randomUUID().toString().substring(0, 10);
                s.recordNumber = "محضر-" + (1000 + seizures.size());
                s.travelerName = t.fullName;
                s.passportNumber = t.idNumber;
                s.nationality = t.country;
                s.seizurePort = t.center.isEmpty() ? "نقطة رقابية" : t.center;
                s.seizureDate = UnifiedRecordUtils.resolveEntryDate(t.entryDate);
                s.reason = t.returnReason.isEmpty() ? "ضبط حدودي مستورد" : t.returnReason;
                s.status = "جديد";
                s.entryDate = UnifiedRecordUtils.resolveEntryDate(t.entryDate);
                s.sourceFileName = t.sourceFileName;
                s.sponsorName = t.sponsorName;
                s.sponsorPhone = t.sponsorPhone;
                s.sponsorNationalId = t.sponsorNationalId;
                s.sponsorAddress = t.sponsorAddress;
                s.additionalInfo = t.additionalInfo;
                s.notes = t.additionalInfo;
                s.createdAt = now;
                s.updatedAt = now;
                seizures.add(s);
            }
            db.modulesDao().upsertSeizures(seizures);
            return seizures.size();
        }

        if ("foreigners".equals(targetDepartment) && !res.extractedTravelers.isEmpty()) {
            List<ForeignerResidentEntity> list = new ArrayList<>();
            for (TravelerEntity t : res.extractedTravelers) {
                ForeignerResidentEntity f = new ForeignerResidentEntity();
                f.id = "fr-" + UUID.randomUUID().toString().substring(0, 10);
                f.residenceNumber = "إقامة-" + (1000 + list.size());
                f.fullName = t.fullName;
                f.passportNumber = t.idNumber;
                f.nationality = t.country;
                f.employer = t.sponsorName.isEmpty() ? t.agency : t.sponsorName;
                f.profession = t.profession;
                f.entryPort = t.center;
                f.phone = t.phone;
                f.governorate = t.governorate;
                f.nationalId = t.nationalId;
                f.dataEntryDate = UnifiedRecordUtils.resolveEntryDate(t.entryDate);
                f.sourceFileName = t.sourceFileName;
                f.sponsorName = t.sponsorName;
                f.sponsorPhone = t.sponsorPhone;
                f.sponsorNationalId = t.sponsorNationalId;
                f.sponsorAddress = t.sponsorAddress;
                f.additionalInfo = t.additionalInfo;
                f.notes = t.additionalInfo;
                f.createdAt = now;
                f.updatedAt = now;
                list.add(f);
            }
            db.modulesDao().upsertForeigners(list);
            return list.size();
        }

        if ("migrants".equals(targetDepartment) && !res.extractedTravelers.isEmpty()) {
            List<UndocumentedMigrantEntity> list = new ArrayList<>();
            for (TravelerEntity t : res.extractedTravelers) {
                UndocumentedMigrantEntity m = new UndocumentedMigrantEntity();
                m.id = "mg-" + UUID.randomUUID().toString().substring(0, 10);
                m.fileNumber = "هجرة-" + (1000 + list.size());
                m.fullName = t.fullName;
                m.passportOrIdNumber = t.idNumber;
                m.nationality = t.country;
                m.apprehensionDate = UnifiedRecordUtils.resolveEntryDate(t.entryDate);
                m.apprehensionPlace = t.center;
                m.phone = t.phone;
                m.governorate = t.governorate;
                m.nationalId = t.nationalId;
                m.entryDate = UnifiedRecordUtils.resolveEntryDate(t.entryDate);
                m.sourceFileName = t.sourceFileName;
                m.sponsorName = t.sponsorName;
                m.sponsorPhone = t.sponsorPhone;
                m.sponsorNationalId = t.sponsorNationalId;
                m.sponsorAddress = t.sponsorAddress;
                m.additionalInfo = t.additionalInfo;
                m.notes = t.additionalInfo;
                m.createdAt = now;
                m.updatedAt = now;
                list.add(m);
            }
            db.modulesDao().upsertMigrants(list);
            return list.size();
        }

        if ("refugees".equals(targetDepartment) && !res.extractedTravelers.isEmpty()) {
            List<RefugeeEntity> list = new ArrayList<>();
            for (TravelerEntity t : res.extractedTravelers) {
                RefugeeEntity r = new RefugeeEntity();
                r.id = "rf-" + UUID.randomUUID().toString().substring(0, 10);
                r.temporaryPermitNumber = "تصريح-" + (1000 + list.size());
                r.fullName = t.fullName;
                String docRef = (t.idNumber != null && !t.idNumber.trim().isEmpty())
                    ? t.idNumber.trim()
                    : ("UNHCR-PENDING-" + (1000 + list.size()));
                r.unhcrNumber = docRef;
                r.passportOrIdNumber = t.idNumber;
                r.nationality = t.country;
                r.arrivalDate = UnifiedRecordUtils.resolveEntryDate(t.entryDate);
                r.phone = t.phone;
                r.governorate = t.governorate;
                r.nationalId = t.nationalId;
                r.qrVerificationCode = r.temporaryPermitNumber;
                r.entryDate = UnifiedRecordUtils.resolveEntryDate(t.entryDate);
                r.sourceFileName = t.sourceFileName;
                r.sponsorName = t.sponsorName;
                r.sponsorPhone = t.sponsorPhone;
                r.sponsorNationalId = t.sponsorNationalId;
                r.sponsorAddress = t.sponsorAddress;
                r.additionalInfo = t.additionalInfo;
                r.notes = t.additionalInfo;
                r.createdAt = now;
                r.updatedAt = now;
                list.add(r);
            }
            db.modulesDao().upsertRefugees(list);
            return list.size();
        }

        if ("permits".equals(targetDepartment) && !res.extractedTravelers.isEmpty()) {
            List<MovementPermitEntity> list = new ArrayList<>();
            for (TravelerEntity t : res.extractedTravelers) {
                MovementPermitEntity p = new MovementPermitEntity();
                p.id = "pm-" + UUID.randomUUID().toString().substring(0, 10);
                p.permitCode = "تصريح-" + (1000 + list.size());
                p.delegationName = t.agency.isEmpty() ? t.fullName : t.agency;
                p.delegationHead = t.fullName;
                p.passportNumber = t.idNumber;
                p.authorizedRoute = t.destination;
                p.nationality = t.country;
                p.phone = t.phone;
                p.governorate = t.governorate;
                p.nationalId = t.nationalId;
                p.qrVerificationCode = p.permitCode;
                p.entryDate = UnifiedRecordUtils.resolveEntryDate(t.entryDate);
                p.sourceFileName = t.sourceFileName;
                p.sponsorName = t.sponsorName;
                p.sponsorPhone = t.sponsorPhone;
                p.sponsorNationalId = t.sponsorNationalId;
                p.sponsorAddress = t.sponsorAddress;
                p.additionalInfo = t.additionalInfo;
                p.notes = t.additionalInfo;
                p.createdAt = now;
                p.updatedAt = now;
                list.add(p);
            }
            db.modulesDao().upsertPermits(list);
            return list.size();
        }

        if ("correspondence".equals(targetDepartment) && !res.extractedTravelers.isEmpty()) {
            List<OfficialCorrespondenceEntity> list = new ArrayList<>();
            for (TravelerEntity t : res.extractedTravelers) {
                OfficialCorrespondenceEntity c = new OfficialCorrespondenceEntity();
                c.id = "cr-" + UUID.randomUUID().toString().substring(0, 10);
                c.incomingOutgoingNumber = "ص-" + (1000 + list.size());
                c.subject = "كشف مكاتبة مستورد: " + t.fullName;
                c.fullName = t.fullName;
                c.passportOrIdNumber = t.idNumber;
                c.nationality = t.country;
                c.senderEntity = t.agency;
                c.gregorianDate = UnifiedRecordUtils.resolveEntryDate(t.entryDate);
                c.phone = t.phone;
                c.governorate = t.governorate;
                c.nationalId = t.nationalId;
                c.entryDate = UnifiedRecordUtils.resolveEntryDate(t.entryDate);
                c.sourceFileName = t.sourceFileName;
                c.sponsorName = t.sponsorName;
                c.sponsorPhone = t.sponsorPhone;
                c.sponsorNationalId = t.sponsorNationalId;
                c.sponsorAddress = t.sponsorAddress;
                c.additionalInfo = t.additionalInfo;
                c.notes = t.additionalInfo;
                c.createdAt = now;
                c.updatedAt = now;
                list.add(c);
            }
            db.modulesDao().upsertCorrespondences(list);
            return list.size();
        }

        if ("reports".equals(targetDepartment) && !res.extractedTravelers.isEmpty()) {
            List<ReportEntity> list = new ArrayList<>();
            for (TravelerEntity t : res.extractedTravelers) {
                ReportEntity r = new ReportEntity();
                r.id = "rpt-" + UUID.randomUUID().toString().substring(0, 10);
                r.autoNumber = "بلاغ-" + (1000 + list.size());
                r.title = "بلاغ مستورد: " + t.fullName;
                r.suspectFullName = t.fullName;
                r.suspectPassportNumber = t.idNumber;
                r.nationality = t.country;
                r.reportDate = UnifiedRecordUtils.resolveEntryDate(t.entryDate);
                r.phone = t.phone;
                r.governorate = t.governorate;
                r.nationalId = t.nationalId;
                r.portName = t.center;
                r.description = t.returnReason.isEmpty() ? t.visitReason : t.returnReason;
                r.entryDate = UnifiedRecordUtils.resolveEntryDate(t.entryDate);
                r.sourceFileName = t.sourceFileName;
                r.sponsorName = t.sponsorName;
                r.sponsorPhone = t.sponsorPhone;
                r.sponsorNationalId = t.sponsorNationalId;
                r.sponsorAddress = t.sponsorAddress;
                r.additionalInfo = t.additionalInfo;
                r.notes = t.additionalInfo;
                r.createdAt = now;
                r.updatedAt = now;
                list.add(r);
            }
            db.modulesDao().upsertReports(list);
            return list.size();
        }

        // Default & high-capacity chunked batch insert into travelers (500 rows/tx)
        db.travelerDao().upsertChunked(res.extractedTravelers, 500);
        return res.extractedTravelers.size();
    }

    private static List<String> parseCsvLine(String line) {
        List<String> out = new ArrayList<>();
        StringBuilder cur = new StringBuilder();
        boolean inQuotes = false;
        for (int i = 0; i < line.length(); i++) {
            char c = line.charAt(i);
            if (c == '"') {
                inQuotes = !inQuotes;
            } else if ((c == ',' || c == '\t' || c == ';') && !inQuotes) {
                out.add(cur.toString().trim());
                cur.setLength(0);
            } else {
                cur.append(c);
            }
        }
        out.add(cur.toString().trim());
        return out;
    }
}
