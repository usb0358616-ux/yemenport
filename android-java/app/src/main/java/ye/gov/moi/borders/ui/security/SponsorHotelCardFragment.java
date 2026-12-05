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
import ye.gov.moi.borders.data.dao.SecurityOperationsDao;
import ye.gov.moi.borders.data.entity.HeldPassportEntity;
import ye.gov.moi.borders.data.entity.SponsorAndCardEntity;
import ye.gov.moi.borders.data.entity.UserEntity;
import ye.gov.moi.borders.engine.IdentityForensicsEngine;
import ye.gov.moi.borders.engine.RbacManager;
import ye.gov.moi.borders.engine.UnifiedRecordUtils;
import ye.gov.moi.borders.ui.modules.PermitQrActivity;

/**
 * وحدة الضامن المحلي + مهلة إخطار الفنادق 24 ساعة + بطاقة الهوية QR (بديل حجز الجواز)
 * + سجل تسوية ملف +400 جواز محتجز متراكم.
 */
public class SponsorHotelCardFragment extends Fragment {

    private boolean showHeldMode = false;
    private TextView tvStatsLine;
    private MaterialCardView cardNewSponsorForm;
    private LinearLayout llContainer;

    private TextInputEditText etTravelerName, etPassport, etNationality,
        etSponsorName, etSponsorId, etSponsorPhone, etSponsorAddress,
        etHotel, etDepositYer, etEntryDate, etNotes;

    @Nullable
    @Override
    public View onCreateView(@NonNull LayoutInflater inflater, @Nullable ViewGroup container, @Nullable Bundle savedInstanceState) {
        return inflater.inflate(R.layout.fragment_sponsor_hotel_card, container, false);
    }

    @Override
    public void onViewCreated(@NonNull View view, @Nullable Bundle savedInstanceState) {
        super.onViewCreated(view, savedInstanceState);

        tvStatsLine = view.findViewById(R.id.tvSponsorStatsLine);
        cardNewSponsorForm = view.findViewById(R.id.cardNewSponsorForm);
        llContainer = view.findViewById(R.id.llSponsorContainer);

        etTravelerName = view.findViewById(R.id.etSpTravelerName);
        etPassport = view.findViewById(R.id.etSpPassport);
        etNationality = view.findViewById(R.id.etSpNationality);
        etSponsorName = view.findViewById(R.id.etSpSponsorName);
        etSponsorId = view.findViewById(R.id.etSpSponsorId);
        etSponsorPhone = view.findViewById(R.id.etSpSponsorPhone);
        etSponsorAddress = view.findViewById(R.id.etSpSponsorAddress);
        etHotel = view.findViewById(R.id.etSpHotel);
        etDepositYer = view.findViewById(R.id.etSpDepositYer);
        etEntryDate = view.findViewById(R.id.etSpEntryDate);
        etNotes = view.findViewById(R.id.etSpNotes);
        etEntryDate.setText(UnifiedRecordUtils.todayIsoDate());

        view.findViewById(R.id.btnModeSponsors).setOnClickListener(v -> {
            showHeldMode = false;
            refreshView();
        });
        view.findViewById(R.id.btnModeHeldPassports).setOnClickListener(v -> {
            showHeldMode = true;
            refreshView();
        });
        view.findViewById(R.id.btnToggleNewSponsorCard).setOnClickListener(v ->
            cardNewSponsorForm.setVisibility(cardNewSponsorForm.getVisibility() == View.VISIBLE ? View.GONE : View.VISIBLE));
        view.findViewById(R.id.btnSaveSponsorCard).setOnClickListener(v -> createSponsorCard());

        refreshView();
    }

