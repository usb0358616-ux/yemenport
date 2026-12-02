package ye.gov.moi.borders.ui.imports;

import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.widget.ArrayAdapter;
import android.widget.ProgressBar;
import android.widget.Spinner;
import android.widget.TextView;
import android.widget.Toast;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AppCompatActivity;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;

import com.google.android.material.card.MaterialCardView;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

import ye.gov.moi.borders.R;
import ye.gov.moi.borders.data.AppDatabase;
import ye.gov.moi.borders.data.entity.MofaBeneficiaryEntity;
import ye.gov.moi.borders.data.entity.MofaCargoItemEntity;
import ye.gov.moi.borders.data.entity.TravelerEntity;
import ye.gov.moi.borders.data.entity.UserEntity;
import ye.gov.moi.borders.engine.RbacManager;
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

    private ProgressBar pbProgress;
    private MaterialCardView cardSummary;
    private TextView tvFileName, tvExecSummary, tvMetrics, tvPreviewHeader;
    private Spinner spinnerDept;
    private GenericCardAdapter previewAdapter;
    private UniversalDocumentImporter.ImportAnalysisResult latestResult;

    private final ActivityResultLauncher<String[]> docPicker = registerForActivityResult(
        new ActivityResultContracts.OpenDocument(),
        this::handleSelectedUri
    );

    private final ActivityResultLauncher<String> imagePicker = registerForActivityResult(
        new ActivityResultContracts.GetContent(),
        this::handleSelectedUri
    );

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_unified_import);

        pbProgress = findViewById(R.id.pbImportProgress);
        cardSummary = findViewById(R.id.cardImportSummary);
        tvFileName = findViewById(R.id.tvImportFileName);
        tvExecSummary = findViewById(R.id.tvImportExecutiveSummary);
        tvMetrics = findViewById(R.id.tvImportMetrics);
        tvPreviewHeader = findViewById(R.id.tvPreviewHeader);
        spinnerDept = findViewById(R.id.spinnerTargetDept);

        ArrayAdapter<String> spinnerAdapter = new ArrayAdapter<>(this, android.R.layout.simple_spinner_dropdown_item, DEPT_LABELS);
        spinnerDept.setAdapter(spinnerAdapter);

        RecyclerView rvPreview = findViewById(R.id.rvImportPreview);
        rvPreview.setLayoutManager(new LinearLayoutManager(this));
        previewAdapter = new GenericCardAdapter(null);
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
    }

    private void handleSelectedUri(Uri uri) {
        if (uri == null) return;
        pbProgress.setVisibility(View.VISIBLE);
        cardSummary.setVisibility(View.GONE);
        tvPreviewHeader.setVisibility(View.GONE);

        AppDatabase.DB_EXECUTOR.execute(() -> {
            try {
                UniversalDocumentImporter.ImportAnalysisResult res = UniversalDocumentImporter.analyzeUri(this, uri);
                latestResult = res;

                List<GenericCardAdapter.CardItem> previewItems = new ArrayList<>();
                if (res.mofaBundle != null) {
                    for (MofaBeneficiaryEntity b : res.mofaBundle.beneficiaries) {
                        if (previewItems.size() >= 60) break;
                        previewItems.add(new GenericCardAdapter.CardItem(
                            b.id, b.fullName, b.passportNumber,
                            b.nationality + " • " + b.agencyName + " • " + b.profession, b));
                    }
                    for (MofaCargoItemEntity c : res.mofaBundle.cargoItems) {
                        if (previewItems.size() >= 80) break;
                        previewItems.add(new GenericCardAdapter.CardItem(
                            c.id, "شحنة: " + c.description, c.packsCount + " طرد / " + c.weightKg + " كجم",
                            c.routing + " • " + c.agency + " • " + c.awbNumber, c));
                    }
                } else {
                    for (TravelerEntity t : res.extractedTravelers) {
                        if (previewItems.size() >= 60) break;
                        previewItems.add(new GenericCardAdapter.CardItem(
                            t.id, t.fullName, t.idNumber,
                            t.country + " • " + t.agency + " • " + t.status, t));
                    }
                }

                runOnUiThread(() -> {
                    pbProgress.setVisibility(View.GONE);
                    cardSummary.setVisibility(View.VISIBLE);
                    tvPreviewHeader.setVisibility(View.VISIBLE);

                    tvFileName.setText(res.fileName + " (" + res.fileType + ")");
                    tvExecSummary.setText(res.insightSummary != null ? res.insightSummary.executiveSummary : "");
                    int validCount = res.mofaBundle != null
                        ? (res.mofaBundle.beneficiaries.size() + res.mofaBundle.cargoItems.size())
                        : res.extractedTravelers.size();
                    tvMetrics.setText("صالح: " + validCount + " | مرفوض ببوابة التحقق: " + res.rejectedRows + " | إجمالي الصفوف: " + res.totalRowsScanned);

                    int deptIdx = DEPT_KEYS.indexOf(res.detectedDepartment);
                    if (deptIdx >= 0) spinnerDept.setSelection(deptIdx);

                    previewAdapter.setItems(previewItems);
                });
            } catch (Exception e) {
                runOnUiThread(() -> {
                    pbProgress.setVisibility(View.GONE);
                    Toast.makeText(this, "خطأ أثناء التحليل: " + e.getMessage(), Toast.LENGTH_LONG).show();
                });
            }
        });
    }

    private void commitImport() {
        if (latestResult == null) return;
        int pos = spinnerDept.getSelectedItemPosition();
        String deptKey = pos >= 0 && pos < DEPT_KEYS.size() ? DEPT_KEYS.get(pos) : "travelers";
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
