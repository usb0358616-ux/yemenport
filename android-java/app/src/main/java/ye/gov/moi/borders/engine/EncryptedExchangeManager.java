package ye.gov.moi.borders.engine;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Base64;

import com.google.gson.Gson;
import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.PBEKeySpec;
import javax.crypto.spec.SecretKeySpec;

import ye.gov.moi.borders.data.AppDatabase;
import ye.gov.moi.borders.data.SovereignSeedManager;
import ye.gov.moi.borders.data.entity.AuditLogEntity;
import ye.gov.moi.borders.data.entity.CitizenshipCaseEntity;
import ye.gov.moi.borders.data.entity.ForeignerResidentEntity;
import ye.gov.moi.borders.data.entity.HeldPassportEntity;
import ye.gov.moi.borders.data.entity.MofaVisaRequestEntity;
import ye.gov.moi.borders.data.entity.MonitoredCompanyEntity;
import ye.gov.moi.borders.data.entity.MovementEntity;
import ye.gov.moi.borders.data.entity.MovementPermitEntity;
import ye.gov.moi.borders.data.entity.OfficerShiftEntity;
import ye.gov.moi.borders.data.entity.OfficialCorrespondenceEntity;
import ye.gov.moi.borders.data.entity.PassportSeizureEntity;
import ye.gov.moi.borders.data.entity.PortOfficerEntity;
import ye.gov.moi.borders.data.entity.PreEntryPermitEntity;
import ye.gov.moi.borders.data.entity.QrCheckpointEventEntity;
import ye.gov.moi.borders.data.entity.RefugeeEntity;
import ye.gov.moi.borders.data.entity.ReportEntity;
import ye.gov.moi.borders.data.entity.SponsorAndCardEntity;
import ye.gov.moi.borders.data.entity.TravelerEntity;
import ye.gov.moi.borders.data.entity.UndocumentedMigrantEntity;

/**
 * محرك التبادل الميداني والنسخ الاحتياطي المشفر المشترك بين الويب والأندرويد
 * التنسيق: SOVEREIGN-MOI-EXCHANGE-V1 (PBKDF2-HMAC-SHA256 120k + AES-256-GCM 128-bit Tag)
 */
public class EncryptedExchangeManager {

    public static final String FORMAT_VERSION = "SOVEREIGN-MOI-EXCHANGE-V1";
    private static final int PBKDF2_ITERATIONS = 120_000;
    private static final int PAGE_SIZE = 250;
    private static final String PREF_NAME = "sovereign_exchange_prefs";
    private static final String KEY_LAST_ENCRYPTED_BACKUP = "last_encrypted_backup_ms";

    private static final Gson GSON = new Gson();

    @FunctionalInterface
    private interface PageFetcher<T> {
        List<T> fetch(int limit, int offset);
    }

    public static class ImportResult {
        public final int totalMerged;
        public final String sourcePlatform;
        public final Map<String, Integer> moduleCounts;

        public ImportResult(int totalMerged, String sourcePlatform, Map<String, Integer> moduleCounts) {
            this.totalMerged = totalMerged;
            this.sourcePlatform = sourcePlatform;
            this.moduleCounts = moduleCounts;
        }
    }

    public static long getHoursSinceLastEncryptedBackup(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
        long last = prefs.getLong(KEY_LAST_ENCRYPTED_BACKUP, 0L);
        if (last <= 0L) return -1L;
        return Math.max(0L, (System.currentTimeMillis() - last) / (1000L * 60L * 60L));
    }

    private static SecretKey deriveAesKey(String password, byte[] salt, int iterations) throws Exception {
        PBEKeySpec spec = new PBEKeySpec(password.trim().toCharArray(), salt, iterations, 256);
        SecretKeyFactory skf = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256");
        byte[] keyBytes = skf.generateSecret(spec).getEncoded();
        return new SecretKeySpec(keyBytes, "AES");
    }

