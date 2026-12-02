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
import ye.gov.moi.borders.data.entity.ReportEntity;
import ye.gov.moi.borders.engine.IdentityForensicsEngine;

public class ReportsFragment extends Fragment {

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
        ((TextView) view.findViewById(R.id.tvListTitle)).setText("بلاغات الضبط والتعميمات الأمنية");
        view.findViewById(R.id.btnListAdd).setOnClickListener(v -> showAddReportDialog());

        tvEmpty = view.findViewById(R.id.tvListEmpty);
        RecyclerView rv = view.findViewById(R.id.rvGenericList);
        rv.setLayoutManager(new LinearLayoutManager(requireContext()));
        adapter = new GenericCardAdapter(null);
        rv.setAdapter(adapter);
        loadReports();
    }

    private void loadReports() {
        AppDatabase.DB_EXECUTOR.execute(() -> {
            List<ReportEntity> list = AppDatabase.getInstance(requireContext()).modulesDao().getReports(100, 0);
            List<GenericCardAdapter.CardItem> items = new ArrayList<>();
            for (ReportEntity r : list) {
                items.add(new GenericCardAdapter.CardItem(
                    r.id, r.title, r.priority,
                    r.autoNumber + " • " + r.status + " • " + r.description, r
                ));
            }
            if (!isAdded()) return;
            requireActivity().runOnUiThread(() -> {
                adapter.setItems(items);
                tvEmpty.setVisibility(items.isEmpty() ? View.VISIBLE : View.GONE);
            });
        });
    }

    private void showAddReportDialog() {
        ScrollView scrollView = new ScrollView(requireContext());
        LinearLayout ll = new LinearLayout(requireContext());
        ll.setOrientation(LinearLayout.VERTICAL);
        ll.setPadding(40, 20, 40, 10);
        scrollView.addView(ll);

        EditText etTitle = new EditText(requireContext()); etTitle.setHint("عنوان البلاغ / التعميم *");
        EditText etPass = new EditText(requireContext()); etPass.setHint("رقم الجواز / الوثيقة (اختياري للمباينة)");
        EditText etName = new EditText(requireContext()); etName.setHint("اسم المعني / المطلوب (اختياري)");
        EditText etNatId = new EditText(requireContext()); etNatId.setHint("الرقم الوطني / الهوية (كاشف 000)");
        EditText etNat = new EditText(requireContext()); etNat.setHint("الجنسية");
        EditText etPhone = new EditText(requireContext()); etPhone.setHint("رقم الهاتف");
        EditText etGov = new EditText(requireContext()); etGov.setHint("المحافظة");
        EditText etPort = new EditText(requireContext()); etPort.setHint("المنفذ / المركز");
        EditText etOfficer = new EditText(requireContext()); etOfficer.setHint("الضابط المسؤول");
        EditText etDesc = new EditText(requireContext()); etDesc.setHint("التفاصيل والإجراءات");
        EditText etNotes = new EditText(requireContext()); etNotes.setHint("ملاحظات عامة موحدة");

        ll.addView(etTitle); ll.addView(etPass); ll.addView(etName);
        ll.addView(etNatId); ll.addView(etNat); ll.addView(etPhone);
        ll.addView(etGov); ll.addView(etPort); ll.addView(etOfficer);
        ll.addView(etDesc); ll.addView(etNotes);

        new AlertDialog.Builder(requireContext())
            .setTitle("إنشاء بلاغ ضبط / تعميم أمني موحد")
            .setView(scrollView)
            .setPositiveButton("إصدار البلاغ", (d, w) -> {
                String natId = etNatId.getText().toString().trim();
                IdentityForensicsEngine.IdAuditResult idCheck = IdentityForensicsEngine.inspectNationalId000(natId);
                if (idCheck.isSuspicious000) {
                    Toast.makeText(requireContext(), "تحذير أمني: " + idCheck.reason, Toast.LENGTH_LONG).show();
                    return;
                }
                String now = SovereignSeedManager.nowIso();
                ReportEntity r = new ReportEntity();
                r.id = "rpt-" + UUID.randomUUID().toString().substring(0, 8);
                r.autoNumber = "بلاغ-" + (1000 + (int)(Math.random() * 8999));
                r.title = etTitle.getText().toString().trim();
                r.suspectPassportNumber = etPass.getText().toString().trim().toUpperCase();
                r.suspectFullName = etName.getText().toString().trim();
                r.nationalId = natId;
                r.nationality = etNat.getText().toString().trim();
                r.phone = etPhone.getText().toString().trim();
                r.governorate = etGov.getText().toString().trim();
                r.portName = etPort.getText().toString().trim();
                r.investigatingOfficer = etOfficer.getText().toString().trim();
                r.description = etDesc.getText().toString().trim();
                r.notes = etNotes.getText().toString().trim();
                r.priority = "سري وعاجل";
                r.status = "جديد";
                r.reportDate = now.substring(0, 10);
                r.createdAt = now;
                r.updatedAt = now;
                AppDatabase.DB_EXECUTOR.execute(() -> {
                    AppDatabase.getInstance(requireContext()).modulesDao().upsertReport(r);
                    loadReports();
                });
            })
            .setNegativeButton("إلغاء", null)
            .show();
    }
}
