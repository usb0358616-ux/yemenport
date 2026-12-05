package ye.gov.moi.borders.engine;

import android.content.Context;
import android.content.SharedPreferences;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import ye.gov.moi.borders.data.AppDatabase;
import ye.gov.moi.borders.data.SovereignSeedManager;
import ye.gov.moi.borders.data.entity.AuditLogEntity;
import ye.gov.moi.borders.data.entity.UserEntity;

public class RbacManager {
    private static final String PREF_NAME = "sovereign_session_prefs";
    private static final String KEY_ACTIVE_USERNAME = "active_username";

    public static final String PERM_VIEW_TRAVELERS = "view_travelers";
    public static final String PERM_CREATE_EDIT_TRAVELER = "create_edit_traveler";
    public static final String PERM_DELETE_TRAVELER = "delete_traveler";
    public static final String PERM_APPROVE_TRAVEL_BAN = "approve_travel_ban";
    public static final String PERM_VIEW_REPORTS = "view_reports";
    public static final String PERM_MANAGE_REPORTS = "manage_reports";
    public static final String PERM_IMPORT_DOCUMENTS = "import_documents";
    public static final String PERM_EXPORT_DATA = "export_data";
    public static final String PERM_MANAGE_OFFICERS = "manage_officers";
    public static final String PERM_MANAGE_USERS = "manage_users_roles";
    public static final String PERM_VIEW_AUDIT_LOGS = "view_audit_logs";
    public static final String PERM_MANAGE_SETTINGS = "manage_settings";
    public static final String PERM_BRANCH_VERIFY_OSINT = "branch_verify_osint";
    public static final String PERM_GOVERNORATE_APPROVE = "governorate_approve_permit";
    public static final String PERM_SCAN_FIELD_QR = "scan_field_qr";
    public static final String PERM_MANAGE_SPONSORS = "manage_sponsors_deposits";
    public static final String PERM_MANAGE_SHIFTS = "manage_shifts";

    private static final Set<String> ALL_PERMISSIONS = new HashSet<>(Arrays.asList(
        PERM_VIEW_TRAVELERS, PERM_CREATE_EDIT_TRAVELER, PERM_DELETE_TRAVELER,
        PERM_APPROVE_TRAVEL_BAN, PERM_VIEW_REPORTS, PERM_MANAGE_REPORTS,
        PERM_IMPORT_DOCUMENTS, PERM_EXPORT_DATA, PERM_MANAGE_OFFICERS,
        PERM_MANAGE_USERS, PERM_VIEW_AUDIT_LOGS, PERM_MANAGE_SETTINGS,
        PERM_BRANCH_VERIFY_OSINT, PERM_GOVERNORATE_APPROVE, PERM_SCAN_FIELD_QR,
        PERM_MANAGE_SPONSORS, PERM_MANAGE_SHIFTS
    ));

    private static final Map<String, Set<String>> ROLE_PERMS = new HashMap<>();
    static {
        ROLE_PERMS.put("مدير عام", ALL_PERMISSIONS);
        ROLE_PERMS.put("آدمن", ALL_PERMISSIONS);
        ROLE_PERMS.put("نائب مدير عام", ALL_PERMISSIONS);
        ROLE_PERMS.put("مدير إدارة", ALL_PERMISSIONS);

        Set<String> govPerms = new HashSet<>(Arrays.asList(
            PERM_VIEW_TRAVELERS, PERM_CREATE_EDIT_TRAVELER, PERM_APPROVE_TRAVEL_BAN,
            PERM_BRANCH_VERIFY_OSINT, PERM_GOVERNORATE_APPROVE, PERM_SCAN_FIELD_QR,
            PERM_MANAGE_SPONSORS, PERM_MANAGE_SHIFTS, PERM_VIEW_REPORTS,
            PERM_MANAGE_REPORTS, PERM_IMPORT_DOCUMENTS, PERM_EXPORT_DATA,
            PERM_MANAGE_OFFICERS, PERM_VIEW_AUDIT_LOGS
        ));
        ROLE_PERMS.put("مسؤول محافظة", govPerms);

        Set<String> branchPerms = new HashSet<>(Arrays.asList(
            PERM_VIEW_TRAVELERS, PERM_CREATE_EDIT_TRAVELER, PERM_APPROVE_TRAVEL_BAN,
            PERM_BRANCH_VERIFY_OSINT, PERM_SCAN_FIELD_QR, PERM_MANAGE_SPONSORS,
            PERM_MANAGE_SHIFTS, PERM_VIEW_REPORTS, PERM_MANAGE_REPORTS,
            PERM_IMPORT_DOCUMENTS, PERM_EXPORT_DATA, PERM_MANAGE_OFFICERS,
            PERM_VIEW_AUDIT_LOGS
        ));
        ROLE_PERMS.put("مسؤول فرع", branchPerms);
        ROLE_PERMS.put("رئيس قسم", branchPerms);

        Set<String> officerPerms = new HashSet<>(Arrays.asList(
            PERM_VIEW_TRAVELERS, PERM_CREATE_EDIT_TRAVELER, PERM_APPROVE_TRAVEL_BAN,
            PERM_BRANCH_VERIFY_OSINT, PERM_SCAN_FIELD_QR, PERM_MANAGE_SPONSORS,
            PERM_VIEW_REPORTS, PERM_MANAGE_REPORTS, PERM_IMPORT_DOCUMENTS,
            PERM_EXPORT_DATA, PERM_MANAGE_OFFICERS, PERM_VIEW_AUDIT_LOGS
        ));
        ROLE_PERMS.put("محقق أول", officerPerms);
        ROLE_PERMS.put("ضابط", officerPerms);
        ROLE_PERMS.put("محقق ميداني", officerPerms);

        Set<String> entryPerms = new HashSet<>(Arrays.asList(
            PERM_VIEW_TRAVELERS, PERM_CREATE_EDIT_TRAVELER, PERM_SCAN_FIELD_QR,
            PERM_MANAGE_SPONSORS, PERM_VIEW_REPORTS, PERM_IMPORT_DOCUMENTS
        ));
        ROLE_PERMS.put("موظف إدخال بيانات", entryPerms);
        ROLE_PERMS.put("مدخل بيانات", entryPerms);
    }

