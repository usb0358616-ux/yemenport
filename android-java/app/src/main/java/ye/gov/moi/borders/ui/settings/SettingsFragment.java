package ye.gov.moi.borders.ui.settings;

import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.content.FileProvider;
import androidx.fragment.app.Fragment;

import java.io.File;
import java.io.InputStream;
import java.util.List;
import java.util.UUID;

import ye.gov.moi.borders.R;
import ye.gov.moi.borders.data.AppDatabase;
import ye.gov.moi.borders.data.DatabaseBackupManager;
import ye.gov.moi.borders.data.SovereignSeedManager;
import ye.gov.moi.borders.data.entity.AuditLogEntity;
import ye.gov.moi.borders.data.entity.UserEntity;
import ye.gov.moi.borders.engine.RbacManager;

public class SettingsFragment extends Fragment {

    private TextView tvDbMetrics, tvUsersAndAudit;

    private final ActivityResultLauncher<String[]> restorePicker = registerForActivityResult(
        new ActivityResultContracts.OpenDocument(),
        this::handleRestoreUri
    );

    @Nullable
    @Override
    public View onCreateView(@NonNull LayoutInflater inflater, @Nullable ViewGroup container, @Nullable Bundle savedInstanceState) {
        return inflater.inflate(R.layout.fragment_settings, container, false);
    }

    @Override
    public void onViewCreated(@NonNull View view, @Nullable Bundle savedInstanceState) {
        super.onViewCreated(view, savedInstanceState);
        tvDbMetrics = view.findViewById(R.id.tvDbMetrics);
        tvUsersAndAudit = view.findViewById(R.id.tvUsersAndAuditSummary);

        view.findViewById(R.id.btnExportBackup).setOnClickListener(v -> exportBackup());
        view.findViewById(R.id.btnRestoreBackup).setOnClickListener(v -> restorePicker.launch(new String[]{"*/*"}));
        view.findViewById(R.id.btnCheckpointWal).setOnClickListener(v -> runCheckpoint());
        view.findViewById(R.id.btnAddUser).setOnClickListener(v -> showAddUserDialog());

        refreshMetrics();
    }

    private void refreshMetrics() {
        AppDatabase.DB_EXECUTOR.execute(() -> {
            AppDatabase db = AppDatabase.getInstance(requireContext());
            long bytes = AppDatabase.getDatabaseSizeBytes(requireContext());
            double mb = bytes / (1024.0 * 1024.0);
            int totalRecords = db.travelerDao().countTotal()
                + db.mofaDao().countRequests()
                + db.mofaDao().countBeneficiaries()
                + db.modulesDao().countSeizures()
                + db.modulesDao().countReports();

            List<UserEntity> users = db.userAndAuditDao().getAllUsers();
            List<AuditLogEntity> logs = db.userAndAuditDao().getAuditLogsPage(8, 0);

            StringBuilder sb = new StringBuilder();
            sb.append("المستخدمون (").append(users.size()).append("):\n");
            for (UserEntity u : users) {
                sb.append("• ").append(u.username).append(" — ").append(u.role).append(" (").append(u.status).append(")\n");
            }
            sb.append("\nآخر سجلات التدقيق:\n");
            for (AuditLogEntity l : logs) {
                sb.append("• [").append(l.action).append("] ").append(l.officerUsername).append(": ").append(l.details).append("\n");
            }

            if (!isAdded()) return;
            requireActivity().runOnUiThread(() -> {
                tvDbMetrics.setText(String.format(java.util.Locale.US,
                    "الوضع: SQLite WAL (توسع مفتوح)\nالحجم الفعلي على القرص: %.2f ميجابايت\nإجمالي السجلات المفهرسة: %d",
                    mb, totalRecords));
                tvUsersAndAudit.setText(sb.toString());
            });
        });
    }

    private void exportBackup() {
        AppDatabase.DB_EXECUTOR.execute(() -> {
            try {
                File out = DatabaseBackupManager.exportStreamingBackup(requireContext());
                Uri uri = FileProvider.getUriForFile(requireContext(), requireContext().getPackageName() + ".fileprovider", out);
                if (!isAdded()) return;
                requireActivity().runOnUiThread(() -> {
                    Toast.makeText(requireContext(), "تم تصدير النسخة: " + out.getName(), Toast.LENGTH_LONG).show();
                    Intent share = new Intent(Intent.ACTION_SEND);
                    share.setType("application/octet-stream");
                    share.putExtra(Intent.EXTRA_STREAM, uri);
                    share.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivity(Intent.createChooser(share, "حفظ أو مشاركة النسخة الاحتياطية"));
                });
            } catch (Exception e) {
                if (isAdded()) {
                    requireActivity().runOnUiThread(() -> Toast.makeText(requireContext(), "فشل التصدير: " + e.getMessage(), Toast.LENGTH_LONG).show());
                }
            }
        });
    }