    private void createSponsorCard() {
        String traveler = getText(etTravelerName);
        String passport = getText(etPassport);
        String sponsorName = getText(etSponsorName);
        String sponsorId = getText(etSponsorId);
        String sponsorPhone = getText(etSponsorPhone);

        if (TextUtils.isEmpty(traveler) || TextUtils.isEmpty(passport) ||
            TextUtils.isEmpty(sponsorName) || TextUtils.isEmpty(sponsorId)) {
            Toast.makeText(requireContext(), "يرجى إكمال بيانات الوافد والضامن والرقم الوطني", Toast.LENGTH_SHORT).show();
            return;
        }

        // منع رقم الضامن الوهمي 000 أو ناقص الطول مباشرة
        IdentityForensicsEngine.IdAuditResult idCheck = IdentityForensicsEngine.inspectNationalId000(sponsorId);
        if (!idCheck.isValid) {
            Toast.makeText(requireContext(), "مرفوض أمنياً: " + idCheck.reason, Toast.LENGTH_LONG).show();
            return;
        }

        String nat = getText(etNationality);
        String hotel = getText(etHotel);
        String sponsorAddr = getText(etSponsorAddress);
        String entryDate = UnifiedRecordUtils.resolveEntryDate(getText(etEntryDate));
        String rawNotes = getText(etNotes);
        long deposit = 50000L;
        try {
            deposit = Long.parseLong(getText(etDepositYer));
        } catch (Exception ignored) {
        }
        long finalDeposit = deposit;

        AppDatabase.DB_EXECUTOR.execute(() -> {
            UserEntity user = RbacManager.getCurrentUserSync(requireContext());
            String now = SovereignSeedManager.nowIso();
            String seq = String.valueOf(1000 + (int) (Math.random() * 8999));

            SponsorAndCardEntity c = new SponsorAndCardEntity();
            c.id = "sp-" + UUID.randomUUID().toString().substring(0, 10);
            c.travelerName = traveler;
            c.passportNumber = passport;
            c.nationality = nat.isEmpty() ? "غير محدد" : nat;
            c.entryPort = user != null ? user.portOrDepartment : "مطار صنعاء الدولي";
            c.entryTimestampMs = System.currentTimeMillis();
            c.entryDate = entryDate;
            c.localSponsorName = sponsorName;
            c.localSponsorNationalId = idCheck.normalizedDigits;
            c.localSponsorPhone = sponsorPhone;
            c.localSponsorAddress = sponsorAddr;
            c.sponsorName = sponsorName;
            c.sponsorNationalId = idCheck.normalizedDigits;
            c.sponsorPhone = sponsorPhone;
            c.sponsorAddress = sponsorAddr;
            c.hotelOrLandlordName = hotel.isEmpty() ? "غير محدد بعد" : hotel;
            c.qrCardSerial = "QRC-2026-" + seq;
            c.qrCardCode = "YEM-IDQR-2026-" + seq;
            c.depositAmountYer = finalDeposit;
            c.depositStatus = "محجوز_تأمين";
            IdentityForensicsEngine.SensitiveZoneMatch zm = IdentityForensicsEngine.detectSensitiveZone(hotel + " " + sponsorAddr);
            c.sensitiveZoneAlert = zm.isSensitive ? zm.alertText : "";
            String enriched = UnifiedRecordUtils.composeEnrichedAdditionalInfo(rawNotes, c.sourceFileName, entryDate, null);
            c.additionalInfo = enriched;
            c.notes = enriched;
            c.createdAt = now;
            c.updatedAt = now;

            AppDatabase.getInstance(requireContext()).securityOperationsDao().upsertSponsorCard(c);
            RbacManager.logAudit(requireContext(),
                user != null ? user.username : "officer",
                user != null ? user.name : "ضابط",
                user != null ? user.role : "",
                c.entryPort,
                "إصدار بطاقة هوية QR وضمان مالي",
                "الضامن والفنادق 24س",
                c.id,
                c.travelerName + " — " + c.qrCardSerial
            );

            if (!isAdded()) return;
            requireActivity().runOnUiThread(() -> {
                cardNewSponsorForm.setVisibility(View.GONE);
                etTravelerName.setText("");
                etPassport.setText("");
                etSponsorName.setText("");
                etSponsorId.setText("");
                etSponsorPhone.setText("");
                etSponsorAddress.setText("");
                etNotes.setText("");
                etEntryDate.setText(UnifiedRecordUtils.todayIsoDate());
                Toast.makeText(requireContext(), "تم إصدار بطاقة QR (" + c.qrCardSerial + ") بنجاح", Toast.LENGTH_SHORT).show();
                refreshView();
            });
        });
    }

