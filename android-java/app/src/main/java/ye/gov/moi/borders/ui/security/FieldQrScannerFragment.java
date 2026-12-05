package ye.gov.moi.borders.ui.security;

import android.Manifest;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.os.Bundle;
import android.text.TextUtils;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.Spinner;
import android.widget.TextView;
import android.widget.Toast;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.Fragment;

import com.google.android.material.card.MaterialCardView;
import com.google.android.material.textfield.TextInputEditText;
import com.google.zxing.BarcodeFormat;
import com.google.zxing.common.BitMatrix;
import com.google.zxing.qrcode.QRCodeWriter;
import com.journeyapps.barcodescanner.ScanContract;
import com.journeyapps.barcodescanner.ScanOptions;

import java.util.List;
import java.util.UUID;

import ye.gov.moi.borders.R;
import ye.gov.moi.borders.data.AppDatabase;
import ye.gov.moi.borders.data.SovereignSeedManager;
import ye.gov.moi.borders.data.dao.SecurityOperationsDao;
import ye.gov.moi.borders.data.entity.PreEntryPermitEntity;
import ye.gov.moi.borders.data.entity.QrCheckpointEventEntity;
import ye.gov.moi.borders.data.entity.SponsorAndCardEntity;
import ye.gov.moi.borders.data.entity.UserEntity;
import ye.gov.moi.borders.engine.IdentityForensicsEngine;
import ye.gov.moi.borders.engine.RbacManager;

/**
 * ماسح QR الميداني ونقاط التتبع والمغادرة واسترداد التأمين (أوفلاين 100%)
 */
public class FieldQrScannerFragment extends Fragment {

    private static final String[] CHECKPOINTS = {
        "مطار صنعاء الدولي — الصالة الدولية (صنعاء)",
        "نقطة يسلح الأمنية — مدخل العاصمة (صنعاء)",
        "نقطة عبس — الطريق الحدودي (حجة)",
        "نقطة عيدنة — النطاق الحساس (الحديدة)",
        "منفذ حرض البري — الشريط الحدودي (حجة)",
        "منفذ البقع البري — قطاع صعدة (صعدة)",
        "منفذ الوديعة البري — بوابة المغادرة (حضرموت)",
        "منفذ شحن البري — قطاع المهرة (المهرة)",
        "نقطة باب المندب — الساحل الغربي (تعز)"
    };

    private TextInputEditText etQrCodeInput;
    private TextInputEditText etQrNotes;
    private Spinner spinnerCheckpoint;
    private MaterialCardView cardVerifiedResult;
    private TextView tvSensitiveBanner;
    private TextView tvSubjectSummary;
    private ImageView ivQrBitmap;
    private LinearLayout llEventsContainer;

    private String verifiedQrCode = "";
    private String verifiedSubjectType = "";
    private String verifiedSubjectName = "";
    private String verifiedDocNumber = "";
    private SponsorAndCardEntity matchedCard = null;
    private PreEntryPermitEntity matchedPermit = null;

    private final ActivityResultLauncher<ScanOptions> qrCameraLauncher =
        registerForActivityResult(new ScanContract(), result -> {
            if (result.getContents() != null && !result.getContents().trim().isEmpty()) {
                String scanned = result.getContents().trim();
                etQrCodeInput.setText(scanned);
                lookupQrCode(scanned);
            }
        });

    private final ActivityResultLauncher<String> cameraPermissionLauncher =
        registerForActivityResult(new ActivityResultContracts.RequestPermission(), granted -> {
            if (granted) {
                launchQrCamera();
            } else if (isAdded()) {
                Toast.makeText(
                    requireContext(),
                    "يلزم منح صلاحية الكاميرا لمسح باركود الهوية وإذن الدخول ميدانياً",
                    Toast.LENGTH_LONG
                ).show();
            }
        });

    private void launchQrCamera() {
        ScanOptions opts = new ScanOptions();
        opts.setPrompt("وجّه الكاميرا نحو باركود بطاقة الهوية أو إذن الدخول المسبق");
        opts.setBeepEnabled(true);
        opts.setOrientationLocked(false);
        opts.setDesiredBarcodeFormats(ScanOptions.QR_CODE);
        qrCameraLauncher.launch(opts);
    }

    @Nullable
    @Override
    public View onCreateView(@NonNull LayoutInflater inflater, @Nullable ViewGroup container, @Nullable Bundle savedInstanceState) {
        return inflater.inflate(R.layout.fragment_field_qr_scanner, container, false);
    }

