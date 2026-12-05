package ye.gov.moi.borders.ui.travelers;

import android.app.AlertDialog;
import android.content.Intent;
import android.os.Bundle;
import android.text.Editable;
import android.text.TextWatcher;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.TextView;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.fragment.app.Fragment;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;

import com.google.android.material.textfield.TextInputEditText;

import java.util.List;
import java.util.Locale;
import java.util.UUID;

import ye.gov.moi.borders.R;
import ye.gov.moi.borders.data.AppDatabase;
import ye.gov.moi.borders.data.SovereignSeedManager;
import ye.gov.moi.borders.data.entity.TravelerEntity;
import ye.gov.moi.borders.data.entity.UserEntity;
import ye.gov.moi.borders.engine.IdentityForensicsEngine;
import ye.gov.moi.borders.engine.NameSanitizer;
import ye.gov.moi.borders.engine.RbacManager;
import ye.gov.moi.borders.engine.UnifiedRecordUtils;
import ye.gov.moi.borders.engine.WatchlistGuard;
import ye.gov.moi.borders.ui.imports.UnifiedImportActivity;

public class TravelersFragment extends Fragment {

    private static final int PAGE_SIZE = 50;
    private int currentOffset = 0;
    private String currentQuery = "";
    private String currentAllowedFilter = "";

    private TravelersAdapter adapter;
    private TextView tvTotal, tvAllowed, tvBanned, tvEmpty;
    private Button btnLoadMore, btnFilterBanned;

    @Nullable
    @Override
    public View onCreateView(@NonNull LayoutInflater inflater, @Nullable ViewGroup container, @Nullable Bundle savedInstanceState) {
        return inflater.inflate(R.layout.fragment_travelers, container, false);
    }

