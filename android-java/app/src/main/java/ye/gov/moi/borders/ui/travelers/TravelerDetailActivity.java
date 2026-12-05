package ye.gov.moi.borders.ui.travelers;

import android.os.Bundle;
import android.widget.Button;
import android.widget.TextView;
import android.widget.Toast;

import androidx.appcompat.app.AppCompatActivity;

import ye.gov.moi.borders.R;
import ye.gov.moi.borders.data.AppDatabase;
import ye.gov.moi.borders.data.SovereignSeedManager;
import ye.gov.moi.borders.data.entity.TravelerEntity;
import ye.gov.moi.borders.data.entity.UserEntity;
import ye.gov.moi.borders.engine.RbacManager;

public class TravelerDetailActivity extends AppCompatActivity {

    private String travelerId;
    private TravelerEntity currentTraveler;
    private TextView tvDetailName, tvDetailPassport, tvDetailStatusBadge, tvDetailBody;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_traveler_detail);

        travelerId = getIntent().getStringExtra("traveler_id");
        tvDetailName = findViewById(R.id.tvDetailName);
        tvDetailPassport = findViewById(R.id.tvDetailPassport);
        tvDetailStatusBadge = findViewById(R.id.tvDetailStatusBadge);
        tvDetailBody = findViewById(R.id.tvDetailBody);

        Button btnToggleBan = findViewById(R.id.btnToggleBan);
        Button btnDelete = findViewById(R.id.btnDeleteTraveler);

        btnToggleBan.setOnClickListener(v -> toggleBan());
        btnDelete.setOnClickListener(v -> deleteTraveler());

        loadTraveler();
    }

    private void loadTraveler() {
        if (travelerId == null) return;
        AppDatabase.DB_EXECUTOR.execute(() -> {
            currentTraveler = AppDatabase.getInstance(this).travelerDao().findById(travelerId);
            if (currentTraveler == null) return;
            runOnUiThread(() -> {
                tvDetailName.setText(currentTraveler.fullName);
                tvDetailPassport.setText("رقم الجواز: " + currentTraveler.idNumber + " (" + currentTraveler.idType + ")");
                boolean banned = "لا".equals(currentTraveler.travelAllowed);
                tvDetailStatusBadge.setText(banned ? "ممنوع من السفر" : "مسموح بالسفر — " + currentTraveler.status);
                tvDetailStatusBadge.setBackgroundResource(banned ? R.drawable.bg_badge_danger : R.drawable.bg_badge_emerald);

                String sponsorLine = (currentTraveler.sponsorName != null && !currentTraveler.sponsorName.isEmpty())
                    || (currentTraveler.sponsorPhone != null && !currentTraveler.sponsorPhone.isEmpty())
                    || (currentTraveler.sponsorNationalId != null && !currentTraveler.sponsorNationalId.isEmpty())
                    || (currentTraveler.sponsorAddress != null && !currentTraveler.sponsorAddress.isEmpty())
                    ? ("\nالكفيل / الضامن: " + currentTraveler.sponsorName
                        + (currentTraveler.sponsorPhone != null && !currentTraveler.sponsorPhone.isEmpty() ? " | هاتف: " + currentTraveler.sponsorPhone : "")
                        + (currentTraveler.sponsorNationalId != null && !currentTraveler.sponsorNationalId.isEmpty() ? " | هوية: " + currentTraveler.sponsorNationalId : "")
                        + (currentTraveler.sponsorAddress != null && !currentTraveler.sponsorAddress.isEmpty() ? " | عنوان: " + currentTraveler.sponsorAddress : ""))
                    : "";

                String body = "الجنسية: " + currentTraveler.country
                    + "\nتاريخ الإدخال: " + (currentTraveler.entryDate == null || currentTraveler.entryDate.isEmpty() ? "غير محدد" : currentTraveler.entryDate)
                    + "\nالمنفذ / المركز: " + currentTraveler.center
                    + "\nالوكالة / الجهة: " + currentTraveler.agency
                    + sponsorLine
                    + "\nالوجهة: " + currentTraveler.destination
                    + "\nنوع التأشيرة: " + currentTraveler.visaType
                    + "\nسبب الإرتجاع / الملاحظات: " + currentTraveler.returnReason
                    + "\nتاريخ الاستلام: " + currentTraveler.receiveDate
                    + "\nتاريخ الخروج: " + currentTraveler.exitDate
                    + (currentTraveler.sourceFileName != null && !currentTraveler.sourceFileName.isEmpty() ? "\nاسم الملف المستورد: " + currentTraveler.sourceFileName : "")
                    + "\nمعلومات إضافية:\n" + currentTraveler.additionalInfo;
                tvDetailBody.setText(body);
            });
        });
    }

    private void toggleBan() {
        if (currentTraveler == null) return;
        AppDatabase.DB_EXECUTOR.execute(() -> {
            UserEntity user = RbacManager.getCurrentUserSync(this);
            if (!RbacManager.hasPermission(user, RbacManager.PERM_APPROVE_TRAVEL_BAN)) {
                runOnUiThread(() -> Toast.makeText(this, "صلاحيتك لا تسمح باعتماد المنع من السفر", Toast.LENGTH_SHORT).show());
                return;
            }
            currentTraveler.travelAllowed = "لا".equals(currentTraveler.travelAllowed) ? "نعم" : "لا";
            currentTraveler.updatedAt = SovereignSeedManager.nowIso();
            AppDatabase.getInstance(this).travelerDao().upsert(currentTraveler);
            RbacManager.logAudit(this, user.username, user.name, user.role, user.portOrDepartment,
                "تعديل", "المسافرين", currentTraveler.id, "تغيير السماح بالسفر إلى: " + currentTraveler.travelAllowed);
            runOnUiThread(() -> {
                Toast.makeText(this, "تم تحديث حالة السماح بالسفر", Toast.LENGTH_SHORT).show();
                loadTraveler();
            });
        });
    }

    private void deleteTraveler() {
        if (currentTraveler == null) return;
        AppDatabase.DB_EXECUTOR.execute(() -> {
            UserEntity user = RbacManager.getCurrentUserSync(this);
            if (!RbacManager.hasPermission(user, RbacManager.PERM_DELETE_TRAVELER)) {
                runOnUiThread(() -> Toast.makeText(this, "صلاحية الحذف مخصصة للمشرفين فقط", Toast.LENGTH_SHORT).show());
                return;
            }
            AppDatabase.getInstance(this).travelerDao().deleteById(currentTraveler.id);
            RbacManager.logAudit(this, user.username, user.name, user.role, user.portOrDepartment,
                "حذف", "المسافرين", currentTraveler.id, "حذف سجل المسافر: " + currentTraveler.fullName);
            runOnUiThread(() -> {
                Toast.makeText(this, "تم حذف السجل", Toast.LENGTH_SHORT).show();
                finish();
            });
        });
    }
}
