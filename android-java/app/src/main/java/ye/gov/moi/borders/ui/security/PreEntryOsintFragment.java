package ye.gov.moi.borders.ui.security;

import android.content.Intent;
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

import java.util.List;
import java.util.UUID;

import ye.gov.moi.borders.R;
import ye.gov.moi.borders.data.AppDatabase;
import ye.gov.moi.borders.data.SovereignSeedManager;
import ye.gov.moi.borders.data.entity.PreEntryPermitEntity;
import ye.gov.moi.borders.data.entity.UserEntity;
import ye.gov.moi.borders.engine.IdentityForensicsEngine;
import ye.gov.moi.borders.engine.RbacManager;
import ye.gov.moi.borders.engine.UnifiedRecordUtils;
import ye.gov.moi.borders.ui.modules.PermitQrActivity;

/**
 * وحدة إذن الدخول المسبق + فحص OSINT + رادار المنفيست (6-8 ساعات) + الحوكمة الثلاثية الصارمة:
 * 1) المدخلون -> 2) مسؤولو الفروع (تشييك) -> 3) مسؤولو المحافظات (اعتماد / إرجاع / رفض)
 */
public class PreEntryOsintFragment extends Fragment {

    private TextView tvSummaryBar;
    private MaterialCardView cardNewForm;
    private LinearLayout llPermitsContainer;

    private TextInputEditText etNameAr, etNameEn, etPassport, etNationalId,
        etNationality, etGovernorate, etCarrier, etSponsor, etOsintSummary,
        etEntryDate, etSponsorPhone, etSponsorNationalId, etSponsorAddress, etNotes;

    @Nullable
    @Override
    public View onCreateView(@NonNull LayoutInflater inflater, @Nullable ViewGroup container, @Nullable Bundle savedInstanceState) {
        return inflater.inflate(R.layout.fragment_pre_entry_osint, container, false);
    }

    @Override
    public void onViewCreated(@NonNull View view, @Nullable Bundle savedInstanceState) {
        super.onViewCreated(view, savedInstanceState);

        tvSummaryBar = view.findViewById(R.id.tvPreEntrySummaryBar);
        cardNewForm = view.findViewById(R.id.cardNewPermitForm);
        llPermitsContainer = view.findViewById(R.id.llPermitsContainer);

        etNameAr = view.findViewById(R.id.etPermitNameAr);
        etNameEn = view.findViewById(R.id.etPermitNameEn);
        etPassport = view.findViewById(R.id.etPermitPassport);
        etNationalId = view.findViewById(R.id.etPermitNationalId);
        etNationality = view.findViewById(R.id.etPermitNationality);
        etGovernorate = view.findViewById(R.id.etPermitGovernorate);
        etCarrier = view.findViewById(R.id.etPermitCarrier);
        etSponsor = view.findViewById(R.id.etPermitSponsor);
        etOsintSummary = view.findViewById(R.id.etPermitOsintSummary);
        etEntryDate = view.findViewById(R.id.etPermitEntryDate);
        etSponsorPhone = view.findViewById(R.id.etPermitSponsorPhone);
        etSponsorNationalId = view.findViewById(R.id.etPermitSponsorNationalId);
        etSponsorAddress = view.findViewById(R.id.etPermitSponsorAddress);
        etNotes = view.findViewById(R.id.etPermitNotes);
        etEntryDate.setText(UnifiedRecordUtils.todayIsoDate());

        view.findViewById(R.id.btnToggleNewPermitForm).setOnClickListener(v ->
            cardNewForm.setVisibility(cardNewForm.getVisibility() == View.VISIBLE ? View.GONE : View.VISIBLE));

        view.findViewById(R.id.btnSubmitNewPermit).setOnClickListener(v -> submitStage1Entry());

        loadPermits();
    }

