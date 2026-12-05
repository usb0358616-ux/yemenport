package ye.gov.moi.borders.ui.imports;

import android.net.Uri;
import android.os.Bundle;
import android.text.TextUtils;
import android.view.View;
import android.widget.ArrayAdapter;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.Spinner;
import android.widget.TextView;
import android.widget.Toast;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AlertDialog;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;

import com.google.android.material.button.MaterialButton;
import com.google.android.material.card.MaterialCardView;
import com.google.android.material.textfield.TextInputEditText;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

import ye.gov.moi.borders.R;
import ye.gov.moi.borders.data.AppDatabase;
import ye.gov.moi.borders.data.SovereignSeedManager;
import ye.gov.moi.borders.data.entity.BrainMappingEntity;
import ye.gov.moi.borders.data.entity.MofaBeneficiaryEntity;
import ye.gov.moi.borders.data.entity.MofaCargoItemEntity;
import ye.gov.moi.borders.data.entity.TravelerEntity;
import ye.gov.moi.borders.data.entity.UserEntity;
import ye.gov.moi.borders.engine.ArabicTextUtils;
import ye.gov.moi.borders.engine.NameSanitizer;
import ye.gov.moi.borders.engine.RbacManager;
import ye.gov.moi.borders.engine.UnifiedRecordUtils;
import ye.gov.moi.borders.engine.UniversalDocumentImporter;
import ye.gov.moi.borders.ui.modules.GenericCardAdapter;

public class UnifiedImportActivity extends AppCompatActivity {

    private static final List<String> DEPT_KEYS = Arrays.asList(
        "travelers", "mofa_visas", "seizures", "correspondence", "permits", "foreigners", "refugees", "migrants", "reports"
    );
    private static final List<String> DEPT_LABELS = Arrays.asList(
        "سجل المسافرين وحركة المنافذ",
        "مذكرات الخارجية والرحلات والشحن",
        "المضبوطات والجوازات المحتجزة",
        "المكاتبات والطلبات الرسمية",
        "تصاريح التنقل الداخلي",
        "الوافدون الأجانب والإقامات",
        "اللاجئون (UNHCR)",
        "المهاجرون غير الشرعيين",
        "بلاغات الضبط والتحريات"
    );

    private static final String[] TARGET_FIELD_KEYS = {
        "fullName", "idNumber", "country", "governorate", "phone", "destination",
        "visitReason", "visaType", "center", "agency", "sponsorName", "sponsorPhone",
        "sponsorNationalId", "sponsorAddress", "entryDate", "nationalId", "additionalInfo",
        "status", "returnReason", "profession", "serialNumber", "ignore"
    };
    private static final String[] TARGET_FIELD_LABELS = {
        "الاسم الكامل / الجهة", "رقم الجواز / الوثيقة", "الجنسية", "المحافظة / العنوان",
        "الهاتف", "الوجهة / المسار", "غرض الزيارة", "نوع التأشيرة", "المنفذ / المركز",
        "الوكالة / الشركة", "اسم الكفيل / الضامن", "هاتف الكفيل", "هوية الكفيل",
        "عنوان الكفيل", "تاريخ الإدخال", "الرقم الوطني", "معلومات إضافية", "الحالة",
        "سبب الارتجاع / الملاحظة", "المهنة", "الرقم التسلسلي", "تحويل إلى معلومات إضافية (غير مربوط)"
    };

    private ProgressBar pbProgress;
    private MaterialCardView cardSummary;
    private LinearLayout layoutPreviewTabs;
    private TextView tvFileName, tvExecSummary, tvMetrics, tvHeaderRowInfo, tvPreviewHeader;
    private TextInputEditText etDefaultPort, etDefaultAgency, etDefaultSponsor, etDefaultEntryDate;
    private CheckBox cbLockDepartment;
    private Spinner spinnerDept;
    private MaterialButton btnChangeHeaderRow, btnMapColumns, btnSaveProfile, btnTabReadyPreview, btnTabRejectedPreview;
    private GenericCardAdapter previewAdapter;

