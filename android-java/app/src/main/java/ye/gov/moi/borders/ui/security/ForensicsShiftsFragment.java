package ye.gov.moi.borders.ui.security;

import android.os.Bundle;
import android.text.TextUtils;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.Fragment;

import com.google.android.material.button.MaterialButton;
import com.google.android.material.card.MaterialCardView;
import com.google.android.material.textfield.TextInputEditText;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import ye.gov.moi.borders.R;
import ye.gov.moi.borders.data.AppDatabase;
import ye.gov.moi.borders.data.SovereignSeedManager;
import ye.gov.moi.borders.data.entity.OfficerShiftEntity;
import ye.gov.moi.borders.data.entity.PreEntryPermitEntity;
import ye.gov.moi.borders.data.entity.SponsorAndCardEntity;
import ye.gov.moi.borders.data.entity.TravelerEntity;
import ye.gov.moi.borders.data.entity.UserEntity;
import ye.gov.moi.borders.engine.IdentityForensicsEngine;
import ye.gov.moi.borders.engine.RbacManager;

/**
 * التدقيق الجنائي الرقمي (كشف 000 + المطابقة الصوتية ثنائية اللغة + الإنذار المبكر <30/<7 + مناوبات 24 ساعة)
 */
public class ForensicsShiftsFragment extends Fragment {

    private TextInputEditText etPhoneticQuery, etTest000Id, etShiftPort, etShiftOfficer;
    private TextView tvPhoneticResults, tv000AuditOutput, tvOverstaySummary;
    private LinearLayout llShiftsContainer;

    @Nullable
    @Override
    public View onCreateView(@NonNull LayoutInflater inflater, @Nullable ViewGroup container, @Nullable Bundle savedInstanceState) {
        return inflater.inflate(R.layout.fragment_forensics_shifts, container, false);
    }

    @Override
    public void onViewCreated(@NonNull View view, @Nullable Bundle savedInstanceState) {
        super.onViewCreated(view, savedInstanceState);

        etPhoneticQuery = view.findViewById(R.id.etPhoneticQuery);
        etTest000Id = view.findViewById(R.id.etTest000Id);
        etShiftPort = view.findViewById(R.id.etShiftPort);
        etShiftOfficer = view.findViewById(R.id.etShiftOfficer);

        tvPhoneticResults = view.findViewById(R.id.tvPhoneticResults);
        tv000AuditOutput = view.findViewById(R.id.tv000AuditOutput);
        tvOverstaySummary = view.findViewById(R.id.tvOverstaySummary);
        llShiftsContainer = view.findViewById(R.id.llShiftsContainer);

        view.findViewById(R.id.btnRunPhoneticMatch).setOnClickListener(v -> runPhoneticSearch());
        view.findViewById(R.id.btnCheck000Id).setOnClickListener(v -> run000Audit());
        view.findViewById(R.id.btnAddShift).setOnClickListener(v -> addShift());

        runPhoneticSearch();
        run000Audit();
        loadOverstayAndShifts();
    }

    private void runPhoneticSearch() {
        String query = etPhoneticQuery.getText() == null ? "" : etPhoneticQuery.getText().toString().trim();
        if (TextUtils.isEmpty(query)) {
            tvPhoneticResults.setText("أدخل اسماً عربياً أو إنجليزياً للبحث الصوتي.");
            return;
        }
        String key = IdentityForensicsEngine.computeBilingualPhoneticKey(query);

        AppDatabase.DB_EXECUTOR.execute(() -> {
            AppDatabase db = AppDatabase.getInstance(requireContext());
            List<String> hits = new ArrayList<>();

            for (PreEntryPermitEntity p : db.securityOperationsDao().getAllPreEntryPermits()) {
                int s1 = IdentityForensicsEngine.phoneticScore(query, p.travelerName);
                int s2 = IdentityForensicsEngine.phoneticScore(query, p.travelerNameEn);
                int best = Math.max(s1, s2);
                if (best >= 50) {
                    hits.add("• إذن مسبق (" + best + "%): " + p.travelerName + " / " + p.travelerNameEn + " — " + p.passportNumber);
                }
            }
            for (SponsorAndCardEntity c : db.securityOperationsDao().getAllSponsorCards()) {
                int s = IdentityForensicsEngine.phoneticScore(query, c.travelerName);
                if (s >= 50) {
                    hits.add("• بطاقة QR (" + s + "%): " + c.travelerName + " — " + c.passportNumber);
                }
            }
            for (TravelerEntity t : db.travelerDao().getPage(300, 0)) {
                int s = Math.max(
                    IdentityForensicsEngine.phoneticScore(query, t.fullName),
                    IdentityForensicsEngine.phoneticScore(query, t.passportName)
                );
                if (s >= 50) {
                    hits.add("• سجل مسافر (" + s + "%): " + t.fullName + " — " + t.idNumber);
                }
            }

            if (!isAdded()) return;
            requireActivity().runOnUiThread(() -> {
                if (hits.isEmpty()) {
                    tvPhoneticResults.setText("المفتاح الصوتي: [" + key + "]\nلا توجد مطابقات صوتية بنسبة >= 50% في العينة المحلية.");
                } else {
                    tvPhoneticResults.setText("المفتاح الصوتي: [" + key + "]\n" + TextUtils.join("\n", hits));
                }
            });
        });
    }