    @Override
    public void onViewCreated(@NonNull View view, @Nullable Bundle savedInstanceState) {
        super.onViewCreated(view, savedInstanceState);

        etQrCodeInput = view.findViewById(R.id.etQrCodeInput);
        etQrNotes = view.findViewById(R.id.etQrNotes);
        spinnerCheckpoint = view.findViewById(R.id.spinnerCheckpoint);
        cardVerifiedResult = view.findViewById(R.id.cardQrVerifiedResult);
        tvSensitiveBanner = view.findViewById(R.id.tvSensitiveZoneBanner);
        tvSubjectSummary = view.findViewById(R.id.tvQrSubjectSummary);
        ivQrBitmap = view.findViewById(R.id.ivVerifiedQrBitmap);
        llEventsContainer = view.findViewById(R.id.llQrEventsContainer);

        ArrayAdapter<String> cpAdapter = new ArrayAdapter<>(requireContext(),
            android.R.layout.simple_spinner_dropdown_item, CHECKPOINTS);
        spinnerCheckpoint.setAdapter(cpAdapter);

        view.findViewById(R.id.btnScanQrCamera).setOnClickListener(v -> {
            if (ContextCompat.checkSelfPermission(requireContext(), Manifest.permission.CAMERA)
                    == PackageManager.PERMISSION_GRANTED) {
                launchQrCamera();
            } else {
                cameraPermissionLauncher.launch(Manifest.permission.CAMERA);
            }
        });

        view.findViewById(R.id.btnLookupQr).setOnClickListener(v -> {
            String code = etQrCodeInput.getText() == null ? "" : etQrCodeInput.getText().toString().trim();
            lookupQrCode(code);
        });

        view.findViewById(R.id.btnQuickCardQr).setOnClickListener(v -> {
            etQrCodeInput.setText("YEM-IDQR-2026-0001");
            lookupQrCode("YEM-IDQR-2026-0001");
        });

        view.findViewById(R.id.btnQuickPermitQr).setOnClickListener(v -> {
            etQrCodeInput.setText("YEM-PEP-2026-0001");
            lookupQrCode("YEM-PEP-2026-0001");
        });

        view.findViewById(R.id.btnRecordCheckpointPass).setOnClickListener(v ->
            recordCheckpointEvent("مرور_نقطة"));

        view.findViewById(R.id.btnCloseDepartureQr).setOnClickListener(v ->
            recordCheckpointEvent("مغادرة_واسترداد_تأمين"));

        loadRecentEvents();
        if (!SovereignSeedManager.isCleanSlateMode(requireContext())) {
            lookupQrCode("YEM-IDQR-2026-0001");
        }
    }