    private static <T> JsonArray fetchPagedArray(PageFetcher<T> fetcher) {
        JsonArray arr = new JsonArray();
        int offset = 0;
        while (true) {
            List<T> page = fetcher.fetch(PAGE_SIZE, offset);
            if (page == null || page.isEmpty()) break;
            for (T item : page) {
                arr.add(GSON.toJsonTree(item));
            }
            offset += page.size();
            if (page.size() < PAGE_SIZE) break;
        }
        return arr;
    }

    private static <T> JsonArray listToArray(List<T> items) {
        JsonArray arr = new JsonArray();
        if (items != null) {
            for (T item : items) arr.add(GSON.toJsonTree(item));
        }
        return arr;
    }

    private static void putIfNonEmpty(JsonObject modules, JsonObject summary, String key, JsonArray arr) {
        if (arr != null && arr.size() > 0) {
            modules.add(key, arr);
            summary.addProperty(key, arr.size());
        }
    }

    public static File exportEncryptedPackage(Context context, String password) throws Exception {
        if (password == null || password.trim().length() < 6) {
            throw new IllegalArgumentException("يجب إدخال كلمة مرور لا تقل عن 6 أحرف لتشفير الحزمة");
        }
        AppDatabase db = AppDatabase.getInstance(context);
        db.checkpointWal();

        JsonObject modules = new JsonObject();
        JsonObject recordsSummary = new JsonObject();

        putIfNonEmpty(modules, recordsSummary, "travelers", fetchPagedArray((l, o) -> db.travelerDao().getPage(l, o)));
        putIfNonEmpty(modules, recordsSummary, "reports", fetchPagedArray((l, o) -> db.modulesDao().getReports(l, o)));
        putIfNonEmpty(modules, recordsSummary, "mofa_visa_requests", fetchPagedArray((l, o) -> db.mofaDao().getRequestsPage(l, o)));
        putIfNonEmpty(modules, recordsSummary, "sovereign_seizures", fetchPagedArray((l, o) -> db.modulesDao().getSeizures(l, o)));
        putIfNonEmpty(modules, recordsSummary, "sovereign_migrants", fetchPagedArray((l, o) -> db.modulesDao().getMigrants(l, o)));
        putIfNonEmpty(modules, recordsSummary, "sovereign_refugees", fetchPagedArray((l, o) -> db.modulesDao().getRefugees(l, o)));
        putIfNonEmpty(modules, recordsSummary, "sovereign_foreigners", fetchPagedArray((l, o) -> db.modulesDao().getForeigners(l, o)));
        putIfNonEmpty(modules, recordsSummary, "sovereign_permits", fetchPagedArray((l, o) -> db.modulesDao().getPermits(l, o)));
        putIfNonEmpty(modules, recordsSummary, "sovereign_companies", fetchPagedArray((l, o) -> db.modulesDao().getCompanies(l, o)));
        putIfNonEmpty(modules, recordsSummary, "sovereign_citizenship_cases", fetchPagedArray((l, o) -> db.modulesDao().getCitizenshipCases(l, o)));
        putIfNonEmpty(modules, recordsSummary, "sovereign_correspondence", fetchPagedArray((l, o) -> db.modulesDao().getCorrespondences(l, o)));
        putIfNonEmpty(modules, recordsSummary, "movements", fetchPagedArray((l, o) -> db.modulesDao().getMovements(l, o)));
        putIfNonEmpty(modules, recordsSummary, "sovereign_port_officers", listToArray(db.modulesDao().getAllOfficers()));
        putIfNonEmpty(modules, recordsSummary, "pre_entry_permits", fetchPagedArray((l, o) -> db.securityOperationsDao().getPreEntryPermitsPage(l, o)));
        putIfNonEmpty(modules, recordsSummary, "qr_checkpoint_events", fetchPagedArray((l, o) -> db.securityOperationsDao().getQrEventsPage(l, o)));
        putIfNonEmpty(modules, recordsSummary, "sponsor_stay_controls", listToArray(db.securityOperationsDao().getAllSponsorCards()));
        putIfNonEmpty(modules, recordsSummary, "held_passport_settlements", listToArray(db.securityOperationsDao().getAllHeldPassports()));
        putIfNonEmpty(modules, recordsSummary, "officer_shift_roster", listToArray(db.securityOperationsDao().getAllShifts()));
        putIfNonEmpty(modules, recordsSummary, "sovereign_audit_logs", fetchPagedArray((l, o) -> db.userAndAuditDao().getAuditLogsPage(l, o)));

        String nowIso = SovereignSeedManager.nowIso();
        JsonObject innerPayload = new JsonObject();
        innerPayload.addProperty("exportedAt", nowIso);
        innerPayload.addProperty("version", 1);
        innerPayload.add("modules", modules);

        byte[] plainBytes = GSON.toJson(innerPayload).getBytes(StandardCharsets.UTF_8);
        SecureRandom rng = new SecureRandom();
        byte[] salt = new byte[16];
        byte[] iv = new byte[12];
        rng.nextBytes(salt);
        rng.nextBytes(iv);

        SecretKey aesKey = deriveAesKey(password, salt, PBKDF2_ITERATIONS);
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, aesKey, new GCMParameterSpec(128, iv));
        byte[] cipherBytes = cipher.doFinal(plainBytes);

