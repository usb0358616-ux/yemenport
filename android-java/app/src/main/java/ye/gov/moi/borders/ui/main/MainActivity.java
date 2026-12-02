package ye.gov.moi.borders.ui.main;

import android.content.Intent;
import android.os.Bundle;
import android.view.MenuItem;
import android.view.View;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.view.GravityCompat;
import androidx.drawerlayout.widget.DrawerLayout;
import androidx.fragment.app.Fragment;

import com.google.android.material.navigation.NavigationView;

import ye.gov.moi.borders.R;
import ye.gov.moi.borders.data.AppDatabase;
import ye.gov.moi.borders.data.entity.UserEntity;
import ye.gov.moi.borders.engine.RbacManager;
import ye.gov.moi.borders.ui.auth.LoginActivity;
import ye.gov.moi.borders.ui.brain.SmartBrainFragment;
import ye.gov.moi.borders.ui.imports.UnifiedImportActivity;
import ye.gov.moi.borders.ui.mofa.MofaVisasFragment;
import ye.gov.moi.borders.ui.modules.DocumentRegistryFragment;
import ye.gov.moi.borders.ui.modules.MovementsFragment;
import ye.gov.moi.borders.ui.modules.ReportsFragment;
import ye.gov.moi.borders.ui.modules.SovereignModulesFragment;
import ye.gov.moi.borders.ui.security.FieldQrScannerFragment;
import ye.gov.moi.borders.ui.security.ForensicsShiftsFragment;
import ye.gov.moi.borders.ui.security.PreEntryOsintFragment;
import ye.gov.moi.borders.ui.security.SponsorHotelCardFragment;
import ye.gov.moi.borders.ui.security.SystemGuideFragment;
import ye.gov.moi.borders.ui.settings.SettingsFragment;
import ye.gov.moi.borders.ui.settings.StatisticsFragment;
import ye.gov.moi.borders.ui.travelers.TravelersFragment;

public class MainActivity extends AppCompatActivity implements NavigationView.OnNavigationItemSelectedListener {

    private DrawerLayout drawerLayout;
    private NavigationView navigationView;
    private TextView tvHeaderScreenTitle;
    private TextView tvHeaderUserRole;
    private TextView tvWatchlistAlertBar;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);

        drawerLayout = findViewById(R.id.drawerLayout);
        navigationView = findViewById(R.id.navigationView);
        tvHeaderScreenTitle = findViewById(R.id.tvHeaderScreenTitle);
        tvHeaderUserRole = findViewById(R.id.tvHeaderUserRole);
        tvWatchlistAlertBar = findViewById(R.id.tvWatchlistAlertBar);

        findViewById(R.id.btnOpenDrawer).setOnClickListener(v -> drawerLayout.openDrawer(GravityCompat.START));
        findViewById(R.id.btnQuickImportTop).setOnClickListener(v ->
            startActivity(new Intent(this, UnifiedImportActivity.class)));

        navigationView.setNavigationItemSelectedListener(this);

        loadUserSessionAndAlerts();

        if (savedInstanceState == null) {
            switchFragment(new TravelersFragment(), getString(R.string.nav_travelers));
            navigationView.setCheckedItem(R.id.nav_travelers);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        loadUserSessionAndAlerts();
    }

    private void loadUserSessionAndAlerts() {
        AppDatabase.DB_EXECUTOR.execute(() -> {
            UserEntity user = RbacManager.getCurrentUserSync(this);
            if (user == null) {
                runOnUiThread(() -> {
                    startActivity(new Intent(this, LoginActivity.class));
                    finish();
                });
                return;
            }
            int openReports = AppDatabase.getInstance(this).modulesDao().countOpenReports();
            int bannedCount = AppDatabase.getInstance(this).travelerDao().countBanned();

            runOnUiThread(() -> {
                tvHeaderUserRole.setText(user.name + " • " + user.role);
                View headerView = navigationView.getHeaderView(0);
                if (headerView != null) {
                    TextView navName = headerView.findViewById(R.id.tvNavUserName);
                    TextView navPort = headerView.findViewById(R.id.tvNavUserPort);
                    if (navName != null) navName.setText(user.name + " (" + user.role + ")");
                    if (navPort != null) navPort.setText(user.portOrDepartment);
                }
                if (openReports > 0 || bannedCount > 0) {
                    tvWatchlistAlertBar.setVisibility(View.VISIBLE);
                    tvWatchlistAlertBar.setText("تنبيه أمني: " + openReports + " بلاغ ضبط نشط | " + bannedCount + " مسافر ممنوع من السفر");
                } else {
                    tvWatchlistAlertBar.setVisibility(View.GONE);
                }
            });
        });
    }

    public void switchFragment(Fragment fragment, String title) {
        tvHeaderScreenTitle.setText(title);
        getSupportFragmentManager()
            .beginTransaction()
            .replace(R.id.fragmentContainer, fragment)
            .commit();
    }

    @Override
    public boolean onNavigationItemSelected(@NonNull MenuItem item) {
        int id = item.getItemId();
        drawerLayout.closeDrawer(GravityCompat.START);

        if (id == R.id.nav_travelers) {
            switchFragment(new TravelersFragment(), getString(R.string.nav_travelers));
        } else if (id == R.id.nav_unified_import) {
            startActivity(new Intent(this, UnifiedImportActivity.class));
        } else if (id == R.id.nav_smart_brain) {
            switchFragment(new SmartBrainFragment(), getString(R.string.nav_smart_brain));
        } else if (id == R.id.nav_mofa) {
            switchFragment(new MofaVisasFragment(), getString(R.string.nav_mofa));
        } else if (id == R.id.nav_registry) {
            switchFragment(new DocumentRegistryFragment(), getString(R.string.nav_registry));
        } else if (id == R.id.nav_modules) {
            switchFragment(new SovereignModulesFragment(), getString(R.string.nav_modules));
        } else if (id == R.id.nav_movements) {
            switchFragment(new MovementsFragment(), getString(R.string.nav_movements));
        } else if (id == R.id.nav_reports) {
            switchFragment(new ReportsFragment(), getString(R.string.nav_reports));
        } else if (id == R.id.nav_statistics) {
            switchFragment(new StatisticsFragment(), getString(R.string.nav_statistics));
        } else if (id == R.id.nav_qr_scanner) {
            switchFragment(new FieldQrScannerFragment(), getString(R.string.nav_qr_scanner));
        } else if (id == R.id.nav_pre_entry_osint) {
            switchFragment(new PreEntryOsintFragment(), getString(R.string.nav_pre_entry_osint));
        } else if (id == R.id.nav_sponsors_hotels) {
            switchFragment(new SponsorHotelCardFragment(), getString(R.string.nav_sponsors_hotels));
        } else if (id == R.id.nav_forensics_shifts) {
            switchFragment(new ForensicsShiftsFragment(), getString(R.string.nav_forensics_shifts));
        } else if (id == R.id.nav_system_guide) {
            switchFragment(new SystemGuideFragment(), getString(R.string.nav_system_guide));
        } else if (id == R.id.nav_settings) {
            switchFragment(new SettingsFragment(), getString(R.string.nav_settings));
        } else if (id == R.id.nav_logout) {
            RbacManager.logout(this);
            Intent i = new Intent(this, LoginActivity.class);
            i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
            startActivity(i);
            finish();
        }
        return true;
    }

    @Override
    public void onBackPressed() {
        if (drawerLayout.isDrawerOpen(GravityCompat.START)) {
            drawerLayout.closeDrawer(GravityCompat.START);
        } else {
            super.onBackPressed();
        }
    }
}
