package ye.gov.moi.borders.data;

import android.content.Context;

import com.google.gson.Gson;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import java.io.BufferedReader;
import java.io.BufferedWriter;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Date;
import java.util.List;
import java.util.Locale;

import ye.gov.moi.borders.data.entity.AuditLogEntity;
import ye.gov.moi.borders.data.entity.BrainFactEntity;
import ye.gov.moi.borders.data.entity.BrainHandwritingEntity;
import ye.gov.moi.borders.data.entity.BrainMappingEntity;
import ye.gov.moi.borders.data.entity.BrainRuleEntity;
import ye.gov.moi.borders.data.entity.CitizenshipCaseEntity;
import ye.gov.moi.borders.data.entity.ForeignerResidentEntity;
import ye.gov.moi.borders.data.entity.HeldPassportEntity;
import ye.gov.moi.borders.data.entity.MofaBeneficiaryEntity;
import ye.gov.moi.borders.data.entity.MofaCargoItemEntity;
import ye.gov.moi.borders.data.entity.MofaVisaRequestEntity;
import ye.gov.moi.borders.data.entity.MonitoredCompanyEntity;
import ye.gov.moi.borders.data.entity.MovementEntity;
import ye.gov.moi.borders.data.entity.MovementPermitEntity;
import ye.gov.moi.borders.data.entity.OfficerShiftEntity;
import ye.gov.moi.borders.data.entity.OfficialCorrespondenceEntity;
import ye.gov.moi.borders.data.entity.PassportSeizureEntity;
import ye.gov.moi.borders.data.entity.PreEntryPermitEntity;
import ye.gov.moi.borders.data.entity.QrCheckpointEventEntity;
import ye.gov.moi.borders.data.entity.RefugeeEntity;
import ye.gov.moi.borders.data.entity.ReportEntity;
import ye.gov.moi.borders.data.entity.SponsorAndCardEntity;
import ye.gov.moi.borders.data.entity.TravelerEntity;
import ye.gov.moi.borders.data.entity.UndocumentedMigrantEntity;

/**
 * مدير النسخ الاحتياطي المتدفق (Streaming JSONL Export / Restore)
 * يتعامل مع قواعد البيانات الضخمة سطراً بسطر (250 سجل بالدفعة) لجميع الجداول السيادية دون استهلاك RAM.
 */
public class DatabaseBackupManager {

    private static final Gson GSON = new Gson();
    private static final int PAGE_SIZE = 250;

    @FunctionalInterface
    private interface PageFetcher<T> {
        List<T> fetch(int limit, int offset);
    }

    private static <T> void exportPaged(BufferedWriter writer, String type, PageFetcher<T> fetcher) throws Exception {
        int offset = 0;
        while (true) {
            List<T> page = fetcher.fetch(PAGE_SIZE, offset);
            if (page == null || page.isEmpty()) break;
            for (T row : page) writeRecord(writer, type, row);
            offset += page.size();
            if (page.size() < PAGE_SIZE) break;
        }
    }

