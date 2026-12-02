package ye.gov.moi.borders.data.entity;

import androidx.annotation.NonNull;
import androidx.room.Entity;
import androidx.room.Index;
import androidx.room.PrimaryKey;

@Entity(
    tableName = "port_officers",
    indices = {@Index(value = {"portOrCenter"})}
)
public class PortOfficerEntity {
    @PrimaryKey
    @NonNull
    public String id = "";

    public String name = "";
    public String rank = "نقيب";
    public String portOrCenter = "";
    public String role = "ضابط منفذ";
    public String militaryNumber = "";
    public String phone = "";
    public String status = "نشط";
    public boolean isCurrentDutyOfficer = false;
    public String createdAt = "";
}