        JsonObject envelope = new JsonObject();
        envelope.addProperty("format", FORMAT_VERSION);
        envelope.addProperty("createdAt", nowIso);
        envelope.addProperty("sourcePlatform", "android");
        envelope.addProperty("kdf", "PBKDF2-SHA256");
        envelope.addProperty("iterations", PBKDF2_ITERATIONS);
        envelope.addProperty("cipher", "AES-256-GCM");
        envelope.addProperty("saltB64", Base64.encodeToString(salt, Base64.NO_WRAP));
        envelope.addProperty("ivB64", Base64.encodeToString(iv, Base64.NO_WRAP));
        envelope.addProperty("ciphertextB64", Base64.encodeToString(cipherBytes, Base64.NO_WRAP));
        envelope.add("recordsSummary", recordsSummary);

        String stamp = new SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(new Date());
        File outDir = new File(context.getExternalFilesDir(null), "exchanges");
        if (!outDir.exists()) outDir.mkdirs();
        File outFile = new File(outDir, "sovereign_exchange_" + stamp + ".moienc.json");

        try (FileOutputStream fos = new FileOutputStream(outFile)) {
            fos.write(GSON.toJson(envelope).getBytes(StandardCharsets.UTF_8));
        }

        context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
            .edit()
            .putLong(KEY_LAST_ENCRYPTED_BACKUP, System.currentTimeMillis())
            .apply();

