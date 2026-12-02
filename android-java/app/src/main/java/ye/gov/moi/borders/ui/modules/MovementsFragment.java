package ye.gov.moi.borders.ui.modules;

import android.app.AlertDialog;
import android.os.Bundle;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.fragment.app.Fragment;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import ye.gov.moi.borders.R;
import ye.gov.moi.borders.data.AppDatabase;
import ye.gov.moi.borders.data.SovereignSeedManager;
import ye.gov.moi.borders.data.entity.MovementEntity;
import ye.gov.moi.borders.engine.IdentityForensicsEngine;

public class MovementsFragment extends Fragment {

    private GenericCardAdapter adapter;
    private TextView tvEmpty;

    @Nullable
    @Override
    public View onCreateView(@NonNull LayoutInflater inflater, @Nullable ViewGroup container, @Nullable Bundle savedInstanceState) {
        return inflater.inflate(R.layout.fragment_list_with_add, container, false);
    }

    @Override
    public void onViewCreated(@NonNull View view, @Nullable Bundle savedInstanceState) {
        super.onViewCreated(view, savedInstanceState);
        ((TextView) view.findViewById(R.id.tvListTitle)).setText("حركة الأطقم والدوريات الميدانية");
        view.findViewById(R.id.btnListAdd).setOnClickListener(v -> showAddMovementDialog());

        tvEmpty = view.findViewById(R.id.tvListEmpty);
        RecyclerView rv = view.findViewById(R.id.rvGenericList);
        rv.setLayoutManager(new LinearLayoutManager(requireContext()));
        adapter = new GenericCardAdapter(item -> {
            if (item.payload instanceof MovementEntity) {
                MovementEntity m = (MovementEntity) item.payload;
                m.status = "خروج".equals(m.status) ? "عودة" : "خروج";
                m.actualReturnTime = SovereignSeedManager.nowIso();
                AppDatabase.DB_EXECUTOR.execute(() -> {
                    AppDatabase.getInstance(requireContext()).modulesDao().upsertMovement(m);
                    loadMovements();
                });
            }
        });
        rv.setAdapter(adapter);
        loadMovements();
    }

    private void loadMovements() {
        AppDatabase.DB_EXECUTOR.execute(() -> {
            List<MovementEntity> list = AppDatabase.getInstance(requireContext()).modulesDao().getMovements(100, 0);
            List<GenericCardAdapter.CardItem> items = new ArrayList<>();
            for (MovementEntity m : list) {
                items.add(new GenericCardAdapter.CardItem(
                    m.id, m.type + " (" + m.plateNumber + ") — " + m.driverName, m.status,
                    "المهمة: " + m.mission + " • الأفراد: " + m.personnelCount, m
                ));
            }
            if (!isAdded()) return;
            requireActivity().runOnUiThread(() -> {
                adapter.setItems(items);
                tvEmpty.setVisibility(items.isEmpty() ? View.VISIBLE : View.GONE);
            });
        });
    }

    private void showAddMovementDialog() {
        ScrollView scrollView = new ScrollView(requireContext());
        LinearLayout ll = new LinearLayout(requireContext());
        ll.setOrientation(LinearLayout.VERTICAL);
        ll.setPadding(40, 20, 40, 10);
        scrollView.addView(ll);

        EditText etPlate = new EditText(requireContext()); etPlate.setHint("رقم اللوحة / الطقم");
        EditText etDriver = new EditText(requireContext()); etDriver.setHint("اسم السائق / قائد الدورية");
        EditText etMission = new EditText(requireContext()); etMission.setHint("المهمة وخط السير");
        EditText etNatId = new EditText(requireContext()); etNatId.setHint("الرقم الوطني / الهوية (كاشف 000)");
        EditText etPhone = new EditText(requireContext()); etPhone.setHint("رقم الهاتف");
        EditText etGov = new EditText(requireContext()); etGov.setHint("المحافظة");
        EditText etPort = new EditText(requireContext()); etPort.setHint("المنفذ / المركز");
        EditText etOfficer = new EditText(requireContext()); etOfficer.setHint("الضابط المسؤول / المأمر");
        EditText etNotes = new EditText(requireContext()); etNotes.setHint("ملاحظات عامة موحدة");

        ll.addView(etPlate); ll.addView(etDriver); ll.addView(etMission);
        ll.addView(etNatId); ll.addView(etPhone); ll.addView(etGov);
        ll.addView(etPort); ll.addView(etOfficer); ll.addView(etNotes);

        new AlertDialog.Builder(requireContext())
            .setTitle("تسجيل حركة طقم / دورية")
            .setView(scrollView)
            .setPositiveButton("تسجيل خروج", (d, w) -> {
                String natId = etNatId.getText().toString().trim();
                IdentityForensicsEngine.IdAuditResult idCheck = IdentityForensicsEngine.inspectNationalId000(natId);
                if (idCheck.isSuspicious000) {
                    Toast.makeText(requireContext(), "تحذير أمني: " + idCheck.reason, Toast.LENGTH_LONG).show();
                    return;
                }
                String now = SovereignSeedManager.nowIso();
                MovementEntity m = new MovementEntity();
                m.id = "mov-" + UUID.randomUUID().toString().substring(0, 8);
                m.plateNumber = etPlate.getText().toString().trim();
                m.driverName = etDriver.getText().toString().trim();
                m.mission = etMission.getText().toString().trim();
                m.nationalId = natId;
                m.phone = etPhone.getText().toString().trim();
                m.governorate = etGov.getText().toString().trim();
                m.portName = etPort.getText().toString().trim();
                m.investigatingOfficer = etOfficer.getText().toString().trim();
                m.notes = etNotes.getText().toString().trim();
                m.departureTime = now;
                m.status = "خروج";
                m.createdAt = now;
                m.updatedAt = now;
                AppDatabase.DB_EXECUTOR.execute(() -> {
                    AppDatabase.getInstance(requireContext()).modulesDao().upsertMovement(m);
                    loadMovements();
                });
            })
            .setNegativeButton("إلغاء", null)
            .show();
    }
}
