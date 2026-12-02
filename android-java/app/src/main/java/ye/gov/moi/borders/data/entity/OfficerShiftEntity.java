package ye.gov.moi.borders.data.entity;

import androidx.annotation.NonNull;
import androidx.room.Entity;
import androidx.room.Index;
import androidx.room.PrimaryKey;

@Entity(
    tableName = "officer_shifts",
    indices = {
        @Index(value = {"portName"}),
        @Index(value = {"status"})
    }
)
public class OfficerShiftEntity {
    @PrimaryKey
    @NonNull
    public String id = "";

    public String portName = "";
    public String shiftDate = "";
    public String shiftSlot = "صباحية (08:00-16:00)";
    public String primaryOfficerName = "";
    public String backupOfficerName = "";
    public int openAlertsCount = 0;
    public String handoverNotes = "";
    public String handoverConfirmedAt = "";
    public String status = "نشطة_الآن";
    public String updatedAt = "";
}
