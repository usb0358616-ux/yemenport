package ye.gov.moi.borders.data.dao;

import androidx.room.Dao;
import androidx.room.Insert;
import androidx.room.OnConflictStrategy;
import androidx.room.Query;

import java.util.List;

import ye.gov.moi.borders.data.entity.AuditLogEntity;
import ye.gov.moi.borders.data.entity.UserEntity;

@Dao
public interface UserAndAuditDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void upsertUser(UserEntity user);

    @Insert(onConflict = OnConflictStrategy.IGNORE)
    void insertUsersIfAbsent(List<UserEntity> users);

    @Query("SELECT * FROM users WHERE LOWER(username) = LOWER(:username) LIMIT 1")
    UserEntity findByUsername(String username);

    @Query("SELECT * FROM users ORDER BY createdAt DESC")
    List<UserEntity> getAllUsers();

    @Query("SELECT COUNT(*) FROM users")
    int countUsers();

    @Query("DELETE FROM users WHERE id = :id")
    void deleteUserById(String id);

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void insertAuditLog(AuditLogEntity log);

    @Query("SELECT * FROM audit_logs ORDER BY timestamp DESC LIMIT :limit OFFSET :offset")
    List<AuditLogEntity> getAuditLogsPage(int limit, int offset);

    @Query("SELECT * FROM audit_logs ORDER BY timestamp DESC LIMIT 1")
    AuditLogEntity getLatestAuditLog();

    @Query("SELECT * FROM audit_logs ORDER BY timestamp ASC")
    List<AuditLogEntity> getAllAuditLogsAsc();

    @Query("SELECT COUNT(*) FROM audit_logs")
    int countAuditLogs();

    @Query("DELETE FROM audit_logs")
    void deleteAllAuditLogs();
}