    @Override
    public void onViewCreated(@NonNull View view, @Nullable Bundle savedInstanceState) {
        super.onViewCreated(view, savedInstanceState);

        tvTotal = view.findViewById(R.id.tvKpiTotalTravelers);
        tvAllowed = view.findViewById(R.id.tvKpiAllowedTravelers);
        tvBanned = view.findViewById(R.id.tvKpiBannedTravelers);
        tvEmpty = view.findViewById(R.id.tvTravelersEmpty);
        btnLoadMore = view.findViewById(R.id.btnLoadMoreTravelers);
        btnFilterBanned = view.findViewById(R.id.btnFilterBanned);

        RecyclerView rv = view.findViewById(R.id.rvTravelers);
        rv.setLayoutManager(new LinearLayoutManager(requireContext()));
        adapter = new TravelersAdapter(traveler -> {
            Intent i = new Intent(requireContext(), TravelerDetailActivity.class);
            i.putExtra("traveler_id", traveler.id);
            startActivity(i);
        });
        rv.setAdapter(adapter);

        TextInputEditText etSearch = view.findViewById(R.id.etSearchTravelers);
        etSearch.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int start, int count, int after) {}
            @Override public void onTextChanged(CharSequence s, int start, int before, int count) {}
            @Override
            public void afterTextChanged(Editable s) {
                currentQuery = s == null ? "" : s.toString().trim();
                reloadFirstPage();
            }
        });

        view.findViewById(R.id.btnAddTraveler).setOnClickListener(v -> showAddTravelerDialog());
        view.findViewById(R.id.btnOcrTraveler).setOnClickListener(v ->
            startActivity(new Intent(requireContext(), UnifiedImportActivity.class)));

        btnFilterBanned.setOnClickListener(v -> {
            currentAllowedFilter = "لا".equals(currentAllowedFilter) ? "" : "لا";
            btnFilterBanned.setText("لا".equals(currentAllowedFilter) ? "عرض الكل" : "الممنوعون");
            reloadFirstPage();
        });

        btnLoadMore.setOnClickListener(v -> loadNextPage());

        reloadFirstPage();
    }

    @Override
    public void onResume() {
        super.onResume();
        reloadFirstPage();
    }

    private void reloadFirstPage() {
        currentOffset = 0;
        loadPage(true);
    }

    private void loadNextPage() {
        loadPage(false);
    }

    private void loadPage(boolean reset) {
        if (!isAdded()) return;
        AppDatabase.DB_EXECUTOR.execute(() -> {
            AppDatabase db = AppDatabase.getInstance(requireContext());
            int total = db.travelerDao().countTotal();
            int allowed = db.travelerDao().countAllowed();
            int banned = db.travelerDao().countBanned();

            List<TravelerEntity> page = db.travelerDao().searchPage(
                currentQuery, currentAllowedFilter, "", PAGE_SIZE, currentOffset);

            if (!isAdded()) return;
            requireActivity().runOnUiThread(() -> {
                tvTotal.setText(String.valueOf(total));
                tvAllowed.setText(String.valueOf(allowed));
                tvBanned.setText(String.valueOf(banned));

                if (reset) {
                    adapter.setItems(page);
                } else {
                    adapter.appendItems(page);
                }
                currentOffset += page.size();
                btnLoadMore.setVisibility(page.size() >= PAGE_SIZE ? View.VISIBLE : View.GONE);
                tvEmpty.setVisibility(adapter.getItemCount() == 0 ? View.VISIBLE : View.GONE);
            });
        });
    }

    private void showAddTravelerDialog() {
        View form = LayoutInflater.from(requireContext()).inflate(R.layout.dialog_traveler_form, null);
        TextInputEditText etName = form.findViewById(R.id.etFormFullName);
        TextInputEditText etPass = form.findViewById(R.id.etFormPassport);
        TextInputEditText etCountry = form.findViewById(R.id.etFormCountry);
        TextInputEditText etCenter = form.findViewById(R.id.etFormCenter);
        TextInputEditText etAgency = form.findViewById(R.id.etFormAgency);
        TextInputEditText etDest = form.findViewById(R.id.etFormDestination);
        TextInputEditText etEntryDate = form.findViewById(R.id.etFormEntryDate);
        TextInputEditText etSponsorName = form.findViewById(R.id.etFormSponsorName);
        TextInputEditText etSponsorPhone = form.findViewById(R.id.etFormSponsorPhone);
        TextInputEditText etSponsorNationalId = form.findViewById(R.id.etFormSponsorNationalId);
        TextInputEditText etSponsorAddress = form.findViewById(R.id.etFormSponsorAddress);
        TextInputEditText etAdditionalInfo = form.findViewById(R.id.etFormAdditionalInfo);

        etEntryDate.setText(UnifiedRecordUtils.todayIsoDate());

        new AlertDialog.Builder(requireContext())
            .setTitle("إضافة سجل مسافر موثق")
            .setView(form)
            .setPositiveButton("حفظ", (d, w) -> {
                String rawName = etName.getText() == null ? "" : etName.getText().toString();
                String rawPass = etPass.getText() == null ? "" : etPass.getText().toString().trim();

                NameSanitizer.NameValidationResult nameRes = NameSanitizer.extractAndValidatePersonName(rawName, true);
                if (!nameRes.isValid) {
                    Toast.makeText(requireContext(), "اسم غير صالح: " + nameRes.rejectionReason, Toast.LENGTH_LONG).show();
                    return;
                }
                if (!NameSanitizer.isValidPassportOrDocNumber(rawPass)) {
                    Toast.makeText(requireContext(), "رقم الجواز/الوثيقة غير صالح أو مفقود", Toast.LENGTH_LONG).show();
                    return;
                }

                String spId = etSponsorNationalId.getText() == null ? "" : etSponsorNationalId.getText().toString().trim();
                IdentityForensicsEngine.IdAuditResult spIdCheck = IdentityForensicsEngine.inspectNationalId000(spId);
                if (spIdCheck.isSuspicious000) {
                    Toast.makeText(requireContext(), "تحذير أمني (الكفيل): " + spIdCheck.reason, Toast.LENGTH_LONG).show();
                    return;
                }

                String entryDate = UnifiedRecordUtils.resolveEntryDate(
                    etEntryDate.getText() == null ? "" : etEntryDate.getText().toString()
                );
                String rawInfo = etAdditionalInfo.getText() == null ? "" : etAdditionalInfo.getText().toString().trim();

                TravelerEntity t = new TravelerEntity();
                t.id = "trv-" + UUID.randomUUID().toString().substring(0, 12);
                t.fullName = nameRes.fullName;
                t.firstName = nameRes.firstName;
                t.secondName = nameRes.secondName;
                t.thirdName = nameRes.thirdName;
                t.fourthName = nameRes.fourthName;
                t.lastName = nameRes.lastName;
                t.idNumber = rawPass.toUpperCase(Locale.US);
                t.country = etCountry.getText() == null ? "اليمن" : etCountry.getText().toString().trim();
                t.center = etCenter.getText() == null ? "" : etCenter.getText().toString().trim();
                t.agency = etAgency.getText() == null ? "" : etAgency.getText().toString().trim();
                t.destination = etDest.getText() == null ? "" : etDest.getText().toString().trim();
                t.entryDate = entryDate;
                t.sponsorName = etSponsorName.getText() == null ? "" : etSponsorName.getText().toString().trim();
                t.sponsorPhone = etSponsorPhone.getText() == null ? "" : etSponsorPhone.getText().toString().trim();
                t.sponsorNationalId = spId;
                t.sponsorAddress = etSponsorAddress.getText() == null ? "" : etSponsorAddress.getText().toString().trim();
                t.travelAllowed = "نعم";
                t.status = "مؤشر";
                t.createdAt = SovereignSeedManager.nowIso();
                t.updatedAt = t.createdAt;

                AppDatabase.DB_EXECUTOR.execute(() -> {
                    List<WatchlistGuard.WatchlistHit> hits = WatchlistGuard.checkPersonOffline(requireContext(), t.idNumber, t.fullName);
                    String baseNotes = rawInfo;
                    if (!hits.isEmpty()) {
                        t.travelAllowed = "لا";
                        String alertNote = "تنبيه تلقائي: " + hits.get(0).level + " - " + hits.get(0).reason;
                        baseNotes = baseNotes.isEmpty() ? alertNote : (baseNotes + "\n" + alertNote);
                    }
                    t.additionalInfo = UnifiedRecordUtils.composeEnrichedAdditionalInfo(baseNotes, t.sourceFileName, t.entryDate, null);

                    AppDatabase.getInstance(requireContext()).travelerDao().upsert(t);
                    UserEntity user = RbacManager.getCurrentUserSync(requireContext());
                    if (user != null) {
                        RbacManager.logAudit(requireContext(), user.username, user.name, user.role, user.portOrDepartment,
                            "إنشاء", "المسافرين", t.id, "إضافة المسافر: " + t.fullName + " (" + t.idNumber + ")");
                    }
                    if (!isAdded()) return;
                    requireActivity().runOnUiThread(() -> {
                        if (!hits.isEmpty()) {
                            new AlertDialog.Builder(requireContext())
                                .setTitle("تحذير أمني عاجل (" + hits.get(0).level + ")")
                                .setMessage(hits.get(0).reason + "\nتم وضع المسافر قيد المنع لحين المراجعة.")
                                .setPositiveButton("حسناً", null)
                                .show();
                        } else {
                            Toast.makeText(requireContext(), "تم حفظ المسافر بنجاح", Toast.LENGTH_SHORT).show();
                        }
                        reloadFirstPage();
                    });
                });
            })
            .setNegativeButton("إلغاء", null)
            .show();
    }
}