    private void lookupQrCode(String rawCode) {
        if (TextUtils.isEmpty(rawCode)) {
            Toast.makeText(requireContext(), "يرجى إدخال رمز QR أو رقم الجواز أولاً", Toast.LENGTH_SHORT).show();
            return;
        }

        AppDatabase.DB_EXECUTOR.execute(() -> {
            SecurityOperationsDao dao = AppDatabase.getInstance(requireContext()).securityOperationsDao();
            SponsorAndCardEntity card = dao.findSponsorCardByCode(rawCode);
            PreEntryPermitEntity permit = dao.findPreEntryByCode(rawCode);

            if (!isAdded()) return;
            requireActivity().runOnUiThread(() -> {
                matchedCard = card;
                matchedPermit = permit;
                if (card == null && permit == null) {
                    cardVerifiedResult.setVisibility(View.VISIBLE);
                    verifiedQrCode = rawCode;
                    verifiedSubjectType = "بطاقة_هوية_QR";
                    verifiedSubjectName = "غير مطابق في القاعدة المحلية";
                    verifiedDocNumber = rawCode;
                    tvSubjectSummary.setText("تحذير أمني: الرمز (" + rawCode + ") غير موجود في قاعدة بطاقات الضمان أو الأذونات المسبقة المحلية.");
                    tvSensitiveBanner.setVisibility(View.VISIBLE);
                    tvSensitiveBanner.setText("تنبيه: وثيقة غير مسجلة محلياً — يرجى التحقق الميداني أو المزامنة.");
                    renderQrBitmap(rawCode);
                    return;
                }

                cardVerifiedResult.setVisibility(View.VISIBLE);
                String selectedCheckpoint = String.valueOf(spinnerCheckpoint.getSelectedItem());
                IdentityForensicsEngine.SensitiveZoneMatch zoneMatch =
                    IdentityForensicsEngine.detectSensitiveZone(selectedCheckpoint);

                if (card != null) {
                    verifiedQrCode = card.qrCardCode;
                    verifiedSubjectType = "بطاقة_هوية_QR";
                    verifiedSubjectName = card.travelerName;
                    verifiedDocNumber = card.passportNumber;
                    tvSubjectSummary.setText(
                        "بطاقة هوية QR معتمدة (" + card.qrCardSerial + ")\n" +
                        "الوافد: " + card.travelerName + " (" + card.nationality + ")\n" +
                        "رقم الجواز: " + card.passportNumber + "\n" +
                        "الضامن: " + card.localSponsorName + " • " + card.localSponsorPhone + "\n" +
                        "الفندق/المقر: " + card.hotelOrLandlordName + "\n" +
                        "الضمان المالي: " + card.depositAmountYer + " ر.ي — الحالة: " + card.depositStatus
                    );
                    if (zoneMatch.isSensitive || (card.sensitiveZoneAlert != null && !card.sensitiveZoneAlert.isEmpty())) {
                        tvSensitiveBanner.setVisibility(View.VISIBLE);
                        tvSensitiveBanner.setText(zoneMatch.isSensitive ? zoneMatch.alertText : card.sensitiveZoneAlert);
                    } else {
                        tvSensitiveBanner.setVisibility(View.GONE);
                    }
                } else {
                    verifiedQrCode = permit.qrVerificationCode;
                    verifiedSubjectType = "إذن_دخول_مسبق";
                    verifiedSubjectName = permit.travelerName;
                    verifiedDocNumber = permit.passportNumber;
                    tvSubjectSummary.setText(
                        "إذن دخول مسبق (" + permit.permitNumber + ")\n" +
                        "المسافر: " + permit.travelerName + " (" + permit.nationality + ")\n" +
                        "رقم الجواز: " + permit.passportNumber + " | المنفذ: " + permit.entryPort + "\n" +
                        "حالة الحوكمة الثلاثية: " + permit.approvalStage + "\n" +
                        "مرجع استخبارات الشرطة: " + (permit.policeIntelRef.isEmpty() ? "غير مرفق بعد" : permit.policeIntelRef)
                    );
                    if (zoneMatch.isSensitive || (permit.osintAdvisoryFlags != null && !permit.osintAdvisoryFlags.isEmpty())) {
                        tvSensitiveBanner.setVisibility(View.VISIBLE);
                        tvSensitiveBanner.setText(zoneMatch.isSensitive ? zoneMatch.alertText : permit.osintAdvisoryFlags);
                    } else {
                        tvSensitiveBanner.setVisibility(View.GONE);
                    }
                }
                renderQrBitmap(verifiedQrCode);
            });
        });
    }

    private void renderQrBitmap(String payload) {
        try {
            QRCodeWriter writer = new QRCodeWriter();
            BitMatrix matrix = writer.encode(payload, BarcodeFormat.QR_CODE, 360, 360);
            Bitmap bmp = Bitmap.createBitmap(360, 360, Bitmap.Config.RGB_565);
            for (int x = 0; x < 360; x++) {
                for (int y = 0; y < 360; y++) {
                    bmp.setPixel(x, y, matrix.get(x, y) ? Color.rgb(21, 61, 122) : Color.WHITE);
                }
            }
            ivQrBitmap.setImageBitmap(bmp);
        } catch (Exception ignored) {
        }
    }