    private void submitStage1Entry() {
        String nameAr = getText(etNameAr);
        String passport = getText(etPassport);
        if (TextUtils.isEmpty(nameAr) || TextUtils.isEmpty(passport)) {
            Toast.makeText(requireContext(), "الاسم بالعربية ورقم الجواز حقول إلزامية", Toast.LENGTH_SHORT).show();
            return;
        }
        String nameEn = getText(etNameEn);
        String natId = getText(etNationalId);
        String nationality = getText(etNationality);
        String gov = getText(etGovernorate);
        String carrier = getText(etCarrier);
        String sponsor = getText(etSponsor);
        String sponsorPhone = getText(etSponsorPhone);
        String sponsorNatId = getText(etSponsorNationalId);
        String sponsorAddr = getText(etSponsorAddress);
        String osint = getText(etOsintSummary);
        String entryDate = UnifiedRecordUtils.resolveEntryDate(getText(etEntryDate));
        String rawNotes = getText(etNotes);

        IdentityForensicsEngine.IdAuditResult sponsorIdCheck = IdentityForensicsEngine.inspectNationalId000(sponsorNatId);
        if (sponsorIdCheck.isSuspicious000) {
            Toast.makeText(requireContext(), "تحذير أمني (الكفيل): " + sponsorIdCheck.reason, Toast.LENGTH_LONG).show();
            return;
        }

        AppDatabase.DB_EXECUTOR.execute(() -> {
            UserEntity user = RbacManager.getCurrentUserSync(requireContext());
            IdentityForensicsEngine.IdAuditResult idCheck = IdentityForensicsEngine.inspectNationalId000(natId);
            IdentityForensicsEngine.SensitiveZoneMatch zoneMatch = IdentityForensicsEngine.detectSensitiveZone(gov + " " + osint);

            int risk = 15;
            StringBuilder flags = new StringBuilder();
            if (!idCheck.isValid) {
                risk += 45;
                flags.append(idCheck.reason);
            }
            if (zoneMatch.isSensitive) {
                risk += 30;
                if (flags.length() > 0) flags.append(" | ");
                flags.append(zoneMatch.alertText);
            }

            String now = SovereignSeedManager.nowIso();
            String seq = String.valueOf(1000 + (int) (Math.random() * 8999));

            PreEntryPermitEntity entity = new PreEntryPermitEntity();
            entity.id = "pre-" + UUID.randomUUID().toString().substring(0, 10);
            entity.permitNumber = "PEP-2026-" + seq;
            entity.travelerName = nameAr;
            entity.travelerNameEn = nameEn;
            entity.passportNumber = passport;
            entity.nationalId = natId;
            entity.nationality = nationality.isEmpty() ? "غير محدد" : nationality;
            entity.destinationGovernorate = gov.isEmpty() ? "صنعاء" : gov;
            entity.entryPort = "مطار صنعاء الدولي";
            entity.carrierName = carrier.isEmpty() ? "رحلة دولية" : carrier;
            entity.expectedArrivalMs = System.currentTimeMillis() + (7L * 3600000L);
            entity.entryDate = entryDate;
            entity.localSponsorName = sponsor;
            entity.localSponsorPhone = sponsorPhone;
            entity.localSponsorNationalId = sponsorNatId;
            entity.localSponsorAddress = sponsorAddr;
            entity.sponsorName = sponsor;
            entity.sponsorPhone = sponsorPhone;
            entity.sponsorNationalId = sponsorNatId;
            entity.sponsorAddress = sponsorAddr;
            entity.osintSummary = osint;
            entity.osintRiskScore = Math.min(100, risk);
            entity.osintAdvisoryFlags = flags.toString();
            entity.approvalStage = "بانتظار_تشييك_الفرع";
            entity.enteredBy = user != null ? user.name : "موظف إدخال بيانات";
            entity.qrVerificationCode = "YEM-" + entity.permitNumber;
            String enriched = UnifiedRecordUtils.composeEnrichedAdditionalInfo(rawNotes, entity.sourceFileName, entryDate, null);
            entity.additionalInfo = enriched;
            entity.notes = enriched;
            entity.createdAt = now;
            entity.updatedAt = now;

            AppDatabase.getInstance(requireContext()).securityOperationsDao().upsertPreEntryPermit(entity);
            RbacManager.logAudit(
                requireContext(),
                user != null ? user.username : "user",
                entity.enteredBy,
                user != null ? user.role : "موظف إدخال بيانات",
                entity.entryPort,
                "إدخال إذن دخول مسبق (المرحلة 1)",
                "أذون الدخول وOSINT",
                entity.id,
                entity.permitNumber + " — " + entity.travelerName
            );

            if (!isAdded()) return;
            requireActivity().runOnUiThread(() -> {
                cardNewForm.setVisibility(View.GONE);
                clearForm();
                Toast.makeText(requireContext(), "تم تسجيل الإذن وإحالته لتشييك الفرع", Toast.LENGTH_SHORT).show();
                loadPermits();
            });
        });
    }

