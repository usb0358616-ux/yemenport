package ye.gov.moi.borders.ui.mofa;

import android.os.Bundle;
import android.widget.TextView;

import androidx.appcompat.app.AppCompatActivity;

import java.util.List;

import ye.gov.moi.borders.R;
import ye.gov.moi.borders.data.AppDatabase;
import ye.gov.moi.borders.data.entity.MofaBeneficiaryEntity;
import ye.gov.moi.borders.data.entity.MofaCargoItemEntity;
import ye.gov.moi.borders.data.entity.MofaFlightLegEntity;
import ye.gov.moi.borders.data.entity.MofaVisaRequestEntity;

public class MofaDossierActivity extends AppCompatActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_mofa_dossier);

        String requestId = getIntent().getStringExtra("request_id");
        TextView tvTitle = findViewById(R.id.tvMofaDossierTitle);
        TextView tvMeta = findViewById(R.id.tvMofaDossierMeta);
        TextView tvLegs = findViewById(R.id.tvLegsList);
        TextView tvBen = findViewById(R.id.tvBeneficiariesList);
        TextView tvCargo = findViewById(R.id.tvCargoList);

        if (requestId == null) return;
        AppDatabase.DB_EXECUTOR.execute(() -> {
            AppDatabase db = AppDatabase.getInstance(this);
            MofaVisaRequestEntity req = db.mofaDao().findRequestById(requestId);
            List<MofaFlightLegEntity> legs = db.mofaDao().getLegsForRequest(requestId);
            List<MofaBeneficiaryEntity> bens = db.mofaDao().getBeneficiariesForRequest(requestId);
            List<MofaCargoItemEntity> cargo = db.mofaDao().getCargoForRequest(requestId);

            runOnUiThread(() -> {
                if (req != null) {
                    tvTitle.setText(req.memoNumber + " — " + req.requestType);
                    tvMeta.setText("الجهة: " + req.organization
                        + "\nالطائرة / النداء: " + req.aircraftType + " (" + req.callSign + ")"
                        + "\nالمسار: " + req.route
                        + "\nالتوجيه: " + req.mofaDirective);
                }

                StringBuilder lb = new StringBuilder();
                for (MofaFlightLegEntity l : legs) {
                    lb.append("• ").append(l.legName).append(" | ETD ").append(l.etdLocal).append(" -> ETA ").append(l.etaLocal).append("\n");
                }
                tvLegs.setText(lb.length() == 0 ? "لا توجد قطاعات مسجلة" : lb.toString());

                StringBuilder bb = new StringBuilder();
                for (MofaBeneficiaryEntity b : bens) {
                    bb.append("• ").append(b.fullName).append(" [").append(b.passportNumber).append("] - ").append(b.nationality).append(" (").append(b.agencyName).append(")\n");
                }
                tvBen.setText(bb.length() == 0 ? "لا يوجد ركاب" : bb.toString());

                StringBuilder cb = new StringBuilder();
                for (MofaCargoItemEntity c : cargo) {
                    cb.append("• ").append(c.description).append(" | ").append(c.packsCount).append(" طرد / ").append(c.weightKg).append(" كجم | ").append(c.awbNumber).append("\n");
                }
                tvCargo.setText(cb.length() == 0 ? "لا توجد شحنات بضائع" : cb.toString());
            });
        });
    }
}