    private void recordCheckpointEvent(String eventType) {
        if (TextUtils.isEmpty(verifiedQrCode)) {
            Toast.makeText(requireContext(), "قم بفحص الرمز أولاً قبل التوثيق", Toast.LENGTH_SHORT).show();
            return;
        }
        String checkpoint = String.valueOf(spinnerCheckpoint.getSelectedItem());
        String notes = etQrNotes.getText() == null ? "" : etQrNotes.getText().toString().trim();

        AppDatabase.DB_EXECUTOR.execute(() -> {
            UserEntity user = RbacManager.getCurrentUserSync(requireContext());
            if (!RbacManager.hasPermission(user, RbacManager.PERM_SCAN_FIELD_QR)) {
                if (isAdded()) {
                    requireActivity().runOnUiThread(() ->
                        Toast.makeText(requireContext(), "ليست لديك صلاحية المسح والتوثيق الميداني", Toast.LENGTH_SHORT).show());
                }
                return;
            }

            IdentityForensicsEngine.SensitiveZoneMatch zm =
                IdentityForensicsEngine.detectSensitiveZone(checkpoint);
            String gov = extractGovFromCheckpoint(checkpoint);
            String now = SovereignSeedManager.nowIso();

            QrCheckpointEventEntity ev = new QrCheckpointEventEntity();
            ev.id = "qr-" + UUID.randomUUID().toString().substring(0, 10);
            ev.qrCode = verifiedQrCode;
            ev.subjectType = verifiedSubjectType;
            ev.subjectName = verifiedSubjectName;
            ev.passportOrDocNumber = verifiedDocNumber;
            ev.eventType = eventType;
            ev.checkpointName = checkpoint;
            ev.governorate = gov;
            ev.sensitiveZoneAlert = zm.isSensitive ? zm.alertText : "";
            ev.officerName = user != null ? user.name : "ضابط مناوب";
            ev.officerRole = user != null ? user.role : "ضابط";
            ev.timestamp = now;
            ev.notes = notes;

            SecurityOperationsDao dao = AppDatabase.getInstance(requireContext()).securityOperationsDao();
            dao.insertQrEvent(ev);

            boolean refunded = false;
            if ("مغادرة_واسترداد_تأمين".equals(eventType) && matchedCard != null) {
                matchedCard.depositStatus = "مسترد_عند_المغادرة";
                matchedCard.departureClosedAt = now;
                matchedCard.updatedAt = now;
                dao.upsertSponsorCard(matchedCard);
                refunded = true;
            }

            RbacManager.logAudit(
                requireContext(),
                user != null ? user.username : "officer",
                ev.officerName,
                ev.officerRole,
                checkpoint,
                "مغادرة_واسترداد_تأمين".equals(eventType) ? "إغلاق باركود المغادرة" : "توثيق نقطة مرور QR",
                "ماسح QR الميداني",
                ev.id,
                ev.subjectName + " (" + ev.qrCode + ")" + (refunded ? " — تم استرداد التأمين المالي" : "")
            );

            boolean finalRefunded = refunded;
            if (!isAdded()) return;
            requireActivity().runOnUiThread(() -> {
                Toast.makeText(
                    requireContext(),
                    finalRefunded
                        ? "تم إغلاق المغادرة وتحويل الضمان إلى (مسترد عند المغادرة)"
                        : "تم توثيق مرور النقطة الميدانية بنجاح",
                    Toast.LENGTH_LONG
                ).show();
                etQrNotes.setText("");
                lookupQrCode(verifiedQrCode);
                loadRecentEvents();
            });
        });
    }

    private String extractGovFromCheckpoint(String cp) {
        if (cp.contains("حجة")) return "حجة";
        if (cp.contains("الحديدة")) return "الحديدة";
        if (cp.contains("صعدة")) return "صعدة";
        if (cp.contains("حضرموت")) return "حضرموت";
        if (cp.contains("المهرة")) return "المهرة";
        if (cp.contains("تعز")) return "تعز";
        return "صنعاء";
    }

    private void loadRecentEvents() {
        AppDatabase.DB_EXECUTOR.execute(() -> {
            List<QrCheckpointEventEntity> events =
                AppDatabase.getInstance(requireContext()).securityOperationsDao().getRecentQrEvents();
            if (!isAdded()) return;
            requireActivity().runOnUiThread(() -> {
                llEventsContainer.removeAllViews();
                if (events.isEmpty()) {
                    TextView tv = new TextView(requireContext());
                    tv.setText("لا توجد حركات QR مسجلة بعد.");
                    tv.setTextColor(ContextCompat.getColor(requireContext(), R.color.sovereign_text_muted));
                    llEventsContainer.addView(tv);
                    return;
                }
                for (QrCheckpointEventEntity ev : events) {
                    MaterialCardView card = buildCardView();
                    LinearLayout inner = buildInnerColumn();

                    TextView title = new TextView(requireContext());
                    title.setText(ev.subjectName + "  [" + ev.eventType.replace("_", " ") + "]");
                    title.setTextColor(ContextCompat.getColor(requireContext(),
                        "مغادرة_واسترداد_تأمين".equals(ev.eventType) ? R.color.sovereign_emerald : R.color.sovereign_primary));
                    title.setTextSize(14f);
                    title.setTypeface(null, android.graphics.Typeface.BOLD);
                    inner.addView(title);

                    TextView sub = new TextView(requireContext());
                    sub.setText(
                        "النقطة: " + ev.checkpointName + "\n" +
                        "الرمز: " + ev.qrCode + " | الضابط: " + ev.officerName + "\n" +
                        "الوقت: " + ev.timestamp
                    );
                    sub.setTextColor(ContextCompat.getColor(requireContext(), R.color.sovereign_text_secondary));
                    sub.setTextSize(12f);
                    inner.addView(sub);

                    if (ev.sensitiveZoneAlert != null && !ev.sensitiveZoneAlert.isEmpty()) {
                        TextView alert = new TextView(requireContext());
                        alert.setText(ev.sensitiveZoneAlert);
                        alert.setTextColor(ContextCompat.getColor(requireContext(), R.color.sovereign_danger));
                        alert.setTextSize(11f);
                        alert.setPadding(0, 6, 0, 0);
                        inner.addView(alert);
                    }

                    card.addView(inner);
                    llEventsContainer.addView(card);
                }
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