        return outFile;
    }

    public static ImportResult importEncryptedPackage(Context context, InputStream inputStream, String password) throws Exception {
        if (password == null || password.trim().length() < 6) {
            throw new IllegalArgumentException("يرجى إدخال كلمة مرور فك التشفير (6 أحرف فأكثر)");
        }
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int read;
        while ((read = inputStream.read(buf)) != -1) {
            baos.write(buf, 0, read);
        }
        String rawJson = baos.toString(StandardCharsets.UTF_8);
        JsonObject envelope = JsonParser.parseString(rawJson).getAsJsonObject();
        if (!envelope.has("format") || !FORMAT_VERSION.equals(envelope.get("format").getAsString())) {
            throw new IllegalStateException("تنسيق الحزمة المشفرة غير مدعوم");
        }

        String sourcePlatform = envelope.has("sourcePlatform") ? envelope.get("sourcePlatform").getAsString() : "unknown";
        int iterations = envelope.has("iterations") ? envelope.get("iterations").getAsInt() : PBKDF2_ITERATIONS;
        byte[] salt = Base64.decode(envelope.get("saltB64").getAsString(), Base64.DEFAULT);
        byte[] iv = Base64.decode(envelope.get("ivB64").getAsString(), Base64.DEFAULT);
        byte[] cipherBytes = Base64.decode(envelope.get("ciphertextB64").getAsString(), Base64.DEFAULT);

        byte[] plainBytes;
        try {
            SecretKey aesKey = deriveAesKey(password, salt, iterations);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, aesKey, new GCMParameterSpec(128, iv));
            plainBytes = cipher.doFinal(cipherBytes);
        } catch (Exception e) {
            throw new IllegalStateException("كلمة المرور غير صحيحة أو تم العبث بمحتوى الحزمة المشفرة");
        }

        JsonObject decoded = JsonParser.parseString(new String(plainBytes, StandardCharsets.UTF_8)).getAsJsonObject();
        JsonObject modules = decoded.has("modules") ? decoded.getAsJsonObject("modules") : new JsonObject();

        AppDatabase db = AppDatabase.getInstance(context);
        Map<String, Integer> counts = new LinkedHashMap<>();
        int totalMerged = 0;

        for (Map.Entry<String, JsonElement> entry : modules.entrySet()) {
            String key = entry.getKey();
            if (!entry.getValue().isJsonArray()) continue;
            JsonArray arr = entry.getValue().getAsJsonArray();
            if (arr.size() == 0) continue;

            int mergedKey = 0;
            switch (key) {
                case "travelers": {
                    List<TravelerEntity> batch = new ArrayList<>(PAGE_SIZE);
                    for (JsonElement el : arr) {
                        TravelerEntity item = GSON.fromJson(el, TravelerEntity.class);
                        if (item != null && item.id != null && !item.id.isEmpty()) {
                            batch.add(item);
                            mergedKey++;
                            if (batch.size() >= PAGE_SIZE) {
                                db.travelerDao().upsertAll(batch);
                                batch.clear();
                            }
                        }
                    }
                    if (!batch.isEmpty()) db.travelerDao().upsertAll(batch);
                    break;
                }
                case "reports":
                    for (JsonElement el : arr) {
                        ReportEntity r = GSON.fromJson(el, ReportEntity.class);
                        if (r != null && r.id != null && !r.id.isEmpty()) { db.modulesDao().upsertReport(r); mergedKey++; }
                    }
                    break;
                case "mofa_visa_requests":
                    for (JsonElement el : arr) {
                        MofaVisaRequestEntity m = GSON.fromJson(el, MofaVisaRequestEntity.class);
                        if (m != null && m.id != null && !m.id.isEmpty()) { db.mofaDao().upsertRequest(m); mergedKey++; }
                    }
                    break;
                case "sovereign_seizures":
                    for (JsonElement el : arr) {
                        PassportSeizureEntity s = GSON.fromJson(el, PassportSeizureEntity.class);
                        if (s != null && s.id != null && !s.id.isEmpty()) { db.modulesDao().upsertSeizure(s); mergedKey++; }
                    }
                    break;
                case "sovereign_migrants":
                    for (JsonElement el : arr) {
                        UndocumentedMigrantEntity m = GSON.fromJson(el, UndocumentedMigrantEntity.class);
                        if (m != null && m.id != null && !m.id.isEmpty()) { db.modulesDao().upsertMigrant(m); mergedKey++; }
                    }
                    break;
                case "sovereign_refugees":
                    for (JsonElement el : arr) {
                        RefugeeEntity r = GSON.fromJson(el, RefugeeEntity.class);
                        if (r != null && r.id != null && !r.id.isEmpty()) { db.modulesDao().upsertRefugee(r); mergedKey++; }
                    }
                    break;
                case "sovereign_foreigners":
                    for (JsonElement el : arr) {
                        ForeignerResidentEntity f = GSON.fromJson(el, ForeignerResidentEntity.class);
                        if (f != null && f.id != null && !f.id.isEmpty()) { db.modulesDao().upsertForeigner(f); mergedKey++; }
                    }
                    break;
                case "sovereign_permits":
                    for (JsonElement el : arr) {
                        MovementPermitEntity p = GSON.fromJson(el, MovementPermitEntity.class);
                        if (p != null && p.id != null && !p.id.isEmpty()) { db.modulesDao().upsertPermit(p); mergedKey++; }
                    }
                    break;
                case "sovereign_companies":
                    for (JsonElement el : arr) {
                        MonitoredCompanyEntity c = GSON.fromJson(el, MonitoredCompanyEntity.class);
                        if (c != null && c.id != null && !c.id.isEmpty()) { db.modulesDao().upsertCompany(c); mergedKey++; }
                    }
                    break;
                case "sovereign_citizenship_cases":
                    for (JsonElement el : arr) {
                        CitizenshipCaseEntity c = GSON.fromJson(el, CitizenshipCaseEntity.class);
                        if (c != null && c.id != null && !c.id.isEmpty()) { db.modulesDao().upsertCitizenshipCase(c); mergedKey++; }
                    }
                    break;
                case "sovereign_correspondence":
                    for (JsonElement el : arr) {
                        OfficialCorrespondenceEntity c = GSON.fromJson(el, OfficialCorrespondenceEntity.class);
                        if (c != null && c.id != null && !c.id.isEmpty()) { db.modulesDao().upsertCorrespondence(c); mergedKey++; }
                    }
                    break;
                case "movements":
                    for (JsonElement el : arr) {
                        MovementEntity m = GSON.fromJson(el, MovementEntity.class);
                        if (m != null && m.id != null && !m.id.isEmpty()) { db.modulesDao().upsertMovement(m); mergedKey++; }
                    }
                    break;
                case "sovereign_port_officers":
                    for (JsonElement el : arr) {
                        PortOfficerEntity o = GSON.fromJson(el, PortOfficerEntity.class);
                        if (o != null && o.id != null && !o.id.isEmpty()) { db.modulesDao().upsertOfficer(o); mergedKey++; }
                    }
                    break;
                case "pre_entry_permits":
                    for (JsonElement el : arr) {
                        PreEntryPermitEntity p = GSON.fromJson(el, PreEntryPermitEntity.class);
                        if (p != null && p.id != null && !p.id.isEmpty()) { db.securityOperationsDao().upsertPreEntryPermit(p); mergedKey++; }
                    }
                    break;
                case "qr_checkpoint_events":
                    for (JsonElement el : arr) {
                        QrCheckpointEventEntity q = GSON.fromJson(el, QrCheckpointEventEntity.class);
                        if (q != null && q.id != null && !q.id.isEmpty()) { db.securityOperationsDao().insertQrEvent(q); mergedKey++; }
                    }
                    break;
                case "sponsor_stay_controls":
                    for (JsonElement el : arr) {
                        SponsorAndCardEntity s = GSON.fromJson(el, SponsorAndCardEntity.class);
                        if (s != null && s.id != null && !s.id.isEmpty()) { db.securityOperationsDao().upsertSponsorCard(s); mergedKey++; }
                    }
                    break;
                case "held_passport_settlements":
                    for (JsonElement el : arr) {
                        HeldPassportEntity h = GSON.fromJson(el, HeldPassportEntity.class);
                        if (h != null && h.id != null && !h.id.isEmpty()) { db.securityOperationsDao().upsertHeldPassport(h); mergedKey++; }
                    }
                    break;
                case "officer_shift_roster":
                    for (JsonElement el : arr) {
                        OfficerShiftEntity sh = GSON.fromJson(el, OfficerShiftEntity.class);
                        if (sh != null && sh.id != null && !sh.id.isEmpty()) { db.securityOperationsDao().upsertShift(sh); mergedKey++; }
                    }
                    break;
                case "sovereign_audit_logs":
                    for (JsonElement el : arr) {
                        AuditLogEntity al = GSON.fromJson(el, AuditLogEntity.class);
                        if (al != null && al.id != null && !al.id.isEmpty()) { db.userAndAuditDao().insertAuditLog(al); mergedKey++; }
                    }
                    break;
            }
            if (mergedKey > 0) {
                counts.put(key, mergedKey);
                totalMerged += mergedKey;
            }
        }

        return new ImportResult(totalMerged, sourcePlatform, counts);
    }
}
