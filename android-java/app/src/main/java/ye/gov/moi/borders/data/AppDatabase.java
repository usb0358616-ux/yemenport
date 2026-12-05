package ye.gov.moi.borders.data;

import android.content.Context;

import androidx.annotation.NonNull;
import androidx.room.Database;
import androidx.room.Room;
import androidx.room.RoomDatabase;
import androidx.room.migration.Migration;
import androidx.sqlite.db.SupportSQLiteDatabase;

import java.io.File;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import ye.gov.moi.borders.data.dao.BrainDao;
import ye.gov.moi.borders.data.dao.MofaDao;
import ye.gov.moi.borders.data.dao.SecurityOperationsDao;
import ye.gov.moi.borders.data.dao.SovereignModulesDao;
import ye.gov.moi.borders.data.dao.TravelerDao;
import ye.gov.moi.borders.data.dao.UserAndAuditDao;
import ye.gov.moi.borders.data.entity.AuditLogEntity;
import ye.gov.moi.borders.data.entity.BrainChatMessageEntity;
import ye.gov.moi.borders.data.entity.BrainFactEntity;
import ye.gov.moi.borders.data.entity.BrainHandwritingEntity;
import ye.gov.moi.borders.data.entity.BrainMappingEntity;
import ye.gov.moi.borders.data.entity.BrainRuleEntity;
import ye.gov.moi.borders.data.entity.CitizenshipCaseEntity;
import ye.gov.moi.borders.data.entity.ForeignerResidentEntity;
import ye.gov.moi.borders.data.entity.HeldPassportEntity;
import ye.gov.moi.borders.data.entity.MofaBeneficiaryEntity;
import ye.gov.moi.borders.data.entity.MofaCargoItemEntity;
import ye.gov.moi.borders.data.entity.MofaFlightLegEntity;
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
import ye.gov.moi.borders.data.entity.SovereignPortEntity;
import ye.gov.moi.borders.data.entity.SponsorAndCardEntity;
import ye.gov.moi.borders.data.entity.TravelerEntity;
import ye.gov.moi.borders.data.entity.UndocumentedMigrantEntity;
import ye.gov.moi.borders.data.entity.UserEntity;

/**
 * قاعدة البيانات السيادية القابلة للتوسع (SQLite WAL + فهارس متقدمة + قراءة وتخزين متقطع)
 * مصممة لتحمل مئات الآلاف من السجلات دون استهلاك مفرط للذاكرة أو انهيار التطبيق.
 */
@Database(
    entities = {
        TravelerEntity.class,
        UserEntity.class,
        AuditLogEntity.class,
        ReportEntity.class,
        MovementEntity.class,
        SovereignPortEntity.class,
        PortOfficerEntity.class,
        MofaVisaRequestEntity.class,
        MofaBeneficiaryEntity.class,
        MofaFlightLegEntity.class,
        MofaCargoItemEntity.class,
        PassportSeizureEntity.class,
        UndocumentedMigrantEntity.class,
        RefugeeEntity.class,
        ForeignerResidentEntity.class,
        MovementPermitEntity.class,
        CitizenshipCaseEntity.class,
        MonitoredCompanyEntity.class,
        OfficialCorrespondenceEntity.class,
        BrainRuleEntity.class,
        BrainMappingEntity.class,
        BrainFactEntity.class,
        BrainHandwritingEntity.class,
        BrainChatMessageEntity.class,
        PreEntryPermitEntity.class,
        QrCheckpointEventEntity.class,
        SponsorAndCardEntity.class,
        HeldPassportEntity.class,
        OfficerShiftEntity.class
    },
    version = 5,
    exportSchema = true
)
public abstract class AppDatabase extends RoomDatabase {
    public static final String DB_NAME = "sovereign_borders_wal.db";
    private static volatile AppDatabase INSTANCE;
    public static final ExecutorService DB_EXECUTOR = Executors.newFixedThreadPool(4);

