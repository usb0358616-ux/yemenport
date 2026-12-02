package ye.gov.moi.borders.ui.settings;

import android.content.Intent;
import android.os.Bundle;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.fragment.app.Fragment;

import ye.gov.moi.borders.R;
import ye.gov.moi.borders.data.AppDatabase;

public class StatisticsFragment extends Fragment {

    private String lastSummaryText = "";

    @Nullable
    @Override
    public View onCreateView(@NonNull LayoutInflater inflater, @Nullable ViewGroup container, @Nullable Bundle savedInstanceState) {
        return inflater.inflate(R.layout.fragment_statistics, container, false);
    }

    @Override
    public void onViewCreated(@NonNull View view, @Nullable Bundle savedInstanceState) {
        super.onViewCreated(view, savedInstanceState);

        TextView tvStats = view.findViewById(R.id.tvStatsBody);
        view.findViewById(R.id.btnShareMonthlyReport).setOnClickListener(v -> {
            Intent share = new Intent(Intent.ACTION_SEND);
            share.setType("text/plain");
            share.putExtra(Intent.EXTRA_SUBJECT, "التقرير الشهري الموحد — الرقابة الحدودية");
            share.putExtra(Intent.EXTRA_TEXT, lastSummaryText);
            startActivity(Intent.createChooser(share, "مشاركة التقرير الرسمي"));
        });

        AppDatabase.DB_EXECUTOR.execute(() -> {
            AppDatabase db = AppDatabase.getInstance(requireContext());
            int totalTrv = db.travelerDao().countTotal();
            int allowed = db.travelerDao().countAllowed();
            int banned = db.travelerDao().countBanned();
            int issued = db.travelerDao().countIssued();
            int returned = db.travelerDao().countReturned();
            int mofaReqs = db.mofaDao().countRequests();
            int mofaPax = db.mofaDao().countBeneficiaries();
            int cargo = db.mofaDao().countCargoItems();
            int seizures = db.modulesDao().countSeizures();
            int migrants = db.modulesDao().countMigrants();
            int refugees = db.modulesDao().countRefugees();
            int foreigners = db.modulesDao().countForeigners();
            int permits = db.modulesDao().countPermits();
            int openReports = db.modulesDao().countOpenReports();
            int activeMovements = db.modulesDao().countActiveMovements();

            lastSummaryText = "التقرير الإحصائي السيادي — الإدارة العامة للرقابة والمنافذ الحدودية\n"
                + "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n"
                + "• إجمالي المسافرين: " + totalTrv + "\n"
                + "• المسموح بالسفر: " + allowed + " | الممنوعون: " + banned + "\n"
                + "• التأشيرات: مؤشر (" + issued + ") | مرتجع (" + returned + ")\n"
                + "• مذكرات الخارجية والرحلات: " + mofaReqs + " (ركاب: " + mofaPax + " | شحنات: " + cargo + ")\n"
                + "• محاضر المضبوطات: " + seizures + "\n"
                + "• المهاجرون: " + migrants + " | اللاجئون: " + refugees + " | الوافدون: " + foreigners + "\n"
                + "• تصاريح التنقل: " + permits + " | البلاغات النشطة: " + openReports + "\n"
                + "• الدوريات في الميدان حالياً: " + activeMovements;

            if (!isAdded()) return;
            requireActivity().runOnUiThread(() -> tvStats.setText(lastSummaryText));
        });
    }
}