    private void handleRestoreUri(Uri uri) {
        if (uri == null) return;
        AppDatabase.DB_EXECUTOR.execute(() -> {
            try (InputStream is = requireContext().getContentResolver().openInputStream(uri)) {
                int count = DatabaseBackupManager.restoreStreamingBackup(requireContext(), is);
                if (isAdded()) {
                    requireActivity().runOnUiThread(() -> {
                        Toast.makeText(requireContext(), "تم استعادة " + count + " سجل بنجاح", Toast.LENGTH_LONG).show();
                        refreshMetrics();
                    });
                }
            } catch (Exception e) {
                if (isAdded()) {
                    requireActivity().runOnUiThread(() -> Toast.makeText(requireContext(), "فشل الاستعادة: " + e.getMessage(), Toast.LENGTH_LONG).show());
                }
            }
        });
    }

    private void runCheckpoint() {
        AppDatabase.DB_EXECUTOR.execute(() -> {
            AppDatabase.getInstance(requireContext()).checkpointWal();
            if (isAdded()) {
                requireActivity().runOnUiThread(() -> {
                    Toast.makeText(requireContext(), "تم ضغط WAL وتحديث الفهارس بنجاح", Toast.LENGTH_SHORT).show();
                    refreshMetrics();
                });
            }
        });
    }

    private void showAddUserDialog() {
        AppDatabase.DB_EXECUTOR.execute(() -> {
            UserEntity current = RbacManager.getCurrentUserSync(requireContext());
            if (!RbacManager.hasPermission(current, RbacManager.PERM_MANAGE_USERS)) {
                if (isAdded()) requireActivity().runOnUiThread(() ->
                    Toast.makeText(requireContext(), "الصلاحية محصورة بالقيادة والمشرفين", Toast.LENGTH_SHORT).show());
                return;
            }
            if (!isAdded()) return;
            requireActivity().runOnUiThread(() -> {
                LinearLayout ll = new LinearLayout(requireContext());
                ll.setOrientation(LinearLayout.VERTICAL);
                ll.setPadding(40, 20, 40, 10);

                EditText etU = new EditText(requireContext()); etU.setHint("اسم المستخدم");
                EditText etP = new EditText(requireContext()); etP.setHint("كلمة المرور");
                EditText etN = new EditText(requireContext()); etN.setHint("الاسم الكامل");
                EditText etR = new EditText(requireContext()); etR.setHint("الدور (مثال: محقق أول / ضابط)");
                ll.addView(etU); ll.addView(etP); ll.addView(etN); ll.addView(etR);

                new AlertDialog.Builder(requireContext())
                    .setTitle("إنشاء حساب مستخدم أوفلاين")
                    .setView(ll)
                    .setPositiveButton("إنشاء", (d, w) -> {
                        String u = etU.getText().toString().trim();
                        String p = etP.getText().toString();
                        String n = etN.getText().toString().trim();
                        String r = etR.getText().toString().trim();
                        if (u.isEmpty() || p.isEmpty() || n.isEmpty()) return;

                        UserEntity nu = new UserEntity();
                        nu.id = "usr-" + UUID.randomUUID().toString().substring(0, 8);
                        nu.username = u;
                        nu.passwordHash = RbacManager.hashPasswordLocal(p);
                        nu.name = n;
                        nu.role = r.isEmpty() ? "ضابط" : r;
                        nu.portOrDepartment = "المركز الرئيسي";
                        nu.status = "نشط";
                        nu.createdAt = SovereignSeedManager.nowIso();
                        nu.updatedAt = nu.createdAt;
                        AppDatabase.DB_EXECUTOR.execute(() -> {
                            AppDatabase.getInstance(requireContext()).userAndAuditDao().upsertUser(nu);
                            refreshMetrics();
                        });
                    })
                    .setNegativeButton("إلغاء", null)
                    .show();
            });
        });
    }
}
