package ye.gov.moi.borders.ui.auth;

import android.content.Intent;
import android.os.Bundle;
import android.view.View;
import android.widget.Button;
import android.widget.TextView;

import androidx.appcompat.app.AppCompatActivity;

import com.google.android.material.textfield.TextInputEditText;

import ye.gov.moi.borders.R;
import ye.gov.moi.borders.data.AppDatabase;
import ye.gov.moi.borders.data.SovereignSeedManager;
import ye.gov.moi.borders.data.entity.UserEntity;
import ye.gov.moi.borders.engine.RbacManager;
import ye.gov.moi.borders.ui.main.MainActivity;

/**
 * الواجهة الرئيسية للتطبيق: تسجيل الدخول السيادي الأوفلاين
 */
public class LoginActivity extends AppCompatActivity {

    private TextInputEditText etUsername;
    private TextInputEditText etPassword;
    private TextView tvLoginError;
    private TextView tvDbHealthFooter;
    private Button btnLogin;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_login);

        etUsername = findViewById(R.id.etUsername);
        etPassword = findViewById(R.id.etPassword);
        tvLoginError = findViewById(R.id.tvLoginError);
        tvDbHealthFooter = findViewById(R.id.tvDbHealthFooter);
        btnLogin = findViewById(R.id.btnLogin);

        // تهيئة قاعدة البيانات والحسابات الافتراضية في الخلفية
        AppDatabase.DB_EXECUTOR.execute(() -> {
            SovereignSeedManager.seedIfNeeded(this);
            int usersCount = AppDatabase.getInstance(this).userAndAuditDao().countUsers();
            int travelersCount = AppDatabase.getInstance(this).travelerDao().countTotal();
            runOnUiThread(() -> tvDbHealthFooter.setText(
                "SQLite WAL أوفلاين جاهز — الحسابات: " + usersCount + " | المسافرون: " + travelersCount
            ));
        });

        btnLogin.setOnClickListener(v -> attemptLogin());

        findViewById(R.id.btnQuickAdmin).setOnClickListener(v -> quickFillAndLogin("admin"));
        findViewById(R.id.btnQuickSupervisor).setOnClickListener(v -> quickFillAndLogin("supervisor"));
        findViewById(R.id.btnQuickOfficer).setOnClickListener(v -> quickFillAndLogin("officer"));
        findViewById(R.id.btnQuickUser).setOnClickListener(v -> quickFillAndLogin("user"));
        findViewById(R.id.btnQuickBranch).setOnClickListener(v -> quickFillAndLogin("branch"));
        findViewById(R.id.btnQuickGovernorate).setOnClickListener(v -> quickFillAndLogin("governorate"));
    }

    private void quickFillAndLogin(String username) {
        etUsername.setText(username);
        etPassword.setText("123456");
        attemptLogin();
    }

    private void attemptLogin() {
        String u = etUsername.getText() == null ? "" : etUsername.getText().toString().trim();
        String p = etPassword.getText() == null ? "" : etPassword.getText().toString();
        tvLoginError.setVisibility(View.GONE);
        btnLogin.setEnabled(false);

        AppDatabase.DB_EXECUTOR.execute(() -> {
            RbacManager.AuthResult res = RbacManager.authenticateSync(this, u, p);
            runOnUiThread(() -> {
                btnLogin.setEnabled(true);
                if (res.success && res.user != null) {
                    openMainDashboard(res.user);
                } else {
                    tvLoginError.setText(res.error);
                    tvLoginError.setVisibility(View.VISIBLE);
                }
            });
        });
    }

    private void openMainDashboard(UserEntity user) {
        Intent intent = new Intent(this, MainActivity.class);
        intent.putExtra("username", user.username);
        startActivity(intent);
        finish();
    }
}
