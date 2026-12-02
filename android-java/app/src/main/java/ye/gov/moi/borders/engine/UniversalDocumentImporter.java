package ye.gov.moi.borders.engine;

import android.content.Context;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.provider.OpenableColumns;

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
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import ye.gov.moi.borders.data.AppDatabase;
import ye.gov.moi.borders.data.SovereignSeedManager;
import ye.gov.moi.borders.data.entity.BrainMappingEntity;
import ye.gov.moi.borders.data.entity.PassportSeizureEntity;
import ye.gov.moi.borders.data.entity.TravelerEntity;

/**
 * مستورد الوثائق الشامل أوفلاين (Excel .xlsx/.xls, CSV, PDFBox, ML Kit OCR)
 * يطبق بوابة التحقق الصارمة Zero-Fake-Data ويحفظ في قاعدة البيانات بدفعات متقطعة (Chunked Batch 500)
 * لمنع استهلاك الذاكرة أو انهيار التطبيق مع الملفات الضخمة.
 */
public class UniversalDocumentImporter {

    public static class ImportAnalysisResult {
        public String fileName = "";
        public String fileType = "";
        public String detectedDepartment = "travelers";
        public String rawTextSample = "";
        public int totalRowsScanned = 0;
        public int rejectedRows = 0;
        public List<String> headers = new ArrayList<>();
        public List<TravelerEntity> extractedTravelers = new ArrayList<>();
        public MofaAndManifestParser.ParsedMofaBundle mofaBundle;
        public LearningBrainEngine.InsightSummary insightSummary;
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
        String fileName = getDisplayName(context, uri);
        String lower = fileName.toLowerCase(Locale.US);
        String mime = context.getContentResolver().getType(uri);

        if (lower.endsWith(".pdf") || (mime != null && mime.contains("pdf"))) {
            return analyzePdf(context, uri, fileName);
        } else if (lower.endsWith(".csv") || lower.endsWith(".tsv") || (mime != null && mime.contains("csv"))) {
            return analyzeCsv(context, uri, fileName);
        } else if (lower.endsWith(".xlsx") || lower.endsWith(".xls") || (mime != null && (mime.contains("spreadsheet") || mime.contains("excel")))) {
            return analyzeExcel(context, uri, fileName);
        } else if (lower.endsWith(".png") || lower.endsWith(".jpg") || lower.endsWith(".jpeg") || (mime != null && mime.startsWith("image/"))) {
            return analyzeImageOcr(context, uri, fileName);
        }
        return analyzeCsv(context, uri, fileName);
    }

    private static Map<String, String> loadLearnedMappings(Context context) {
        Map<String, String> map = new HashMap<>();
        List<BrainMappingEntity> list = AppDatabase.getInstance(context).brainDao().getAllMappings();
        for (BrainMappingEntity m : list) {
            map.put(m.sourceKey, m.targetField);
        }
        return map;
    }

    private static ImportAnalysisResult analyzeExcel(Context context, Uri uri, String fileName) throws Exception {
        ImportAnalysisResult res = new ImportAnalysisResult();
        res.fileName = fileName;
        res.fileType = "Excel";

        Map<String, String> learnedMappings = loadLearnedMappings(context);
        DataFormatter formatter = new DataFormatter();
        StringBuilder sampleBuilder = new StringBuilder();

        try (InputStream is = context.getContentResolver().openInputStream(uri);
             Workbook wb = WorkbookFactory.create(is)) {
            for (int s = 0; s < wb.getNumberOfSheets(); s++) {
                Sheet sheet = wb.getSheetAt(s);
                if (sheet == null) continue;

                Map<Integer, String> colPlan = new HashMap<>();
                int headerRowIdx = -1;

                for (Row row : sheet) {
                    if (row == null) continue;
                    List<String> cells = new ArrayList<>();
                    int lastCell = Math.min(row.getLastCellNum(), 35);
                    for (int c = 0; c < lastCell; c++) {
                        Cell cell = row.getCell(c);
                        String val = cell == null ? "" : formatter.formatCellValue(cell).trim();
                        cells.add(val);
                    }

                    if (headerRowIdx == -1) {
                        Map<Integer, String> candidate = new HashMap<>();
                        for (int c = 0; c < cells.size(); c++) {
                            String matched = SmartFieldMatcher.matchColumnField(cells.get(c), learnedMappings);
                            if (matched != null) candidate.put(c, matched);
                        }
                        if (candidate.containsKey(0) || candidate.size() >= 2) {
                            colPlan = candidate;
                            headerRowIdx = row.getRowNum();
                            res.headers.addAll(cells);
                            sampleBuilder.append(String.join(" | ", cells)).append("\n");
                        }
                        continue;
                    }

                    if (NameSanitizer.isRepeatedHeaderRow(cells)) continue;
                    res.totalRowsScanned++;

                    TravelerEntity t = buildTravelerFromRow(cells, colPlan, fileName);
                    if (t != null) {
                        res.extractedTravelers.add(t);
                        if (sampleBuilder.length() < 2000) {
                            sampleBuilder.append(t.fullName).append(" ").append(t.idNumber).append("\n");
                        }
                    } else {
                        res.rejectedRows++;
                    }
                }
            }
        }

        res.rawTextSample = sampleBuilder.toString();
        res.detectedDepartment = SmartFieldMatcher.detectSuggestedDepartment(fileName, res.rawTextSample, res.headers);
        res.insightSummary = LearningBrainEngine.analyzeAndSummarize(context, fileName, res.rawTextSample, res.extractedTravelers, res.headers, res.detectedDepartment);
        return res;
    }