    private void loadPermits() {
        AppDatabase.DB_EXECUTOR.execute(() -> {
            UserEntity user = RbacManager.getCurrentUserSync(requireContext());
            boolean canBranch = RbacManager.hasPermission(user, RbacManager.PERM_BRANCH_VERIFY_OSINT);
            boolean canGov = RbacManager.hasPermission(user, RbacManager.PERM_GOVERNORATE_APPROVE);
            List<PreEntryPermitEntity> list =
                AppDatabase.getInstance(requireContext()).securityOperationsDao().getAllPreEntryPermits();

            int pendingBranch = 0;
            int pendingGov = 0;
            int approved = 0;
            int manifestAlerts = 0;
            for (PreEntryPermitEntity p : list) {
                if ("بانتظار_تشييك_الفرع".equals(p.approvalStage)) pendingBranch++;
                else if ("بانتظار_اعتماد_المحافظة".equals(p.approvalStage)) pendingGov++;
                else if ("معتمد_نهائياً".equals(p.approvalStage)) approved++;

                String mf = IdentityForensicsEngine.evaluateManifestHoursStatus(p.expectedArrivalMs, p.manifestReceivedAt);
                if (mf.contains("حرج") || mf.contains("تحذير")) manifestAlerts++;
            }

            String summary = "إجمالي الأذون: " + list.size() +
                " | تشييك فرع: " + pendingBranch +
                " | اعتماد محافظة: " + pendingGov +
                " | معتمد: " + approved +
                " | تنبيهات منفيست 6–8س: " + manifestAlerts;

            if (!isAdded()) return;
            requireActivity().runOnUiThread(() -> {
                tvSummaryBar.setText(summary);
                llPermitsContainer.removeAllViews();

                for (PreEntryPermitEntity p : list) {
                    MaterialCardView card = buildCardView();
                    LinearLayout col = buildInnerColumn();

                    TextView title = new TextView(requireContext());
                    title.setText(p.permitNumber + " — " + p.travelerName);
                    title.setTextColor(ContextCompat.getColor(requireContext(), R.color.sovereign_primary));
                    title.setTextSize(15f);
                    title.setTypeface(null, android.graphics.Typeface.BOLD);
                    col.addView(title);

                    String mfStatus = IdentityForensicsEngine.evaluateManifestHoursStatus(p.expectedArrivalMs, p.manifestReceivedAt);
                    String spLine = UnifiedRecordUtils.formatSponsorSummary(
                        p.localSponsorName != null && !p.localSponsorName.isEmpty() ? p.localSponsorName : p.sponsorName,
                        p.localSponsorPhone != null && !p.localSponsorPhone.isEmpty() ? p.localSponsorPhone : p.sponsorPhone,
                        p.localSponsorNationalId != null && !p.localSponsorNationalId.isEmpty() ? p.localSponsorNationalId : p.sponsorNationalId,
                        p.localSponsorAddress != null && !p.localSponsorAddress.isEmpty() ? p.localSponsorAddress : p.sponsorAddress
                    );
                    String extraText = p.additionalInfo != null && !p.additionalInfo.isEmpty() ? p.additionalInfo : p.notes;
                    TextView meta = new TextView(requireContext());
                    meta.setText(
                        "الجواز: " + p.passportNumber + " | الجنسية: " + p.nationality + " | الوجهة: " + p.destinationGovernorate + "\n" +
                        (p.entryDate != null && !p.entryDate.isEmpty() ? "تاريخ الإدخال: " + p.entryDate + " | " : "") +
                        "حالة الحوكمة: " + p.approvalStage.replace("_", " ") + "\n" +
                        "رادار المنفيست (6-8 ساعات): " + mfStatus + "\n" +
                        "مؤشر المخاطر الاستشاري (OSINT): " + p.osintRiskScore + "/100" +
                        (p.policeIntelRef != null && !p.policeIntelRef.isEmpty() ? " | مرجع الاستخبارات: " + p.policeIntelRef : "") +
                        (!spLine.isEmpty() ? "\nالكفيل / الضامن: " + spLine : "") +
                        (p.sourceFileName != null && !p.sourceFileName.isEmpty() ? "\nالملف المستورد: " + p.sourceFileName : "") +
                        (extraText != null && !extraText.isEmpty() ? "\nمعلومات إضافية: " + extraText : "")
                    );
                    meta.setTextColor(ContextCompat.getColor(requireContext(), R.color.sovereign_text_secondary));
                    meta.setTextSize(12f);
                    col.addView(meta);

                    if (p.osintAdvisoryFlags != null && !p.osintAdvisoryFlags.isEmpty()) {
                        TextView warn = new TextView(requireContext());
                        warn.setText("تنبيه إرشادي: " + p.osintAdvisoryFlags);
                        warn.setTextColor(ContextCompat.getColor(requireContext(), R.color.sovereign_danger));
                        warn.setTextSize(11f);
                        warn.setPadding(0, 6, 0, 0);
                        col.addView(warn);
                    }

                    // المرحلة 2: تشييك الفرع
                    if ("بانتظار_تشييك_الفرع".equals(p.approvalStage)) {
                        MaterialButton btnBranch = new MaterialButton(requireContext());
                        btnBranch.setText(canBranch ? "تشييك الفرع ورفع للمحافظة (المرحلة 2)" : "يتطلب صلاحية مسؤول فرع");
                        btnBranch.setEnabled(canBranch);
                        btnBranch.setOnClickListener(v -> performBranchVerification(p));
                        col.addView(btnBranch);
                    }

                    // المرحلة 3: اعتماد المحافظة النهائي
                    if ("بانتظار_اعتماد_المحافظة".equals(p.approvalStage)) {
                        LinearLayout row = new LinearLayout(requireContext());
                        row.setOrientation(LinearLayout.HORIZONTAL);

                        MaterialButton btnApprove = new MaterialButton(requireContext());
                        btnApprove.setText("اعتماد نهائي");
                        btnApprove.setEnabled(canGov);
                        btnApprove.setOnClickListener(v -> performGovernorateDecision(p, "معتمد_نهائياً"));

                        MaterialButton btnReject = new MaterialButton(requireContext());
                        btnReject.setText("إرجاع/رفض");
                        btnReject.setEnabled(canGov);
                        btnReject.setBackgroundColor(ContextCompat.getColor(requireContext(), R.color.sovereign_danger));
                        btnReject.setOnClickListener(v -> performGovernorateDecision(p, "مرفوض"));

                        LinearLayout.LayoutParams lp1 = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
                        lp1.setMarginEnd(dp(6));
                        row.addView(btnApprove, lp1);
                        row.addView(btnReject, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
                        col.addView(row);

                        if (!canGov) {
                            TextView locked = new TextView(requireContext());
                            locked.setText("الاعتماد النهائي محصور بصلاحية مسؤول المحافظة / مدير النظام.");
                            locked.setTextColor(ContextCompat.getColor(requireContext(), R.color.sovereign_gold_dark));
                            locked.setTextSize(11f);
                            col.addView(locked);
                        }
                    }

                    // عرض باركود QR أو استلام المنفيست
                    LinearLayout actionsRow = new LinearLayout(requireContext());
                    actionsRow.setOrientation(LinearLayout.HORIZONTAL);

                    MaterialButton btnShowQr = new MaterialButton(requireContext());
                    btnShowQr.setText("عرض باركود الإذن");
                    btnShowQr.setOnClickListener(v -> {
                        Intent i = new Intent(requireContext(), PermitQrActivity.class);
                        i.putExtra("qr_code", p.qrVerificationCode);
                        i.putExtra("qr_title", "إذن دخول مسبق — " + p.permitNumber);
                        i.putExtra("qr_details", p.travelerName + " (" + p.passportNumber + ")\nالحالة: " + p.approvalStage);
                        startActivity(i);
                    });
                    actionsRow.addView(btnShowQr);
                    col.addView(actionsRow);

                    card.addView(col);
                    llPermitsContainer.addView(card);
                }
            });
        });
    }

    private void performBranchVerification(PreEntryPermitEntity p) {
        AppDatabase.DB_EXECUTOR.execute(() -> {
            UserEntity user = RbacManager.getCurrentUserSync(requireContext());
            if (!RbacManager.hasPermission(user, RbacManager.PERM_BRANCH_VERIFY_OSINT)) return;
            String now = SovereignSeedManager.nowIso();
            p.approvalStage = "بانتظار_اعتماد_المحافظة";
            p.branchCheckedBy = user != null ? user.name : "مسؤول فرع";
            p.branchRecommendation = "تم الفحص والتشييك الميداني";
            if (p.policeIntelRef == null || p.policeIntelRef.isEmpty()) {
                p.policeIntelRef = "PI-2026-" + (1000 + (int) (Math.random() * 8999));
            }
            p.updatedAt = now;
            AppDatabase.getInstance(requireContext()).securityOperationsDao().upsertPreEntryPermit(p);
            RbacManager.logAudit(requireContext(), user != null ? user.username : "branch",
                p.branchCheckedBy, user != null ? user.role : "مسؤول فرع",
                p.entryPort, "تشييك الفرع (المرحلة 2)", "أذون الدخول وOSINT", p.id, p.permitNumber);
            if (!isAdded()) return;
            requireActivity().runOnUiThread(() -> {
                Toast.makeText(requireContext(), "تم التشييك ورفع الملف لمسؤول المحافظة", Toast.LENGTH_SHORT).show();
                loadPermits();
            });
        });
    }

    private void performGovernorateDecision(PreEntryPermitEntity p, String newStage) {
        AppDatabase.DB_EXECUTOR.execute(() -> {
            UserEntity user = RbacManager.getCurrentUserSync(requireContext());
            if (!RbacManager.hasPermission(user, RbacManager.PERM_GOVERNORATE_APPROVE)) return;
            String now = SovereignSeedManager.nowIso();
            p.approvalStage = newStage;
            p.governorateApprovedBy = user != null ? user.name : "مسؤول محافظة";
            p.decisionReason = "معتمد_نهائياً".equals(newStage) ? "اعتماد المحافظة بعد استيفاء تشييك الفرع" : "مرتجع/مرفوض بقرار المحافظة";
            p.updatedAt = now;
            AppDatabase.getInstance(requireContext()).securityOperationsDao().upsertPreEntryPermit(p);
            RbacManager.logAudit(requireContext(), user != null ? user.username : "governorate",
                p.governorateApprovedBy, user != null ? user.role : "مسؤول محافظة",
                p.destinationGovernorate, "قرار المحافظة: " + newStage, "أذون الدخول وOSINT", p.id, p.permitNumber);
            if (!isAdded()) return;
            requireActivity().runOnUiThread(() -> {
                Toast.makeText(requireContext(), "تم اعتماد قرار المحافظة (" + newStage.replace("_", " ") + ")", Toast.LENGTH_SHORT).show();
                loadPermits();
            });
        });
    }

    private void clearForm() {
        etNameAr.setText("");
        etNameEn.setText("");
        etPassport.setText("");
        etNationalId.setText("");
        etNationality.setText("");
        etGovernorate.setText("");
        etCarrier.setText("");
        etSponsor.setText("");
        etSponsorPhone.setText("");
        etSponsorNationalId.setText("");
        etSponsorAddress.setText("");
        etOsintSummary.setText("");
        etNotes.setText("");
        etEntryDate.setText(UnifiedRecordUtils.todayIsoDate());
    }

    private String getText(TextInputEditText et) {
        return et.getText() == null ? "" : et.getText().toString().trim();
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