    private Uri latestUri;
    private int forcedHeaderRowIndex = -1;
    private boolean showingRejectedTab = false;
    private final Map<String, String> customColumnOverrides = new LinkedHashMap<>();
    private UniversalDocumentImporter.ImportAnalysisResult latestResult;

    private final ActivityResultLauncher<String[]> docPicker = registerForActivityResult(
        new ActivityResultContracts.OpenDocument(),
        uri -> {
            forcedHeaderRowIndex = -1;
            showingRejectedTab = false;
            customColumnOverrides.clear();
            handleSelectedUri(uri);
        }
    );

    private final ActivityResultLauncher<String> imagePicker = registerForActivityResult(
        new ActivityResultContracts.GetContent(),
        uri -> {
            forcedHeaderRowIndex = -1;
            showingRejectedTab = false;
            customColumnOverrides.clear();
            handleSelectedUri(uri);
        }
    );

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_unified_import);

        pbProgress = findViewById(R.id.pbImportProgress);
        cardSummary = findViewById(R.id.cardImportSummary);
        layoutPreviewTabs = findViewById(R.id.layoutPreviewTabs);
        tvFileName = findViewById(R.id.tvImportFileName);
        tvExecSummary = findViewById(R.id.tvImportExecutiveSummary);
        tvMetrics = findViewById(R.id.tvImportMetrics);
        tvHeaderRowInfo = findViewById(R.id.tvHeaderRowInfo);
        tvPreviewHeader = findViewById(R.id.tvPreviewHeader);

        etDefaultPort = findViewById(R.id.etDefaultPort);
        etDefaultAgency = findViewById(R.id.etDefaultAgency);
        etDefaultSponsor = findViewById(R.id.etDefaultSponsor);
        etDefaultEntryDate = findViewById(R.id.etDefaultEntryDate);
        cbLockDepartment = findViewById(R.id.cbLockDepartment);
        spinnerDept = findViewById(R.id.spinnerTargetDept);

        btnChangeHeaderRow = findViewById(R.id.btnChangeHeaderRow);
        btnMapColumns = findViewById(R.id.btnMapColumns);
        btnSaveProfile = findViewById(R.id.btnSaveProfile);
        btnTabReadyPreview = findViewById(R.id.btnTabReadyPreview);
        btnTabRejectedPreview = findViewById(R.id.btnTabRejectedPreview);

        if (etDefaultEntryDate != null) {
            etDefaultEntryDate.setText(UnifiedRecordUtils.todayIsoDate());
        }

        ArrayAdapter<String> spinnerAdapter = new ArrayAdapter<>(this, android.R.layout.simple_spinner_dropdown_item, DEPT_LABELS);
        spinnerDept.setAdapter(spinnerAdapter);

        RecyclerView rvPreview = findViewById(R.id.rvImportPreview);
        rvPreview.setLayoutManager(new LinearLayoutManager(this));
        previewAdapter = new GenericCardAdapter(this::onPreviewItemClicked);
        rvPreview.setAdapter(previewAdapter);

        findViewById(R.id.btnPickFiles).setOnClickListener(v -> docPicker.launch(new String[]{
            "application/pdf",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "application/vnd.ms-excel",
            "text/csv",
            "text/plain",
            "*/*"
        }));

        findViewById(R.id.btnPickOcrImage).setOnClickListener(v -> imagePicker.launch("image/*"));
        findViewById(R.id.btnCommitImport).setOnClickListener(v -> commitImport());
        btnChangeHeaderRow.setOnClickListener(v -> showHeaderRowSelectorDialog());
        btnMapColumns.setOnClickListener(v -> showColumnMappingDialog());
        btnSaveProfile.setOnClickListener(v -> showSaveProfileDialog());
        btnTabReadyPreview.setOnClickListener(v -> {
            showingRejectedTab = false;
            refreshPreviewList();
        });
        btnTabRejectedPreview.setOnClickListener(v -> {
            showingRejectedTab = true;
            refreshPreviewList();
        });
    }

    private String getSelectedDeptKey() {
        int pos = spinnerDept.getSelectedItemPosition();
        return pos >= 0 && pos < DEPT_KEYS.size() ? DEPT_KEYS.get(pos) : "travelers";
    }

    private UniversalDocumentImporter.ImportOptions buildImportOptions() {
        UniversalDocumentImporter.ImportOptions opts = new UniversalDocumentImporter.ImportOptions();
        opts.forcedHeaderRowIndex = forcedHeaderRowIndex;
        if (cbLockDepartment != null && cbLockDepartment.isChecked()) {
            opts.forcedDepartment = getSelectedDeptKey();
        }
        opts.defaultPort = etDefaultPort != null && etDefaultPort.getText() != null ? etDefaultPort.getText().toString().trim() : "";
        opts.defaultAgency = etDefaultAgency != null && etDefaultAgency.getText() != null ? etDefaultAgency.getText().toString().trim() : "";
        opts.defaultSponsorName = etDefaultSponsor != null && etDefaultSponsor.getText() != null ? etDefaultSponsor.getText().toString().trim() : "";
        opts.defaultEntryDate = etDefaultEntryDate != null && etDefaultEntryDate.getText() != null ? etDefaultEntryDate.getText().toString().trim() : "";
        opts.customColumnOverrides.putAll(customColumnOverrides);
        return opts;
    }

    private void handleSelectedUri(Uri uri) {
        if (uri == null) return;
        latestUri = uri;
        pbProgress.setVisibility(View.VISIBLE);
        cardSummary.setVisibility(View.GONE);
        layoutPreviewTabs.setVisibility(View.GONE);
        tvPreviewHeader.setVisibility(View.GONE);

        UniversalDocumentImporter.ImportOptions opts = buildImportOptions();

        AppDatabase.DB_EXECUTOR.execute(() -> {
            try {
                UniversalDocumentImporter.ImportAnalysisResult res = UniversalDocumentImporter.analyzeUri(this, uri, opts);
                latestResult = res;

                runOnUiThread(() -> {
                    pbProgress.setVisibility(View.GONE);
                    cardSummary.setVisibility(View.VISIBLE);
                    layoutPreviewTabs.setVisibility(View.VISIBLE);
                    tvPreviewHeader.setVisibility(View.VISIBLE);

                    tvFileName.setText(res.fileName + " (" + res.fileType + ")");
                    tvExecSummary.setText(res.insightSummary != null ? res.insightSummary.executiveSummary : "");

                    if (cbLockDepartment == null || !cbLockDepartment.isChecked()) {
                        int deptIdx = DEPT_KEYS.indexOf(res.detectedDepartment);
                        if (deptIdx >= 0) spinnerDept.setSelection(deptIdx);
                    }

                    refreshMetricsAndHeaderInfo();
                    refreshPreviewList();
                });
            } catch (Exception e) {
                runOnUiThread(() -> {
                    pbProgress.setVisibility(View.GONE);
                    Toast.makeText(this, "خطأ أثناء التحليل: " + e.getMessage(), Toast.LENGTH_LONG).show();
                });
            }
        });
    }

    private void refreshMetricsAndHeaderInfo() {
        if (latestResult == null) return;
        int validCount = latestResult.mofaBundle != null
            ? (latestResult.mofaBundle.beneficiaries.size() + latestResult.mofaBundle.cargoItems.size())
            : latestResult.extractedTravelers.size();
        int rejectedCount = latestResult.rejectedRowItems.size();
        latestResult.rejectedRows = rejectedCount;

        tvMetrics.setText("صالح: " + validCount + " | مستبعدة/ناقصة للمراجعة: " + rejectedCount + " | إجمالي الصفوف: " + latestResult.totalRowsScanned);

        StringBuilder hdrInfo = new StringBuilder();
        hdrInfo.append("صف العناوين: الصف #").append(latestResult.detectedHeaderRowIndex + 1);
        if (!TextUtils.isEmpty(latestResult.matchedProfileName)) {
            hdrInfo.append(" • قالب مطابق: ").append(latestResult.matchedProfileName);
        }
        if (!latestResult.headers.isEmpty()) {
            hdrInfo.append(" (").append(latestResult.headers.size()).append(" عمود)");
        }
        tvHeaderRowInfo.setText(hdrInfo.toString());

        btnChangeHeaderRow.setVisibility(latestResult.rawPreviewRows.isEmpty() ? View.GONE : View.VISIBLE);
        btnMapColumns.setVisibility(latestResult.headers.isEmpty() ? View.GONE : View.VISIBLE);
        btnTabReadyPreview.setText("الجاهزة (" + validCount + ")");
        btnTabRejectedPreview.setText("المستبعدات (" + rejectedCount + ")");
    }

    private void refreshPreviewList() {
        if (latestResult == null) return;

        if (showingRejectedTab) {
            btnTabRejectedPreview.setBackgroundTintList(ContextCompat.getColorStateList(this, R.color.sovereign_danger));
            btnTabRejectedPreview.setTextColor(ContextCompat.getColor(this, R.color.sovereign_white));
            btnTabReadyPreview.setBackgroundTintList(ContextCompat.getColorStateList(this, R.color.sovereign_surface_muted));
            btnTabReadyPreview.setTextColor(ContextCompat.getColor(this, R.color.sovereign_primary_dark));
            tvPreviewHeader.setText("الصفوف المستبعدة والناقصة (انقر على أي صف لتصحيحه وإدراجه فوراً):");
        } else {
            btnTabReadyPreview.setBackgroundTintList(ContextCompat.getColorStateList(this, R.color.sovereign_primary));
            btnTabReadyPreview.setTextColor(ContextCompat.getColor(this, R.color.sovereign_white));
            btnTabRejectedPreview.setBackgroundTintList(ContextCompat.getColorStateList(this, R.color.sovereign_surface_muted));
            btnTabRejectedPreview.setTextColor(ContextCompat.getColor(this, R.color.sovereign_danger));
            tvPreviewHeader.setText("السجلات الجاهزة للحفظ (انقر على أي سجل للمراجعة أو التعديل):");
        }

        List<GenericCardAdapter.CardItem> previewItems = new ArrayList<>();
        if (showingRejectedTab) {
            for (UniversalDocumentImporter.RejectedRowItem rej : latestResult.rejectedRowItems) {
                if (previewItems.size() >= 100) break;
                String title = (rej.partialTraveler != null && !TextUtils.isEmpty(rej.partialTraveler.fullName))
                    ? rej.partialTraveler.fullName
                    : ("صف غير مكتمل #" + rej.rowIndex);
                String badge = "صف #" + rej.rowIndex;
                String reasons = rej.reasons.isEmpty() ? "بيانات ناقصة" : TextUtils.join(" • ", rej.reasons);
                previewItems.add(new GenericCardAdapter.CardItem(
                    "rej-" + rej.rowIndex,
                    title,
                    badge,
                    reasons,
                    rej
                ));
            }
        } else if (latestResult.mofaBundle != null) {
            for (MofaBeneficiaryEntity b : latestResult.mofaBundle.beneficiaries) {
                if (previewItems.size() >= 60) break;
                previewItems.add(new GenericCardAdapter.CardItem(
                    b.id, b.fullName, b.passportNumber,
                    b.nationality + " • " + b.agencyName + " • " + b.profession, b));
            }
            for (MofaCargoItemEntity c : latestResult.mofaBundle.cargoItems) {
                if (previewItems.size() >= 80) break;
                previewItems.add(new GenericCardAdapter.CardItem(
                    c.id, "شحنة: " + c.description, c.packsCount + " طرد / " + c.weightKg + " كجم",
                    c.routing + " • " + c.agency + " • " + c.awbNumber, c));
            }
        } else {
            for (TravelerEntity t : latestResult.extractedTravelers) {
                if (previewItems.size() >= 80) break;
                String extra = TextUtils.isEmpty(t.sponsorName) ? t.status : ("الكفيل: " + t.sponsorName);
                previewItems.add(new GenericCardAdapter.CardItem(
                    t.id, t.fullName, t.idNumber,
                    t.country + " • " + t.agency + " • " + extra, t));
            }
        }
        previewAdapter.setItems(previewItems);
    }

    private void onPreviewItemClicked(GenericCardAdapter.CardItem item) {
        if (item == null || item.payload == null) return;
        if (item.payload instanceof UniversalDocumentImporter.RejectedRowItem) {
            showFixRejectedRowDialog((UniversalDocumentImporter.RejectedRowItem) item.payload);
        } else if (item.payload instanceof TravelerEntity) {
            showEditReadyTravelerDialog((TravelerEntity) item.payload);
        }
    }

    private void showFixRejectedRowDialog(UniversalDocumentImporter.RejectedRowItem rej) {
        LinearLayout container = new LinearLayout(this);
        container.setOrientation(LinearLayout.VERTICAL);
        int pad = (int) (16 * getResources().getDisplayMetrics().density);
        container.setPadding(pad, pad, pad, pad);

        TextView tvReason = new TextView(this);
        tvReason.setText("سبب الاستبعاد: " + (rej.reasons.isEmpty() ? "نقص بيانات" : TextUtils.join(" | ", rej.reasons)));
        tvReason.setTextColor(ContextCompat.getColor(this, R.color.sovereign_danger));
        tvReason.setTextSize(12f);
        container.addView(tvReason);

        if (!rej.rawCells.isEmpty()) {
            StringBuilder rawSummary = new StringBuilder("البيانات الخام: ");
            int count = 0;
            for (Map.Entry<String, String> entry : rej.rawCells.entrySet()) {
                if (TextUtils.isEmpty(entry.getValue())) continue;
                if (count > 0) rawSummary.append(" | ");
                rawSummary.append(entry.getKey()).append(": ").append(entry.getValue());
                count++;
                if (count >= 6) break;
            }
            TextView tvRaw = new TextView(this);
            tvRaw.setText(rawSummary.toString());
            tvRaw.setTextColor(ContextCompat.getColor(this, R.color.sovereign_text_secondary));
            tvRaw.setTextSize(11f);
            tvRaw.setPadding(0, 6, 0, 10);
            container.addView(tvRaw);
        }

        TravelerEntity partial = rej.partialTraveler != null ? rej.partialTraveler : new TravelerEntity();

        EditText etName = new EditText(this);
        etName.setHint("الاسم الكامل");
        etName.setText(partial.fullName);
        container.addView(etName);

        EditText etDoc = new EditText(this);
        etDoc.setHint("رقم الجواز / الوثيقة");
        etDoc.setText(partial.idNumber);
        container.addView(etDoc);

        EditText etCountry = new EditText(this);
        etCountry.setHint("الجنسية");
        etCountry.setText(TextUtils.isEmpty(partial.country) ? "اليمن" : partial.country);
        container.addView(etCountry);

        EditText etDest = new EditText(this);
        etDest.setHint("الوجهة / المركز");
        etDest.setText(partial.destination);
        container.addView(etDest);

        EditText etSponsor = new EditText(this);
        etSponsor.setHint("الكفيل / الضامن");
        etSponsor.setText(partial.sponsorName);
        container.addView(etSponsor);

        new AlertDialog.Builder(this)
            .setTitle("تصحيح الصف #" + rej.rowIndex)
            .setView(container)
            .setPositiveButton("تصحيح وإدراج في الجاهزة", (d, w) -> {
                String fixedName = etName.getText().toString().trim();
                String fixedDoc = etDoc.getText().toString().trim();
                String fixedCountry = etCountry.getText().toString().trim();
                String fixedDest = etDest.getText().toString().trim();
                String fixedSponsor = etSponsor.getText().toString().trim();
                String deptKey = getSelectedDeptKey();

                NameSanitizer.DepartmentValidationResult v = NameSanitizer.validateRecordForDepartment(
                    fixedName, fixedDoc, partial.agency, fixedDest, deptKey
                );
                if (!v.isValid) {
                    Toast.makeText(this, TextUtils.join(" • ", v.reasons), Toast.LENGTH_LONG).show();
                    return;
                }

                String resolvedId = v.idNumber;
                if (TextUtils.isEmpty(resolvedId) && "refugees".equals(deptKey)) {
                    resolvedId = "UNHCR-PENDING-" + UUID.randomUUID().toString().substring(0, 6).toUpperCase(Locale.US);
                }

                String today = UnifiedRecordUtils.todayIsoDate();
                String now = SovereignSeedManager.nowIso();
                TravelerEntity t = rej.partialTraveler != null ? rej.partialTraveler : new TravelerEntity();
                if (TextUtils.isEmpty(t.id)) {
                    t.id = "trv-" + UUID.randomUUID().toString().substring(0, 12);
                }
                t.fullName = v.fullName;
                if (v.nameRes != null) {
                    t.firstName = v.nameRes.firstName;
                    t.secondName = v.nameRes.secondName;
                    t.thirdName = v.nameRes.thirdName;
                    t.fourthName = v.nameRes.fourthName;
                    t.lastName = v.nameRes.lastName;
                }
                t.idNumber = resolvedId;
                t.country = TextUtils.isEmpty(fixedCountry) ? "اليمن" : fixedCountry;
                t.destination = fixedDest;
                t.sponsorName = fixedSponsor;
                if (TextUtils.isEmpty(t.entryDate)) t.entryDate = today;
                if (TextUtils.isEmpty(t.sourceFileName) && latestResult != null) t.sourceFileName = latestResult.fileName;
                t.additionalInfo = UnifiedRecordUtils.composeEnrichedAdditionalInfo(
                    t.additionalInfo, t.sourceFileName, t.entryDate, null
                );
                if (TextUtils.isEmpty(t.createdAt)) t.createdAt = now;
                t.updatedAt = now;

                if (latestResult != null) {
                    latestResult.extractedTravelers.add(0, t);
                    latestResult.rejectedRowItems.remove(rej);
                    refreshMetricsAndHeaderInfo();
                    refreshPreviewList();
                    Toast.makeText(this, "تم تصحيح الصف ونقله إلى السجلات الجاهزة", Toast.LENGTH_SHORT).show();
                }
            })
            .setNeutralButton("استبعاد نهائي", (d, w) -> {
                if (latestResult != null) {
                    latestResult.rejectedRowItems.remove(rej);
                    refreshMetricsAndHeaderInfo();
                    refreshPreviewList();
                }
            })
            .setNegativeButton("إلغاء", null)
            .show();
    }

    private void showEditReadyTravelerDialog(TravelerEntity t) {
        LinearLayout container = new LinearLayout(this);
        container.setOrientation(LinearLayout.VERTICAL);
        int pad = (int) (16 * getResources().getDisplayMetrics().density);
        container.setPadding(pad, pad, pad, pad);

        EditText etName = new EditText(this);
        etName.setHint("الاسم الكامل");
        etName.setText(t.fullName);
        container.addView(etName);

        EditText etDoc = new EditText(this);
        etDoc.setHint("رقم الجواز / الوثيقة");
        etDoc.setText(t.idNumber);
        container.addView(etDoc);

        EditText etCountry = new EditText(this);
        etCountry.setHint("الجنسية");
        etCountry.setText(t.country);
        container.addView(etCountry);

        EditText etDest = new EditText(this);
        etDest.setHint("الوجهة");
        etDest.setText(t.destination);
        container.addView(etDest);

        EditText etSponsor = new EditText(this);
        etSponsor.setHint("الكفيل / الضامن");
        etSponsor.setText(t.sponsorName);
        container.addView(etSponsor);

        new AlertDialog.Builder(this)
            .setTitle("تعديل سجل جاهز")
            .setView(container)
            .setPositiveButton("حفظ التعديل", (d, w) -> {
                t.fullName = etName.getText().toString().trim();
                t.idNumber = etDoc.getText().toString().trim();
                t.country = etCountry.getText().toString().trim();
                t.destination = etDest.getText().toString().trim();
                t.sponsorName = etSponsor.getText().toString().trim();
                t.updatedAt = SovereignSeedManager.nowIso();
                refreshPreviewList();
            })
            .setNegativeButton("إغلاق", null)
            .show();
    }

    private void showHeaderRowSelectorDialog() {
        if (latestResult == null || latestResult.rawPreviewRows.isEmpty() || latestUri == null) {
            Toast.makeText(this, "لا توجد صفوف خام متاحة لهذا الملف", Toast.LENGTH_SHORT).show();
            return;
        }
        String[] choices = new String[latestResult.rawPreviewRows.size()];
        for (int i = 0; i < latestResult.rawPreviewRows.size(); i++) {
            List<String> row = latestResult.rawPreviewRows.get(i);
            List<String> nonEmpty = new ArrayList<>();
            for (String c : row) {
                if (c != null && !c.trim().isEmpty()) {
                    nonEmpty.add(c.trim());
                    if (nonEmpty.size() >= 4) break;
                }
            }
            String preview = nonEmpty.isEmpty() ? "(صف فارغ)" : TextUtils.join(" | ", nonEmpty);
            choices[i] = "صف #" + (i + 1) + ": " + preview;
        }

        int currentIdx = Math.max(0, Math.min(latestResult.detectedHeaderRowIndex, choices.length - 1));
        new AlertDialog.Builder(this)
            .setTitle("اختر صف العناوين الحقيقي لإعادة قراءة الكشف")
            .setSingleChoiceItems(choices, currentIdx, (dialog, which) -> {
                dialog.dismiss();
                forcedHeaderRowIndex = which;
                handleSelectedUri(latestUri);
            })
            .setNegativeButton("إلغاء", null)
            .show();
    }

    private String labelForTargetKey(String key) {
        if (key == null || key.isEmpty()) return "معلومات إضافية تلقائية";
        for (int i = 0; i < TARGET_FIELD_KEYS.length; i++) {
            if (TARGET_FIELD_KEYS[i].equals(key)) return TARGET_FIELD_LABELS[i];
        }
        return key;
    }

    private void showColumnMappingDialog() {
        if (latestResult == null || latestResult.headers.isEmpty() || latestUri == null) {
            Toast.makeText(this, "لا توجد أعمدة متاحة للتعيين في هذا الملف", Toast.LENGTH_SHORT).show();
            return;
        }
        List<String> validHeaders = new ArrayList<>();
        List<String> displayLines = new ArrayList<>();
        for (int i = 0; i < latestResult.headers.size(); i++) {
            String h = latestResult.headers.get(i);
            if (h == null || h.trim().isEmpty()) continue;
            validHeaders.add(h);
            String currentTarget = latestResult.columnMappings.get(i);
            displayLines.add(h + "  ←  [" + labelForTargetKey(currentTarget) + "]");
        }
        if (validHeaders.isEmpty()) return;

        new AlertDialog.Builder(this)
            .setTitle("تعيين وربط الأعمدة بالحقول الموحدة (انقر على عمود لتعديله)")
            .setItems(displayLines.toArray(new String[0]), (d, colPos) -> {
                String selectedHeader = validHeaders.get(colPos);
                new AlertDialog.Builder(this)
                    .setTitle("ربط العمود: " + selectedHeader)
                    .setItems(TARGET_FIELD_LABELS, (d2, targetPos) -> {
                        String chosenKey = TARGET_FIELD_KEYS[targetPos];
                        customColumnOverrides.put(selectedHeader, chosenKey);
                        String normHdr = ArabicTextUtils.normalizeArabic(selectedHeader).toLowerCase(Locale.US);
                        if (!normHdr.isEmpty()) {
                            AppDatabase.DB_EXECUTOR.execute(() -> {
                                BrainMappingEntity bm = new BrainMappingEntity();
                                bm.sourceKey = normHdr;
                                bm.targetField = chosenKey;
                                bm.frequency = 5;
                                bm.updatedAt = SovereignSeedManager.nowIso();
                                AppDatabase.getInstance(this).brainDao().upsertMapping(bm);
                            });
                        }
                        handleSelectedUri(latestUri);
                    })
                    .setNegativeButton("رجوع", null)
                    .show();
            })
            .setNegativeButton("إغلاق", null)
            .show();
    }

    private void showSaveProfileDialog() {
        if (latestResult == null || latestResult.headers.isEmpty()) {
            Toast.makeText(this, "يرجى تحليل ملف يحتوي على عناوين أعمدة أولاً", Toast.LENGTH_SHORT).show();
            return;
        }
        EditText etProfileName = new EditText(this);
        etProfileName.setHint("مثال: كشف الخطوط اليمنية أو منفيست الوديعة");
        int pad = (int) (16 * getResources().getDisplayMetrics().density);
        etProfileName.setPadding(pad, pad, pad, pad);

        new AlertDialog.Builder(this)
            .setTitle("حفظ تنسيق الكشف كقالب متكرر")
            .setView(etProfileName)
            .setPositiveButton("حفظ القالب", (d, w) -> {
                String name = etProfileName.getText().toString().trim();
                if (name.isEmpty()) {
                    Toast.makeText(this, "يرجى كتابة اسم القالب", Toast.LENGTH_SHORT).show();
                    return;
                }
                Map<String, String> colMapByHeader = new LinkedHashMap<>();
                for (int i = 0; i < latestResult.headers.size(); i++) {
                    String hdr = latestResult.headers.get(i);
                    String target = latestResult.columnMappings.get(i);
                    if (hdr != null && !hdr.trim().isEmpty() && target != null && !target.isEmpty()) {
                        colMapByHeader.put(hdr, target);
                    }
                }
                UniversalDocumentImporter.saveImportProfile(
                    this,
                    name,
                    latestResult.detectedHeaderRowIndex,
                    getSelectedDeptKey(),
                    latestResult.headers,
                    colMapByHeader
                );
                latestResult.matchedProfileName = name;
                refreshMetricsAndHeaderInfo();
                Toast.makeText(this, "تم حفظ القالب وربط الأعمدة تلقائياً للملفات القادمة", Toast.LENGTH_SHORT).show();
            })
            .setNegativeButton("إلغاء", null)
            .show();
    }

    private void commitImport() {
        if (latestResult == null) return;
        String deptKey = getSelectedDeptKey();
        pbProgress.setVisibility(View.VISIBLE);

        AppDatabase.DB_EXECUTOR.execute(() -> {
            int saved = UniversalDocumentImporter.commitAnalysisToDatabase(this, latestResult, deptKey);
            UserEntity user = RbacManager.getCurrentUserSync(this);
            if (user != null) {
                RbacManager.logAudit(this, user.username, user.name, user.role, user.portOrDepartment,
                    "استيراد كشف", "الاستيراد الموحد", latestResult.fileName,
                    "حفظ " + saved + " سجل إلى " + deptKey);
            }
            runOnUiThread(() -> {
                pbProgress.setVisibility(View.GONE);
                Toast.makeText(this, "تم حفظ " + saved + " سجل بنجاح بدون تحميل الذاكرة!", Toast.LENGTH_LONG).show();
                finish();
            });
        });
    }
}