    private static UserEntity cachedCurrentUser = null;

    /**
     * مطابقة خوارزمية التجزئة المحلية (Salted FNV-1a) الموجودة في تطبيق الويب src/lib/rbac.ts
     */
    public static String hashPasswordLocal(String password) {
        String input = "SOVEREIGN_BORDER_2026::" + (password == null ? "" : password);
        int h1 = 0x811c9dc5;
        int h2 = 0x01000193;
        for (int i = 0; i < input.length(); i++) {
            int ch = input.charAt(i);
            h1 ^= ch;
            h1 = h1 * 0x01000193;
            h2 ^= (ch + i);
            h2 = h2 * 0x85ebca6b;
        }
        String hex1 = String.format("%08x", h1);
        String hex2 = String.format("%08x", h2);
        return "shv1_" + hex1 + hex2;
    }

    public static class AuthResult {
        public final boolean success;
        public final UserEntity user;
        public final String error;

        public AuthResult(boolean success, UserEntity user, String error) {
            this.success = success;
            this.user = user;
            this.error = error;
        }
    }

    public static AuthResult authenticateSync(Context context, String usernameInput, String passwordInput) {
        String username = usernameInput == null ? "" : usernameInput.trim();
        String password = passwordInput == null ? "" : passwordInput;
        if (username.isEmpty() || password.isEmpty()) {
            return new AuthResult(false, null, "يرجى إدخال اسم المستخدم وكلمة المرور");
        }

        AppDatabase db = AppDatabase.getInstance(context);
        SovereignSeedManager.seedIfNeeded(context);
        UserEntity found = db.userAndAuditDao().findByUsername(username);
        if (found == null) {
            logAudit(context, username, "مجهول", "موظف إدخال بيانات", "بوابة الدخول",
                "محاولة دخول فاشلة", "المصادقة", "", "اسم مستخدم غير مسجل: " + username);
            return new AuthResult(false, null, "اسم المستخدم أو كلمة المرور غير صحيحة");
        }
        if ("موقوف".equals(found.status)) {
            logAudit(context, found.username, found.name, found.role, found.portOrDepartment,
                "محاولة دخول فاشلة", "المصادقة", found.id, "حساب موقوف أمنياً");
            return new AuthResult(false, null, "تم إيقاف هذا الحساب مؤقتاً من قبل المشرف الأمني");
        }
        String expected = hashPasswordLocal(password);
        if (!expected.equals(found.passwordHash)) {
            logAudit(context, found.username, found.name, found.role, found.portOrDepartment,
                "محاولة دخول فاشلة", "المصادقة", found.id, "كلمة مرور غير صحيحة");
            return new AuthResult(false, null, "اسم المستخدم أو كلمة المرور غير صحيحة");
        }

        found.lastLoginAt = SovereignSeedManager.nowIso();
        db.userAndAuditDao().upsertUser(found);
        setCurrentUser(context, found);
        logAudit(context, found.username, found.name, found.role, found.portOrDepartment,
            "تسجيل دخول", "المصادقة", found.id, "تسجيل دخول أوفلاين بنجاح");
        return new AuthResult(true, found, null);
    }

    public static void setCurrentUser(Context context, UserEntity user) {
        cachedCurrentUser = user;
        SharedPreferences prefs = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
        if (user == null) {
            prefs.edit().remove(KEY_ACTIVE_USERNAME).apply();
        } else {
            prefs.edit().putString(KEY_ACTIVE_USERNAME, user.username).apply();
        }
    }

    public static UserEntity getCurrentUserSync(Context context) {
        if (cachedCurrentUser != null) return cachedCurrentUser;
        SharedPreferences prefs = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
        String uname = prefs.getString(KEY_ACTIVE_USERNAME, null);
        if (uname == null) return null;
        cachedCurrentUser = AppDatabase.getInstance(context).userAndAuditDao().findByUsername(uname);
        return cachedCurrentUser;
    }

