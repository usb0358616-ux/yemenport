package ye.gov.moi.borders.data.dao;

import androidx.room.Dao;
import androidx.room.Insert;
import androidx.room.OnConflictStrategy;
import androidx.room.Query;

import java.util.List;

import ye.gov.moi.borders.data.entity.CitizenshipCaseEntity;
import ye.gov.moi.borders.data.entity.ForeignerResidentEntity;
import ye.gov.moi.borders.data.entity.MonitoredCompanyEntity;
import ye.gov.moi.borders.data.entity.MovementEntity;
import ye.gov.moi.borders.data.entity.MovementPermitEntity;
import ye.gov.moi.borders.data.entity.OfficialCorrespondenceEntity;
import ye.gov.moi.borders.data.entity.PassportSeizureEntity;
import ye.gov.moi.borders.data.entity.PortOfficerEntity;
import ye.gov.moi.borders.data.entity.RefugeeEntity;
import ye.gov.moi.borders.data.entity.ReportEntity;
import ye.gov.moi.borders.data.entity.SovereignPortEntity;
import ye.gov.moi.borders.data.entity.UndocumentedMigrantEntity;

@Dao
public interface SovereignModulesDao {
    // Seizures
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void upsertSeizure(PassportSeizureEntity item);
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void upsertSeizures(List<PassportSeizureEntity> list);
    @Query("SELECT * FROM seizures ORDER BY createdAt DESC LIMIT :limit OFFSET :offset")
    List<PassportSeizureEntity> getSeizures(int limit, int offset);
    @Query("SELECT * FROM seizures WHERE passportNumber = :passport LIMIT 1")
    PassportSeizureEntity findSeizureByPassport(String passport);
    @Query("SELECT COUNT(*) FROM seizures")
    int countSeizures();

    // Migrants
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void upsertMigrant(UndocumentedMigrantEntity item);
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void upsertMigrants(List<UndocumentedMigrantEntity> list);
    @Query("SELECT * FROM migrants ORDER BY createdAt DESC LIMIT :limit OFFSET :offset")
    List<UndocumentedMigrantEntity> getMigrants(int limit, int offset);
    @Query("SELECT COUNT(*) FROM migrants")
    int countMigrants();

    // Refugees
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void upsertRefugee(RefugeeEntity item);
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void upsertRefugees(List<RefugeeEntity> list);
    @Query("SELECT * FROM refugees ORDER BY createdAt DESC LIMIT :limit OFFSET :offset")
    List<RefugeeEntity> getRefugees(int limit, int offset);
    @Query("SELECT COUNT(*) FROM refugees")
    int countRefugees();

    // Foreigners
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void upsertForeigner(ForeignerResidentEntity item);
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void upsertForeigners(List<ForeignerResidentEntity> list);
    @Query("SELECT * FROM foreigners ORDER BY createdAt DESC LIMIT :limit OFFSET :offset")
    List<ForeignerResidentEntity> getForeigners(int limit, int offset);
    @Query("SELECT COUNT(*) FROM foreigners")
    int countForeigners();

    // Movement Permits
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void upsertPermit(MovementPermitEntity item);
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void upsertPermits(List<MovementPermitEntity> list);
    @Query("SELECT * FROM movement_permits ORDER BY createdAt DESC LIMIT :limit OFFSET :offset")
    List<MovementPermitEntity> getPermits(int limit, int offset);
    @Query("SELECT * FROM movement_permits WHERE id = :id LIMIT 1")
    MovementPermitEntity findPermitById(String id);
    @Query("SELECT COUNT(*) FROM movement_permits")
    int countPermits();

    // Citizenship Cases
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void upsertCitizenshipCase(CitizenshipCaseEntity item);
    @Query("SELECT * FROM citizenship_cases ORDER BY createdAt DESC LIMIT :limit OFFSET :offset")
    List<CitizenshipCaseEntity> getCitizenshipCases(int limit, int offset);
    @Query("SELECT COUNT(*) FROM citizenship_cases")
    int countCitizenshipCases();

    // Monitored Companies
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void upsertCompany(MonitoredCompanyEntity item);
    @Query("SELECT * FROM monitored_companies ORDER BY companyName ASC LIMIT :limit OFFSET :offset")
    List<MonitoredCompanyEntity> getCompanies(int limit, int offset);
    @Query("SELECT * FROM monitored_companies WHERE companyName = :name LIMIT 1")
    MonitoredCompanyEntity findCompanyByName(String name);
    @Query("SELECT COUNT(*) FROM monitored_companies")
    int countCompanies();

    // Correspondence
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void upsertCorrespondence(OfficialCorrespondenceEntity item);
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void upsertCorrespondences(List<OfficialCorrespondenceEntity> list);
    @Query("SELECT * FROM correspondence ORDER BY createdAt DESC LIMIT :limit OFFSET :offset")
    List<OfficialCorrespondenceEntity> getCorrespondences(int limit, int offset);
    @Query("SELECT COUNT(*) FROM correspondence")
    int countCorrespondences();

    // Movements
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void upsertMovement(MovementEntity item);
    @Query("SELECT * FROM movements ORDER BY createdAt DESC LIMIT :limit OFFSET :offset")
    List<MovementEntity> getMovements(int limit, int offset);
    @Query("SELECT COUNT(*) FROM movements WHERE status = 'خروج'")
    int countActiveMovements();

    // Reports
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void upsertReport(ReportEntity item);
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void upsertReports(List<ReportEntity> list);
    @Query("SELECT * FROM reports ORDER BY createdAt DESC LIMIT :limit OFFSET :offset")
    List<ReportEntity> getReports(int limit, int offset);
    @Query("SELECT * FROM reports WHERE status IN ('جديد', 'قيد التحقيق')")
    List<ReportEntity> getActiveWatchlistReports();
    @Query("SELECT COUNT(*) FROM reports WHERE status IN ('جديد', 'قيد التحقيق')")
    int countOpenReports();

    // Ports & Officers
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void upsertPorts(List<SovereignPortEntity> ports);
    @Query("SELECT * FROM sovereign_ports ORDER BY name ASC")
    List<SovereignPortEntity> getAllPorts();
    @Query("SELECT COUNT(*) FROM sovereign_ports")
    int countPorts();

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void upsertOfficer(PortOfficerEntity officer);
    @Query("SELECT * FROM port_officers ORDER BY name ASC")
    List<PortOfficerEntity> getAllOfficers();
    @Query("SELECT COUNT(*) FROM port_officers")
    int countOfficers();

    @Query("DELETE FROM seizures")
    void deleteAllSeizures();
    @Query("DELETE FROM migrants")
    void deleteAllMigrants();
    @Query("DELETE FROM refugees")
    void deleteAllRefugees();
    @Query("DELETE FROM foreigners")
    void deleteAllForeigners();
    @Query("DELETE FROM movement_permits")
    void deleteAllPermits();
    @Query("DELETE FROM citizenship_cases")
    void deleteAllCitizenshipCases();
    @Query("DELETE FROM monitored_companies")
    void deleteAllCompanies();
    @Query("DELETE FROM correspondence")
    void deleteAllCorrespondences();
    @Query("DELETE FROM movements")
    void deleteAllMovements();
    @Query("DELETE FROM reports")
    void deleteAllReports();
}