    private static ImportAnalysisResult analyzeCsv(Context context, Uri uri, String fileName) throws Exception {
        ImportAnalysisResult res = new ImportAnalysisResult();
        res.fileName = fileName;
        res.fileType = "CSV";

        Map<String, String> learnedMappings = loadLearnedMappings(context);
        StringBuilder sampleBuilder = new StringBuilder();
        Map<Integer, String> colPlan = null;

        try (InputStream is = context.getContentResolver().openInputStream(uri);
             BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
            String line;
            while ((line = br.readLine()) != null) {
                if (line.trim().isEmpty()) continue;
                List<String> cells = parseCsvLine(line);
                if (colPlan == null) {
                    colPlan = new HashMap<>();
                    for (int c = 0; c < cells.size(); c++) {
                        String matched = SmartFieldMatcher.matchColumnField(cells.get(c), learnedMappings);
                        if (matched != null) colPlan.put(c, matched);
                    }
                    res.headers.addAll(cells);
                    sampleBuilder.append(String.join(" | ", cells)).append("\n");
                    continue;
                }
                if (NameSanitizer.isRepeatedHeaderRow(cells)) continue;
                res.totalRowsScanned++;
                TravelerEntity t = buildTravelerFromRow(cells, colPlan, fileName);
                if (t != null) {
                    res.extractedTravelers.add(t);
                } else {
                    res.rejectedRows++;
                }
            }
        }

        res.rawTextSample = sampleBuilder.toString();
        res.detectedDepartment = SmartFieldMatcher.detectSuggestedDepartment(fileName, res.rawTextSample, res.headers);
        res.insightSummary = LearningBrainEngine.analyzeAndSummarize(context, fileName, res.rawTextSample, res.extractedTravelers, res.headers, res.detectedDepartment);
        return res;
    }

    private static ImportAnalysisResult analyzePdf(Context context, Uri uri, String fileName) throws Exception {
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
            res.detectedDepartment = "mofa_visas";
            res.totalRowsScanned = mofa.beneficiaries.size() + mofa.cargoItems.size();
            res.insightSummary = LearningBrainEngine.analyzeAndSummarize(context, fileName, res.rawTextSample, res.extractedTravelers, res.headers, "mofa_visas");
            return res;
        }