    public static void logout(Context context) {
        UserEntity u = cachedCurrentUser;
        if (u != null) {
            AppDatabase.DB_EXECUTOR.execute(() ->
                logAudit(context, u.username, u.name, u.role, u.portOrDepartment,
                    "تسجيل خروج", "المصادقة", u.id, "تسجيل خروج من التطبيق"));
        }
        setCurrentUser(context, null);
    }

    public static boolean hasPermission(UserEntity user, String permission) {
        if (user == null || "موقوف".equals(user.status)) return false;
        Set<String> perms = ROLE_PERMS.get(user.role);
        if (perms == null) perms = ROLE_PERMS.get("موظف إدخال بيانات");
        return perms != null && perms.contains(permission);
    }

    public static String sha256Hex(String input) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest((input == null ? "" : input).getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                hex.append(String.format(Locale.US, "%02x", b & 0xff));
            }
            return hex.toString();
        } catch (Exception e) {
            return "";
        }
    }

    public static String computeAuditEntryHash(AuditLogEntity log, String prevHash) {
        String safePrev = (prevHash == null || prevHash.isEmpty()) ? "GENESIS" : prevHash;
        String payload = safePrev
            + "|" + (log.id == null ? "" : log.id)
            + "|" + (log.timestamp == null ? "" : log.timestamp)
            + "|" + (log.officerUsername == null ? "" : log.officerUsername)
            + "|" + (log.action == null ? "" : log.action)
            + "|" + (log.targetModule == null ? "" : log.targetModule)
            + "|" + (log.targetRecordId == null ? "" : log.targetRecordId)
            + "|" + (log.details == null ? "" : log.details);
        return sha256Hex(payload);
    }

    public static void logAudit(Context context, String username, String name, String role,
                                String port, String action, String module, String recordId, String details) {
        AppDatabase db = AppDatabase.getInstance(context);
        AuditLogEntity latest = db.userAndAuditDao().getLatestAuditLog();
        String prevHash = (latest != null && latest.entryHash != null && !latest.entryHash.isEmpty())
            ? latest.entryHash
            : "GENESIS";

        AuditLogEntity log = new AuditLogEntity();
        log.id = "log-" + UUID.randomUUID().toString().substring(0, 12);
        log.timestamp = SovereignSeedManager.nowIso();
        log.officerUsername = username == null ? "system" : username;
        log.officerName = name == null ? "النظام" : name;
        log.officerRole = role == null ? "" : role;
        log.portOrDepartment = port == null ? "المركز الرئيسي" : port;
        log.action = action;
        log.targetModule = module;
        log.targetRecordId = recordId == null ? "" : recordId;
        log.details = details == null ? "" : details;
        log.prevHash = prevHash;
        log.entryHash = computeAuditEntryHash(log, prevHash);
        db.userAndAuditDao().insertAuditLog(log);
    }

    public static class AuditChainStatus {
        public final boolean valid;
        public final int totalChecked;
        public final int chainedCount;
        public final String message;

        public AuditChainStatus(boolean valid, int totalChecked, int chainedCount, String message) {
            this.valid = valid;
            this.totalChecked = totalChecked;
            this.chainedCount = chainedCount;
            this.message = message;
        }
    }

    public static AuditChainStatus verifyAuditLogChain(Context context) {
        List<AuditLogEntity> logsAsc = AppDatabase.getInstance(context).userAndAuditDao().getAllAuditLogsAsc();
        if (logsAsc == null || logsAsc.isEmpty()) {
            return new AuditChainStatus(true, 0, 0, "سجل التدقيق فارغ — السلسلة سليمة.");
        }
        String lastVerifiedHash = null;
        int chained = 0;
        for (int i = 0; i < logsAsc.size(); i++) {
            AuditLogEntity row = logsAsc.get(i);
            if (row.entryHash == null || row.entryHash.isEmpty()) continue;
            chained++;
            String expectedPrev = (lastVerifiedHash != null) ? lastVerifiedHash : "GENESIS";
            if (!expectedPrev.equals(row.prevHash) && i > 0) {
                return new AuditChainStatus(
                    false,
                    logsAsc.size(),
                    chained,
                    "انقطاع في ارتباط سلسلة SHA-256 عند السجل #" + (i + 1) + " (" + row.id + ")"
                );
            }
            String expectedHash = computeAuditEntryHash(row, row.prevHash);
            if (!expectedHash.equals(row.entryHash)) {
                return new AuditChainStatus(
                    false,
                    logsAsc.size(),
                    chained,
                    "تعديل غير مصرح به في بصمة السجل #" + (i + 1) + " (" + row.id + ")"
                );
            }
            lastVerifiedHash = row.entryHash;
        }
        if (chained == 0) {
            return new AuditChainStatus(true, logsAsc.size(), 0, "لا توجد سجلات موقعة بعد — السجلات الجديدة ستُوقع تلقائياً بـ SHA-256.");
        }
        return new AuditChainStatus(
            true,
            logsAsc.size(),
            chained,
            "تم التحقق من سلامة " + chained + " سجل تدقيق موقع بسلسلة SHA-256 بنجاح."
        );
    }
}
