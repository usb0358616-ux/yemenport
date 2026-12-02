package ye.gov.moi.borders.data.entity;

import androidx.annotation.NonNull;
import androidx.room.Entity;
import androidx.room.Index;
import androidx.room.PrimaryKey;

@Entity(
    tableName = "qr_checkpoint_events",
    indices = {
        @Index(value = {"qrCode"}),
        @Index(value = {"eventType"}),
        @Index(value = {"governorate"})
    }
)
public class QrCheckpointEventEntity {
    @PrimaryKey
    @NonNull
    public String id = "";

    public String qrCode = "";
    public String subjectType = "";
    public String subjectName = "";
    public String passportOrDocNumber = "";
    public String eventType = "مرور_نقطة";
    public String checkpointName = "";
    public String governorate = "";
    public String sensitiveZoneAlert = "";
    public String officerName = "";
    public String officerRole = "";
    public String timestamp = "";
    public String notes = "";
}