        // استخراج المسافرين من النصوص والسطور مع بوابة التحقق الصارمة
        extractPersonsFromFreeText(extractedText, fileName, res);
        res.detectedDepartment = SmartFieldMatcher.detectSuggestedDepartment(fileName, extractedText, res.headers);
        res.insightSummary = LearningBrainEngine.analyzeAndSummarize(context, fileName, res.rawTextSample, res.extractedTravelers, res.headers, res.detectedDepartment);
        return res;
    }

    private static ImportAnalysisResult analyzeImageOcr(Context context, Uri uri, String fileName) throws Exception {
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
        extractPersonsFromFreeText(ocrText, fileName, res);
        res.detectedDepartment = SmartFieldMatcher.detectSuggestedDepartment(fileName, ocrText, res.headers);
        res.insightSummary = LearningBrainEngine.analyzeAndSummarize(context, fileName, res.rawTextSample, res.extractedTravelers, res.headers, res.detectedDepartment);
        return res;
    }

    private static void extractPersonsFromFreeText(String text, String fileName, ImportAnalysisResult res) {
        if (text == null || text.trim().isEmpty()) return;
        String[] lines = ArabicTextUtils.toWesternDigits(text).split("\\r?\\n");
        Pattern passPattern = Pattern.compile("\\b([A-Z]{0,3}\\d{6,12})\\b");

        for (String rawLine : lines) {
            String line = rawLine.trim();
            if (line.length() < 6) continue;
            res.totalRowsScanned++;
            Matcher m = passPattern.matcher(line);
            if (!m.find()) {
                res.rejectedRows++;
                continue;
            }
            String pass = m.group(1).toUpperCase(Locale.US);
            if (!NameSanitizer.isValidPassportOrDocNumber(pass)) {
                res.rejectedRows++;
                continue;
            }
            String nameCandidate = line.replace(pass, " ").trim();
            NameSanitizer.NameValidationResult nameRes = NameSanitizer.extractAndValidatePersonName(nameCandidate, true);
            if (!nameRes.isValid) {
                res.rejectedRows++;
                continue;
            }
            TravelerEntity t = buildBaseTraveler(nameRes, pass, fileName);
            res.extractedTravelers.add(t);
        }
    }

    private static TravelerEntity buildTravelerFromRow(List<String> cells, Map<Integer, String> colPlan, String fileName) {
        String rawName = "";
        String rawPass = "";
        String country = "اليمن";
        String gov = "";
        String phone = "";
        String dest = "";
        String visit = "";
        String visa = "";
        String center = "";
        String agency = "";
        String status = "مؤشر";
        String returnReason = "";
        String receiveDate = "";
        String exitDate = "";
        String profession = "";
        String serial = "";

        for (Map.Entry<Integer, String> e : colPlan.entrySet()) {
            int idx = e.getKey();
            if (idx >= cells.size()) continue;
            String val = cells.get(idx).trim();
            if (val.isEmpty()) continue;
            switch (e.getValue()) {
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
            }
        }

        NameSanitizer.NameValidationResult nameRes = NameSanitizer.extractAndValidatePersonName(rawName, true);
        String resolvedPass = NameSanitizer.isValidPassportOrDocNumber(rawPass) ? rawPass :
            (NameSanitizer.isValidPassportOrDocNumber(nameRes.extractedEmbeddedId) ? nameRes.extractedEmbeddedId : "");

        if (!nameRes.isValid || resolvedPass.isEmpty()) {
            return null;
        }

        TravelerEntity t = buildBaseTraveler(nameRes, resolvedPass, fileName);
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
        if (ArabicTextUtils.normalizeArabic(status).contains("ممنوع")) {
            t.travelAllowed = "لا";
        }
        return t;
    }

    private static TravelerEntity buildBaseTraveler(NameSanitizer.NameValidationResult nameRes, String idNumber, String fileName) {
        String now = SovereignSeedManager.nowIso();
        TravelerEntity t = new TravelerEntity();
        t.id = "trv-" + UUID.randomUUID().toString().substring(0, 12);
        t.fullName = nameRes.fullName;
        t.firstName = nameRes.firstName;
        t.secondName = nameRes.secondName;
        t.thirdName = nameRes.thirdName;
        t.fourthName = nameRes.fourthName;
        t.lastName = nameRes.lastName;
        t.idNumber = idNumber.toUpperCase(Locale.US);
        t.idType = "جواز سفر";
        t.travelAllowed = "نعم";
        t.status = "مؤشر";
        t.additionalInfo = "مستورد من: " + fileName;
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
                s.seizureDate = now.substring(0, 10);
                s.reason = t.returnReason.isEmpty() ? "ضبط حدودي مستورد" : t.returnReason;
                s.status = "جديد";
                s.createdAt = now;
                s.updatedAt = now;
                seizures.add(s);
            }
            db.modulesDao().upsertSeizures(seizures);
            return seizures.size();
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
