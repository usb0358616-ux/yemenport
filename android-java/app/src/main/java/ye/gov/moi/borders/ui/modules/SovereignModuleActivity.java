package ye.gov.moi.borders.ui.modules;

import android.app.AlertDialog;
import android.content.Intent;
import android.os.Bundle;
import android.view.View;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import androidx.appcompat.app.AppCompatActivity;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import ye.gov.moi.borders.R;
import ye.gov.moi.borders.data.AppDatabase;
import ye.gov.moi.borders.data.SovereignSeedManager;
import ye.gov.moi.borders.data.entity.CitizenshipCaseEntity;
import ye.gov.moi.borders.data.entity.ForeignerResidentEntity;
import ye.gov.moi.borders.data.entity.MonitoredCompanyEntity;
import ye.gov.moi.borders.data.entity.MovementPermitEntity;
import ye.gov.moi.borders.data.entity.OfficialCorrespondenceEntity;
import ye.gov.moi.borders.data.entity.PassportSeizureEntity;
import ye.gov.moi.borders.data.entity.RefugeeEntity;
import ye.gov.moi.borders.data.entity.SovereignPortEntity;
import ye.gov.moi.borders.data.entity.UndocumentedMigrantEntity;
import ye.gov.moi.borders.engine.IdentityForensicsEngine;

public class SovereignModuleActivity extends AppCompatActivity {

