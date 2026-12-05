package ye.gov.moi.borders.data.dao;

import androidx.room.Dao;
import androidx.room.Insert;
import androidx.room.OnConflictStrategy;
import androidx.room.Query;
import androidx.room.Transaction;

import java.util.List;

import ye.gov.moi.borders.data.entity.MofaBeneficiaryEntity;
import ye.gov.moi.borders.data.entity.MofaCargoItemEntity;
import ye.gov.moi.borders.data.entity.MofaFlightLegEntity;
import ye.gov.moi.borders.data.entity.MofaVisaRequestEntity;

@Dao
public interface MofaDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void upsertRequest(MofaVisaRequestEntity req);

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void upsertBeneficiaries(List<MofaBeneficiaryEntity> list);

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void upsertLegs(List<MofaFlightLegEntity> list);

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void upsertCargo(List<MofaCargoItemEntity> list);

    @Transaction
    default void insertFullRequest(
        MofaVisaRequestEntity req,
        List<MofaBeneficiaryEntity> beneficiaries,
        List<MofaFlightLegEntity> legs,
        List<MofaCargoItemEntity> cargo
    ) {
        upsertRequest(req);
        if (beneficiaries != null && !beneficiaries.isEmpty()) upsertBeneficiaries(beneficiaries);
        if (legs != null && !legs.isEmpty()) upsertLegs(legs);
        if (cargo != null && !cargo.isEmpty()) upsertCargo(cargo);
    }

    @Query("SELECT * FROM mofa_requests ORDER BY createdAt DESC LIMIT :limit OFFSET :offset")
    List<MofaVisaRequestEntity> getRequestsPage(int limit, int offset);

    @Query("SELECT * FROM mofa_requests WHERE id = :id LIMIT 1")
    MofaVisaRequestEntity findRequestById(String id);

    @Query("SELECT * FROM mofa_beneficiaries WHERE requestId = :requestId")
    List<MofaBeneficiaryEntity> getBeneficiariesForRequest(String requestId);

    @Query("SELECT * FROM mofa_beneficiaries ORDER BY fullName ASC LIMIT :limit OFFSET :offset")
    List<MofaBeneficiaryEntity> getBeneficiariesPage(int limit, int offset);

    @Query("SELECT * FROM mofa_flight_legs WHERE requestId = :requestId")
    List<MofaFlightLegEntity> getLegsForRequest(String requestId);

    @Query("SELECT * FROM mofa_cargo_items WHERE requestId = :requestId")
    List<MofaCargoItemEntity> getCargoForRequest(String requestId);

    @Query("SELECT * FROM mofa_cargo_items ORDER BY awbNumber ASC LIMIT :limit OFFSET :offset")
    List<MofaCargoItemEntity> getCargoPage(int limit, int offset);

    @Query("SELECT COUNT(*) FROM mofa_requests")
    int countRequests();

    @Query("SELECT COUNT(*) FROM mofa_beneficiaries")
    int countBeneficiaries();

    @Query("SELECT COUNT(*) FROM mofa_cargo_items")
    int countCargoItems();

    @Query("DELETE FROM mofa_cargo_items")
    void deleteAllCargo();

    @Query("DELETE FROM mofa_flight_legs")
    void deleteAllLegs();

    @Query("DELETE FROM mofa_beneficiaries")
    void deleteAllBeneficiaries();

    @Query("DELETE FROM mofa_requests")
    void deleteAllRequests();
}