    private void refreshView() {
        AppDatabase.DB_EXECUTOR.execute(() -> {
            SecurityOperationsDao dao = AppDatabase.getInstance(requireContext()).securityOperationsDao();
            List<SponsorAndCardEntity> cards = dao.getAllSponsorCards();
            List<HeldPassportEntity> held = dao.getAllHeldPassports();

            int overdue24 = 0;
            for (SponsorAndCardEntity c : cards) {
                if (IdentityForensicsEngine.isHotel24hOverdue(c.entryTimestampMs, c.hotelNotifiedAt)) overdue24++;
            }
            int openHeld = 0;
            for (HeldPassportEntity h : held) {
                if ("محتجز_قديم".equals(h.settlementStatus)) openHeld++;
            }

            String stats = "بطاقات QR النشطة: " + cards.size() +
                " | تأخير فندق >24س: " + overdue24 +
                " | ملف الجوازات المحتجزة المتبقي: " + openHeld + " / " + held.size();

            if (!isAdded()) return;
            requireActivity().runOnUiThread(() -> {
                tvStatsLine.setText(stats);
                llContainer.removeAllViews();
                if (!showHeldMode) renderSponsorCards(cards);
                else renderHeldPassports(held);
            });
        });
    }

    private void renderSponsorCards(List<SponsorAndCardEntity> cards) {
        for (SponsorAndCardEntity c : cards) {
            MaterialCardView card = buildCardView();
            LinearLayout col = buildInnerColumn();

            boolean overdue = IdentityForensicsEngine.isHotel24hOverdue(c.entryTimestampMs, c.hotelNotifiedAt);
            boolean has000 = IdentityForensicsEngine.inspectNationalId000(c.localSponsorNationalId).isSuspicious000;

            TextView title = new TextView(requireContext());
            title.setText(c.travelerName + " — " + c.qrCardSerial);
            title.setTextColor(ContextCompat.getColor(requireContext(), R.color.sovereign_primary));
            title.setTextSize(15f);
            title.setTypeface(null, android.graphics.Typeface.BOLD);
            col.addView(title);

            String extraInfo = c.additionalInfo != null && !c.additionalInfo.isEmpty() ? c.additionalInfo : c.notes;
            String spAddr = c.localSponsorAddress != null && !c.localSponsorAddress.isEmpty() ? c.localSponsorAddress : c.sponsorAddress;
            TextView details = new TextView(requireContext());
            details.setText(
                "الجواز: " + c.passportNumber + " (" + c.nationality + ")" +
                (c.entryDate != null && !c.entryDate.isEmpty() ? " | تاريخ الإدخال: " + c.entryDate : "") + "\n" +
                "الضامن: " + c.localSponsorName + " (هوية: " + c.localSponsorNationalId + " | " + c.localSponsorPhone +
                (spAddr != null && !spAddr.isEmpty() ? " | " + spAddr : "") + ")\n" +
                "الفندق: " + c.hotelOrLandlordName + " | التأمين: " + c.depositAmountYer + " ر.ي (" + c.depositStatus.replace("_", " ") + ")\n" +
                "إخطار الفندق (24س): " + (c.hotelNotifiedAt != null && !c.hotelNotifiedAt.isEmpty() ? "تم الإخطار" : (overdue ? "متأخر > 24 ساعة!" : "بانتظار الإخطار")) +
                (extraInfo != null && !extraInfo.isEmpty() ? "\nمعلومات إضافية: " + extraInfo : "")
            );
            details.setTextColor(ContextCompat.getColor(requireContext(), R.color.sovereign_text_secondary));
            details.setTextSize(12f);
            col.addView(details);

            if (overdue || has000 || (c.sensitiveZoneAlert != null && !c.sensitiveZoneAlert.isEmpty())) {
                TextView warn = new TextView(requireContext());
                warn.setText((has000 ? "تحذير: هوية ضامن تبدأ بـ 000! " : "") +
                    (overdue ? "تحذير: تجاوز 24 ساعة لإخطار الفندق! " : "") +
                    (c.sensitiveZoneAlert == null ? "" : c.sensitiveZoneAlert));
                warn.setTextColor(ContextCompat.getColor(requireContext(), R.color.sovereign_danger));
                warn.setTextSize(11f);
                col.addView(warn);
            }

            LinearLayout row = new LinearLayout(requireContext());
            row.setOrientation(LinearLayout.HORIZONTAL);
            if (c.hotelNotifiedAt == null || c.hotelNotifiedAt.isEmpty()) {
                MaterialButton btnHotel = new MaterialButton(requireContext());
                btnHotel.setText("تأكيد إخطار الفندق");
                btnHotel.setOnClickListener(v -> confirmHotelNotification(c));
                LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
                lp.setMarginEnd(dp(6));
                row.addView(btnHotel, lp);
            }
            MaterialButton btnQr = new MaterialButton(requireContext());
            btnQr.setText("عرض بطاقة QR");
            btnQr.setOnClickListener(v -> {
                Intent i = new Intent(requireContext(), PermitQrActivity.class);
                i.putExtra("qr_code", c.qrCardCode);
                i.putExtra("qr_title", "بطاقة هوية QR السيادية — " + c.qrCardSerial);
                i.putExtra("qr_details", c.travelerName + " | الجواز: " + c.passportNumber + "\nالضامن: " + c.localSponsorName);
                startActivity(i);
            });
            row.addView(btnQr, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
            col.addView(row);

            card.addView(col);
            llContainer.addView(card);
        }
    }

    private void renderHeldPassports(List<HeldPassportEntity> held) {
        for (HeldPassportEntity h : held) {
            MaterialCardView card = buildCardView();
            LinearLayout col = buildInnerColumn();

            TextView title = new TextView(requireContext());
            title.setText(h.archiveNumber + " — " + h.holderName);
            title.setTextColor(ContextCompat.getColor(requireContext(), R.color.sovereign_primary));
            title.setTextSize(15f);
            title.setTypeface(null, android.graphics.Typeface.BOLD);
            col.addView(title);

            TextView meta = new TextView(requireContext());
            meta.setText(
                "الجواز: " + h.passportNumber + " (" + h.nationality + ") | المنفذ: " + h.heldAtPort + "\n" +
                "محتجز منذ: " + h.heldSinceDate + " | الحالة: " + h.settlementStatus.replace("_", " ") + "\n" +
                "السبب: " + h.reasonHeld
            );
            meta.setTextColor(ContextCompat.getColor(requireContext(), R.color.sovereign_text_secondary));
            meta.setTextSize(12f);
            col.addView(meta);

            if ("محتجز_قديم".equals(h.settlementStatus)) {
                LinearLayout row = new LinearLayout(requireContext());
                row.setOrientation(LinearLayout.HORIZONTAL);

                MaterialButton btnConvert = new MaterialButton(requireContext());
                btnConvert.setText("تحويل لبطاقة QR + ضمان");
                btnConvert.setOnClickListener(v -> settleHeld(h, "تم_الاستبدال_ببطاقة_QR"));

                MaterialButton btnPolice = new MaterialButton(requireContext());
                btnPolice.setText("إحالة لاستخبارات الشرطة");
                btnPolice.setBackgroundColor(ContextCompat.getColor(requireContext(), R.color.sovereign_gold_dark));
                btnPolice.setOnClickListener(v -> settleHeld(h, "محال_لاستخبارات_الشرطة"));

                LinearLayout.LayoutParams lp1 = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
                lp1.setMarginEnd(dp(6));
                row.addView(btnConvert, lp1);
                row.addView(btnPolice, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
                col.addView(row);
            }

            card.addView(col);
            llContainer.addView(card);
        }
    }

    private void confirmHotelNotification(SponsorAndCardEntity c) {
        AppDatabase.DB_EXECUTOR.execute(() -> {
            String now = SovereignSeedManager.nowIso();
            c.hotelNotifiedAt = now;
            c.updatedAt = now;
            AppDatabase.getInstance(requireContext()).securityOperationsDao().upsertSponsorCard(c);
            UserEntity user = RbacManager.getCurrentUserSync(requireContext());
            RbacManager.logAudit(requireContext(), user != null ? user.username : "officer",
                user != null ? user.name : "ضابط", user != null ? user.role : "",
                c.entryPort, "تأكيد إخطار الفندق (24س)", "الضامن والفنادق 24س", c.id, c.qrCardSerial);
            if (!isAdded()) return;
            requireActivity().runOnUiThread(() -> {
                Toast.makeText(requireContext(), "تم تأكيد إخطار الفندق رسمياً", Toast.LENGTH_SHORT).show();
                refreshView();
            });
        });
    }

    private void settleHeld(HeldPassportEntity h, String targetStatus) {
        AppDatabase.DB_EXECUTOR.execute(() -> {
            UserEntity user = RbacManager.getCurrentUserSync(requireContext());
            SecurityOperationsDao dao = AppDatabase.getInstance(requireContext()).securityOperationsDao();
            String now = SovereignSeedManager.nowIso();
            h.settlementStatus = targetStatus;
            h.handledBy = user != null ? user.name : "مسؤول تسوية";
            h.updatedAt = now;

            if ("تم_الاستبدال_ببطاقة_QR".equals(targetStatus)) {
                String seq = String.valueOf(2000 + (int) (Math.random() * 7999));
                SponsorAndCardEntity card = new SponsorAndCardEntity();
                card.id = "sp-" + UUID.randomUUID().toString().substring(0, 10);
                card.travelerName = h.holderName;
                card.passportNumber = h.passportNumber;
                card.nationality = h.nationality;
                card.entryPort = h.heldAtPort;
                card.entryTimestampMs = System.currentTimeMillis();
                card.localSponsorName = "تسوية ملف قديم — بانتظار استيفاء الضامن";
                card.localSponsorNationalId = "1000000000";
                card.localSponsorPhone = "770000000";
                card.hotelOrLandlordName = "محدث عند التسوية";
                card.qrCardSerial = "QRC-2026-" + seq;
                card.qrCardCode = "YEM-IDQR-2026-" + seq;
                card.depositAmountYer = 50000L;
                card.depositStatus = "محجوز_تأمين";
                card.createdAt = now;
                card.updatedAt = now;
                dao.upsertSponsorCard(card);
                h.qrCardSerial = card.qrCardSerial;
            } else {
                h.policeIntelRef = "PI-HOLD-" + (1000 + (int) (Math.random() * 8999));
            }
            dao.upsertHeldPassport(h);
            RbacManager.logAudit(requireContext(), user != null ? user.username : "officer",
                h.handledBy, user != null ? user.role : "", h.heldAtPort,
                "تسوية جواز محتجز: " + targetStatus, "تسوية +400 جواز", h.id, h.archiveNumber);

            if (!isAdded()) return;
            requireActivity().runOnUiThread(() -> {
                Toast.makeText(requireContext(), "تمت تسوية السجل (" + h.archiveNumber + ")", Toast.LENGTH_SHORT).show();
                refreshView();
            });
        });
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
