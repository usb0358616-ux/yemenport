package ye.gov.moi.borders.data;

import android.content.Context;

import androidx.annotation.NonNull;
import androidx.room.Database;
import androidx.room.Room;
import androidx.room.RoomDatabase;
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
    version = 3,
    exportSchema = true
)
public abstract class AppDatabase extends RoomDatabase {
    public static final String DB_NAME = "sovereign_borders_wal.db";
    private static volatile AppDatabase INSTANCE;
    public static final ExecutorService DB_EXECUTOR = Executors.newFixedThreadPool(4);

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