    private String moduleKey;
    private GenericCardAdapter adapter;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_sovereign_module);

        moduleKey = getIntent().getStringExtra("module_key");
        String title = getIntent().getStringExtra("module_title");

        TextView tvTitle = findViewById(R.id.tvModuleTitle);
        tvTitle.setText(title == null ? "الوحدة السيادية" : title);

        View btnAdd = findViewById(R.id.btnModuleAdd);
        if ("ports".equals(moduleKey)) btnAdd.setVisibility(View.GONE);
        btnAdd.setOnClickListener(v -> showQuickAddDialog());

        RecyclerView rv = findViewById(R.id.rvModuleItems);
        rv.setLayoutManager(new LinearLayoutManager(this));
        adapter = new GenericCardAdapter(item -> {
            if ("permits".equals(moduleKey) || "refugees".equals(moduleKey)) {
                Intent qr = new Intent(this, PermitQrActivity.class);
                qr.putExtra("qr_code", item.badge + "|" + item.title);
                qr.putExtra("qr_title", item.title);
                qr.putExtra("qr_details", item.subtitle);
                startActivity(qr);
            }
        });
        rv.setAdapter(adapter);
        loadData();
    }

    private void loadData() {
        AppDatabase.DB_EXECUTOR.execute(() -> {
            AppDatabase db = AppDatabase.getInstance(this);
            List<GenericCardAdapter.CardItem> items = new ArrayList<>();

            switch (moduleKey == null ? "" : moduleKey) {
                case "seizures":
                    for (PassportSeizureEntity s : db.modulesDao().getSeizures(100, 0)) {
                        items.add(new GenericCardAdapter.CardItem(s.id, s.travelerName, s.status,
                            "محضر: " + s.recordNumber + " | جواز: " + s.passportNumber + " | " + s.reason, s));
                    }
                    break;
                case "migrants":
                    for (UndocumentedMigrantEntity m : db.modulesDao().getMigrants(100, 0)) {
                        items.add(new GenericCardAdapter.CardItem(m.id, m.fullName, m.deportationStatus,
                            m.fileNumber + " • " + m.nationality + " • " + m.shelterCenter, m));
                    }
                    break;
                case "refugees":
                    for (RefugeeEntity r : db.modulesDao().getRefugees(100, 0)) {
                        items.add(new GenericCardAdapter.CardItem(r.id, r.fullName, r.temporaryPermitNumber,
                            "UNHCR: " + r.unhcrNumber + " • " + r.nationality + " • " + r.permitStatus, r));
                    }
                    break;
                case "foreigners":
                    for (ForeignerResidentEntity f : db.modulesDao().getForeigners(100, 0)) {
                        items.add(new GenericCardAdapter.CardItem(f.id, f.fullName, f.residenceNumber,
                            "جواز: " + f.passportNumber + " • الكفيل: " + f.employer, f));
                    }
                    break;
                case "permits":
                    for (MovementPermitEntity p : db.modulesDao().getPermits(100, 0)) {
                        items.add(new GenericCardAdapter.CardItem(p.id, p.delegationName, p.permitCode,
                            "المسار: " + p.authorizedRoute + " • رئيس الوفد: " + p.delegationHead, p));
                    }
                    break;
                case "citizenship":
                    for (CitizenshipCaseEntity c : db.modulesDao().getCitizenshipCases(100, 0)) {
                        items.add(new GenericCardAdapter.CardItem(c.id, c.applicantName, c.status,
                            c.caseNumber + " • " + c.serviceType, c));
                    }
                    break;
                case "companies":
                    for (MonitoredCompanyEntity co : db.modulesDao().getCompanies(100, 0)) {
                        items.add(new GenericCardAdapter.CardItem(co.id, co.companyName, co.securityClearanceStatus,
                            co.licenseNumber + " • " + co.type + " • " + co.governorate, co));
                    }
                    break;
                case "correspondence":
                    for (OfficialCorrespondenceEntity cr : db.modulesDao().getCorrespondences(100, 0)) {
                        items.add(new GenericCardAdapter.CardItem(cr.id, cr.subject, cr.incomingOutgoingNumber,
                            "من: " + cr.senderEntity + " -> إلى: " + cr.recipientEntity, cr));
                    }
                    break;
                case "ports":
                    for (SovereignPortEntity po : db.modulesDao().getAllPorts()) {
                        items.add(new GenericCardAdapter.CardItem(po.id, po.name, po.code,
                            po.type + " • محافظة " + po.governorate + " • " + po.status, po));
                    }
                    break;
            }

            runOnUiThread(() -> adapter.setItems(items));
        });
    }

    private void showQuickAddDialog() {
        ScrollView scrollView = new ScrollView(this);
        LinearLayout ll = new LinearLayout(this);
        ll.setOrientation(LinearLayout.VERTICAL);
        ll.setPadding(40, 20, 40, 10);
        scrollView.addView(ll);

        EditText etPrimary = new EditText(this);
        etPrimary.setHint("الاسم الكامل / الجهة المعنية *");
        EditText etSecondary = new EditText(this);
        etSecondary.setHint("رقم الجواز / الوثيقة المرجعية");
        EditText etThird = new EditText(this);
        etThird.setHint("الجنسية / السبب التخصصي / المسار");
        EditText etNationalId = new EditText(this);
        etNationalId.setHint("الرقم الوطني / الهوية (كاشف 000)");
        EditText etPhone = new EditText(this);
        etPhone.setHint("رقم الهاتف / التواصل");
        EditText etGovernorate = new EditText(this);
        etGovernorate.setHint("المحافظة");
        EditText etPort = new EditText(this);
        etPort.setHint("المنفذ / المركز المعني");
        EditText etOfficer = new EditText(this);
        etOfficer.setHint("الضابط المسؤول / المحرر");
        EditText etNotes = new EditText(this);
        etNotes.setHint("ملاحظات عامة موحدة");

        ll.addView(etPrimary);
        ll.addView(etSecondary);
        ll.addView(etThird);
        ll.addView(etNationalId);
        ll.addView(etPhone);
        ll.addView(etGovernorate);
        ll.addView(etPort);
        ll.addView(etOfficer);
        ll.addView(etNotes);

        new AlertDialog.Builder(this)
            .setTitle("إضافة سجل موحد جديد")
            .setView(scrollView)
            .setPositiveButton("حفظ", (d, w) -> {
                String p = etPrimary.getText().toString().trim();
                String s = etSecondary.getText().toString().trim();
                String t = etThird.getText().toString().trim();
                String natId = etNationalId.getText().toString().trim();
                String phone = etPhone.getText().toString().trim();
                String gov = etGovernorate.getText().toString().trim();
                String port = etPort.getText().toString().trim();
                String officer = etOfficer.getText().toString().trim();
                String notes = etNotes.getText().toString().trim();
                if (p.isEmpty()) {
                    Toast.makeText(this, "يرجى إدخال الاسم أو العنوان الرئيسي", Toast.LENGTH_SHORT).show();
                    return;
                }

                IdentityForensicsEngine.IdAuditResult idCheck = IdentityForensicsEngine.inspectNationalId000(natId);
                if (idCheck.isSuspicious000) {
                    Toast.makeText(this, "تحذير أمني: " + idCheck.reason, Toast.LENGTH_LONG).show();
                    return;
                }

                String now = SovereignSeedManager.nowIso();
                String uid = UUID.randomUUID().toString().substring(0, 8);
                AppDatabase.DB_EXECUTOR.execute(() -> {
                    AppDatabase db = AppDatabase.getInstance(this);
                    switch (moduleKey == null ? "" : moduleKey) {
                        case "seizures":
                            PassportSeizureEntity sz = new PassportSeizureEntity();
                            sz.id = "sz-" + uid; sz.recordNumber = "محضر-" + uid;
                            sz.travelerName = p; sz.passportNumber = s; sz.reason = t;
                            sz.nationalId = natId; sz.phone = phone; sz.governorate = gov;
                            sz.portName = port; sz.seizurePort = port;
                            sz.investigatingOfficer = officer; sz.officerInCharge = officer;
                            sz.notes = notes;
                            sz.seizureDate = now.substring(0, 10); sz.createdAt = now; sz.updatedAt = now;
                            db.modulesDao().upsertSeizure(sz);
                            break;
                        case "migrants":
                            UndocumentedMigrantEntity mg = new UndocumentedMigrantEntity();
                            mg.id = "mg-" + uid; mg.fileNumber = "هجرة-" + uid;
                            mg.fullName = p; mg.apprehensionPlace = s; mg.passportOrIdNumber = s;
                            mg.nationality = t;
                            mg.nationalId = natId; mg.phone = phone; mg.governorate = gov;
                            mg.portName = port; mg.investigatingOfficer = officer; mg.notes = notes;
                            mg.createdAt = now; mg.updatedAt = now;
                            db.modulesDao().upsertMigrant(mg);
                            break;
                        case "refugees":
                            RefugeeEntity rf = new RefugeeEntity();
                            rf.id = "rf-" + uid; rf.temporaryPermitNumber = "تصريح-" + uid;
                            rf.fullName = p; rf.unhcrNumber = s; rf.passportOrIdNumber = s;
                            rf.nationality = t;
                            rf.nationalId = natId; rf.phone = phone; rf.governorate = gov;
                            rf.portName = port; rf.investigatingOfficer = officer; rf.vettingOfficer = officer;
                            rf.notes = notes;
                            rf.qrVerificationCode = rf.temporaryPermitNumber;
                            rf.createdAt = now; rf.updatedAt = now;
                            db.modulesDao().upsertRefugee(rf);
                            break;
                        case "foreigners":
                            ForeignerResidentEntity fr = new ForeignerResidentEntity();
                            fr.id = "fr-" + uid; fr.residenceNumber = "إقامة-" + uid;
                            fr.fullName = p; fr.passportNumber = s; fr.employer = t;
                            fr.nationalId = natId; fr.phone = phone; fr.governorate = gov;
                            fr.portName = port; fr.entryPort = port; fr.investigatingOfficer = officer;
                            fr.notes = notes;
                            fr.createdAt = now; fr.updatedAt = now;
                            db.modulesDao().upsertForeigner(fr);
                            break;
                        case "permits":
                            MovementPermitEntity pr = new MovementPermitEntity();
                            pr.id = "pm-" + uid; pr.permitCode = "تصريح-أمني-" + uid;
                            pr.delegationName = p; pr.authorizedRoute = s; pr.delegationHead = t;
                            pr.nationalId = natId; pr.phone = phone; pr.governorate = gov;
                            pr.portName = port; pr.investigatingOfficer = officer; pr.approvedBy = officer;
                            pr.notes = notes;
                            pr.qrVerificationCode = pr.permitCode;
                            pr.createdAt = now; pr.updatedAt = now;
                            db.modulesDao().upsertPermit(pr);
                            break;
                        case "citizenship":
                            CitizenshipCaseEntity cc = new CitizenshipCaseEntity();
                            cc.id = "cc-" + uid; cc.caseNumber = "معاملة-" + uid;
                            cc.applicantName = p; cc.applicantIdOrPassport = s;
                            cc.serviceType = t.isEmpty() ? "زواج يمني من أجنبية" : t;
                            cc.nationalId = natId; cc.phone = phone; cc.governorate = gov;
                            cc.portName = port; cc.investigatingOfficer = officer; cc.notes = notes;
                            cc.createdAt = now; cc.updatedAt = now;
                            db.modulesDao().upsertCitizenshipCase(cc);
                            break;
                        case "companies":
                            MonitoredCompanyEntity co = new MonitoredCompanyEntity();
                            co.id = "co-" + uid; co.licenseNumber = "ترخيص-" + uid;
                            co.companyName = p; co.governorate = gov.isEmpty() ? s : gov;
                            co.ownerName = t; co.nationalId = natId; co.phone = phone;
                            co.portName = port; co.investigatingOfficer = officer; co.notes = notes;
                            co.createdAt = now; co.updatedAt = now;
                            db.modulesDao().upsertCompany(co);
                            break;
                        case "correspondence":
                            OfficialCorrespondenceEntity cr = new OfficialCorrespondenceEntity();
                            cr.id = "cr-" + uid; cr.incomingOutgoingNumber = "ص-" + uid;
                            cr.subject = p; cr.recipientEntity = s;
                            cr.senderEntity = t.isEmpty() ? "الإدارة العامة للمنافذ" : t;
                            cr.fullName = p; cr.passportOrIdNumber = s;
                            cr.nationalId = natId; cr.phone = phone; cr.governorate = gov;
                            cr.portName = port; cr.investigatingOfficer = officer; cr.signatoryName = officer;
                            cr.notes = notes;
                            cr.gregorianDate = now.substring(0, 10); cr.createdAt = now; cr.updatedAt = now;
                            db.modulesDao().upsertCorrespondence(cr);
                            break;
                    }
                    runOnUiThread(() -> {
                        Toast.makeText(this, "تمت الإضافة بنجاح مع توحيد الحقول", Toast.LENGTH_SHORT).show();
                        loadData();
                    });
                });
            })
            .setNegativeButton("إلغاء", null)
            .show();
    }
}