    public static File exportStreamingBackup(Context context) throws Exception {
        AppDatabase db = AppDatabase.getInstance(context);
        db.checkpointWal();

        String stamp = new SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(new Date());
        File outDir = new File(context.getExternalFilesDir(null), "backups");
        if (!outDir.exists()) outDir.mkdirs();
        File outFile = new File(outDir, "sovereign_backup_" + stamp + ".jsonl");

        try (BufferedWriter writer = new BufferedWriter(
                new OutputStreamWriter(new FileOutputStream(outFile), StandardCharsets.UTF_8), 65536)) {

            // 1. Core Travelers & MOFA
            exportPaged(writer, "traveler", (l, o) -> db.travelerDao().getPage(l, o));
            exportPaged(writer, "mofa", (l, o) -> db.mofaDao().getRequestsPage(l, o));
            exportPaged(writer, "mofa_beneficiary", (l, o) -> db.mofaDao().getBeneficiariesPage(l, o));
            exportPaged(writer, "mofa_cargo", (l, o) -> db.mofaDao().getCargoPage(l, o));

            // 2. Sovereign Modules (all tables)
            exportPaged(writer, "seizure", (l, o) -> db.modulesDao().getSeizures(l, o));
            exportPaged(writer, "migrant", (l, o) -> db.modulesDao().getMigrants(l, o));
            exportPaged(writer, "refugee", (l, o) -> db.modulesDao().getRefugees(l, o));
            exportPaged(writer, "foreigner", (l, o) -> db.modulesDao().getForeigners(l, o));
            exportPaged(writer, "permit", (l, o) -> db.modulesDao().getPermits(l, o));
            exportPaged(writer, "citizenship", (l, o) -> db.modulesDao().getCitizenshipCases(l, o));
            exportPaged(writer, "company", (l, o) -> db.modulesDao().getCompanies(l, o));
            exportPaged(writer, "correspondence", (l, o) -> db.modulesDao().getCorrespondences(l, o));
            exportPaged(writer, "movement", (l, o) -> db.modulesDao().getMovements(l, o));
            exportPaged(writer, "report", (l, o) -> db.modulesDao().getReports(l, o));

            // 3. Field Security Operations (Pre-entry OSINT, QR Tracking, Sponsors, Held Passports, Shifts)
            exportPaged(writer, "pre_entry_permit", (l, o) -> db.securityOperationsDao().getPreEntryPermitsPage(l, o));
            exportPaged(writer, "qr_event", (l, o) -> db.securityOperationsDao().getQrEventsPage(l, o));
            for (SponsorAndCardEntity sp : db.securityOperationsDao().getAllSponsorCards()) {
                writeRecord(writer, "sponsor_card", sp);
            }
            for (HeldPassportEntity hp : db.securityOperationsDao().getAllHeldPassports()) {
                writeRecord(writer, "held_passport", hp);
            }
            for (OfficerShiftEntity sh : db.securityOperationsDao().getAllShifts()) {
                writeRecord(writer, "officer_shift", sh);
            }

            // 4. Smart Brain & Audit Logs
            for (BrainRuleEntity br : db.brainDao().getAllRules()) writeRecord(writer, "brain_rule", br);
            for (BrainMappingEntity bm : db.brainDao().getAllMappings()) writeRecord(writer, "brain_mapping", bm);
            for (BrainFactEntity bf : db.brainDao().getAllFacts()) writeRecord(writer, "brain_fact", bf);
            for (BrainHandwritingEntity bh : db.brainDao().getAllHandwriting()) writeRecord(writer, "brain_handwriting", bh);
            exportPaged(writer, "audit_log", (l, o) -> db.userAndAuditDao().getAuditLogsPage(l, o));
        }
        return outFile;
    }

    private static void writeRecord(BufferedWriter w, String type, Object payload) throws Exception {
        JsonObject line = new JsonObject();
        line.addProperty("type", type);
        line.add("data", GSON.toJsonTree(payload));
        w.write(GSON.toJson(line));
        w.newLine();
    }