    private void run000Audit() {
        String raw = etTest000Id.getText() == null ? "" : etTest000Id.getText().toString().trim();
        IdentityForensicsEngine.IdAuditResult single = IdentityForensicsEngine.inspectNationalId000(raw);

        AppDatabase.DB_EXECUTOR.execute(() -> {
            AppDatabase db = AppDatabase.getInstance(requireContext());
            List<String> anomalies = new ArrayList<>();
            for (PreEntryPermitEntity p : db.securityOperationsDao().getAllPreEntryPermits()) {
                IdentityForensicsEngine.IdAuditResult r = IdentityForensicsEngine.inspectNationalId000(p.nationalId);
                if (!r.isValid) anomalies.add("• إذن " + p.permitNumber + " (" + p.travelerName + "): " + r.reason);
            }
            for (SponsorAndCardEntity c : db.securityOperationsDao().getAllSponsorCards()) {
                IdentityForensicsEngine.IdAuditResult r = IdentityForensicsEngine.inspectNationalId000(c.localSponsorNationalId);
                if (!r.isValid) anomalies.add("• ضامن " + c.localSponsorName + " (" + c.qrCardSerial + "): " + r.reason);
            }
            for (TravelerEntity t : db.travelerDao().getPage(400, 0)) {
                IdentityForensicsEngine.IdAuditResult r = IdentityForensicsEngine.inspectNationalId000(t.nationalId);
                if (!r.isValid) anomalies.add("• مسافر " + t.fullName + ": " + r.reason);
            }

            if (!isAdded()) return;
            requireActivity().runOnUiThread(() -> {
                String head = single.isValid
                    ? "نتيجة فحص الرقم المدخل (" + raw + "): رقم سليم."
                    : "تنبيه فحص الرقم المدخل: " + single.reason;
                String body = anomalies.isEmpty()
                    ? "\nمسح القاعدة المحلية: لا توجد أرقام 000 مرصودة."
                    : "\n\nالمرصود في القاعدة المحلية (" + anomalies.size() + "):\n" + TextUtils.join("\n", anomalies);
                tv000AuditOutput.setText(head + body);
            });
        });
    }

    private void loadOverstayAndShifts() {
        AppDatabase.DB_EXECUTOR.execute(() -> {
            AppDatabase db = AppDatabase.getInstance(requireContext());
            List<TravelerEntity> travelers = db.travelerDao().getPage(300, 0);
            int warn30 = 0, warn7 = 0, expired = 0;
            long totalFines = 0;
            List<String> samples = new ArrayList<>();
            for (TravelerEntity t : travelers) {
                if (t.expiryDate == null || t.expiryDate.trim().isEmpty()) continue;
                IdentityForensicsEngine.ExpiryEvaluation ev = IdentityForensicsEngine.evaluateOverstayFine(t.expiryDate);
                if ("expired".equals(ev.band)) {
                    expired++;
                    totalFines += ev.estimatedFineYer;
                    if (samples.size() < 5) {
                        samples.add("• " + t.fullName + " (" + t.idNumber + "): " + ev.label + " — غرامة تقديرية " + ev.estimatedFineYer + " ر.ي");
                    }
                } else if ("warn_7d".equals(ev.band)) {
                    warn7++;
                    if (samples.size() < 5) samples.add("• " + t.fullName + ": " + ev.label);
                } else if ("warn_30d".equals(ev.band)) {
                    warn30++;
                }
            }

            List<OfficerShiftEntity> shifts = db.securityOperationsDao().getAllShifts();
            UserEntity user = RbacManager.getCurrentUserSync(requireContext());
            boolean canManageShifts = RbacManager.hasPermission(user, RbacManager.PERM_MANAGE_SHIFTS);

            if (!isAdded()) return;
            String overstayText = "الإنذار (<30 يوم): " + warn30 +
                " | حرج (<7 أيام): " + warn7 +
                " | منتهي الصلاحية: " + expired +
                " | إجمالي الغرامات التقديرية (1500 ر.ي/يوم): " + totalFines + " ر.ي" +
                (samples.isEmpty() ? "" : "\n\nنماذج:\n" + TextUtils.join("\n", samples));

            requireActivity().runOnUiThread(() -> {
                tvOverstaySummary.setText(overstayText);
                llShiftsContainer.removeAllViews();
                for (OfficerShiftEntity s : shifts) {
                    MaterialCardView card = buildCardView();
                    LinearLayout col = buildInnerColumn();

                    TextView title = new TextView(requireContext());
                    title.setText(s.portName + " — " + s.shiftSlot);
                    title.setTextColor(ContextCompat.getColor(requireContext(), R.color.sovereign_primary));
                    title.setTextSize(14f);
                    title.setTypeface(null, android.graphics.Typeface.BOLD);
                    col.addView(title);

                    TextView meta = new TextView(requireContext());
                    meta.setText(
                        "التاريخ: " + s.shiftDate + " | الحالة: " + s.status.replace("_", " ") + "\n" +
                        "المناوب الأساسي: " + s.primaryOfficerName + " | الاحتياط: " + s.backupOfficerName + "\n" +
                        "التنبيهات المفتوحة: " + s.openAlertsCount + "\n" +
                        "ملاحظات التسليم: " + s.handoverNotes
                    );
                    meta.setTextColor(ContextCompat.getColor(requireContext(), R.color.sovereign_text_secondary));
                    meta.setTextSize(12f);
                    col.addView(meta);

                    if (!"تم_التسليم".equals(s.status)) {
                        MaterialButton btnHandover = new MaterialButton(requireContext());
                        btnHandover.setText(canManageShifts ? "تثبيت محضر تسليم المناوبة" : "يتطلب صلاحية إدارة المناوبات");
                        btnHandover.setEnabled(canManageShifts);
                        btnHandover.setOnClickListener(v -> confirmShiftHandover(s));
                        col.addView(btnHandover);
                    }

                    card.addView(col);
                    llShiftsContainer.addView(card);
                }
            });
        });
    }

