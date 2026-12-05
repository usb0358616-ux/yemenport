package ye.gov.moi.borders.data.dao;

import androidx.room.Dao;
import androidx.room.Insert;
import androidx.room.OnConflictStrategy;
import androidx.room.Query;

import java.util.List;

import ye.gov.moi.borders.data.entity.HeldPassportEntity;
import ye.gov.moi.borders.data.entity.OfficerShiftEntity;
import ye.gov.moi.borders.data.entity.PreEntryPermitEntity;
import ye.gov.moi.borders.data.entity.QrCheckpointEventEntity;
import ye.gov.moi.borders.data.entity.SponsorAndCardEntity;

@Dao
public interface SecurityOperationsDao {

    // 1. Pre-Entry Permits & OSINT
    @Query("SELECT * FROM pre_entry_permits ORDER BY updatedAt DESC")
    List<PreEntryPermitEntity> getAllPreEntryPermits();

    @Query("SELECT * FROM pre_entry_permits ORDER BY updatedAt DESC LIMIT :limit OFFSET :offset")
    List<PreEntryPermitEntity> getPreEntryPermitsPage(int limit, int offset);

    @Query("SELECT COUNT(*) FROM pre_entry_permits")
    int countPreEntryPermits();

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void upsertPreEntryPermit(PreEntryPermitEntity item);

    @Insert(onConflict = OnConflictStrategy.IGNORE)
    void insertPreEntryPermits(List<PreEntryPermitEntity> items);

    @Query("SELECT * FROM pre_entry_permits WHERE qrVerificationCode = :code OR permitNumber = :code OR passportNumber = :code LIMIT 1")
    PreEntryPermitEntity findPreEntryByCode(String code);

    // 2. QR Checkpoint Events
    @Query("SELECT * FROM qr_checkpoint_events ORDER BY timestamp DESC LIMIT 200")
    List<QrCheckpointEventEntity> getRecentQrEvents();

    @Query("SELECT * FROM qr_checkpoint_events ORDER BY timestamp DESC LIMIT :limit OFFSET :offset")
    List<QrCheckpointEventEntity> getQrEventsPage(int limit, int offset);

    @Query("SELECT COUNT(*) FROM qr_checkpoint_events")
    int countQrEvents();

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void insertQrEvent(QrCheckpointEventEntity event);

    // 3. Sponsor & QR Identity Cards
    @Query("SELECT * FROM sponsor_and_cards ORDER BY updatedAt DESC")
    List<SponsorAndCardEntity> getAllSponsorCards();

    @Query("SELECT COUNT(*) FROM sponsor_and_cards")
    int countSponsorCards();

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void upsertSponsorCard(SponsorAndCardEntity card);

    @Query("SELECT * FROM sponsor_and_cards WHERE qrCardCode = :code OR qrCardSerial = :code OR passportNumber = :code LIMIT 1")
    SponsorAndCardEntity findSponsorCardByCode(String code);

    // 4. Held Passports (+400 Backlog)
    @Query("SELECT * FROM held_passports ORDER BY updatedAt DESC")
    List<HeldPassportEntity> getAllHeldPassports();

    @Query("SELECT COUNT(*) FROM held_passports")
    int countHeldPassports();

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void upsertHeldPassport(HeldPassportEntity item);

    @Insert(onConflict = OnConflictStrategy.IGNORE)
    void insertHeldPassports(List<HeldPassportEntity> items);

    // 5. Officer 24h Shifts
    @Query("SELECT * FROM officer_shifts ORDER BY updatedAt DESC")
    List<OfficerShiftEntity> getAllShifts();

    @Query("SELECT COUNT(*) FROM officer_shifts")
    int countShifts();

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void upsertShift(OfficerShiftEntity shift);

    @Insert(onConflict = OnConflictStrategy.IGNORE)
    void insertShifts(List<OfficerShiftEntity> shifts);

    @Query("DELETE FROM pre_entry_permits")
    void deleteAllPreEntryPermits();

    @Query("DELETE FROM qr_checkpoint_events")
    void deleteAllQrEvents();

    @Query("DELETE FROM sponsor_and_cards")
    void deleteAllSponsorCards();

    @Query("DELETE FROM held_passports")
    void deleteAllHeldPassports();

    @Query("DELETE FROM officer_shifts")
    void deleteAllShifts();
}
