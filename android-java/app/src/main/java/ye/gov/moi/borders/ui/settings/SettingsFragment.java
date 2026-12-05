package ye.gov.moi.borders.ui.settings;

import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.CheckBox;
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

import android.text.InputType;
import ye.gov.moi.borders.R;
import ye.gov.moi.borders.data.AppDatabase;
import ye.gov.moi.borders.data.DatabaseBackupManager;
import ye.gov.moi.borders.data.SovereignSeedManager;
import ye.gov.moi.borders.data.entity.AuditLogEntity;
import ye.gov.moi.borders.data.entity.UserEntity;
import ye.gov.moi.borders.engine.EncryptedExchangeManager;
import ye.gov.moi.borders.engine.RbacManager;

public class SettingsFragment extends Fragment {

    private TextView tvDbMetrics, tvUsersAndAudit, tvEncryptedBackupStatus;

    private final ActivityResultLauncher<String[]> restorePicker = registerForActivityResult(
        new ActivityResultContracts.OpenDocument(),
        this::handleRestoreUri
    );

    private final ActivityResultLauncher<String[]> encryptedExchangePicker = registerForActivityResult(
        new ActivityResultContracts.OpenDocument(),
        this::promptDecryptPasswordAndImport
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
        tvEncryptedBackupStatus = view.findViewById(R.id.tvEncryptedBackupStatus);

        view.findViewById(R.id.btnExportBackup).setOnClickListener(v -> exportBackup());
        view.findViewById(R.id.btnRestoreBackup).setOnClickListener(v -> restorePicker.launch(new String[]{"*/*"}));
        view.findViewById(R.id.btnCheckpointWal).setOnClickListener(v -> runCheckpoint());
        view.findViewById(R.id.btnExportEncryptedExchange).setOnClickListener(v -> promptEncryptPasswordAndExport());
        view.findViewById(R.id.btnImportEncryptedExchange).setOnClickListener(v -> encryptedExchangePicker.launch(new String[]{"application/json", "*/*"}));
        view.findViewById(R.id.btnVerifyAuditChain).setOnClickListener(v -> verifyAuditChain());
        view.findViewById(R.id.btnAddUser).setOnClickListener(v -> showAddUserDialog());
        view.findViewById(R.id.btnResetOperationalData).setOnClickListener(v -> confirmResetOperationalData());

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
                + db.modulesDao().countMigrants()
                + db.modulesDao().countRefugees()
                + db.modulesDao().countForeigners()
                + db.modulesDao().countPermits()
                + db.modulesDao().countReports()
                + db.securityOperationsDao().countPreEntryPermits()
                + db.securityOperationsDao().countSponsorCards()
                + db.securityOperationsDao().countHeldPassports();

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

            long hoursSince = EncryptedExchangeManager.getHoursSinceLastEncryptedBackup(requireContext());
            String encStatusText = hoursSince < 0
                ? "تنبيه: لم يتم أخذ نسخة تبادل مشفرة حتى الآن — يُنصح بالتصدير كل 24 ساعة."
                : (hoursSince >= 24
                    ? "تنبيه: مرت " + hoursSince + " ساعة على آخر نسخة مشفرة — يُنصح بأخذ نسخة جديدة."
                    : "تم تأمين آخر نسخة مشفرة قبل " + hoursSince + " ساعة.");

            if (!isAdded()) return;
            requireActivity().runOnUiThread(() -> {
                tvDbMetrics.setText(String.format(java.util.Locale.US,
                    "الوضع: SQLite WAL (توسع مفتوح)\nالحجم الفعلي على القرص: %.2f ميجابايت\nإجمالي السجلات المفهرسة: %d",
                    mb, totalRecords));
                if (tvEncryptedBackupStatus != null) {
                    tvEncryptedBackupStatus.setText(encStatusText);
                }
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

    private void promptEncryptPasswordAndExport() {
        EditText etPass = new EditText(requireContext());
        etPass.setHint("كلمة مرور التشفير (6 أحرف فأكثر)");
        etPass.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        int pad = (int) (18 * getResources().getDisplayMetrics().density);
        LinearLayout ll = new LinearLayout(requireContext());
        ll.setOrientation(LinearLayout.VERTICAL);
        ll.setPadding(pad, pad / 2, pad, 0);
        ll.addView(etPass);

        new AlertDialog.Builder(requireContext())
            .setTitle("تصدير حزمة تبادل مشفرة (AES-256-GCM)")
            .setView(ll)
            .setPositiveButton("تشفير وتصدير", (d, w) -> {
                String pass = etPass.getText().toString();
                AppDatabase.DB_EXECUTOR.execute(() -> {
                    try {
                        File out = EncryptedExchangeManager.exportEncryptedPackage(requireContext(), pass);
                        UserEntity u = RbacManager.getCurrentUserSync(requireContext());
                        if (u != null) {
                            RbacManager.logAudit(requireContext(), u.username, u.name, u.role, u.portOrDepartment,
                                "تصدير كشف", "الإعدادات", out.getName(), "تصدير حزمة تبادل مشفرة AES-256-GCM");
                        }
                        Uri uri = FileProvider.getUriForFile(requireContext(), requireContext().getPackageName() + ".fileprovider", out);
                        if (!isAdded()) return;
                        requireActivity().runOnUiThread(() -> {
                            refreshMetrics();
                            Toast.makeText(requireContext(), "تم التشفير والحفظ: " + out.getName(), Toast.LENGTH_LONG).show();
                            Intent share = new Intent(Intent.ACTION_SEND);
                            share.setType("application/json");
                            share.putExtra(Intent.EXTRA_STREAM, uri);
                            share.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                            startActivity(Intent.createChooser(share, "مشاركة الحزمة المشفرة (.moienc.json)"));
                        });
                    } catch (Exception e) {
                        if (isAdded()) {
                            requireActivity().runOnUiThread(() -> Toast.makeText(requireContext(), "فشل التشفير: " + e.getMessage(), Toast.LENGTH_LONG).show());
                        }
                    }
                });
            })
            .setNegativeButton("إلغاء", null)
            .show();
    }

    private void promptDecryptPasswordAndImport(Uri uri) {
        if (uri == null) return;
        EditText etPass = new EditText(requireContext());
        etPass.setHint("كلمة مرور فك التشفير");
        etPass.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        int pad = (int) (18 * getResources().getDisplayMetrics().density);
        LinearLayout ll = new LinearLayout(requireContext());
        ll.setOrientation(LinearLayout.VERTICAL);
        ll.setPadding(pad, pad / 2, pad, 0);
        ll.addView(etPass);

        new AlertDialog.Builder(requireContext())
            .setTitle("فك تشفير ودمج حزمة تبادل")
            .setView(ll)
            .setPositiveButton("فك التشفير والدمج", (d, w) -> {
                String pass = etPass.getText().toString();
                AppDatabase.DB_EXECUTOR.execute(() -> {
                    try (InputStream is = requireContext().getContentResolver().openInputStream(uri)) {
                        EncryptedExchangeManager.ImportResult res = EncryptedExchangeManager.importEncryptedPackage(requireContext(), is, pass);
                        UserEntity u = RbacManager.getCurrentUserSync(requireContext());
                        if (u != null) {
                            RbacManager.logAudit(requireContext(), u.username, u.name, u.role, u.portOrDepartment,
                                "استيراد كشف", "الإعدادات", res.sourcePlatform,
                                "دمج " + res.totalMerged + " سجل من حزمة مشفرة (" + res.sourcePlatform + ")");
                        }
                        if (isAdded()) {
                            requireActivity().runOnUiThread(() -> {
                                Toast.makeText(requireContext(),
                                    "تم فك التشفير ودمج " + res.totalMerged + " سجل (المصدر: " + res.sourcePlatform + ")",
                                    Toast.LENGTH_LONG).show();
                                refreshMetrics();
                            });
                        }
                    } catch (Exception e) {
                        if (isAdded()) {
                            requireActivity().runOnUiThread(() -> Toast.makeText(requireContext(), "فشل فك التشفير: " + e.getMessage(), Toast.LENGTH_LONG).show());
                        }
                    }
                });
            })
            .setNegativeButton("إلغاء", null)
            .show();
    }

    private void verifyAuditChain() {
        AppDatabase.DB_EXECUTOR.execute(() -> {
            RbacManager.AuditChainStatus status = RbacManager.verifyAuditLogChain(requireContext());
            if (!isAdded()) return;
            requireActivity().runOnUiThread(() -> new AlertDialog.Builder(requireContext())
                .setTitle(status.valid ? "نتيجة فحص سلسلة SHA-256" : "تحذير أمني: خلل في السلسلة")
                .setMessage(status.message + "\nإجمالي السجلات: " + status.totalChecked + "\nالسجلات الموقعة: " + status.chainedCount)
                .setPositiveButton("موافق", null)
                .show());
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

    private void confirmResetOperationalData() {
        LinearLayout ll = new LinearLayout(requireContext());
        ll.setOrientation(LinearLayout.VERTICAL);
        ll.setPadding(44, 24, 44, 12);

        TextView msg = new TextView(requireContext());
        msg.setText("سيتم تصفير جميع السجلات التشغيلية والتجريبية والبدء بقاعدة بيانات فارغة، مع الحفاظ التام على حسابات المستخدمين والمنافذ وقواعد الدماغ الأساسية.");
        msg.setTextSize(13f);
        ll.addView(msg);

        CheckBox cbAudit = new CheckBox(requireContext());
        cbAudit.setText("تضمين مسح سجل التدقيق الأمني (Audit Logs)");
        cbAudit.setChecked(false);
        cbAudit.setPadding(0, 16, 0, 0);
        ll.addView(cbAudit);

        new AlertDialog.Builder(requireContext())
            .setTitle("تأكيد تصفير البيانات التشغيلية")
            .setView(ll)
            .setPositiveButton("تأكيد التصفير", (d, w) -> {
                boolean includeAudit = cbAudit.isChecked();
                AppDatabase.DB_EXECUTOR.execute(() -> {
                    SovereignSeedManager.resetOperationalData(requireContext(), includeAudit);
                    UserEntity user = RbacManager.getCurrentUserSync(requireContext());
                    if (user != null) {
                        RbacManager.logAudit(
                            requireContext(), user.username, user.name, user.role, user.portOrDepartment,
                            "تصفير البيانات", "الإعدادات", "ALL",
                            includeAudit ? "تصفير شامل مع سجل التدقيق" : "تصفير البيانات التشغيلية مع إبقاء سجل التدقيق"
                        );
                    }
                    if (!isAdded()) return;
                    requireActivity().runOnUiThread(() -> {
                        Toast.makeText(requireContext(), "تم تصفير جميع البيانات المدخلة بنجاح — المنظومة جاهزة للإدخال من الصفر", Toast.LENGTH_LONG).show();
                        refreshMetrics();
                    });
                });
            })
            .setNegativeButton("إلغاء", null)
            .show();
    }
}
