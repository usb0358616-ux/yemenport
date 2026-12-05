package ye.gov.moi.borders.data.entity;

import androidx.annotation.NonNull;
import androidx.room.Entity;
import androidx.room.Index;
import androidx.room.PrimaryKey;

@Entity(
    tableName = "audit_logs",
    indices = {
        @Index(value = {"timestamp"}),
        @Index(value = {"officerUsername"}),
        @Index(value = {"targetModule"})
    }
)
public class AuditLogEntity {
    @PrimaryKey
    @NonNull
    public String id = "";

    public String timestamp = "";
    public String officerUsername = "";
    public String officerName = "";
    public String officerRole = "";
    public String portOrDepartment = "";
    public String action = "";
    public String targetModule = "";
    public String targetRecordId = "";
    public String details = "";
    public String deviceInfo = "Android Offline Terminal";
    public String prevHash = "";
    public String entryHash = "";
}
