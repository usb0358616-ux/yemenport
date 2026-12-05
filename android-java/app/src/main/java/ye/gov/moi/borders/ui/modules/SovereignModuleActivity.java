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
import ye.gov.moi.borders.engine.UnifiedRecordUtils;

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
                            "محضر: " + s.recordNumber + " | جواز: " + s.passportNumber + " | " + s.reason
                                + suffixMeta(s.sponsorName, s.entryDate), s));
                    }
                    break;
                case "migrants":
                    for (UndocumentedMigrantEntity m : db.modulesDao().getMigrants(100, 0)) {
                        items.add(new GenericCardAdapter.CardItem(m.id, m.fullName, m.deportationStatus,
                            m.fileNumber + " • " + m.nationality + " • " + m.shelterCenter
                                + suffixMeta(m.sponsorName, m.entryDate), m));
                    }
                    break;
                case "refugees":
                    for (RefugeeEntity r : db.modulesDao().getRefugees(100, 0)) {
                        items.add(new GenericCardAdapter.CardItem(r.id, r.fullName, r.temporaryPermitNumber,
                            "UNHCR: " + r.unhcrNumber + " • " + r.nationality + " • " + r.permitStatus
                                + suffixMeta(r.sponsorName, r.entryDate), r));
                    }
                    break;
                case "foreigners":
                    for (ForeignerResidentEntity f : db.modulesDao().getForeigners(100, 0)) {
                        String sp = f.sponsorName != null && !f.sponsorName.isEmpty() ? f.sponsorName : f.employer;
                        items.add(new GenericCardAdapter.CardItem(f.id, f.fullName, f.residenceNumber,
                            "جواز: " + f.passportNumber + " • الكفيل: " + sp
                                + suffixMeta("", f.dataEntryDate), f));
                    }
                    break;
                case "permits":
                    for (MovementPermitEntity p : db.modulesDao().getPermits(100, 0)) {
                        items.add(new GenericCardAdapter.CardItem(p.id, p.delegationName, p.permitCode,
                            "المسار: " + p.authorizedRoute + " • رئيس الوفد: " + p.delegationHead
                                + suffixMeta(p.sponsorName, p.entryDate), p));
                    }
                    break;
                case "citizenship":
                    for (CitizenshipCaseEntity c : db.modulesDao().getCitizenshipCases(100, 0)) {
                        items.add(new GenericCardAdapter.CardItem(c.id, c.applicantName, c.status,
                            c.caseNumber + " • " + c.serviceType
                                + suffixMeta(c.sponsorName, c.entryDate), c));
                    }
                    break;
                case "companies":
                    for (MonitoredCompanyEntity co : db.modulesDao().getCompanies(100, 0)) {
                        items.add(new GenericCardAdapter.CardItem(co.id, co.companyName, co.securityClearanceStatus,
                            co.licenseNumber + " • " + co.type + " • " + co.governorate
                                + suffixMeta(co.sponsorName, co.entryDate), co));
                    }
                    break;
                case "correspondence":
                    for (OfficialCorrespondenceEntity cr : db.modulesDao().getCorrespondences(100, 0)) {
                        items.add(new GenericCardAdapter.CardItem(cr.id, cr.subject, cr.incomingOutgoingNumber,
                            "من: " + cr.senderEntity + " -> إلى: " + cr.recipientEntity
                                + suffixMeta(cr.sponsorName, cr.entryDate), cr));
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
        EditText etEntryDate = new EditText(this);
        etEntryDate.setHint("تاريخ الإدخال (YYYY-MM-DD)");
        etEntryDate.setText(UnifiedRecordUtils.todayIsoDate());
        EditText etSponsorName = new EditText(this);
        etSponsorName.setHint("اسم الكفيل / الضامن");
        EditText etSponsorPhone = new EditText(this);
        etSponsorPhone.setHint("هاتف الكفيل");
        EditText etSponsorId = new EditText(this);
        etSponsorId.setHint("هوية الكفيل (كاشف 000)");
        EditText etSponsorAddress = new EditText(this);
        etSponsorAddress.setHint("عنوان الكفيل");
        EditText etNotes = new EditText(this);
        etNotes.setHint("معلومات إضافية وملاحظات");

        ll.addView(etPrimary);
        ll.addView(etSecondary);
        ll.addView(etThird);
        ll.addView(etNationalId);
        ll.addView(etPhone);
        ll.addView(etGovernorate);
        ll.addView(etPort);
        ll.addView(etOfficer);
        ll.addView(etEntryDate);
        ll.addView(etSponsorName);
        ll.addView(etSponsorPhone);
        ll.addView(etSponsorId);
        ll.addView(etSponsorAddress);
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
                String entryDate = UnifiedRecordUtils.resolveEntryDate(etEntryDate.getText().toString());
                String spName = etSponsorName.getText().toString().trim();
                String spPhone = etSponsorPhone.getText().toString().trim();
                String spId = etSponsorId.getText().toString().trim();
                String spAddr = etSponsorAddress.getText().toString().trim();
                String notes = UnifiedRecordUtils.composeEnrichedAdditionalInfo(etNotes.getText().toString(), "", entryDate, null);
                if (p.isEmpty()) {
                    Toast.makeText(this, "يرجى إدخال الاسم أو العنوان الرئيسي", Toast.LENGTH_SHORT).show();
                    return;
                }

                IdentityForensicsEngine.IdAuditResult idCheck = IdentityForensicsEngine.inspectNationalId000(natId);
                if (idCheck.isSuspicious000) {
                    Toast.makeText(this, "تحذير أمني: " + idCheck.reason, Toast.LENGTH_LONG).show();
                    return;
                }
                IdentityForensicsEngine.IdAuditResult spIdCheck = IdentityForensicsEngine.inspectNationalId000(spId);
                if (spIdCheck.isSuspicious000) {
                    Toast.makeText(this, "تحذير أمني (الكفيل): " + spIdCheck.reason, Toast.LENGTH_LONG).show();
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
                            sz.entryDate = entryDate; sz.sponsorName = spName; sz.sponsorPhone = spPhone;
                            sz.sponsorNationalId = spId; sz.sponsorAddress = spAddr;
                            sz.additionalInfo = notes; sz.notes = notes;
                            sz.seizureDate = entryDate; sz.createdAt = now; sz.updatedAt = now;
                            db.modulesDao().upsertSeizure(sz);
                            break;
                        case "migrants":
                            UndocumentedMigrantEntity mg = new UndocumentedMigrantEntity();
                            mg.id = "mg-" + uid; mg.fileNumber = "هجرة-" + uid;
                            mg.fullName = p; mg.apprehensionPlace = s; mg.passportOrIdNumber = s;
                            mg.nationality = t;
                            mg.nationalId = natId; mg.phone = phone; mg.governorate = gov;
                            mg.portName = port; mg.investigatingOfficer = officer;
                            mg.entryDate = entryDate; mg.sponsorName = spName; mg.sponsorPhone = spPhone;
                            mg.sponsorNationalId = spId; mg.sponsorAddress = spAddr;
                            mg.additionalInfo = notes; mg.notes = notes;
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
                            rf.entryDate = entryDate; rf.sponsorName = spName; rf.sponsorPhone = spPhone;
                            rf.sponsorNationalId = spId; rf.sponsorAddress = spAddr;
                            rf.additionalInfo = notes; rf.notes = notes;
                            rf.qrVerificationCode = rf.temporaryPermitNumber;
                            rf.createdAt = now; rf.updatedAt = now;
                            db.modulesDao().upsertRefugee(rf);
                            break;
                        case "foreigners":
                            ForeignerResidentEntity fr = new ForeignerResidentEntity();
                            fr.id = "fr-" + uid; fr.residenceNumber = "إقامة-" + uid;
                            fr.fullName = p; fr.passportNumber = s; fr.employer = spName.isEmpty() ? t : spName;
                            fr.nationalId = natId; fr.phone = phone; fr.governorate = gov;
                            fr.portName = port; fr.entryPort = port; fr.investigatingOfficer = officer;
                            fr.dataEntryDate = entryDate; fr.sponsorName = spName; fr.sponsorPhone = spPhone;
                            fr.sponsorNationalId = spId; fr.sponsorAddress = spAddr;
                            fr.additionalInfo = notes; fr.notes = notes;
                            fr.createdAt = now; fr.updatedAt = now;
                            db.modulesDao().upsertForeigner(fr);
                            break;
                        case "permits":
                            MovementPermitEntity pr = new MovementPermitEntity();
                            pr.id = "pm-" + uid; pr.permitCode = "تصريح-أمني-" + uid;
                            pr.delegationName = p; pr.authorizedRoute = s; pr.delegationHead = t;
                            pr.nationalId = natId; pr.phone = phone; pr.governorate = gov;
                            pr.portName = port; pr.investigatingOfficer = officer; pr.approvedBy = officer;
                            pr.entryDate = entryDate; pr.sponsorName = spName; pr.sponsorPhone = spPhone;
                            pr.sponsorNationalId = spId; pr.sponsorAddress = spAddr;
                            pr.additionalInfo = notes; pr.notes = notes;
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
                            cc.portName = port; cc.investigatingOfficer = officer;
                            cc.entryDate = entryDate; cc.sponsorName = spName; cc.sponsorPhone = spPhone;
                            cc.sponsorNationalId = spId; cc.sponsorAddress = spAddr;
                            cc.additionalInfo = notes; cc.notes = notes;
                            cc.createdAt = now; cc.updatedAt = now;
                            db.modulesDao().upsertCitizenshipCase(cc);
                            break;
                        case "companies":
                            MonitoredCompanyEntity co = new MonitoredCompanyEntity();
                            co.id = "co-" + uid; co.licenseNumber = "ترخيص-" + uid;
                            co.companyName = p; co.governorate = gov.isEmpty() ? s : gov;
                            co.ownerName = t; co.nationalId = natId; co.phone = phone;
                            co.portName = port; co.investigatingOfficer = officer;
                            co.entryDate = entryDate; co.sponsorName = spName; co.sponsorPhone = spPhone;
                            co.sponsorNationalId = spId; co.sponsorAddress = spAddr;
                            co.additionalInfo = notes; co.notes = notes;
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
                            cr.entryDate = entryDate; cr.sponsorName = spName; cr.sponsorPhone = spPhone;
                            cr.sponsorNationalId = spId; cr.sponsorAddress = spAddr;
                            cr.additionalInfo = notes; cr.notes = notes;
                            cr.gregorianDate = entryDate; cr.createdAt = now; cr.updatedAt = now;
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

    private String suffixMeta(String sponsorName, String entryDate) {
        StringBuilder sb = new StringBuilder();
        if (sponsorName != null && !sponsorName.isEmpty()) sb.append(" • الكفيل: ").append(sponsorName);
        if (entryDate != null && !entryDate.isEmpty()) sb.append(" • الإدخال: ").append(entryDate);
        return sb.toString();
    }
}