    private void addShift() {
        String port = etShiftPort.getText() == null ? "" : etShiftPort.getText().toString().trim();
        String officer = etShiftOfficer.getText() == null ? "" : etShiftOfficer.getText().toString().trim();
        if (TextUtils.isEmpty(port) || TextUtils.isEmpty(officer)) {
            Toast.makeText(requireContext(), "أدخل اسم المنفذ والضابط المناوب", Toast.LENGTH_SHORT).show();
            return;
        }
        AppDatabase.DB_EXECUTOR.execute(() -> {
            UserEntity user = RbacManager.getCurrentUserSync(requireContext());
            if (!RbacManager.hasPermission(user, RbacManager.PERM_MANAGE_SHIFTS)) {
                if (isAdded()) requireActivity().runOnUiThread(() ->
                    Toast.makeText(requireContext(), "ليست لديك صلاحية جدولة المناوبات", Toast.LENGTH_SHORT).show());
                return;
            }
            String now = SovereignSeedManager.nowIso();
            OfficerShiftEntity s = new OfficerShiftEntity();
            s.id = "shf-" + UUID.randomUUID().toString().substring(0, 10);
            s.portName = port;
            s.shiftDate = now.substring(0, 10);
            s.shiftSlot = "ليلية (00:00-08:00)";
            s.primaryOfficerName = officer;
            s.backupOfficerName = "ملازم أول مناوب";
            s.openAlertsCount = 0;
            s.handoverNotes = "مناوبة مجدولة حديثاً عبر تطبيق الأندرويد الأوفلاين";
            s.status = "نشطة_الآن";
            s.updatedAt = now;
            AppDatabase.getInstance(requireContext()).securityOperationsDao().upsertShift(s);
            RbacManager.logAudit(requireContext(), user != null ? user.username : "supervisor",
                user != null ? user.name : "مشرف", user != null ? user.role : "",
                port, "جدولة مناوبة 24س", "مناوبات الضباط", s.id, officer);
            if (!isAdded()) return;
            requireActivity().runOnUiThread(() -> {
                etShiftOfficer.setText("");
                Toast.makeText(requireContext(), "تمت جدولة المناوبة بنجاح", Toast.LENGTH_SHORT).show();
                loadOverstayAndShifts();
            });
        });
    }

    private void confirmShiftHandover(OfficerShiftEntity s) {
        AppDatabase.DB_EXECUTOR.execute(() -> {
            UserEntity user = RbacManager.getCurrentUserSync(requireContext());
            String now = SovereignSeedManager.nowIso();
            s.status = "تم_التسليم";
            s.handoverConfirmedAt = now;
            s.updatedAt = now;
            AppDatabase.getInstance(requireContext()).securityOperationsDao().upsertShift(s);
            RbacManager.logAudit(requireContext(), user != null ? user.username : "branch",
                user != null ? user.name : "مسؤول", user != null ? user.role : "",
                s.portName, "تثبيت تسليم المناوبة", "مناوبات الضباط", s.id, s.primaryOfficerName);
            if (!isAdded()) return;
            requireActivity().runOnUiThread(() -> {
                Toast.makeText(requireContext(), "تم تثبيت محضر تسليم المناوبة", Toast.LENGTH_SHORT).show();
                loadOverstayAndShifts();
            });
        });
    }

    private MaterialCardView buildCardView() {
        MaterialCardView card = new MaterialCardView(requireContext());
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = dp(10);
        card.setLayoutParams(lp);
        card.setRadius(dp(14));
        card.setCardElevation(dp(2));
        card.setStrokeWidth(dp(1));
        card.setStrokeColor(ContextCompat.getColor(requireContext(), R.color.sovereign_border));
        card.setCardBackgroundColor(ContextCompat.getColor(requireContext(), R.color.sovereign_surface));
        return card;
    }

    private LinearLayout buildInnerColumn() {
        LinearLayout ll = new LinearLayout(requireContext());
        ll.setOrientation(LinearLayout.VERTICAL);
        ll.setPadding(dp(14), dp(12), dp(14), dp(12));
        return ll;
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }
}
