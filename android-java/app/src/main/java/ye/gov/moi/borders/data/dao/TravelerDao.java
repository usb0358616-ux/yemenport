package ye.gov.moi.borders.data.dao;

import androidx.paging.PagingSource;
import androidx.room.Dao;
import androidx.room.Insert;
import androidx.room.OnConflictStrategy;
import androidx.room.Query;
import androidx.room.Transaction;

import java.util.List;

import ye.gov.moi.borders.data.entity.TravelerEntity;

@Dao
public interface TravelerDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void upsert(TravelerEntity entity);

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void upsertAll(List<TravelerEntity> entities);

    @Transaction
    default void upsertChunked(List<TravelerEntity> allItems, int chunkSize) {
        if (allItems == null || allItems.isEmpty()) return;
        int size = allItems.size();
        for (int i = 0; i < size; i += chunkSize) {
            int end = Math.min(i + chunkSize, size);
            upsertAll(allItems.subList(i, end));
        }
    }

    @Query("SELECT * FROM travelers ORDER BY createdAt DESC LIMIT :limit OFFSET :offset")
    List<TravelerEntity> getPage(int limit, int offset);

    @Query("SELECT * FROM travelers WHERE " +
           "(:query = '' OR fullName LIKE '%' || :query || '%' OR idNumber LIKE '%' || :query || '%' " +
           "OR agency LIKE '%' || :query || '%' OR center LIKE '%' || :query || '%') " +
           "AND (:allowedFilter = '' OR travelAllowed = :allowedFilter) " +
           "AND (:statusFilter = '' OR status = :statusFilter) " +
           "ORDER BY createdAt DESC LIMIT :limit OFFSET :offset")
    List<TravelerEntity> searchPage(String query, String allowedFilter, String statusFilter, int limit, int offset);

    @Query("SELECT * FROM travelers WHERE " +
           "(:query = '' OR fullName LIKE '%' || :query || '%' OR idNumber LIKE '%' || :query || '%') " +
           "ORDER BY createdAt DESC")
    PagingSource<Integer, TravelerEntity> pagingSource(String query);

    @Query("SELECT * FROM travelers WHERE id = :id LIMIT 1")
    TravelerEntity findById(String id);

    @Query("SELECT * FROM travelers WHERE idNumber = :idNumber LIMIT 1")
    TravelerEntity findByIdNumber(String idNumber);

    @Query("SELECT COUNT(*) FROM travelers")
    int countTotal();

    @Query("SELECT COUNT(*) FROM travelers WHERE travelAllowed = 'نعم'")
    int countAllowed();

    @Query("SELECT COUNT(*) FROM travelers WHERE travelAllowed = 'لا'")
    int countBanned();

    @Query("SELECT COUNT(*) FROM travelers WHERE status = 'مرتجع'")
    int countReturned();

    @Query("SELECT COUNT(*) FROM travelers WHERE status = 'مؤشر'")
    int countIssued();

    @Query("DELETE FROM travelers WHERE id = :id")
    void deleteById(String id);

    @Query("DELETE FROM travelers")
    void deleteAll();
}