    public static final Migration MIGRATION_3_4 = new Migration(3, 4) {
        @Override
        public void migrate(@NonNull SupportSQLiteDatabase db) {
            String[] sponsorAndDateTables = {
                "seizures", "migrants", "refugees", "movement_permits",
                "movements", "reports", "citizenship_cases", "monitored_companies",
                "correspondence", "sponsor_and_cards", "held_passports"
            };
            for (String table : sponsorAndDateTables) {
                db.execSQL("ALTER TABLE " + table + " ADD COLUMN entryDate TEXT DEFAULT ''");
                db.execSQL("ALTER TABLE " + table + " ADD COLUMN sourceFileName TEXT DEFAULT ''");
                db.execSQL("ALTER TABLE " + table + " ADD COLUMN sponsorName TEXT DEFAULT ''");
                db.execSQL("ALTER TABLE " + table + " ADD COLUMN sponsorPhone TEXT DEFAULT ''");
                db.execSQL("ALTER TABLE " + table + " ADD COLUMN sponsorNationalId TEXT DEFAULT ''");
                db.execSQL("ALTER TABLE " + table + " ADD COLUMN sponsorAddress TEXT DEFAULT ''");
                db.execSQL("ALTER TABLE " + table + " ADD COLUMN additionalInfo TEXT DEFAULT ''");
            }

            // travelers already has additionalInfo
            db.execSQL("ALTER TABLE travelers ADD COLUMN entryDate TEXT DEFAULT ''");
            db.execSQL("ALTER TABLE travelers ADD COLUMN sourceFileName TEXT DEFAULT ''");
            db.execSQL("ALTER TABLE travelers ADD COLUMN sponsorName TEXT DEFAULT ''");
            db.execSQL("ALTER TABLE travelers ADD COLUMN sponsorPhone TEXT DEFAULT ''");
            db.execSQL("ALTER TABLE travelers ADD COLUMN sponsorNationalId TEXT DEFAULT ''");
            db.execSQL("ALTER TABLE travelers ADD COLUMN sponsorAddress TEXT DEFAULT ''");

            // foreigners already has border entryDate; use dataEntryDate for data-entry date
            db.execSQL("ALTER TABLE foreigners ADD COLUMN dataEntryDate TEXT DEFAULT ''");
            db.execSQL("ALTER TABLE foreigners ADD COLUMN sourceFileName TEXT DEFAULT ''");
            db.execSQL("ALTER TABLE foreigners ADD COLUMN sponsorName TEXT DEFAULT ''");
            db.execSQL("ALTER TABLE foreigners ADD COLUMN sponsorPhone TEXT DEFAULT ''");
            db.execSQL("ALTER TABLE foreigners ADD COLUMN sponsorNationalId TEXT DEFAULT ''");
            db.execSQL("ALTER TABLE foreigners ADD COLUMN sponsorAddress TEXT DEFAULT ''");
            db.execSQL("ALTER TABLE foreigners ADD COLUMN additionalInfo TEXT DEFAULT ''");

            // mofa_requests already has sourceFileName & additionalInfo
            db.execSQL("ALTER TABLE mofa_requests ADD COLUMN entryDate TEXT DEFAULT ''");
            db.execSQL("ALTER TABLE mofa_requests ADD COLUMN sponsorName TEXT DEFAULT ''");
            db.execSQL("ALTER TABLE mofa_requests ADD COLUMN sponsorPhone TEXT DEFAULT ''");
            db.execSQL("ALTER TABLE mofa_requests ADD COLUMN sponsorNationalId TEXT DEFAULT ''");
            db.execSQL("ALTER TABLE mofa_requests ADD COLUMN sponsorAddress TEXT DEFAULT ''");

            // pre_entry_permits
            db.execSQL("ALTER TABLE pre_entry_permits ADD COLUMN localSponsorNationalId TEXT DEFAULT ''");
            db.execSQL("ALTER TABLE pre_entry_permits ADD COLUMN localSponsorAddress TEXT DEFAULT ''");
            db.execSQL("ALTER TABLE pre_entry_permits ADD COLUMN entryDate TEXT DEFAULT ''");
            db.execSQL("ALTER TABLE pre_entry_permits ADD COLUMN sourceFileName TEXT DEFAULT ''");
            db.execSQL("ALTER TABLE pre_entry_permits ADD COLUMN sponsorName TEXT DEFAULT ''");
            db.execSQL("ALTER TABLE pre_entry_permits ADD COLUMN sponsorPhone TEXT DEFAULT ''");
            db.execSQL("ALTER TABLE pre_entry_permits ADD COLUMN sponsorNationalId TEXT DEFAULT ''");
            db.execSQL("ALTER TABLE pre_entry_permits ADD COLUMN sponsorAddress TEXT DEFAULT ''");
            db.execSQL("ALTER TABLE pre_entry_permits ADD COLUMN additionalInfo TEXT DEFAULT ''");
        }
    };

    public static final Migration MIGRATION_4_5 = new Migration(4, 5) {
        @Override
        public void migrate(@NonNull SupportSQLiteDatabase db) {
            db.execSQL("ALTER TABLE audit_logs ADD COLUMN prevHash TEXT DEFAULT ''");
            db.execSQL("ALTER TABLE audit_logs ADD COLUMN entryHash TEXT DEFAULT ''");
        }
    };

    public abstract TravelerDao travelerDao();
    public abstract MofaDao mofaDao();
    public abstract SovereignModulesDao modulesDao();
    public abstract UserAndAuditDao userAndAuditDao();
    public abstract BrainDao brainDao();
    public abstract SecurityOperationsDao securityOperationsDao();

    public static AppDatabase getInstance(Context context) {
        if (INSTANCE == null) {
            synchronized (AppDatabase.class) {
                if (INSTANCE == null) {
                    INSTANCE = Room.databaseBuilder(
                            context.getApplicationContext(),
                            AppDatabase.class,
                            DB_NAME
                        )
                        .setJournalMode(JournalMode.WRITE_AHEAD_LOGGING)
                        .addMigrations(MIGRATION_3_4, MIGRATION_4_5)
                        .addCallback(new Callback() {
                            @Override
                            public void onOpen(@NonNull SupportSQLiteDatabase db) {
                                super.onOpen(db);
                                db.execSQL("PRAGMA cache_size = -16000;");
                                db.execSQL("PRAGMA temp_store = MEMORY;");
                                db.execSQL("PRAGMA synchronous = NORMAL;");
                            }
                        })
                        .fallbackToDestructiveMigration()
                        .build();
                }
            }
        }
        return INSTANCE;
    }

    public static long getDatabaseSizeBytes(Context context) {
        File dbFile = context.getDatabasePath(DB_NAME);
        File walFile = new File(dbFile.getAbsolutePath() + "-wal");
        long size = dbFile.exists() ? dbFile.length() : 0L;
        if (walFile.exists()) size += walFile.length();
        return size;
    }

    public void checkpointWal() {
        try {
            getOpenHelper().getWritableDatabase().query("PRAGMA wal_checkpoint(TRUNCATE);").close();
        } catch (Exception ignored) {
        }
    }
}
