package ye.gov.moi.borders.data.entity;

import androidx.annotation.NonNull;
import androidx.room.Entity;
import androidx.room.PrimaryKey;

@Entity(tableName = "sovereign_ports")
public class SovereignPortEntity {
    @PrimaryKey
    @NonNull
    public String id = "";

    public String name = "";
    public String type = "منفذ بري";
    public String governorate = "";
    public String code = "";
    public String status = "نشط";
}