    public static int restoreStreamingBackup(Context context, InputStream inputStream) throws Exception {
        AppDatabase db = AppDatabase.getInstance(context);
        int restoredCount = 0;
        List<TravelerEntity> travelerBatch = new ArrayList<>(PAGE_SIZE);

        try (BufferedReader reader = new BufferedReader(new InputStreamReader(inputStream, StandardCharsets.UTF_8), 65536)) {
            String line;
            while ((line = reader.readLine()) != null) {
                line = line.trim();
                if (line.isEmpty()) continue;
                JsonObject obj = JsonParser.parseString(line).getAsJsonObject();
                if (!obj.has("type") || !obj.has("data")) continue;
                String type = obj.get("type").getAsString();
                JsonObject data = obj.getAsJsonObject("data");
                switch (type) {
                    case "traveler":
                        travelerBatch.add(GSON.fromJson(data, TravelerEntity.class));
                        if (travelerBatch.size() >= PAGE_SIZE) {
                            db.travelerDao().upsertAll(travelerBatch);
                            travelerBatch.clear();
                        }
                        restoredCount++;
                        break;
                    case "mofa":
                        db.mofaDao().upsertRequest(GSON.fromJson(data, MofaVisaRequestEntity.class));
                        restoredCount++;
                        break;
                    case "mofa_beneficiary":
                        db.mofaDao().upsertBeneficiaries(Collections.singletonList(GSON.fromJson(data, MofaBeneficiaryEntity.class)));
                        restoredCount++;
                        break;
                    case "mofa_cargo":
                        db.mofaDao().upsertCargo(Collections.singletonList(GSON.fromJson(data, MofaCargoItemEntity.class)));
                        restoredCount++;
                        break;
                    case "seizure":
                        db.modulesDao().upsertSeizure(GSON.fromJson(data, PassportSeizureEntity.class));
                        restoredCount++;
                        break;
                    case "migrant":
                        db.modulesDao().upsertMigrant(GSON.fromJson(data, UndocumentedMigrantEntity.class));
                        restoredCount++;
                        break;
                    case "refugee":
                        db.modulesDao().upsertRefugee(GSON.fromJson(data, RefugeeEntity.class));
                        restoredCount++;
                        break;
                    case "foreigner":
                        db.modulesDao().upsertForeigner(GSON.fromJson(data, ForeignerResidentEntity.class));
                        restoredCount++;
                        break;
                    case "permit":
                        db.modulesDao().upsertPermit(GSON.fromJson(data, MovementPermitEntity.class));
                        restoredCount++;
                        break;
                    case "citizenship":
                        db.modulesDao().upsertCitizenshipCase(GSON.fromJson(data, CitizenshipCaseEntity.class));
                        restoredCount++;
                        break;
                    case "company":
                        db.modulesDao().upsertCompany(GSON.fromJson(data, MonitoredCompanyEntity.class));
                        restoredCount++;
                        break;
                    case "correspondence":
                        db.modulesDao().upsertCorrespondence(GSON.fromJson(data, OfficialCorrespondenceEntity.class));
                        restoredCount++;
                        break;
                    case "movement":
                        db.modulesDao().upsertMovement(GSON.fromJson(data, MovementEntity.class));
                        restoredCount++;
                        break;
                    case "report":
                        db.modulesDao().upsertReport(GSON.fromJson(data, ReportEntity.class));
                        restoredCount++;
                        break;
                    case "pre_entry_permit":
                        db.securityOperationsDao().upsertPreEntryPermit(GSON.fromJson(data, PreEntryPermitEntity.class));
                        restoredCount++;
                        break;
                    case "qr_event":
                        db.securityOperationsDao().insertQrEvent(GSON.fromJson(data, QrCheckpointEventEntity.class));
                        restoredCount++;
                        break;
                    case "sponsor_card":
                        db.securityOperationsDao().upsertSponsorCard(GSON.fromJson(data, SponsorAndCardEntity.class));
                        restoredCount++;
                        break;
                    case "held_passport":
                        db.securityOperationsDao().upsertHeldPassport(GSON.fromJson(data, HeldPassportEntity.class));
                        restoredCount++;
                        break;
                    case "officer_shift":
                        db.securityOperationsDao().upsertShift(GSON.fromJson(data, OfficerShiftEntity.class));
                        restoredCount++;
                        break;
                    case "brain_rule":
                        db.brainDao().upsertRule(GSON.fromJson(data, BrainRuleEntity.class));
                        restoredCount++;
                        break;
                    case "brain_mapping":
                        db.brainDao().upsertMapping(GSON.fromJson(data, BrainMappingEntity.class));
                        restoredCount++;
                        break;
                    case "brain_fact":
                        db.brainDao().upsertFact(GSON.fromJson(data, BrainFactEntity.class));
                        restoredCount++;
                        break;
                    case "brain_handwriting":
                        db.brainDao().upsertHandwriting(GSON.fromJson(data, BrainHandwritingEntity.class));
                        restoredCount++;
                        break;
                    case "audit_log":
                        db.userAndAuditDao().insertAuditLog(GSON.fromJson(data, AuditLogEntity.class));
                        restoredCount++;
                        break;
                }
            }
            if (!travelerBatch.isEmpty()) {
                db.travelerDao().upsertAll(travelerBatch);
            }
        }
        return restoredCount;
    }

    public static int restoreFromFile(Context context, File file) throws Exception {
        try (FileInputStream fis = new FileInputStream(file)) {
            return restoreStreamingBackup(context, fis);
        }
    }
}
